import { z } from 'zod'
import { DomainError } from '@/lib/errors'
import { handle, ok } from '@/lib/api/handler'
import { permissionsForRole } from '@/modules/rbac'
import { listRoles, setRolePermissions } from '@/modules/rbac/roles'

const body = z.object({ permissions: z.array(z.string().max(60)).max(60) }).strict()

export const GET = handle({ auth: 'org', permission: 'members.read' }, async (c) => {
  const role = (await listRoles(c.ctx)).find((r) => r.id === c.params.roleId)
  if (!role) throw new DomainError('NOT_FOUND', 'Role not found')
  return ok({ roleId: role.id, permissions: role.permissions })
})

/** 200; 403, 409 SYSTEM_ROLE for built-in roles. */
export const PUT = handle({ auth: 'org', permission: 'roles.manage', body }, async (c) => {
  await setRolePermissions(c.ctx, c.params.roleId!, c.body.permissions)
  return ok({ roleId: c.params.roleId, permissions: await permissionsForRole(c.ctx, c.params.roleId!) })
})
