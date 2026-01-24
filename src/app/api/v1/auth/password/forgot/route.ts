import { z } from 'zod'
import { accepted, handle } from '@/lib/api/handler'
import { requestPasswordReset } from '@/modules/identity'

const body = z.object({ email: z.string().max(254) }).strict()

/** Always 202, whether or not the address has an account. */
export const POST = handle({ auth: 'none', authFlow: true, body }, async (c) => {
  await requestPasswordReset(c.body.email, { ip: c.ip, userAgent: c.userAgent, requestId: c.requestId })
  return accepted({ accepted: true })
})
