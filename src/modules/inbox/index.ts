import { newId } from '@/lib/ids'
import { withTx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { append, auditFor } from '@/modules/audit'
import { assertOrgWritable, requirePermission } from '@/modules/rbac'

export interface ThreadRow { id: string; kind: 'team' | 'support'; subject: string; status: 'open' | 'closed'; createdByName: string | null; updatedAt: Date; messageCount: number; lastSnippet: string | null }
export interface MessageRow { id: string; authorName: string | null; isSystem: boolean; body: string; createdAt: Date; mine: boolean }

export async function listThreads(ctx: TenantContext, kind?: 'team' | 'support'): Promise<ThreadRow[]> {
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(
    `SELECT t.*, u.display_name AS creator,
            (SELECT count(*)::int FROM messages m WHERE m.thread_id = t.id) AS n,
            (SELECT left(m.body, 120) FROM messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS snippet
       FROM threads t LEFT JOIN users u ON u.id = t.created_by WHERE t.org_id = app_org_id() ${kind ? 'AND t.kind = $1' : ''}
      ORDER BY t.updated_at DESC LIMIT 100`, kind ? [kind] : []), { readOnly: true })
  return rows.map((r) => ({ id: r.id, kind: r.kind, subject: r.subject, status: r.status, createdByName: r.creator, updatedAt: r.updated_at, messageCount: r.n, lastSnippet: r.snippet }))
}

export async function getThread(ctx: TenantContext, id: string) {
  return withTx(dbCtx(ctx), async (tx) => {
    const t = await tx.one<any>(`SELECT t.*, u.display_name AS creator FROM threads t LEFT JOIN users u ON u.id = t.created_by WHERE t.id = $1`, [id])
    if (!t) throw new DomainError('NOT_FOUND', 'Thread not found')
    const msgs = await tx.rows(`SELECT m.*, u.display_name AS author FROM messages m LEFT JOIN users u ON u.id = m.author_user_id WHERE m.thread_id = $1 ORDER BY m.created_at`, [id])
    return {
      thread: { id: t.id as string, kind: t.kind as 'team' | 'support', subject: t.subject as string, status: t.status as 'open' | 'closed', createdByName: t.creator as string | null, createdBy: t.created_by as string | null },
      messages: msgs.map((m): MessageRow => ({ id: m.id, authorName: m.author, isSystem: m.is_system, body: m.body, createdAt: m.created_at, mine: m.author_user_id === ctx.userId })),
    }
  }, { readOnly: true })
}

const SUPPORT_ACK = 'Ticket recorded. This is a demo deployment with no staffed support queue, so replies here are not monitored by a person. In a hosted setup, support responses appear in this thread.'

export async function createThread(ctx: TenantContext, input: { kind: 'team' | 'support'; subject: string; body: string }) {
  requirePermission(ctx, input.kind === 'support' ? 'support.write' : 'inbox.write')
  assertOrgWritable(ctx)
  const subject = input.subject.trim(); const body = input.body.trim()
  if (!subject || subject.length > 140) throw new DomainError('VALIDATION', 'Subject must be 1 to 140 characters.', { field: 'subject' })
  if (!body || body.length > 4000) throw new DomainError('VALIDATION', 'Message must be 1 to 4000 characters.', { field: 'body' })
  const id = newId('thr')
  await withTx(dbCtx(ctx), async (tx) => {
    await tx.query(`INSERT INTO threads (id, org_id, kind, subject, created_by) VALUES ($1,$2,$3,$4,$5)`, [id, ctx.orgId, input.kind, subject, ctx.userId])
    await tx.query(`INSERT INTO messages (id, org_id, thread_id, author_user_id, body) VALUES ($1,$2,$3,$4,$5)`, [newId('msg'), ctx.orgId, id, ctx.userId, body])
    if (input.kind === 'support') await tx.query(`INSERT INTO messages (id, org_id, thread_id, is_system, body, created_at) VALUES ($1,$2,$3,true,$4, now() + interval '1 millisecond')`, [newId('msg'), ctx.orgId, id, SUPPORT_ACK])
    await append(tx, auditFor(ctx, { action: input.kind === 'support' ? 'support.ticket_opened' : 'thread.created', targetType: 'thread', targetId: id, after: { subject } }))
  })
  return { id }
}

export async function postMessage(ctx: TenantContext, threadId: string, body: string) {
  assertOrgWritable(ctx)
  const text = body.trim()
  if (!text || text.length > 4000) throw new DomainError('VALIDATION', 'Message must be 1 to 4000 characters.', { field: 'body' })
  await withTx(dbCtx(ctx), async (tx) => {
    const t = await tx.one<any>(`SELECT kind, status FROM threads WHERE id = $1 FOR UPDATE`, [threadId])
    if (!t) throw new DomainError('NOT_FOUND', 'Thread not found')
    requirePermission(ctx, t.kind === 'support' ? 'support.write' : 'inbox.write')
    if (t.status === 'closed') throw new DomainError('INVALID_TRANSITION', 'This thread is closed.')
    await tx.query(`INSERT INTO messages (id, org_id, thread_id, author_user_id, body) VALUES ($1,$2,$3,$4,$5)`, [newId('msg'), ctx.orgId, threadId, ctx.userId, text])
    await tx.query(`UPDATE threads SET updated_at = now() WHERE id = $1`, [threadId])
  })
}

export async function setThreadStatus(ctx: TenantContext, threadId: string, status: 'open' | 'closed') {
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const t = await tx.one<any>(`SELECT kind, created_by FROM threads WHERE id = $1 FOR UPDATE`, [threadId])
    if (!t) throw new DomainError('NOT_FOUND', 'Thread not found')
    if (t.created_by !== ctx.userId) requirePermission(ctx, 'members.remove')
    await tx.query(`UPDATE threads SET status = $2, updated_at = now() WHERE id = $1`, [threadId, status])
  })
}
