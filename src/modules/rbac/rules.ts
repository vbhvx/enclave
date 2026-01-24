// Pure authorization rules: no database, fully unit-testable.

export const PERMISSIONS = [
  'org.update', 'org.archive', 'org.delete',
  'members.read', 'members.invite', 'members.remove', 'members.role_change',
  'roles.manage', 'billing.manage', 'usage.read', 'analytics.read', 'audit.read', 'apikeys.manage', 'isolation.run',
  'boards.read', 'boards.create', 'boards.update', 'boards.delete',
  'cards.read', 'cards.create', 'cards.edit_own', 'cards.edit_any', 'cards.delete',
  'notifications.read', 'inbox.write', 'support.write',
  'files.read', 'files.write',
] as const

export type Permission = (typeof PERMISSIONS)[number]

export const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: 'Organization', permissions: ['org.update', 'org.archive', 'org.delete'] },
  { label: 'People', permissions: ['members.read', 'members.invite', 'members.remove', 'members.role_change', 'roles.manage'] },
  { label: 'Boards', permissions: ['boards.read', 'boards.create', 'boards.update', 'boards.delete'] },
  { label: 'Cards', permissions: ['cards.read', 'cards.create', 'cards.edit_own', 'cards.edit_any', 'cards.delete'] },
  { label: 'Plan and usage', permissions: ['billing.manage', 'usage.read', 'analytics.read'] },
  { label: 'Security', permissions: ['audit.read', 'apikeys.manage', 'isolation.run'] },
  { label: 'Files', permissions: ['files.read', 'files.write'] },
  { label: 'Communication', permissions: ['notifications.read', 'inbox.write', 'support.write'] },
]

export const PERMISSION_LABELS: Record<Permission, string> = {
  'org.update': 'Rename the organization and change settings',
  'org.archive': 'Archive and restore the organization',
  'org.delete': 'Delete the organization',
  'members.read': 'See members',
  'members.invite': 'Invite people',
  'members.remove': 'Remove members',
  'members.role_change': 'Change member roles',
  'roles.manage': 'Create and edit custom roles',
  'billing.manage': 'Manage billing and plan',
  'usage.read': 'See usage and limits',
  'analytics.read': 'See analytics',
  'audit.read': 'Read the audit log',
  'apikeys.manage': 'Create and revoke API keys',
  'isolation.run': 'Run isolation probes',
  'boards.read': 'View boards',
  'boards.create': 'Create boards',
  'boards.update': 'Edit boards',
  'boards.delete': 'Delete boards',
  'cards.read': 'View cards',
  'cards.create': 'Create cards',
  'cards.edit_own': 'Edit own cards',
  'cards.edit_any': 'Edit anyone’s cards',
  'cards.delete': 'Delete cards (own, or any with edit-any)',
  'notifications.read': 'See notifications',
  'inbox.write': 'Post in team threads',
  'support.write': 'Open support tickets',
  'files.read': 'See and download files',
  'files.write': 'Upload files',
}

export const isPermission = (v: string): v is Permission => (PERMISSIONS as readonly string[]).includes(v)

export const SYSTEM_ROLE_IDS = {
  owner: 'role_sys_owner',
  admin: 'role_sys_admin',
  member: 'role_sys_member',
  viewer: 'role_sys_viewer',
} as const

export const SYSTEM_ROLE_RANK = { owner: 400, admin: 300, member: 200, viewer: 100 } as const

/** Role ceiling: an actor may only assign or manage roles ranked at or below their own. */
export const canAssignRole = (actorRank: number, targetRank: number) => actorRank >= targetRank

/** A member may only be changed by someone ranked at or above their current role. */
export const canManageMember = (actorRank: number, memberRank: number) => actorRank >= memberRank

const PRIVILEGED: Permission[] = ['members.invite', 'members.remove', 'members.role_change', 'roles.manage', 'billing.manage', 'org.update', 'org.archive', 'apikeys.manage', 'audit.read', 'isolation.run']

/** Custom roles rank above Member only when they carry administrative permissions; never reach Admin or Owner. */
export function rankForPermissions(perms: readonly string[]): number {
  return perms.some((p) => (PRIVILEGED as string[]).includes(p)) ? 250 : 150
}

/** Nobody can grant a permission they do not hold themselves. */
export const canGrantPermissions = (actor: ReadonlySet<string>, perms: readonly string[]) => perms.every((p) => actor.has(p))

export function roleRank(roleKey: string, fallback = 150): number {
  return (SYSTEM_ROLE_RANK as Record<string, number>)[roleKey] ?? fallback
}
