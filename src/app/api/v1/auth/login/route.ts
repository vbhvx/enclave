import { z } from 'zod'
import { handle, ok, sessionCookieOptions, SESSION_COOKIE } from '@/lib/api/handler'
import { login } from '@/modules/identity'

const body = z.object({ email: z.string().max(254), password: z.string().max(256), reactivate: z.boolean().optional() }).strict()

/** 200 with `outcome: 'ok' | 'mfa_required'`; 403 ACCOUNT_DEACTIVATED unless `reactivate: true` is sent; the cookie is set either way (a pending session only unlocks /auth/otp/*). */
export const POST = handle({ auth: 'none', authFlow: true, body }, async (c) => {
  const r = await login(c.body, { ip: c.ip, userAgent: c.userAgent, requestId: c.requestId })
  c.cookies.set(SESSION_COOKIE(), r.sessionToken, sessionCookieOptions())
  return ok({ outcome: r.outcome, userId: r.userId })
})
