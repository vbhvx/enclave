import { handle, ok } from '@/lib/api/handler'
import { listOrgsForUser } from '@/modules/orgs'

/** The signed-in user and the organizations they belong to. */
export const GET = handle({ auth: 'session', allowPendingDelete: true }, async (c) => {
  const u = c.user
  const orgs = (await listOrgsForUser(u.id)).filter((o) => !o.isSandbox)
  return ok({
    user: {
      id: u.id, email: u.email, displayName: u.displayName, emailVerified: u.emailVerified, status: u.status,
      hasPassword: u.hasPassword, totpEnabled: u.totpEnabled, emailOtpEnabled: u.emailOtpEnabled, preferences: u.preferences,
      onboardingStep: u.onboardingStep, onboardingDone: u.onboardingDone, lastOrgId: u.lastOrgId, locale: u.locale, timezone: u.timezone,
      createdAt: u.createdAt, deleteAfter: u.deleteAfter,
    },
    session: { id: c.session.id },
    orgs,
  })
})
