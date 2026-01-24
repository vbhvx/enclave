import { z } from 'zod'
import { created, handle, sessionCookieOptions, SESSION_COOKIE } from '@/lib/api/handler'
import { signup } from '@/modules/identity'

const body = z.object({
  email: z.string().max(254),
  password: z.string().max(256),
  displayName: z.string().max(200).optional(),
}).strict()

/** 201; sets the session cookie. 409 when the email exists, 422 for invalid input. */
export const POST = handle({ auth: 'none', authFlow: true, body }, async (c) => {
  const { userId, sessionToken } = await signup({ ...c.body, displayName: c.body.displayName ?? '' }, { ip: c.ip, userAgent: c.userAgent, requestId: c.requestId })
  c.cookies.set(SESSION_COOKIE(), sessionToken, sessionCookieOptions())
  return created({ userId, emailVerified: false })
})
