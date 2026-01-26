import type { Permission } from '@/modules/rbac/rules'
import { BOARD_TEMPLATES, ROLE_TEMPLATES } from './templates'

export interface ModuleEntry { key: string; name: string; description: string; docs: string; page: string | null; permission?: Permission }

/** The parts of Enclave an organization works with, with where each one is documented and where it lives in the console. */
export const MODULES: ModuleEntry[] = [
  { key: 'organizations', name: 'Organizations', description: 'The tenant boundary: every board, file and key belongs to exactly one organization.', docs: '/docs/concepts/tenancy', page: 'workspaces' },
  { key: 'memberships', name: 'Memberships and roles', description: 'Who belongs to an organization, and what each role is allowed to do.', docs: '/docs/concepts/roles-and-permissions', page: 'roles', permission: 'members.read' },
  { key: 'invitations', name: 'Invitations', description: 'Invite people by email, with expiry, resend and revoke.', docs: '/docs/concepts/invitations', page: 'invitations', permission: 'members.invite' },
  { key: 'limits', name: 'Limits and usage', description: 'Plan limits that are checked as things are created, and meters that show how close you are.', docs: '/docs/concepts/limits-and-usage', page: 'usage', permission: 'usage.read' },
  { key: 'isolation', name: 'Isolation console', description: 'Run checks that one tenant cannot read or change another’s data.', docs: '/docs/concepts/isolation-console', page: 'isolation', permission: 'isolation.run' },
  { key: 'audit', name: 'Audit log', description: 'An append-only history of important changes, linked by hash so tampering shows.', docs: '/docs/guides/security', page: 'audit', permission: 'audit.read' },
  { key: 'files', name: 'Files', description: 'Private files per organization, with type checks, size limits and audited downloads.', docs: '/docs/guides/files', page: 'files', permission: 'files.read' },
  { key: 'analytics', name: 'Analytics', description: 'Usage, API errors and latency, isolation runs and a request log, for 7 to 90 days.', docs: '/docs/guides/analytics-and-products', page: 'analytics', permission: 'analytics.read' },
]

/** Case-insensitive match of every word of `q` against any of the given texts. */
export function matches(q: string, ...texts: string[]): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = texts.join(' ').toLowerCase()
  return words.every((w) => hay.includes(w))
}

export const matchBoardTemplates = (q: string) => BOARD_TEMPLATES.filter((t) => matches(q, t.title, t.description, ...t.cards, 'starter board template'))
export const matchRoleTemplates = (q: string) => ROLE_TEMPLATES.filter((t) => matches(q, t.name, t.description, 'role template'))
export const matchModules = (q: string) => MODULES.filter((m) => matches(q, m.name, m.description, 'module'))
