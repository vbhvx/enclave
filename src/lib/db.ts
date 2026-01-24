import pg from 'pg'
import { env } from './env'

// bigint -> number (usage totals stay far below 2^53).
pg.types.setTypeParser(20, (v) => Number(v))

type G = typeof globalThis & { __enclavePool?: pg.Pool; __enclaveAdmin?: pg.Pool }
const g = globalThis as G

function appPool(): pg.Pool {
  g.__enclavePool ??= new pg.Pool({ connectionString: env().DATABASE_URL, max: 10, idleTimeoutMillis: 20_000 })
  return g.__enclavePool
}

/** Owner role with BYPASSRLS. Used ONLY by the isolation console's control run and by tests; never for requests. */
function adminPool(): pg.Pool {
  const url = env().MIGRATOR_DATABASE_URL
  if (!url) throw new Error('MIGRATOR_DATABASE_URL is not configured')
  g.__enclaveAdmin ??= new pg.Pool({ connectionString: url, max: 2, idleTimeoutMillis: 10_000 })
  return g.__enclaveAdmin
}

export interface DbContext {
  userId?: string | null
  orgId?: string | null
  inviteHash?: string | null
}

export interface Tx {
  query<R extends pg.QueryResultRow = any>(text: string, params?: unknown[]): Promise<pg.QueryResult<R>>
  rows<R extends pg.QueryResultRow = any>(text: string, params?: unknown[]): Promise<R[]>
  one<R extends pg.QueryResultRow = any>(text: string, params?: unknown[]): Promise<R | undefined>
  /** Re-point the RLS context inside the same transaction (e.g. after resolving an invitation's org). */
  setContext(c: DbContext): Promise<void>
}

export interface TxOptions {
  serializable?: boolean
  readOnly?: boolean
  statementTimeoutMs?: number
  admin?: boolean
}

async function applyContext(client: pg.PoolClient, c: DbContext) {
  await client.query(
    `SELECT set_config('app.user_id', $1, true), set_config('app.org_id', $2, true), set_config('app.invite_hash', $3, true)`,
    [c.userId ?? '', c.orgId ?? '', c.inviteHash ?? ''],
  )
}

/**
 * The only way to touch tenant data. Opens a transaction, applies the tenant context with SET LOCAL
 * semantics (compatible with transaction pooling), runs fn, and commits or rolls back.
 */
export async function withTx<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>, opts: TxOptions = {}): Promise<T> {
  const attempts = opts.serializable ? 4 : 1
  for (let attempt = 1; ; attempt++) {
    const client = await (opts.admin ? adminPool() : appPool()).connect()
    try {
      await client.query(
        `BEGIN ISOLATION LEVEL ${opts.serializable ? 'SERIALIZABLE' : 'READ COMMITTED'}${opts.readOnly ? ' READ ONLY' : ''}`,
      )
      await client.query(`SET LOCAL statement_timeout = ${Math.floor(opts.statementTimeoutMs ?? 5000)}`)
      await applyContext(client, ctx)
      const tx: Tx = {
        query: (text, params) => client.query(text, params as any[]),
        rows: async (text, params) => (await client.query(text, params as any[])).rows,
        one: async (text, params) => (await client.query(text, params as any[])).rows[0],
        setContext: (c) => applyContext(client, c),
      }
      const out = await fn(tx)
      await client.query('COMMIT')
      return out
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => {})
      if (opts.serializable && e?.code === '40001' && attempt < attempts) continue
      throw e
    } finally {
      client.release()
    }
  }
}

/** Run with no tenant context at all (global tables such as users and sessions). */
export const withGlobalTx = <T>(fn: (tx: Tx) => Promise<T>, opts?: TxOptions) => withTx({}, fn, opts)

export async function closePools() {
  await Promise.all([g.__enclavePool?.end(), g.__enclaveAdmin?.end()])
  g.__enclavePool = undefined
  g.__enclaveAdmin = undefined
}

export const isUniqueViolation = (e: any, constraint?: string) =>
  e?.code === '23505' && (!constraint || e?.constraint === constraint)
export const isCheckViolation = (e: any, constraint?: string) =>
  e?.code === '23514' && (!constraint || e?.constraint === constraint)
