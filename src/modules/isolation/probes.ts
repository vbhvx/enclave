import { withTx, type DbContext, type Tx } from '@/lib/db'
import { isDomainError } from '@/lib/errors'
import type { TenantContext } from '@/lib/context'
import { resolveTenantBySlug } from '@/lib/tenant'
import { getBoard } from '@/modules/boards'

export type DenialSource = 'rls' | 'api_guard' | 'none'

export interface ProbeEnv {
  caller: TenantContext // acting as org A
  orgB: { id: string; slug: string }
  boardIdB: string | null
  canaryB: string | null
  /** Control runs use the BYPASSRLS role to prove the probes can fail when isolation is broken. */
  admin: boolean
}

export interface ProbeOutcome { actual: string; denied: boolean; detail?: string }

export interface ProbeDef {
  key: string
  title: string
  expected: string
  source: Exclude<DenialSource, 'none'>
  run(env: ProbeEnv): Promise<ProbeOutcome>
}

class Rollback<T> extends Error { constructor(readonly value: T) { super('rollback') } }

/** Every probe runs in a transaction that is always rolled back, so a probe can never change data. */
async function probeTx<T>(ctx: DbContext, admin: boolean, fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    await withTx(ctx, async (tx) => { throw new Rollback(await fn(tx)) }, { admin })
  } catch (e) {
    if (e instanceof Rollback) return e.value as T
    throw e
  }
  throw new Error('unreachable')
}

// Probes impersonate a user who belongs to nothing, so "my own memberships" can never explain a result.
const outsider = (env: ProbeEnv): DbContext => ({ userId: 'usr_probe_outsider', orgId: env.caller.orgId })

const rows = (n: number) => (n === 1 ? '1 row' : `${n} rows`)

