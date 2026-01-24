import { handle, ok } from '@/lib/api/handler'
import { resendInvitation } from '@/modules/invitations'

/** 200 with a fresh link; 409 when not pending, 429 when resent too soon. */
export const POST = handle({ auth: 'org', permission: 'members.invite' }, async (c) => ok(await resendInvitation(c.ctx, c.params.id!)))
