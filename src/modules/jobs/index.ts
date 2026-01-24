import { withTx } from '@/lib/db'
import { drain } from '@/modules/outbox'
import { flushApiCounters, reconcileCounters } from '@/modules/limits'
import { expireInvitations } from '@/modules/invitations'
import { renewDueSubscriptions } from '@/modules/billing'

export interface JobReport { job: string; result: unknown }

/** Every minute: deliver queued work and flush the soft API counters to Postgres. */
export async function runMinuteJobs(): Promise<JobReport[]> {
  return [
    { job: 'outbox.drain', result: await drain(50) },
    { job: 'usage.flush_api_counters', result: await flushApiCounters() },
  ]
}

export async function runHourlyJobs(): Promise<JobReport[]> {
  return [{ job: 'invitations.expire', result: await expireInvitations() }]
}

/** Nightly: purge, renew, reconcile. Purges are ordered deletes performed by guarded SQL functions. */
export async function runDailyJobs(): Promise<JobReport[]> {
  const out: JobReport[] = []
  out.push({ job: 'rows.purge_stale', result: (await withTx({}, (tx) => tx.one<{ n: number }>('SELECT purge_stale_rows() AS n')))?.n })
  const due = await withTx({}, (tx) => tx.rows<{ kind: 'org' | 'user'; id: string }>('SELECT kind, id FROM jobs_due_purges()'), { readOnly: true })
  let purged = 0
  for (const d of due.filter((x) => x.kind === 'org')) { await withTx({}, (tx) => tx.query('SELECT purge_org($1)', [d.id])); purged++ }
  for (const d of due.filter((x) => x.kind === 'user')) { await withTx({}, (tx) => tx.query('SELECT purge_user($1)', [d.id])); purged++ }
  out.push({ job: 'lifecycle.purge_due', result: purged })
  out.push({ job: 'billing.renew', result: await renewDueSubscriptions() })
  const orgs = await withTx({}, (tx) => tx.rows<{ org_id: string }>('SELECT org_id FROM jobs_active_orgs()'), { readOnly: true })
  let fixed = 0
  for (const o of orgs) fixed += await reconcileCounters(o.org_id)
  out.push({ job: 'usage.reconcile_counters', result: fixed })
  return out
}
