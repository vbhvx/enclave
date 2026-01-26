import type { TenantContext } from '@/lib/context'
import type { Permission } from '@/modules/rbac/rules'

export const SETTINGS_TABS: { key: string; label: string; permission: Permission }[] = [
  { key: 'general', label: 'General', permission: 'org.update' },
  { key: 'subscription', label: 'Subscription', permission: 'usage.read' },
  { key: 'billing', label: 'Billing', permission: 'billing.manage' },
  { key: 'api-keys', label: 'API keys', permission: 'apikeys.manage' },
]

export const tabsFor = (ctx: Pick<TenantContext, 'permissions'>) => SETTINGS_TABS.filter((t) => ctx.permissions.has(t.permission))
