import { ROLE_TEMPLATES } from './role-templates'

export type CatalogGroup = 'templates' | 'modules' | 'add-ons'

export interface CatalogItem {
  id: string
  group: CatalogGroup
  /** Shown beside the name: what sort of thing this is. */
  kind: string
  name: string
  description: string
  /** Add-ons only: the lowest plan that includes it. */
  plan?: 'Free' | 'Team' | 'Scale'
  docs?: { href: string; label: string }
  more?: { href: string; label: string }
}

export const GROUP_LABEL: Record<CatalogGroup, string> = { templates: 'Templates', modules: 'Modules', 'add-ons': 'Add-ons' }

const STARTER_BOARDS: CatalogItem[] = [
  { id: 'tpl-product-launch', group: 'templates', kind: 'Starter board', name: 'Product launch', description: 'A board with lists for planning and tracking a launch, ready to rename and fill in.' },
  { id: 'tpl-support-queue', group: 'templates', kind: 'Starter board', name: 'Support queue', description: 'A board for incoming requests, with lists that move a request from new to resolved.' },
  { id: 'tpl-hiring-pipeline', group: 'templates', kind: 'Starter board', name: 'Hiring pipeline', description: 'A board that follows candidates from applied to decided.' },
]

const ROLE_ITEMS: CatalogItem[] = ROLE_TEMPLATES.map((t) => ({
  id: `role-${t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  group: 'templates' as const,
  kind: 'Role template',
  name: t.name,
  description: t.description,
  more: { href: '#role-templates', label: 'See permissions' },
}))

const MODULES: CatalogItem[] = [
  { id: 'mod-orgs', group: 'modules', kind: 'Module', name: 'Organizations', description: 'Create, rename, archive and restore workspaces, and switch between them.', docs: { href: '/docs/concepts/tenancy', label: 'Tenancy and isolation' } },
  { id: 'mod-roles', group: 'modules', kind: 'Module', name: 'Memberships and roles', description: 'Four built-in roles, custom roles, and the rules that stop privilege from growing.', docs: { href: '/docs/concepts/roles-and-permissions', label: 'Roles and permissions' } },
  { id: 'mod-invites', group: 'modules', kind: 'Module', name: 'Invitations', description: 'Single-use links that expire after seven days and can be resent or withdrawn.', docs: { href: '/docs/concepts/invitations', label: 'Invitations' } },
  { id: 'mod-limits', group: 'modules', kind: 'Module', name: 'Limits and usage meters', description: 'Hard limits for boards, members and cards, a soft monthly count for API requests.', docs: { href: '/docs/concepts/limits-and-usage', label: 'Limits and usage' } },
  { id: 'mod-isolation', group: 'modules', kind: 'Module', name: 'Tenant isolation console', description: 'Runs cross-tenant attempts against your data and shows which layer refused each one.', docs: { href: '/docs/concepts/isolation-console', label: 'The isolation console' } },
  { id: 'mod-audit', group: 'modules', kind: 'Module', name: 'Audit log', description: 'An append-only record of privileged changes, chained with hashes per organization.', docs: { href: '/docs/guides/security#the-audit-log-and-its-hash-chain', label: 'Security notes' } },
  { id: 'mod-files', group: 'modules', kind: 'Module', name: 'Files', description: 'Private files per organization: upload, download and delete.', docs: { href: '/docs/guides/files', label: 'Files' } },
  { id: 'mod-analytics', group: 'modules', kind: 'Module', name: 'Analytics', description: 'Usage, errors, latency and a request log for calls made with API keys.', docs: { href: '/docs/guides/analytics-and-products', label: 'Analytics and add-ons' } },
]

const ADD_ONS: CatalogItem[] = [
  { id: 'add-analytics', group: 'add-ons', kind: 'Add-on', name: 'Analytics', description: 'Usage, errors, latency and the request log, over 7, 14, 30 or 90 days.', plan: 'Team', docs: { href: '/docs/guides/analytics-and-products', label: 'Analytics and add-ons' } },
  { id: 'add-audit-export', group: 'add-ons', kind: 'Add-on', name: 'Audit export', description: 'Download the audit log as a file.', plan: 'Team', docs: { href: '/docs/guides/analytics-and-products#add-ons-and-plans', label: 'Add-ons and plans' } },
  { id: 'add-isolation', group: 'add-ons', kind: 'Add-on', name: 'Isolation console', description: 'Run and record isolation checks for your organization.', plan: 'Free', docs: { href: '/docs/concepts/isolation-console', label: 'The isolation console' } },
  { id: 'add-api', group: 'add-ons', kind: 'Add-on', name: 'API access', description: 'Organization API keys and the /api/v1 endpoints.', plan: 'Free', docs: { href: '/docs/guides/api-keys', label: 'API keys' } },
  { id: 'add-storage', group: 'add-ons', kind: 'Add-on', name: 'Extra file storage', description: 'More room for private files than the base allowance.', plan: 'Scale', docs: { href: '/docs/guides/files', label: 'Files' } },
]

export const CATALOG: CatalogItem[] = [...STARTER_BOARDS, ...ROLE_ITEMS, ...MODULES, ...ADD_ONS]
