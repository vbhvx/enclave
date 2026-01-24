import { z } from 'zod'
import { created, handle, page } from '@/lib/api/handler'
import { createRole, listRoles } from '@/modules/rbac/roles'

const body = z.object({
  name: z.string().max(200),
  description: z.string().max(300).optional(),
  permissions: z.array(z.string().max(60)).max(60),
}).strict()

export const GET = handle({ auth: 'org', permission: 'members.read' }, async (c) => page(await listRoles(c.ctx)))

export const POST = handle({ auth: 'org', permission: 'roles.manage', body }, async (c) => created(await createRole(c.ctx, c.body)))
