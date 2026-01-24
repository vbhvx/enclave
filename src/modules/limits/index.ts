import { withTx, type Tx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError, limitExceeded } from '@/lib/errors'
import { kv, safely } from '@/lib/integrations/kv'
import { enqueue } from '@/modules/outbox'
import { assertOrgWritable, requirePermission } from '@/modules/rbac'
import { newId } from '@/lib/ids'
import { ALL_METRICS, HARD_METRICS, METRIC_LABELS, evaluateLimit, meterState, periodStart, thresholdCrossed, type HardMetric, type Metric, type MeterState, type PlanLimits } from './rules'

export * from './rules'

async function counterAndLimit(tx: Tx, orgId: string, metric: HardMetric, lock: boolean) {
  await tx.query(`INSERT INTO usage_counters (org_id, metric, current_value) VALUES ($1,$2,0) ON CONFLICT DO NOTHING`, [orgId, metric])
  const r = await tx.one<{ current_value: number; limits: PlanLimits }>(
    `SELECT c.current_value, p.limits FROM usage_counters c
       JOIN organizations o ON o.id = c.org_id JOIN plans p ON p.id = o.plan_id
      WHERE c.org_id = $1 AND c.metric = $2 ${lock ? 'FOR UPDATE OF c' : ''}`,
    [orgId, metric],
  )
  if (!r) throw new DomainError('NOT_FOUND', 'Organization not found')
  return { used: r.current_value, limit: r.limits[metric] }
}

/**
 * Hard quota gate. Locks the counter row so two concurrent creates cannot both take the last slot;
 * the caller inserts and calls `increment` in the same transaction.
 */
export async function assertWithinLimit(tx: Tx, ctx: Pick<TenantContext, 'orgId' | 'orgSlug'>, metric: HardMetric, delta = 1) {
  const { used, limit } = await counterAndLimit(tx, ctx.orgId, metric, true)
  if (!evaluateLimit(limit, used, delta).allowed) throw limitExceeded(metric, limit, used, ctx.orgSlug)
  return { used, limit }
}

export async function increment(tx: Tx, ctx: Pick<TenantContext, 'orgId' | 'orgName'>, metric: HardMetric, delta = 1) {
  const r = await tx.one<{ current_value: number }>(
    `UPDATE usage_counters SET current_value = GREATEST(0, current_value + $3), updated_at = now() WHERE org_id = $1 AND metric = $2 RETURNING current_value`,
    [ctx.orgId, metric, delta],
  )
  if (!r || delta <= 0) return
  const { limit } = await counterAndLimit(tx, ctx.orgId, metric, false)
  const crossed = thresholdCrossed(r.current_value - delta, r.current_value, limit)
  if (crossed) {
    await enqueue(tx, {
      topic: 'notify',
      payload: {
        orgId: ctx.orgId, audience: 'admins', kind: 'usage.threshold_crossed',
        title: crossed === 100 ? `${METRIC_LABELS[metric]} limit reached` : `${METRIC_LABELS[metric]} at 80% of plan`,
        body: `${ctx.orgName} is using ${r.current_value} of ${limit} ${METRIC_LABELS[metric].toLowerCase()}.`,
        data: { metric, used: r.current_value, limit, threshold: crossed },
      },
    }, ctx.orgId)
    await enqueue(tx, { topic: 'event', payload: { name: 'usage.threshold_crossed', orgId: ctx.orgId, data: { metric, used: r.current_value, limit, threshold: crossed } } }, ctx.orgId)
  }
}

export async function decrement(tx: Tx, ctx: Pick<TenantContext, 'orgId'>, metric: HardMetric, delta = 1) {
  await tx.query(`UPDATE usage_counters SET current_value = GREATEST(0, current_value - $3), updated_at = now() WHERE org_id = $1 AND metric = $2`, [ctx.orgId, metric, delta])
}

export async function ensureCounters(tx: Tx, orgId: string) {
  for (const m of HARD_METRICS) await tx.query(`INSERT INTO usage_counters (org_id, metric, current_value) VALUES ($1,$2,0) ON CONFLICT DO NOTHING`, [orgId, m])
}

// ------------------------------------------------------------------ soft api_requests counter (eventually consistent)

const apiKey = (orgId: string, start = periodStart()) => `api:${orgId}:${start}`

/** Counts one API request. Returns the running total so the caller can apply the soft limit. */
export async function recordApiRequest(orgId: string): Promise<number> {
  return safely(() => kv().incr(apiKey(orgId), 40 * 24 * 3600), 0)
}

