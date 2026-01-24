import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { verifyEmail } from '@/modules/identity'

const body = z.object({ token: z.string().min(1).max(256) }).strict()

/** 200; TOKEN_INVALID is 400, TOKEN_EXPIRED 410, TOKEN_USED 409. */
export const POST = handle({ auth: 'none', authFlow: true, body }, async (c) => {
  await verifyEmail(c.body.token)
  return ok({ verified: true })
})
