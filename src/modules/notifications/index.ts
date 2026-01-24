import { withTx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'

export interface NotificationRow {
  id: string; kind: string; title: string; body: string | null; payload: Record<string, unknown>; readAt: Date | null; createdAt: Date
}
const map = (r: any): NotificationRow => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, payload: r.payload, readAt: r.read_at, createdAt: r.created_at })

export async function listNotifications(ctx: TenantContext, opts: { unreadOnly?: boolean; limit?: number } = {}) {
  const rows = await withTx(dbCtx(ctx), (tx) =>
    tx.rows(`SELECT * FROM notifications WHERE org_id = app_org_id() AND user_id = app_user_id() ${opts.unreadOnly ? 'AND read_at IS NULL' : ''}
             ORDER BY created_at DESC, id DESC LIMIT ${Math.min(opts.limit ?? 50, 100)}`), { readOnly: true })
  return rows.map(map)
}

export async function unreadCount(ctx: TenantContext): Promise<number> {
  const r = await withTx(dbCtx(ctx), (tx) => tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM notifications WHERE org_id = app_org_id() AND user_id = app_user_id() AND read_at IS NULL`), { readOnly: true })
  return r?.n ?? 0
}

export async function markRead(ctx: TenantContext, id?: string) {
  await withTx(dbCtx(ctx), (tx) =>
    id
      ? tx.query(`UPDATE notifications SET read_at = now() WHERE id = $1 AND read_at IS NULL`, [id])
      : tx.query(`UPDATE notifications SET read_at = now() WHERE read_at IS NULL`))
}

/** Used by the SSE stream: everything newer than the last id the client saw. */
export async function listSince(ctx: TenantContext, lastId: string | null) {
  const rows = await withTx(dbCtx(ctx), (tx) =>
    tx.rows(`SELECT * FROM notifications WHERE org_id = app_org_id() AND user_id = app_user_id() ${lastId ? 'AND id > $1' : ''}
             ORDER BY id ASC LIMIT 100`, lastId ? [lastId] : []), { readOnly: true })
  return rows.map(map)
}
