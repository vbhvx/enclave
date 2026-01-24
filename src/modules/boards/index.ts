import { newId } from '@/lib/ids'
import { withTx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { append, auditFor } from '@/modules/audit'
import { assertOrgWritable, requirePermission, can } from '@/modules/rbac'
import { assertWithinLimit, decrement, increment } from '@/modules/limits'

// "Boards" is the thin demo host product whose resources Enclave meters and isolates.

export interface BoardRow { id: string; title: string; cardCount: number; createdAt: Date; createdByName: string | null }
export interface CardRow { id: string; boardId: string; title: string; column: 'todo' | 'doing' | 'done'; createdBy: string | null; createdByName: string | null; createdAt: Date }

export async function listBoards(ctx: TenantContext): Promise<BoardRow[]> {
  requirePermission(ctx, 'boards.read')
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(
    `SELECT b.*, u.display_name AS creator, (SELECT count(*)::int FROM demo_cards c WHERE c.board_id = b.id) AS card_count
       FROM demo_boards b LEFT JOIN users u ON u.id = b.created_by WHERE b.org_id = app_org_id() ORDER BY b.created_at DESC`), { readOnly: true })
  return rows.map((r) => ({ id: r.id, title: r.title, cardCount: r.card_count, createdAt: r.created_at, createdByName: r.creator }))
}

export async function getBoard(ctx: TenantContext, boardId: string): Promise<{ board: BoardRow; cards: CardRow[] }> {
  requirePermission(ctx, 'boards.read')
  return withTx(dbCtx(ctx), async (tx) => {
    const b = await tx.one<any>(`SELECT b.*, u.display_name AS creator FROM demo_boards b LEFT JOIN users u ON u.id = b.created_by WHERE b.id = $1`, [boardId])
    // A board in another tenant is simply not visible: the answer is "not found", never "forbidden".
    if (!b) throw new DomainError('NOT_FOUND', 'Board not found')
    const cards = await tx.rows(`SELECT c.*, u.display_name AS creator FROM demo_cards c LEFT JOIN users u ON u.id = c.created_by WHERE c.board_id = $1 ORDER BY c.created_at`, [boardId])
    return {
      board: { id: b.id, title: b.title, cardCount: cards.length, createdAt: b.created_at, createdByName: b.creator },
      cards: cards.map((c) => ({ id: c.id, boardId: c.board_id, title: c.title, column: c.column_key, createdBy: c.created_by, createdByName: c.creator, createdAt: c.created_at })),
    }
  }, { readOnly: true })
}

export interface BoardExport {
  exportedAt: string
  organization: { name: string; slug: string }
  board: { id: string; title: string; createdAt: string; createdBy: string | null }
  cards: { id: string; title: string; column: string; createdAt: string; createdBy: string | null }[]
}

/** A JSON snapshot of one board and its cards ("the kit"). A board in another organization is a plain NOT_FOUND. */
export async function exportBoard(ctx: TenantContext, boardId: string): Promise<BoardExport> {
  const { board, cards } = await getBoard(ctx, boardId)
  await withTx(dbCtx(ctx), (tx) => append(tx, auditFor(ctx, { action: 'board.exported', targetType: 'board', targetId: boardId, after: { cards: cards.length } })))
  return {
    exportedAt: new Date().toISOString(),
    organization: { name: ctx.orgName, slug: ctx.orgSlug },
    board: { id: board.id, title: board.title, createdAt: board.createdAt.toISOString(), createdBy: board.createdByName },
    cards: can(ctx, 'cards.read') ? cards.map((c) => ({ id: c.id, title: c.title, column: c.column, createdAt: c.createdAt.toISOString(), createdBy: c.createdByName })) : [],
  }
}

export async function createBoard(ctx: TenantContext, title: string) {
  requirePermission(ctx, 'boards.create')
  assertOrgWritable(ctx)
  const t = title.trim()
  if (!t || t.length > 80) throw new DomainError('VALIDATION', 'Title must be 1 to 80 characters.', { field: 'title' })
  const id = newId('brd')
  await withTx(dbCtx(ctx), async (tx) => {
    // Lock, check, insert, increment: one transaction, so the 51st board of a 50-board plan cannot slip through.
    await assertWithinLimit(tx, ctx, 'boards', 1)
    await tx.query(`INSERT INTO demo_boards (id, org_id, title, created_by) VALUES ($1,$2,$3,$4)`, [id, ctx.orgId, t, ctx.userId])
    await increment(tx, ctx, 'boards', 1)
    await append(tx, auditFor(ctx, { action: 'board.created', targetType: 'board', targetId: id, after: { title: t } }))
  })
  return { id }
}

