import 'server-only'
import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { randomUUID } from 'node:crypto'
import { isProd } from '@/lib/env'
import { resolveTenantBySlug } from '@/lib/tenant'
import type { TenantContext } from '@/lib/context'
import { getSessionUser, revokeSessionByToken, type SessionInfo, type User } from '@/modules/identity'
import { listOrgsForUser } from '@/modules/orgs'
import type { Permission } from '@/modules/rbac/rules'

export const SESSION_COOKIE = () => (isProd() ? '__Host-enclave_session' : 'enclave_session')
export const CSRF_COOKIE = 'enclave_csrf'
export const THEME_COOKIE = 'enclave_theme'
export const INVITE_COOKIE = 'enclave_invite'

export async function setSessionCookie(token: string) {
  const jar = await cookies()
  jar.set(SESSION_COOKIE(), token, { httpOnly: true, secure: isProd(), sameSite: 'lax', path: '/', maxAge: 30 * 86_400 })
}
export async function clearSessionCookie() {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE())?.value
  if (token) await revokeSessionByToken(token).catch(() => {})
  jar.delete(SESSION_COOKIE())
}

/** The saved theme follows the person to a new browser: copy it into the cookie the root layout reads. */
export async function applyThemePreference(user: Pick<User, 'preferences'>) {
  const jar = await cookies()
  const t = user.preferences.theme
  if (t === 'light' || t === 'dark') jar.set(THEME_COOKIE, t, { path: '/', maxAge: 365 * 86_400, sameSite: 'lax' })
  else jar.delete(THEME_COOKIE)
}

export const getRequestMeta = cache(async () => {
  const h = await headers()
  const fwd = h.get('x-forwarded-for')?.split(',')[0]?.trim()
  return { ip: fwd || h.get('x-real-ip') || undefined, userAgent: h.get('user-agent') ?? undefined, requestId: h.get('x-request-id') ?? randomUUID() }
})

export const getAuth = cache(async (): Promise<{ user: User; session: SessionInfo } | null> => {
  const jar = await cookies()
  return getSessionUser(jar.get(SESSION_COOKIE())?.value)
})

/** Safe same-origin path for `?next=`: blocks protocol-relative and absolute URLs. */
export function safeNext(next: string | null | undefined, fallback = '/app'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || /[\r\n]/.test(next)) return fallback
  return next
}

/** Onboarding steps in order. Older accounts may carry the retired step name `tutorial`. */
export const ONBOARDING_STEPS = ['profile', 'preferences', 'workspace', 'checklist'] as const
export const normalizeStep = (step: string | null | undefined) => (step === 'tutorial' ? 'checklist' : ONBOARDING_STEPS.includes(step as never) ? (step as string) : 'profile')

export async function homeFor(user: User): Promise<string> {
  if (user.status === 'pending_delete') return '/account/delete'
  if (!user.onboardingDone) return `/onboarding/${normalizeStep(user.onboardingStep)}`
  const orgs = (await listOrgsForUser(user.id)).filter((o) => !o.isSandbox)
  const last = orgs.find((o) => o.id === user.lastOrgId && o.status !== 'pending_delete') ?? orgs[0]
  return last ? `/app/${last.slug}/dashboard` : '/app/new'
}

/**
 * Gate for signed-in pages. Anonymous visitors go to /login (with a validated next), half-logged-in visitors to the code
 * prompt, people with unfinished onboarding to their onboarding step, and people scheduled for deletion to the page that lets them cancel.
 * An unverified email does NOT block: the shell shows a banner, and only the actions that need a verified address refuse.
 */
export async function requireAuth(opts: { next?: string; allowUnverified?: boolean; allowPendingDelete?: boolean; allowUnfinishedOnboarding?: boolean } = {}) {
  const auth = await getAuth()
  const next = opts.next ?? '/app'
  if (!auth) redirect(`/login?next=${encodeURIComponent(safeNext(next))}`)
  if (auth.session.mfaPending) redirect(`/verify-otp?next=${encodeURIComponent(safeNext(next))}`)
  if (auth.user.status === 'pending_delete' && !opts.allowPendingDelete) redirect('/account/delete')
  if (!auth.user.onboardingDone && !opts.allowUnfinishedOnboarding && auth.user.status !== 'pending_delete') redirect(`/onboarding/${normalizeStep(auth.user.onboardingStep)}`)
  return auth
}

export async function optionalAuth() {
  const auth = await getAuth()
  return auth && !auth.session.mfaPending ? auth : null
}

/**
 * Gate for /app/[orgSlug]/** pages. A non-member and a missing org are the same 404.
 * An old slug redirects (308-equivalent) to the current one. `permission` redirects to a forbidden page.
 */
const resolveOnce = cache(async (userId: string, slug: string) => resolveTenantBySlug(userId, slug, await getRequestMeta()))

export async function requireTenant(orgSlug: string, permission?: Permission, path = 'dashboard') {
  const { user, session } = await requireAuth({ next: `/app/${orgSlug}/${path}` })
  const r = await resolveOnce(user.id, orgSlug)
  if (r.kind === 'redirect') redirect(`/app/${r.slug}/${path}`)
  if (r.kind === 'not_found') notFound()
  if (permission && !r.ctx.permissions.has(permission)) redirect(`/app/${r.ctx.orgSlug}/forbidden?need=${encodeURIComponent(permission)}`)
  return { user, session, ctx: r.ctx as TenantContext }
}

/** Same as requireTenant, for server actions: throws instead of redirecting on a missing org. */
export async function tenantForAction(orgSlug: string) {
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) redirect('/login')
  const r = await resolveTenantBySlug(auth.user.id, orgSlug, await getRequestMeta())
  if (r.kind !== 'ok') notFound()
  return { user: auth.user, session: auth.session, ctx: r.ctx }
}
