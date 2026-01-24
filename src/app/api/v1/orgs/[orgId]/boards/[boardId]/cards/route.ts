import { z } from 'zod'
import { created, handle } from '@/lib/api/handler'
import { createCard } from '@/modules/boards'

const body = z.object({ title: z.string().max(300) }).strict()

export const POST = handle({ auth: 'org', permission: 'cards.create', body }, async (c) => created(await createCard(c.ctx, c.params.boardId!, c.body.title)))