/** Adds `n` to the soft counter of a billing period (default: the current one). Used by bulk usage ingestion. */
export async function recordApiRequests(orgId: string, n: number, start = periodStart()): Promise<number> {
  if (!Number.isFinite(n) || n <= 0) return 0
  return safely(() => kv().incrBy(apiKey(orgId, start), Math.floor(n), 40 * 24 * 3600), 0)
}

export const MAX_USAGE_EVENTS_PER_REQUEST = 500

export interface UsageEventInput { metric: 'api_requests'; quantity: number; occurredAt: Date; idempotencyKey: string }

/**
 * Bulk usage ingestion for host apps. Events are stored once per (org_id, idempotency_key) using
 * ON CONFLICT DO NOTHING; only the newly stored quantity is added to the soft api_requests counter.
 * Session users need billing.manage; API keys need the API-only `usage.write` scope (not a DB permission).
 */
export async function ingestUsageEvents(ctx: TenantContext, events: UsageEventInput[]): Promise<{ accepted: number; duplicates: number }> {
  if (ctx.via === 'api_key') {
    if (!ctx.apiKeyScopes?.has('usage.write')) throw new DomainError('FORBIDDEN', 'This API key needs the usage.write scope.', { permission: 'usage.write' })
  } else requirePermission(ctx, 'billing.manage')
  assertOrgWritable(ctx)
  if (events.length > MAX_USAGE_EVENTS_PER_REQUEST) throw new DomainError('VALIDATION', `Send at most ${MAX_USAGE_EVENTS_PER_REQUEST} events per request.`, { field: 'events' })
  if (!events.length) return { accepted: 0, duplicates: 0 }
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows<{ quantity: number; occurred_at: Date }>(
    `INSERT INTO usage_events (id, org_id, metric, quantity, occurred_at, idempotency_key)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::timestamptz[], $6::text[])
     ON CONFLICT (org_id, idempotency_key) DO NOTHING
     RETURNING quantity, occurred_at`,
    [
      events.map(() => newId('evt')), events.map(() => ctx.orgId), events.map((e) => e.metric),
      events.map((e) => e.quantity), events.map((e) => e.occurredAt.toISOString()), events.map((e) => e.idempotencyKey),
    ]))
  const byPeriod = new Map<string, number>()
  for (const r of rows) byPeriod.set(periodStart(r.occurred_at), (byPeriod.get(periodStart(r.occurred_at)) ?? 0) + r.quantity)
  for (const [start, n] of byPeriod) await recordApiRequests(ctx.orgId, n, start)
  return { accepted: rows.length, duplicates: events.length - rows.length }
}

/** Cheap change detector for the SSE stream: moves whenever any hard usage counter changes. */
export async function usageStamp(ctx: TenantContext): Promise<string> {
  requirePermission(ctx, 'usage.read')
  const r = await withTx(dbCtx(ctx), (tx) => tx.one<{ stamp: string | null }>(`SELECT max(updated_at)::text AS stamp FROM usage_counters WHERE org_id = app_org_id()`), { readOnly: true })
  return r?.stamp ?? ''
}

export async function flushApiCounters(): Promise<number> {
  const keys = await safely(() => kv().scan('api:'), [] as string[])
  let flushed = 0
  for (const key of keys) {
    const [, orgId, start] = key.split(':')
    const raw = await safely(() => kv().getdel(key), null)
    const n = Number(raw ?? 0)
    if (!orgId || !start || !n) continue
    try {
      await withTx({ orgId }, (tx) =>
        tx.query(
          `INSERT INTO usage_period_totals (org_id, metric, period_start, total) VALUES ($1,'api_requests',$2,$3)
           ON CONFLICT (org_id, metric, period_start) DO UPDATE SET total = usage_period_totals.total + EXCLUDED.total`,
          [orgId, start, n],
        ))
      flushed += n
    } catch {
      await safely(() => kv().incr(key).then(() => kv().set(key, String(n))), undefined) // put it back, best effort
    }
  }
  return flushed
}

export async function apiRequestsUsed(orgId: string): Promise<number> {
  const start = periodStart()
  const [row, pending] = await Promise.all([
    withTx({ orgId }, (tx) => tx.one<{ total: number }>(`SELECT total FROM usage_period_totals WHERE org_id = app_org_id() AND metric = 'api_requests' AND period_start = $1`, [start]), { readOnly: true }),
    safely(() => kv().get(apiKey(orgId, start)), null),
  ])
  return (row?.total ?? 0) + Number(pending ?? 0)
}

