import { z } from 'zod'
import { handle, noContent, ok } from '@/lib/api/handler'
import { assertCardOnBoard, deleteCard, moveCard } from '@/modules/boards'

const body = z.object({ column: z.enum(['todo', 'doing', 'done']) }).strict()

/** Moves a card to another column. Editing needs cards.edit_any, or cards.edit_own on your own card. */
export const PATCH = handle({ auth: 'org', body }, async (c) => {
  await assertCardOnBoard(c.ctx, c.params.boardId!, c.params.cardId!)
  await moveCard(c.ctx, c.params.cardId!, c.body.column)
  return ok({ id: c.params.cardId, column: c.body.column })
})

export const DELETE = handle({ auth: 'org', permission: 'cards.delete' }, async (c) => {
  await assertCardOnBoard(c.ctx, c.params.boardId!, c.params.cardId!)
  await deleteCard(c.ctx, c.params.cardId!)
  return noContent()
})
