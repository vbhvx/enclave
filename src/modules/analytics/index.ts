import { withTx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { newId } from '@/lib/ids'
import { requirePermission } from '@/modules/rbac'
import { DEFAULT_RANGE, errorRate, statusBounds, type RangeDays, type StatusFilter } from './rules'

export * from './rules'

export interface ApiTraffic {
  total: number
  errors: number
  /** Percentage of requests that ended 4xx or 5xx (one decimal), null with no requests. */
  errorRate: number | null
  serverErrors: number
  p50Ms: number | null
  p95Ms: number | null
  perDay: { day: string; requests: number; errors: number }[]
}

export interface IsolationSummary { runs: number; cleanRuns: number; cleanShare: number | null; lastRunAt: Date | null }

export interface Analytics {
  /** The window the range-based fields cover. */
  rangeDays: number
  api: ApiTraffic
  isolation: IsolationSummary
  days: { day: string; events: number }[]
  memberGrowth: { week: string; joined: number }[]
  invites: { sent: number; accepted: number; pending: number; revoked: number; expired: number; acceptanceRate: number | null }
  roles: { name: string; count: number }[]
  topActions: { action: string; count: number }[]
  apiRequests: { month: string; total: number }[]
  activeMembers30d: number
}

/**
 * `rangeDays` sets the window for activity per day, top actions, API traffic and isolation runs. Without it the
 * previous defaults apply (14 days of activity, 30 days of top actions), so existing callers see the same numbers.
 */
export async function getAnalytics(ctx: TenantContext, opts: { rangeDays?: RangeDays } = {}): Promise<Analytics> {
  requirePermission(ctx, 'analytics.read')
  const range = opts.rangeDays ?? null
  const dayWindow = range ?? 14
  const actionWindow = range ?? 30
  const trafficWindow = range ?? DEFAULT_RANGE
  return withTx(dbCtx(ctx), async (tx) => {
    const days = await tx.rows<{ day: string; events: number }>(
      `SELECT to_char(d::date, 'YYYY-MM-DD') AS day, COALESCE(c.n, 0)::int AS events
         FROM generate_series((now() - ($1::int - 1) * interval '1 day')::date, now()::date, interval '1 day') d
         LEFT JOIN (SELECT created_at::date AS day, count(*) AS n FROM audit_log WHERE org_id = app_org_id() AND created_at > now() - $1::int * interval '1 day' GROUP BY 1) c ON c.day = d::date ORDER BY d`, [dayWindow])
    const memberGrowth = await tx.rows<{ week: string; joined: number }>(
      `SELECT to_char(date_trunc('week', joined_at), 'YYYY-MM-DD') AS week, count(*)::int AS joined FROM memberships WHERE org_id = app_org_id() GROUP BY 1 ORDER BY 1 DESC LIMIT 8`)
    const inv = await tx.one<any>(
      `SELECT count(*)::int AS sent,
              count(*) FILTER (WHERE status = 'accepted')::int AS accepted,
              count(*) FILTER (WHERE status = 'pending' AND expires_at > now())::int AS pending,
              count(*) FILTER (WHERE status = 'revoked')::int AS revoked,
              count(*) FILTER (WHERE status = 'expired' OR (status = 'pending' AND expires_at <= now()))::int AS expired
         FROM invitations WHERE org_id = app_org_id()`)
    const roles = await tx.rows<{ name: string; count: number }>(
      `SELECT r.name, count(*)::int AS count FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.org_id = app_org_id() GROUP BY r.name ORDER BY 2 DESC`)
    const topActions = await tx.rows<{ action: string; count: number }>(
      `SELECT action, count(*)::int AS count FROM audit_log WHERE org_id = app_org_id() AND created_at > now() - $1::int * interval '1 day' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, [actionWindow])
    const api = await tx.rows<{ month: string; total: number }>(
      `SELECT to_char(period_start, 'YYYY-MM') AS month, total FROM usage_period_totals WHERE org_id = app_org_id() AND metric = 'api_requests' ORDER BY period_start DESC LIMIT 6`)
    const active = await tx.one<{ n: number }>(`SELECT count(DISTINCT actor_user_id)::int AS n FROM audit_log WHERE org_id = app_org_id() AND created_at > now() - interval '30 days' AND actor_user_id IS NOT NULL`)
    const traffic = await tx.one<{ total: number; errors: number; server: number; p50: number | null; p95: number | null }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE status >= 400)::int AS errors, count(*) FILTER (WHERE status >= 500)::int AS server,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms))::int AS p50,
              round(percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms))::int AS p95
         FROM api_request_log WHERE org_id = app_org_id() AND created_at > now() - $1::int * interval '1 day'`, [trafficWindow])
    const perDay = await tx.rows<{ day: string; requests: number; errors: number }>(
      `SELECT to_char(d::date, 'YYYY-MM-DD') AS day, COALESCE(c.n, 0)::int AS requests, COALESCE(c.e, 0)::int AS errors
         FROM generate_series((now() - ($1::int - 1) * interval '1 day')::date, now()::date, interval '1 day') d
         LEFT JOIN (SELECT created_at::date AS day, count(*) AS n, count(*) FILTER (WHERE status >= 400) AS e FROM api_request_log
                     WHERE org_id = app_org_id() AND created_at > now() - $1::int * interval '1 day' GROUP BY 1) c ON c.day = d::date ORDER BY d`, [trafficWindow])
    const iso = await tx.one<{ runs: number; clean: number; last: Date | null }>(
      `SELECT count(*)::int AS runs, count(*) FILTER (WHERE passed = total)::int AS clean, max(created_at) AS last
         FROM probe_runs WHERE org_id = app_org_id() AND status = 'completed' AND created_at > now() - $1::int * interval '1 day'`, [trafficWindow])
    const decided = inv.accepted + inv.revoked + inv.expired
    return {
      rangeDays: trafficWindow,
      api: {
        total: traffic?.total ?? 0, errors: traffic?.errors ?? 0, errorRate: errorRate(traffic?.errors ?? 0, traffic?.total ?? 0), serverErrors: traffic?.server ?? 0,
        p50Ms: traffic?.p50 ?? null, p95Ms: traffic?.p95 ?? null, perDay,
      },
      isolation: { runs: iso?.runs ?? 0, cleanRuns: iso?.clean ?? 0, cleanShare: iso && iso.runs > 0 ? Math.round((iso.clean / iso.runs) * 100) : null, lastRunAt: iso?.last ?? null },
      days, memberGrowth: memberGrowth.reverse(),
      invites: { ...inv, acceptanceRate: decided > 0 ? Math.round((inv.accepted / decided) * 100) : null },
      roles, topActions, apiRequests: api.reverse(), activeMembers30d: active?.n ?? 0,
    }
  }, { readOnly: true })
}

// ------------------------------------------------------------------ API request log

export interface RequestLogRow { id: string; createdAt: Date; method: string; route: string; status: number; durationMs: number; keyPrefix: string | null }

/** The newest requests made with API keys, optionally narrowed by status class. Needs `analytics.read`. */
export async function listRequestLog(ctx: TenantContext, o: { status?: StatusFilter; limit?: number; rangeDays?: RangeDays } = {}): Promise<RequestLogRow[]> {
  requirePermission(ctx, 'analytics.read')
  const limit = Math.min(Math.max(1, Math.floor(o.limit ?? 50)), 200)
  const bounds = statusBounds(o.status ?? 'all')
  const params: unknown[] = []
  const where: string[] = ['l.org_id = app_org_id()']
  if (bounds) { params.push(bounds[0], bounds[1]); where.push(`l.status >= $${params.length - 1} AND l.status < $${params.length}`) }
  if (o.rangeDays) { params.push(o.rangeDays); where.push(`l.created_at > now() - $${params.length}::int * interval '1 day'`) }
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(
    `SELECT l.id, l.created_at, l.method, l.route, l.status, l.duration_ms, k.prefix
       FROM api_request_log l LEFT JOIN api_keys k ON k.id = l.api_key_id
      WHERE ${where.join(' AND ')} ORDER BY l.created_at DESC, l.id DESC LIMIT ${limit}`, params), { readOnly: true })
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at, method: r.method, route: r.route, status: r.status, durationMs: r.duration_ms, keyPrefix: r.prefix ?? null }))
}

export interface RequestLogEntry { orgId: string; apiKeyId: string | null; method: string; route: string; status: number; durationMs: number }

/**
 * Appends one row. Callers fire and forget: this never throws into a request, and a failed write is only logged.
 * `route` must already be a template (see routeTemplate); nothing else about the request is stored.
 */
export async function recordRequestLog(e: RequestLogEntry): Promise<void> {
  try {
    await withTx({ orgId: e.orgId }, (tx) => tx.query(
      `INSERT INTO api_request_log (id, org_id, api_key_id, method, route, status, duration_ms) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [newId('rql'), e.orgId, e.apiKeyId, e.method.slice(0, 10), e.route.slice(0, 200), e.status, Math.max(0, Math.round(e.durationMs))]))
  } catch (err) {
    console.warn('[api] request log write failed', (err as Error)?.message)
  }
}
