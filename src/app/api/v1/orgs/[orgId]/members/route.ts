import { z } from 'zod'
import { handle, limitParam, page } from '@/lib/api/handler'
import { listMembers } from '@/modules/memberships'

const query = z.object({
  role: z.string().max(60).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  q: z.string().max(100).optional(),
  cursor: z.string().regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|[A-Za-z0-9_]+$/, 'Invalid cursor.').optional(),
  limit: limitParam,
}).strict()

export const GET = handle({ auth: 'org', permission: 'members.read', query }, async (c) => {
  const r = await listMembers(c.ctx, c.query)
  return page(r.rows, r.nextCursor)
})
