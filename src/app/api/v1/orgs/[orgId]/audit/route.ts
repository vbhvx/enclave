import { z } from 'zod'
import { handle, isoDate, limitParam, page } from '@/lib/api/handler'
import { listAudit } from '@/modules/audit'

const query = z.object({
  action: z.string().max(100).optional(),
  actor: z.string().max(80).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  q: z.string().max(100).optional(),
  cursor: z.string().regex(/^\d{1,18}$/, 'Invalid cursor.').optional(),
  limit: limitParam,
}).strict()

export const GET = handle({ auth: 'org', permission: 'audit.read', query }, async (c) => {
  const { actor, ...rest } = c.query
  const r = await listAudit(c.ctx, { ...rest, actorUserId: actor })
  return page(r.rows, r.nextCursor)
})
