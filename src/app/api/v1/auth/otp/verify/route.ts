import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { completeMfa } from '@/modules/identity/mfa'

const body = z.object({ method: z.enum(['totp', 'email', 'recovery']), code: z.string().min(1).max(64) }).strict()

/** Completes a login that is waiting for its second factor. 401 for a wrong code, 429 after too many tries. */
export const POST = handle({ auth: 'pending', authFlow: true, body }, async (c) => {
  if (c.session.mfaPending) await completeMfa(c.user.id, c.session.id, c.body.method, c.body.code)
  return ok({ verified: true })
})
