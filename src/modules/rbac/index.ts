import { withTx, type Tx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { kv, safely } from '@/lib/integrations/kv'
import type { Permission } from './rules'

export * from './rules'

export const can = (ctx: TenantContext, permission: Permission) => ctx.permissions.has(permission)

/** Every handler and service declares what it needs; this is the server-side gate. */
export function requirePermission(ctx: TenantContext, permission: Permission): void {
  if (!ctx.permissions.has(permission)) {
    throw new DomainError('FORBIDDEN', 'You do not have permission to do that.', { permission })
  }
}

/** Archived and pending-delete organizations are read-only. */
export function assertOrgWritable(ctx: Pick<TenantContext, 'orgStatus'>): void {
  if (ctx.orgStatus !== 'active') throw new DomainError('ORG_ARCHIVED', 'This organization is archived and read-only.')
}

/**
 * Permission sets are cached by (roleId, version). Editing a custom role bumps roles.version, so a
 * changed role is never served from a stale entry; the database stays authoritative.
 */
export async function loadPermissions(tx: Tx, roleId: string, version: number): Promise<Set<string>> {
  const key = `perm:${roleId}:${version}`
  const hit = await safely(() => kv().get(key), null)
  if (hit) return new Set(JSON.parse(hit) as string[])
  const rows = await tx.rows<{ permission: string }>('SELECT permission FROM role_permissions WHERE role_id = $1', [roleId])
  const perms = rows.map((r) => r.permission)
  await safely(() => kv().set(key, JSON.stringify(perms), 60), undefined)
  return new Set(perms)
}

export async function permissionsForRole(ctx: Pick<TenantContext, 'userId' | 'orgId'>, roleId: string): Promise<string[]> {
  return withTx(dbCtx(ctx), async (tx) => (await tx.rows<{ permission: string }>('SELECT permission FROM role_permissions WHERE role_id = $1 ORDER BY 1', [roleId])).map((r) => r.permission), { readOnly: true })
}
