import type { Permission } from '@/modules/rbac/rules'

export interface NavItem { key: string; label: string; href: (slug: string) => string; permission?: Permission; hint?: string }
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: 'Workspace', items: [
    { key: 'dashboard', label: 'Dashboard', href: (s) => `/app/${s}/dashboard` },
    { key: 'workspaces', label: 'Workspaces', href: (s) => `/app/${s}/workspaces` },
    { key: 'boards', label: 'Boards (product)', href: (s) => `/app/${s}/boards`, permission: 'boards.read', hint: 'The demo host product' },
    { key: 'explore', label: 'Explore', href: (s) => `/app/${s}/explore` },
    { key: 'products', label: 'Products', href: (s) => `/app/${s}/products`, permission: 'usage.read', hint: 'Turn add-ons on or off' },
    { key: 'files', label: 'Files', href: (s) => `/app/${s}/files`, permission: 'files.read' },
  ] },
  { label: 'Access', items: [
    { key: 'members', label: 'Members', href: (s) => `/app/${s}/members`, permission: 'members.read' },
    { key: 'roles', label: 'Roles', href: (s) => `/app/${s}/roles`, permission: 'members.read' },
    { key: 'invitations', label: 'Invitations', href: (s) => `/app/${s}/invitations`, permission: 'members.invite' },
  ] },
  { label: 'Trust', items: [
    { key: 'isolation', label: 'Isolation console', href: (s) => `/app/${s}/isolation`, permission: 'isolation.run' },
    { key: 'audit', label: 'Activity and audit', href: (s) => `/app/${s}/audit`, permission: 'audit.read' },
  ] },
  { label: 'Plan', items: [
    { key: 'usage', label: 'Usage and limits', href: (s) => `/app/${s}/usage`, permission: 'usage.read' },
    { key: 'analytics', label: 'Analytics', href: (s) => `/app/${s}/analytics`, permission: 'analytics.read' },
  ] },
  { label: 'Talk', items: [
    { key: 'notifications', label: 'Notifications', href: (s) => `/app/${s}/notifications`, permission: 'notifications.read' },
    { key: 'inbox', label: 'Inbox', href: (s) => `/app/${s}/inbox` },
  ] },
  { label: 'Organization', items: [
    { key: 'settings', label: 'Settings', href: (s) => `/app/${s}/settings/general`, permission: 'org.update' },
    { key: 'profile', label: 'Your profile', href: () => `/account/profile` },
    { key: 'support', label: 'Help and support', href: (s) => `/app/${s}/support` },
  ] },
]
