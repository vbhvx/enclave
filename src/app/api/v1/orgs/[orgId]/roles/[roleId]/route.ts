import { handle, noContent } from '@/lib/api/handler'
import { deleteRole } from '@/modules/rbac/roles'

/** 204; 409 for a built-in role or one that is still assigned. */
export const DELETE = handle({ auth: 'org', permission: 'roles.manage' }, async (c) => {
  await deleteRole(c.ctx, c.params.roleId!)
  return noContent()
})
