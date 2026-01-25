import { PERMISSIONS, SYSTEM_ROLE_RANK, rankForPermissions, type Permission } from '@/modules/rbac/rules'

export interface RoleTemplate {
  name: string
  description: string
  /** What to know before using it. */
  note: string
  permissions: Permission[]
}

// Templates are ordinary custom roles. They use only permissions from the platform list, and none of them can reach
// Admin: a custom role ranks 250 at most (see rankForPermissions), below Admin at 300.
export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    name: 'Support lead',
    description: 'Answers customers. Can edit and tidy any card and post in team threads, but cannot change people, roles or billing.',
    note: 'Holds no administrative permission, so it ranks 150: above Viewer, below Member.',
    permissions: ['members.read', 'usage.read', 'boards.read', 'cards.read', 'cards.create', 'cards.edit_own', 'cards.edit_any', 'cards.delete', 'notifications.read', 'inbox.write', 'support.write'],
  },
  {
    name: 'Billing admin',
    description: 'Looks after the plan and invoices. Reads usage and analytics, and sees who is in the organization.',
    note: 'Billing is held only by Owners, and nobody can grant a permission they do not hold, so only an Owner can create this role.',
    permissions: ['billing.manage', 'usage.read', 'analytics.read', 'members.read', 'notifications.read', 'support.write'],
  },
  {
    name: 'Auditor',
    description: 'Read-only across the organization, plus the audit log. Cannot change anything.',
    note: 'Reading the audit log counts as administrative for ranking, so this role ranks 250, still below Admin.',
    permissions: ['audit.read', 'analytics.read', 'usage.read', 'members.read', 'boards.read', 'cards.read', 'notifications.read'],
  },
  {
    name: 'Contractor',
    description: 'Works on boards and edits only their own cards. Sees no member list, usage or settings.',
    note: 'Creating boards counts against the plan’s board limit like anyone else’s.',
    permissions: ['boards.read', 'boards.create', 'boards.update', 'cards.read', 'cards.create', 'cards.edit_own', 'notifications.read'],
  },
]

export const templateRank = (t: RoleTemplate) => rankForPermissions(t.permissions)

export const templateBody = (t: RoleTemplate) => JSON.stringify({ name: t.name, description: t.description, permissions: t.permissions }, null, 2)

// Fail loudly if a template ever drifts from the platform's permission list or could outrank Admin.
for (const t of ROLE_TEMPLATES) {
  for (const p of t.permissions) if (!(PERMISSIONS as readonly string[]).includes(p)) throw new Error(`Role template "${t.name}" uses unknown permission ${p}`)
  if (new Set(t.permissions).size !== t.permissions.length) throw new Error(`Role template "${t.name}" repeats a permission`)
  for (const banned of ['org.delete', 'org.archive', 'roles.manage', 'members.role_change', 'members.remove', 'members.invite', 'apikeys.manage', 'org.update', 'isolation.run']) {
    if ((t.permissions as string[]).includes(banned)) throw new Error(`Role template "${t.name}" includes ${banned}`)
  }
  if (templateRank(t) >= SYSTEM_ROLE_RANK.admin) throw new Error(`Role template "${t.name}" would outrank Admin`)
}
