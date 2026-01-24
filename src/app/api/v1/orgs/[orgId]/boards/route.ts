import { z } from 'zod'
import { created, handle, page } from '@/lib/api/handler'
import { createBoard, listBoards } from '@/modules/boards'

const body = z.object({ title: z.string().max(200) }).strict()

export const GET = handle({ auth: 'org', permission: 'boards.read' }, async (c) => page(await listBoards(c.ctx)))

/** 201; 402 LIMIT_EXCEEDED at the plan's board limit. */
export const POST = handle({ auth: 'org', permission: 'boards.create', body }, async (c) => created(await createBoard(c.ctx, c.body.title)))
