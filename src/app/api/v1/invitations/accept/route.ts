import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { acceptInvitation } from '@/modules/invitations'

const body = z.object({ token: z.string().min(20).max(128) }).strict()

/** Session auth; the token is the proof. 410 expired, 409 used, 403 email mismatch. */
export const POST = handle({ auth: 'session', body }, async (c) => {
  const r = await acceptInvitation(c.user, c.body.token, { ip: c.ip, requestId: c.requestId })
  return ok(r)
})