// ------------------------------------------------------------------ summaries

export interface MeterRow {
  metric: Metric; label: string; used: number; limit: number; kind: 'hard' | 'soft'; state: MeterState; remaining: number
}

export interface UsageSummary {
  plan: { id: string; key: string; name: string; priceCents: number }
  period: { start: string }
  meters: MeterRow[]
  overLimit: boolean
  pendingInvites: number
}

export async function usageSummary(ctx: TenantContext): Promise<UsageSummary> {
  const data = await withTx(dbCtx(ctx), async (tx) => {
    await ensureCounters(tx, ctx.orgId)
    const plan = await tx.one<any>(`SELECT p.id, p.key, p.name, p.price_cents, p.limits FROM organizations o JOIN plans p ON p.id = o.plan_id WHERE o.id = app_org_id()`)
    const counters = await tx.rows<{ metric: HardMetric; current_value: number }>(`SELECT metric, current_value FROM usage_counters WHERE org_id = app_org_id()`)
    const pending = await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM invitations WHERE org_id = app_org_id() AND status = 'pending' AND expires_at > now()`)
    return { plan, counters, pending: pending?.n ?? 0 }
  })
  const limits: PlanLimits = data.plan.limits
  const api = await apiRequestsUsed(ctx.orgId)
  const used: Record<Metric, number> = { boards: 0, members: 0, cards: 0, api_requests: api }
  for (const c of data.counters) used[c.metric] = c.current_value
  const meters: MeterRow[] = ALL_METRICS.map((metric) => ({
    metric, label: METRIC_LABELS[metric], used: used[metric], limit: limits[metric],
    kind: metric === 'api_requests' ? 'soft' : 'hard', state: meterState(used[metric], limits[metric]),
    remaining: Math.max(0, limits[metric] - used[metric]),
  }))
  return {
    plan: { id: data.plan.id, key: data.plan.key, name: data.plan.name, priceCents: data.plan.price_cents },
    period: { start: periodStart() },
    meters, overLimit: meters.some((m) => m.state === 'over'), pendingInvites: data.pending,
  }
}

/** Backs POST /limits/check for host apps. Does not reserve anything; the create itself is the gate. */
export async function checkLimit(ctx: TenantContext, metric: Metric, delta = 1) {
  if (metric === 'api_requests') {
    const row = await withTx(dbCtx(ctx), (tx) => tx.one<{ limits: PlanLimits }>(`SELECT p.limits FROM organizations o JOIN plans p ON p.id = o.plan_id WHERE o.id = app_org_id()`), { readOnly: true })
    const limits = row!.limits
    const used = await apiRequestsUsed(ctx.orgId)
    return { allowed: evaluateLimit(limits.api_requests, used, delta).allowed, limit: limits.api_requests, used, metric }
  }
  const r = await withTx(dbCtx(ctx), async (tx) => {
    await ensureCounters(tx, ctx.orgId)
    return counterAndLimit(tx, ctx.orgId, metric, false)
  }, { readOnly: false })
  return { allowed: evaluateLimit(r.limit, r.used, delta).allowed, limit: r.limit, used: r.used, metric }
}

/** Nightly: recount real rows and repair drifted counters. Returns the number corrected. */
export async function reconcileCounters(orgId: string): Promise<number> {
  return withTx({ orgId }, async (tx) => {
    const real = await tx.one<{ boards: number; members: number; cards: number }>(
      `SELECT (SELECT count(*) FROM demo_boards WHERE org_id = $1)::int AS boards,
              (SELECT count(*) FROM memberships WHERE org_id = $1)::int AS members,
              (SELECT count(*) FROM demo_cards WHERE org_id = $1)::int AS cards`, [orgId])
    let fixed = 0
    for (const m of HARD_METRICS) {
      await tx.query(`INSERT INTO usage_counters (org_id, metric, current_value) VALUES ($1,$2,0) ON CONFLICT DO NOTHING`, [orgId, m])
      const r = await tx.query(`UPDATE usage_counters SET current_value = $3, updated_at = now() WHERE org_id = $1 AND metric = $2 AND current_value <> $3`, [orgId, m, real![m]])
      fixed += r.rowCount ?? 0
    }
    return fixed
  })
}

