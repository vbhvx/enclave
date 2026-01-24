import { handle, noContent, SESSION_COOKIE } from '@/lib/api/handler'
import { revokeSessionByToken } from '@/modules/identity'

/** 204. Cookie-authenticated, so it needs the CSRF header (a cross-site page must not be able to sign you out). */
export const POST = handle({ auth: 'pending', authFlow: true, csrf: true, allowPendingDelete: true }, async (c) => {
  await revokeSessionByToken(c.sessionToken, c.user.id)
  c.cookies.delete(SESSION_COOKIE())
  return noContent()
})
