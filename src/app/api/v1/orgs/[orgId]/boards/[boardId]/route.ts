import { handle, noContent, ok } from '@/lib/api/handler'
import { deleteBoard, getBoard } from '@/modules/boards'

export const GET = handle({ auth: 'org', permission: 'boards.read' }, async (c) => ok(await getBoard(c.ctx, c.params.boardId!)))

export const DELETE = handle({ auth: 'org', permission: 'boards.delete' }, async (c) => {
  await deleteBoard(c.ctx, c.params.boardId!)
  return noContent()
})
