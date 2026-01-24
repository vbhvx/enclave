import { handle, noContent } from '@/lib/api/handler'
import { revokeInvitation } from '@/modules/invitations'

/** 204; 404 when there is no pending invitation with that id. */
export const DELETE = handle({ auth: 'org', permission: 'members.invite' }, async (c) => {
  await revokeInvitation(c.ctx, c.params.id!)
  return noContent()
})
