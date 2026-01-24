export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

export const RESERVED_SLUGS = new Set([
  'admin', 'api', 'app', 'auth', 'login', 'logout', 'signup', 'sign-up', 'settings', 'support', 'help', 'docs', 'about',
  'contact', 'pricing', 'explore', 'account', 'onboarding', 'invite', 'dev', 'static', 'assets', 'www', 'mail', 'status',
  'billing', 'enclave', 'root', 'system', 'null', 'undefined', 'new', 'verify-email', 'verify-otp', 'forgot-password', 'reset-password',
])

export function slugify(name: string): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '')
  return base
}

export type SlugProblem = 'length' | 'format' | 'reserved' | null

export function slugProblem(slug: string): SlugProblem {
  if (slug.length < 3 || slug.length > 40) return 'length'
  if (!SLUG_RE.test(slug) || slug.includes('--')) return 'format'
  if (RESERVED_SLUGS.has(slug)) return 'reserved'
  return null
}

export const SLUG_CHANGE_COOLDOWN_DAYS = 7
export const MAX_ORGS_PER_USER = 5
export const DELETE_GRACE_DAYS = 30

export function slugCooldownRemainingMs(changedAt: Date | null, now = new Date()): number {
  if (!changedAt) return 0
  return Math.max(0, changedAt.getTime() + SLUG_CHANGE_COOLDOWN_DAYS * 86_400_000 - now.getTime())
}

export const ENVIRONMENTS = [
  { key: 'development', label: 'Development' },
  { key: 'staging', label: 'Staging' },
  { key: 'production', label: 'Production' },
] as const
/** Enclave runs one region today; the list exists so the choice is explicit and extendable. */
export const REGIONS = [{ key: 'primary', label: 'Primary region (the only one in this build)' }] as const
