import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { markRead } from '@/modules/notifications'

const body = z.object({ id: z.string().max(64).optional() }).strict()

/** Marks one notification (`{ id }`) or all of the caller's notifications as read. */
export const POST = handle({ auth: 'org-session', permission: 'notifications.read', body }, async (c) => {
  await markRead(c.ctx, c.body.id)
  return ok({ read: true })
})