export async function deleteBoard(ctx: TenantContext, boardId: string) {
  requirePermission(ctx, 'boards.delete')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const b = await tx.one<any>(`SELECT id, title FROM demo_boards WHERE id = $1 FOR UPDATE`, [boardId])
    if (!b) throw new DomainError('NOT_FOUND', 'Board not found')
    const cards = await tx.query(`DELETE FROM demo_cards WHERE board_id = $1`, [boardId])
    await tx.query(`DELETE FROM demo_boards WHERE id = $1`, [boardId])
    await decrement(tx, ctx, 'boards', 1)
    if (cards.rowCount) await decrement(tx, ctx, 'cards', cards.rowCount)
    await append(tx, auditFor(ctx, { action: 'board.deleted', targetType: 'board', targetId: boardId, before: { title: b.title, cards: cards.rowCount } }))
  })
}

export async function createCard(ctx: TenantContext, boardId: string, title: string) {
  requirePermission(ctx, 'cards.create')
  assertOrgWritable(ctx)
  const t = title.trim()
  if (!t || t.length > 140) throw new DomainError('VALIDATION', 'Title must be 1 to 140 characters.', { field: 'title' })
  const id = newId('crd')
  await withTx(dbCtx(ctx), async (tx) => {
    const b = await tx.one(`SELECT 1 FROM demo_boards WHERE id = $1`, [boardId])
    if (!b) throw new DomainError('NOT_FOUND', 'Board not found')
    await assertWithinLimit(tx, ctx, 'cards', 1)
    await tx.query(`INSERT INTO demo_cards (id, org_id, board_id, title, created_by) VALUES ($1,$2,$3,$4,$5)`, [id, ctx.orgId, boardId, t, ctx.userId])
    await increment(tx, ctx, 'cards', 1)
    await append(tx, auditFor(ctx, { action: 'card.created', targetType: 'card', targetId: id, after: { title: t } }))
  })
  return { id }
}

/** ABAC: editing needs cards.edit_any, or cards.edit_own on a card you created. */
function assertCanEdit(ctx: TenantContext, createdBy: string | null) {
  if (can(ctx, 'cards.edit_any')) return
  if (can(ctx, 'cards.edit_own') && createdBy === ctx.userId) return
  throw new DomainError('FORBIDDEN', 'You can only edit cards you created.', { permission: 'cards.edit_any' })
}

export async function moveCard(ctx: TenantContext, cardId: string, column: 'todo' | 'doing' | 'done') {
  assertOrgWritable(ctx)
  if (!['todo', 'doing', 'done'].includes(column)) throw new DomainError('VALIDATION', 'Unknown column')
  await withTx(dbCtx(ctx), async (tx) => {
    const c = await tx.one<any>(`SELECT id, created_by, column_key FROM demo_cards WHERE id = $1 FOR UPDATE`, [cardId])
    if (!c) throw new DomainError('NOT_FOUND', 'Card not found')
    assertCanEdit(ctx, c.created_by)
    await tx.query(`UPDATE demo_cards SET column_key = $2 WHERE id = $1`, [cardId, column])
    await append(tx, auditFor(ctx, { action: 'card.moved', targetType: 'card', targetId: cardId, before: { column: c.column_key }, after: { column } }))
  })
}

export async function deleteCard(ctx: TenantContext, cardId: string) {
  requirePermission(ctx, 'cards.delete')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const c = await tx.one<any>(`SELECT id, created_by, title FROM demo_cards WHERE id = $1 FOR UPDATE`, [cardId])
    if (!c) throw new DomainError('NOT_FOUND', 'Card not found')
    assertCanEdit(ctx, c.created_by)
    await tx.query(`DELETE FROM demo_cards WHERE id = $1`, [cardId])
    await decrement(tx, ctx, 'cards', 1)
    await append(tx, auditFor(ctx, { action: 'card.deleted', targetType: 'card', targetId: cardId, before: { title: c.title } }))
  })
}

/** 404 unless the card lives on that board (routes address cards through their board). */
export async function assertCardOnBoard(ctx: TenantContext, boardId: string, cardId: string) {
  const r = await withTx(dbCtx(ctx), (tx) => tx.one(`SELECT 1 FROM demo_cards WHERE id = $1 AND board_id = $2`, [cardId, boardId]), { readOnly: true })
  if (!r) throw new DomainError('NOT_FOUND', 'Card not found')
}
