import { z } from 'zod'
import { handle, limitParam, page } from '@/lib/api/handler'
import { listNotifications } from '@/modules/notifications'

const query = z.object({ unread: z.enum(['true', 'false']).optional(), limit: limitParam }).strict()

/** The caller's own notifications (newest first). */
export const GET = handle({ auth: 'org-session', permission: 'notifications.read', query }, async (c) =>
  page(await listNotifications(c.ctx, { unreadOnly: c.query.unread === 'true', limit: c.query.limit })))
