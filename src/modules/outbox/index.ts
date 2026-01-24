import { newId } from '@/lib/ids'
import { withGlobalTx, withTx, type Tx } from '@/lib/db'
import { emailSender, type OutgoingMail } from '@/lib/integrations/email'

export type OutboxTopic =
  | { topic: 'email.send'; payload: OutgoingMail }
  | { topic: 'notify'; payload: NotifyPayload }
  | { topic: 'event'; payload: { name: string; orgId: string; data: Record<string, unknown> } }

export interface NotifyPayload {
  orgId: string
  /** Specific recipients, or a role audience resolved by the worker. */
  userIds?: string[]
  audience?: 'admins'
  kind: string
  title: string
  body?: string
  data?: Record<string, unknown>
}

/** Written inside the caller's transaction: the effect is queued if and only if the change commits. */
export async function enqueue(tx: Tx, job: OutboxTopic, orgId?: string | null, delaySeconds = 0): Promise<void> {
  await tx.query(
    `INSERT INTO outbox (id, topic, org_id, payload, available_at) VALUES ($1,$2,$3,$4, now() + ($5 || ' seconds')::interval)`,
    [newId('obx'), job.topic, orgId ?? null, JSON.stringify(job.payload), String(delaySeconds)],
  )
}

const MAX_ATTEMPTS = 8
const backoffSeconds = (attempt: number) => Math.random() * Math.min(3600, 5 * 2 ** attempt) // full jitter

async function handle(topic: string, payload: any, orgId: string | null) {
  switch (topic) {
    case 'email.send':
      await emailSender().send(payload as OutgoingMail)
      return
    case 'notify': {
      const p = payload as NotifyPayload
      await withTx({ orgId: p.orgId }, async (tx) => {
        let users = p.userIds ?? []
        if (p.audience === 'admins') {
          users = (await tx.rows<{ user_id: string }>(
            `SELECT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.org_id = app_org_id() AND m.status = 'active' AND r.rank >= 300`,
          )).map((r) => r.user_id)
        }
        for (const userId of new Set(users)) {
          await tx.query(
            `INSERT INTO notifications (id, org_id, user_id, kind, title, body, payload) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [newId('ntf'), p.orgId, userId, p.kind, p.title, p.body ?? null, JSON.stringify(p.data ?? {})],
          )
        }
      })
      return
    }
    case 'event':
      // Outbound webhooks are a documented v1 gap; events are consumed (and visible in the queue) but not delivered.
      return
    default:
      throw new Error(`unknown topic ${topic}`)
  }
}

export interface DrainResult { processed: number; failed: number }

/** Leases due jobs with SKIP LOCKED so several workers can run safely. */
export async function drain(limit = 25): Promise<DrainResult> {
  const jobs = await withGlobalTx((tx) =>
    tx.rows<{ id: string; topic: string; org_id: string | null; payload: unknown; attempts: number }>(
      `UPDATE outbox SET leased_until = now() + interval '60 seconds'
       WHERE id IN (
         SELECT id FROM outbox WHERE processed_at IS NULL AND attempts < ${MAX_ATTEMPTS} AND available_at <= now()
           AND (leased_until IS NULL OR leased_until < now())
         ORDER BY sequence LIMIT ${limit} FOR UPDATE SKIP LOCKED)
       RETURNING id, topic, org_id, payload, attempts`,
    ))
  let processed = 0, failed = 0
  for (const job of jobs.sort((a, b) => a.id.localeCompare(b.id))) {
    try {
      await handle(job.topic, job.payload, job.org_id)
      await withGlobalTx((tx) => tx.query('UPDATE outbox SET processed_at = now(), leased_until = NULL WHERE id = $1', [job.id]))
      processed++
    } catch (e: any) {
      failed++
      await withGlobalTx((tx) =>
        tx.query(
          `UPDATE outbox SET attempts = attempts + 1, last_error = $2, leased_until = NULL,
             available_at = now() + ($3 || ' seconds')::interval WHERE id = $1`,
          [job.id, String(e?.message ?? e).slice(0, 500), String(backoffSeconds(job.attempts + 1))],
        ))
    }
  }
  return { processed, failed }
}

let draining = false
/** Best effort inline delivery after a request; the worker process is the durable path. */
export function drainSoon() {
  if (draining || process.env.WORKER_INLINE === '0') return
  draining = true
  setTimeout(() => { drain().catch(() => {}).finally(() => { draining = false }) }, 50)
}

export async function queueStats() {
  const r = await withGlobalTx((tx) => tx.one<{ pending: number; dead: number; oldest: number | null }>(
    `SELECT count(*) FILTER (WHERE processed_at IS NULL AND attempts < ${MAX_ATTEMPTS})::int AS pending,
            count(*) FILTER (WHERE processed_at IS NULL AND attempts >= ${MAX_ATTEMPTS})::int AS dead,
            extract(epoch FROM (now() - min(available_at) FILTER (WHERE processed_at IS NULL AND attempts < ${MAX_ATTEMPTS})))::int AS oldest
     FROM outbox`))
  return r!
}
