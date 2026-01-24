import { newId } from '@/lib/ids'
import { withTx, type Tx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'

export interface AuditEvent {
  orgId?: string | null
  actorUserId?: string | null
  action: string
  targetType?: string
  targetId?: string
  before?: unknown
  after?: unknown
  ip?: string
  requestId?: string
}

// Whole-word-ish matches so ordinary fields like `passed` or `probe_key` are not masked.
const SENSITIVE = /(^|_)(password|passwd|secret|token|hash|otp|recovery|code)($|_)|api_?key|^key$|key_hash/i

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : redact(v)]),
    )
  }
  return value
}

/** Appends inside the caller's transaction so the audit row commits or rolls back with the change it describes. */
export async function append(tx: Tx, e: AuditEvent): Promise<string> {
  const id = newId('aud')
  // Account-level events (no org) are visible only to their actor; scope the transaction to that user if it has no user yet.
  if (!e.orgId && e.actorUserId) await tx.query(`SELECT set_config('app.user_id', $1, true) WHERE app_user_id() IS NULL`, [e.actorUserId])
  const diff = e.before === undefined && e.after === undefined ? null : { before: redact(e.before ?? null), after: redact(e.after ?? null) }
  await tx.query(
    `INSERT INTO audit_log (id, org_id, actor_user_id, action, target_type, target_id, diff, ip, request_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, e.orgId ?? null, e.actorUserId ?? null, e.action, e.targetType ?? null, e.targetId ?? null, diff ? JSON.stringify(diff) : null, e.ip ?? null, e.requestId ?? null],
  )
  return id
}

export const auditFor = (ctx: TenantContext, e: Omit<AuditEvent, 'orgId' | 'actorUserId' | 'ip' | 'requestId'>): AuditEvent => ({
  ...e, orgId: ctx.orgId, actorUserId: ctx.userId, ip: ctx.ip, requestId: ctx.requestId,
})

export interface AuditFilters {
  action?: string
  actorUserId?: string
  from?: Date
  to?: Date
  q?: string
  cursor?: string
  limit?: number
}

export interface AuditRow {
  seq: number
  id: string
  action: string
  targetType: string | null
  targetId: string | null
  actorUserId: string | null
  actorName: string | null
  diff: { before: unknown; after: unknown } | null
  ip: string | null
  requestId: string | null
  createdAt: Date
}

function buildWhere(f: AuditFilters, startIdx: number) {
  const where: string[] = []
  const params: unknown[] = []
  const p = (v: unknown) => { params.push(v); return `$${startIdx + params.length - 1}` }
  if (f.action) where.push(`a.action = ${p(f.action)}`)
  if (f.actorUserId) where.push(`a.actor_user_id = ${p(f.actorUserId)}`)
  if (f.from) where.push(`a.created_at >= ${p(f.from)}`)
  if (f.to) where.push(`a.created_at < ${p(f.to)}`)
  if (f.q) where.push(`(a.action ILIKE ${p(`%${f.q.replace(/[%_]/g, '\\$&')}%`)} OR a.target_id ILIKE ${p(`%${f.q.replace(/[%_]/g, '\\$&')}%`)} OR u.display_name ILIKE ${p(`%${f.q.replace(/[%_]/g, '\\$&')}%`)})`)
  if (f.cursor) where.push(`a.seq < ${p(Number(f.cursor))}`)
  return { where, params }
}

const mapRow = (r: any): AuditRow => ({
  seq: Number(r.seq), id: r.id, action: r.action, targetType: r.target_type, targetId: r.target_id,
  actorUserId: r.actor_user_id, actorName: r.actor_name, diff: r.diff, ip: r.ip, requestId: r.request_id, createdAt: r.created_at,
})

export async function listAudit(ctx: TenantContext, f: AuditFilters = {}) {
  const limit = Math.min(f.limit ?? 50, 100)
  const { where, params } = buildWhere(f, 1)
  const rows = await withTx(dbCtx(ctx), (tx) =>
    tx.rows(
      `SELECT a.*, u.display_name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.org_id = app_org_id() ${where.length ? 'AND ' + where.join(' AND ') : ''}
       ORDER BY a.seq DESC LIMIT ${limit + 1}`,
      params,
    ), { readOnly: true })
  const page = rows.slice(0, limit).map(mapRow)
  return { rows: page, nextCursor: rows.length > limit ? String(page[page.length - 1]!.seq) : null }
}

export async function distinctActions(ctx: TenantContext): Promise<string[]> {
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows<{ action: string }>('SELECT DISTINCT action FROM audit_log WHERE org_id = app_org_id() ORDER BY 1'), { readOnly: true })
  return rows.map((r) => r.action)
}

export async function exportAuditCsv(ctx: TenantContext, f: AuditFilters = {}): Promise<string> {
  const { where, params } = buildWhere({ ...f, cursor: undefined }, 1)
  const rows = await withTx(dbCtx(ctx), (tx) =>
    tx.rows(
      `SELECT a.*, u.display_name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.org_id = app_org_id() ${where.length ? 'AND ' + where.join(' AND ') : ''} ORDER BY a.seq DESC LIMIT 5000`,
      params,
    ), { readOnly: true })
  // Spreadsheet formula injection: neutralise cells that start with = + - @
  const cell = (v: unknown) => {
    let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  const head = ['time', 'actor', 'action', 'target_type', 'target_id', 'ip', 'request_id', 'diff']
  const lines = rows.map((r) => [r.created_at.toISOString(), r.actor_name, r.action, r.target_type, r.target_id, r.ip, r.request_id, r.diff].map(cell).join(','))
  return [head.join(','), ...lines].join('\n')
}

/** Walks the hash chain for the active org and reports tampering. */
export async function verifyChain(ctx: TenantContext) {
  const row = await withTx(dbCtx(ctx), (tx) => tx.one<{ ok: boolean; checked: number; first_bad: string | null }>('SELECT * FROM audit_verify($1)', [ctx.orgId]))
  return { ok: row?.ok ?? false, checked: Number(row?.checked ?? 0), firstBad: row?.first_bad ?? null }
}

/** Account-level activity (no org): sign-ins, 2FA changes, key creation. Visible only to the user themself. */
export async function listUserActivity(userId: string, limit = 30): Promise<AuditRow[]> {
  const rows = await withTx({ userId }, (tx) =>
    tx.rows(
      `SELECT a.*, u.display_name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.org_id IS NULL AND a.actor_user_id = app_user_id() ORDER BY a.seq DESC LIMIT ${Math.min(limit, 100)}`,
    ), { readOnly: true })
  return rows.map(mapRow)
}
