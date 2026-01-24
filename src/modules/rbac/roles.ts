import { newId } from '@/lib/ids'
import { withTx, isUniqueViolation } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { append, auditFor } from '@/modules/audit'
import { assertOrgWritable, requirePermission } from './index'
import { canGrantPermissions, isPermission, rankForPermissions, type Permission } from './rules'

export interface RoleRow {
  id: string; key: string; name: string; description: string | null; isSystem: boolean; rank: number
  permissions: Permission[]; memberCount: number; version: number
}

export async function listRoles(ctx: TenantContext): Promise<RoleRow[]> {
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(
    `SELECT r.*, COALESCE(array_agg(rp.permission ORDER BY rp.permission) FILTER (WHERE rp.permission IS NOT NULL), '{}') AS perms,
            (SELECT count(*)::int FROM memberships m WHERE m.role_id = r.id AND m.org_id = app_org_id()) AS member_count
       FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id
      GROUP BY r.id ORDER BY r.rank DESC, r.name`), { readOnly: true })
  return rows.map((r) => ({ id: r.id, key: r.key, name: r.name, description: r.description, isSystem: r.is_system, rank: r.rank, permissions: r.perms, memberCount: r.member_count, version: r.version }))
}

function cleanPerms(input: string[]): Permission[] {
  const set = [...new Set(input)]
  const bad = set.filter((p) => !isPermission(p))
  if (bad.length) throw new DomainError('VALIDATION', `Unknown permission: ${bad[0]}`, { field: 'permissions' })
  return set as Permission[]
}

const roleKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'custom'

export async function createRole(ctx: TenantContext, input: { name: string; description?: string; permissions: string[] }) {
  requirePermission(ctx, 'roles.manage')
  assertOrgWritable(ctx)
  const name = input.name.trim()
  if (!name || name.length > 60) throw new DomainError('VALIDATION', 'Role name must be 1 to 60 characters.', { field: 'name' })
  const perms = cleanPerms(input.permissions)
  if (!canGrantPermissions(ctx.permissions, perms)) throw new DomainError('ROLE_CEILING', 'You cannot grant permissions you do not hold.')
  const id = newId('rol')
  const key = roleKey(name)
  try {
    await withTx(dbCtx(ctx), async (tx) => {
      await tx.query(`INSERT INTO roles (id, org_id, key, name, description, is_system, rank) VALUES ($1,$2,$3,$4,$5,false,$6)`, [id, ctx.orgId, key, name, input.description?.trim() || null, rankForPermissions(perms)])
      for (const p of perms) await tx.query(`INSERT INTO role_permissions (role_id, permission) VALUES ($1,$2)`, [id, p])
      await append(tx, auditFor(ctx, { action: 'role.created', targetType: 'role', targetId: id, after: { name, permissions: perms } }))
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('CONFLICT', 'A role with that name already exists.', { field: 'name' })
    throw e
  }
  return { id }
}

export async function setRolePermissions(ctx: TenantContext, roleId: string, permissions: string[]) {
  requirePermission(ctx, 'roles.manage')
  assertOrgWritable(ctx)
  const perms = cleanPerms(permissions)
  await withTx(dbCtx(ctx), async (tx) => {
    const role = await tx.one<any>(`SELECT id, is_system, name FROM roles WHERE id = $1`, [roleId])
    if (!role) throw new DomainError('NOT_FOUND', 'Role not found')
    if (role.is_system) throw new DomainError('SYSTEM_ROLE', 'Built-in roles cannot be edited. Create a custom role instead.')
    await tx.query(`SELECT 1 FROM roles WHERE id = $1 FOR UPDATE`, [roleId])
    const before = (await tx.rows<{ permission: string }>(`SELECT permission FROM role_permissions WHERE role_id = $1`, [roleId])).map((r) => r.permission)
    // Adding is bounded by what the actor holds; removing existing permissions is always allowed.
    if (!canGrantPermissions(ctx.permissions, perms.filter((p) => !before.includes(p)))) throw new DomainError('ROLE_CEILING', 'You cannot grant permissions you do not hold.')
    await tx.query(`DELETE FROM role_permissions WHERE role_id = $1`, [roleId])
    for (const p of perms) await tx.query(`INSERT INTO role_permissions (role_id, permission) VALUES ($1,$2)`, [roleId, p])
    // Bumping the version retires every cached permission set for this role.
    await tx.query(`UPDATE roles SET version = version + 1, rank = $2 WHERE id = $1`, [roleId, rankForPermissions(perms)])
    await append(tx, auditFor(ctx, { action: 'role.permissions_changed', targetType: 'role', targetId: roleId, before: { permissions: before }, after: { permissions: perms } }))
  })
}

export async function deleteRole(ctx: TenantContext, roleId: string) {
  requirePermission(ctx, 'roles.manage')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const role = await tx.one<any>(`SELECT id, is_system, name FROM roles WHERE id = $1`, [roleId])
    if (!role) throw new DomainError('NOT_FOUND', 'Role not found')
    if (role.is_system) throw new DomainError('SYSTEM_ROLE', 'Built-in roles cannot be deleted.')
    await tx.query(`SELECT 1 FROM roles WHERE id = $1 FOR UPDATE`, [roleId])
    const used = await tx.one<{ n: number }>(`SELECT (SELECT count(*) FROM memberships WHERE role_id = $1) + (SELECT count(*) FROM invitations WHERE role_id = $1 AND status = 'pending') AS n`, [roleId])
    if (Number(used?.n) > 0) throw new DomainError('CONFLICT', 'Reassign everyone with this role first.')
    await tx.query(`DELETE FROM role_permissions WHERE role_id = $1`, [roleId])
    await tx.query(`DELETE FROM roles WHERE id = $1`, [roleId])
    await append(tx, auditFor(ctx, { action: 'role.deleted', targetType: 'role', targetId: roleId, before: { name: role.name } }))
  })
}

/** Built-in roles and their permissions: reference data, readable without a tenant context. */
export async function listSystemRoles(): Promise<{ key: string; name: string; rank: number; description: string | null; permissions: Permission[] }[]> {
  const rows = await withTx({}, (tx) => tx.rows(
    `SELECT r.key, r.name, r.rank, r.description, COALESCE(array_agg(rp.permission ORDER BY rp.permission) FILTER (WHERE rp.permission IS NOT NULL), '{}') AS perms
       FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id WHERE r.org_id IS NULL GROUP BY r.id ORDER BY r.rank DESC`), { readOnly: true })
  return rows.map((r) => ({ key: r.key, name: r.name, rank: r.rank, description: r.description, permissions: r.perms }))
}