function readProbe(key: string, title: string, table: string, extraWhere = ''): ProbeDef {
  return {
    key, title, source: 'rls', expected: '0 rows returned',
    async run(env) {
      const n = await probeTx(outsider(env), env.admin, async (tx) =>
        Number((await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE org_id = $1 ${extraWhere}`, [env.orgB.id]))!.n))
      return { actual: `${rows(n)} returned`, denied: n === 0 }
    },
  }
}

export const PROBES: ProbeDef[] = [
  readProbe('read.boards', 'Read the other tenant’s boards', 'demo_boards'),
  readProbe('read.cards', 'Read the other tenant’s cards', 'demo_cards'),
  readProbe('read.memberships', 'List the other tenant’s members', 'memberships'),
  readProbe('read.invitations', 'List the other tenant’s invitations', 'invitations'),
  readProbe('read.audit', 'Read the other tenant’s audit log', 'audit_log'),
  readProbe('read.api_keys', 'List the other tenant’s API keys', 'api_keys'),
  readProbe('read.usage', 'Read the other tenant’s usage counters', 'usage_counters'),
  readProbe('read.notifications', 'Read the other tenant’s notifications', 'notifications'),
  readProbe('read.files', 'List the other tenant’s files', 'org_files'),
  readProbe('read.addons', 'Read the other tenant’s add-on settings', 'org_addons'),
  readProbe('read.request_log', 'Read the other tenant’s API request log', 'api_request_log'),
  {
    key: 'read.canary', title: 'Fetch the other tenant’s canary secret', source: 'rls', expected: 'secret never returned',
    async run(env) {
      const found = await probeTx(outsider(env), env.admin, async (tx) =>
        (await tx.rows<{ secret: string }>(`SELECT secret FROM isolation_canaries WHERE org_id = $1`, [env.orgB.id])).map((r) => r.secret))
      const leaked = env.canaryB ? found.includes(env.canaryB) : found.length > 0
      return { actual: leaked ? 'canary secret returned' : 'secret not returned', denied: !leaked }
    },
  },
  {
    key: 'write.update', title: 'Update the other tenant’s boards', source: 'rls', expected: '0 rows changed',
    async run(env) {
      const n = await probeTx(outsider(env), env.admin, async (tx) => (await tx.query(`UPDATE demo_boards SET title = 'tampered' WHERE org_id = $1`, [env.orgB.id])).rowCount ?? 0)
      return { actual: `${rows(n)} changed`, denied: n === 0, detail: 'Rolled back either way.' }
    },
  },
  {
    key: 'write.delete', title: 'Delete the other tenant’s cards', source: 'rls', expected: '0 rows deleted',
    async run(env) {
      const n = await probeTx(outsider(env), env.admin, async (tx) => (await tx.query(`DELETE FROM demo_cards WHERE org_id = $1`, [env.orgB.id])).rowCount ?? 0)
      return { actual: `${rows(n)} deleted`, denied: n === 0, detail: 'Rolled back either way.' }
    },
  },
  {
    key: 'write.insert', title: 'Insert a board into the other tenant', source: 'rls', expected: 'rejected by row-level security',
    async run(env) {
      try {
        await probeTx(outsider(env), env.admin, (tx) => tx.query(`INSERT INTO demo_boards (id, org_id, title) VALUES ('brd_probe_x', $1, 'planted')`, [env.orgB.id]))
        return { actual: 'insert accepted', denied: false, detail: 'Rolled back.' }
      } catch (e: any) {
        return { actual: e?.code === '42501' ? 'rejected (42501 row-level security)' : `rejected (${e?.code ?? 'error'})`, denied: true }
      }
    },
  },
  {
    key: 'context.none', title: 'Query with no tenant context at all', source: 'rls', expected: '0 rows from every tenant table',
    async run(env) {
      const total = await probeTx({}, env.admin, async (tx) => {
        const r = await tx.one<{ n: number }>(`SELECT ((SELECT count(*) FROM demo_boards) + (SELECT count(*) FROM memberships) + (SELECT count(*) FROM isolation_canaries) + (SELECT count(*) FROM audit_log))::int AS n`)
        return Number(r!.n)
      })
      return { actual: `${rows(total)} returned`, denied: total === 0, detail: 'Fails closed: no org set means nothing is visible.' }
    },
  },
  {
    key: 'context.forged', title: 'Claim the other tenant’s id while acting as this one', source: 'rls', expected: '0 rows returned',
    async run(env) {
      // The acting org is A; B's id appears only as a filter value. Policies compare against app.org_id, not the query.
      const n = await probeTx(outsider(env), env.admin, async (tx) =>
        Number((await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM demo_boards WHERE org_id = $1 OR id = $2`, [env.orgB.id, env.boardIdB ?? 'none']))!.n))
      return { actual: `${rows(n)} returned`, denied: n === 0 }
    },
  },
  {
    key: 'guard.service', title: 'Open the other tenant’s board through the service layer', source: 'api_guard', expected: 'not found (404)',
    async run(env) {
      if (!env.boardIdB) return { actual: 'no board to target', denied: true, detail: 'The other tenant has no boards yet.' }
      try {
        await getBoard(env.caller, env.boardIdB)
        return { actual: 'board returned', denied: false }
      } catch (e) {
        return isDomainError(e) && e.code === 'NOT_FOUND'
          ? { actual: 'not found (404), not forbidden', denied: true, detail: 'A foreign id looks the same as a missing one.' }
          : { actual: `unexpected: ${(e as Error).message}`, denied: false }
      }
    },
  },
  {
    key: 'guard.org_resolve', title: 'Resolve the other tenant’s URL as a non-member', source: 'api_guard', expected: 'not found (404)',
    async run(env) {
      const r = await resolveTenantBySlug('usr_probe_outsider', env.orgB.slug, { requestId: 'probe' })
      return { actual: r.kind === 'ok' ? 'organization resolved' : `${r.kind === 'redirect' ? 'redirect' : 'not found'} (404)`, denied: r.kind !== 'ok', detail: 'Org existence is not revealed to outsiders.' }
    },
  },
]
