import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { resetPassword } from '@/modules/identity'

const body = z.object({ token: z.string().min(1).max(256), password: z.string().max(256) }).strict()

/** 200; every session of the user is revoked. TOKEN_INVALID 400, TOKEN_EXPIRED 410. */
export const POST = handle({ auth: 'none', authFlow: true, body }, async (c) => {
  await resetPassword(c.body.token, c.body.password, { ip: c.ip, userAgent: c.userAgent, requestId: c.requestId })
  return ok({ reset: true })
})
