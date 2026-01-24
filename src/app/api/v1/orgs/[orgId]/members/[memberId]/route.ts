import { z } from 'zod'
import { handle, noContent, ok } from '@/lib/api/handler'
import { changeRole, getMember, leaveOrg, removeMember } from '@/modules/memberships'
import { requirePermission } from '@/modules/rbac'

const body = z.object({ roleId: z.string().min(1).max(80), expectedVersion: z.number().int().min(0).optional() }).strict()

/** 403 (permission or role ceiling), 409 LAST_OWNER or VERSION_CONFLICT. */
export const PATCH = handle({ auth: 'org', permission: 'members.role_change', body }, async (c) => {
  await changeRole(c.ctx, c.params.memberId!, c.body.roleId, c.body.expectedVersion)
  return ok(await getMember(c.ctx, c.params.memberId!))
})

/** 204. Removing your own membership is "leave"; the last owner can do neither (409). */
export const DELETE = handle({ auth: 'org' }, async (c) => {
  const id = c.params.memberId!
  if (id === c.ctx.membershipId) await leaveOrg(c.ctx)
  else {
    requirePermission(c.ctx, 'members.remove')
    await removeMember(c.ctx, id)
  }
  return noContent()
})
