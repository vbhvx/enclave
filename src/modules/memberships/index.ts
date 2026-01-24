import { withTx, isCheckViolation } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { append, auditFor } from '@/modules/audit'
import { enqueue } from '@/modules/outbox'
import { assertOrgWritable, canAssignRole, canManageMember, requirePermission } from '@/modules/rbac'
import { decrement } from '@/modules/limits'

export interface MemberRow {
  id: string; userId: string; name: string; email: string; roleId: string; roleKey: string; roleName: string; roleRank: number
  status: string; version: number; joinedAt: Date; isYou: boolean
}

export interface MemberFilters { role?: string; status?: string; q?: string; cursor?: string; limit?: number }

const map = (ctx: TenantContext) => (r: any): MemberRow => ({
  id: r.id, userId: r.user_id, name: r.display_name, email: r.email, roleId: r.role_id, roleKey: r.role_key, roleName: r.role_name,
  roleRank: r.rank, status: r.status, version: r.version, joinedAt: r.joined_at, isYou: r.user_id === ctx.userId,
})

export async function listMembers(ctx: TenantContext, f: MemberFilters = {}) {
  requirePermission(ctx, 'members.read')
  const limit = Math.min(f.limit ?? 50, 100)
  const where: string[] = []
  const params: unknown[] = []
  const p = (v: unknown) => { params.push(v); return `$${params.length}` }
  if (f.role) where.push(`r.key = ${p(f.role)}`)
  if (f.status) where.push(`m.status = ${p(f.status)}`)
  if (f.q) { const like = `%${f.q.replace(/[%_]/g, '\\$&')}%`; where.push(`(u.display_name ILIKE ${p(like)} OR u.email::text ILIKE ${p(like)})`) }
  if (f.cursor) { const [t, id] = f.cursor.split('|'); where.push(`(date_trunc('milliseconds', m.joined_at), m.id) > (${p(new Date(t!))}, ${p(id)})`) }
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(
    `SELECT m.*, u.display_name, u.email, r.key AS role_key, r.name AS role_name, r.rank
       FROM memberships m JOIN users u ON u.id = m.user_id JOIN roles r ON r.id = m.role_id
      WHERE m.org_id = app_org_id() ${where.length ? 'AND ' + where.join(' AND ') : ''}
      ORDER BY date_trunc('milliseconds', m.joined_at), m.id LIMIT ${limit + 1}`, params), { readOnly: true })
  // The cursor carries JS-precision (millisecond) timestamps, so ordering and comparison use the same precision.
  const page = rows.slice(0, limit).map(map(ctx))
  const last = page[page.length - 1]
  return { rows: page, nextCursor: rows.length > limit && last ? `${last.joinedAt.toISOString()}|${last.id}` : null }
}

export async function getMember(ctx: TenantContext, membershipId: string): Promise<MemberRow> {
  const r = await withTx(dbCtx(ctx), (tx) => tx.one(
    `SELECT m.*, u.display_name, u.email, r.key AS role_key, r.name AS role_name, r.rank
       FROM memberships m JOIN users u ON u.id = m.user_id JOIN roles r ON r.id = m.role_id WHERE m.id = $1`, [membershipId]), { readOnly: true })
  if (!r) throw new DomainError('NOT_FOUND', 'Member not found')
  return map(ctx)(r)
}

/** The deferred owner trigger fires at COMMIT; surface it as a domain error. */
function mapOwnerError(e: unknown): never {
  if (isCheckViolation(e, 'last_owner')) throw new DomainError('LAST_OWNER', 'An organization needs at least one owner. Make someone else an owner first.')
  throw e
}

/** Changes a member's role. Runs SERIALIZABLE so concurrent demotions cannot both succeed and strand the org. */
export async function changeRole(ctx: TenantContext, membershipId: string, roleId: string, expectedVersion?: number) {
  requirePermission(ctx, 'members.role_change')
  assertOrgWritable(ctx)
  try {
    return await withTx(dbCtx(ctx), async (tx) => {
      const m = await tx.one<any>(
        `SELECT m.*, r.rank AS cur_rank, r.key AS cur_key FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.id = $1`, [membershipId])
      if (!m) throw new DomainError('NOT_FOUND', 'Member not found')
      const target = await tx.one<any>(`SELECT id, key, name, rank FROM roles WHERE id = $1`, [roleId])
      if (!target) throw new DomainError('NOT_FOUND', 'Role not found')
      if (!canManageMember(ctx.role.rank, m.cur_rank)) throw new DomainError('ROLE_CEILING', 'You cannot change the role of someone ranked above you.')
      if (!canAssignRole(ctx.role.rank, target.rank)) throw new DomainError('ROLE_CEILING', 'You cannot assign a role ranked above your own.')
      if (m.role_id === roleId) return { changed: false }
      if (expectedVersion !== undefined && m.version !== expectedVersion) throw new DomainError('VERSION_CONFLICT', 'Someone else changed this member. Refresh and try again.')
      if (m.cur_key === 'owner' && m.role_id === 'role_sys_owner') {
        const owners = await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM memberships WHERE org_id = app_org_id() AND role_id = 'role_sys_owner' AND status = 'active'`)
        if ((owners?.n ?? 0) <= 1) throw new DomainError('LAST_OWNER', 'An organization needs at least one owner. Make someone else an owner first.')
      }
      await tx.query(`UPDATE memberships SET role_id = $2, version = version + 1 WHERE id = $1`, [membershipId, roleId])
      await append(tx, auditFor(ctx, { action: 'member.role_changed', targetType: 'membership', targetId: membershipId, before: { role: m.cur_key, userId: m.user_id }, after: { role: target.key } }))
      await enqueue(tx, { topic: 'event', payload: { name: 'member.role_changed', orgId: ctx.orgId, data: { membershipId, role: target.key } } }, ctx.orgId)
      await enqueue(tx, { topic: 'notify', payload: { orgId: ctx.orgId, userIds: [m.user_id], kind: 'member.role_changed', title: `Your role in ${ctx.orgName} is now ${target.name}` } }, ctx.orgId)
      return { changed: true }
    }, { serializable: true })
  } catch (e) { mapOwnerError(e) }
}

async function removeInner(ctx: TenantContext, membershipId: string, self: boolean) {
  try {
    await withTx(dbCtx(ctx), async (tx) => {
      const m = await tx.one<any>(`SELECT m.*, r.rank AS cur_rank, r.key AS cur_key FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.id = $1 FOR UPDATE OF m`, [membershipId])
      if (!m) throw new DomainError('NOT_FOUND', 'Member not found')
      if (!self && !canManageMember(ctx.role.rank, m.cur_rank)) throw new DomainError('ROLE_CEILING', 'You cannot remove someone ranked above you.')
      if (m.role_id === 'role_sys_owner') {
        const owners = await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM memberships WHERE org_id = app_org_id() AND role_id = 'role_sys_owner' AND status = 'active'`)
        if ((owners?.n ?? 0) <= 1) throw new DomainError('LAST_OWNER', 'The last owner cannot leave or be removed. Make someone else an owner first.')
      }
      await tx.query(`DELETE FROM memberships WHERE id = $1`, [membershipId])
      await tx.query(`UPDATE api_keys SET revoked_at = now() WHERE org_id = app_org_id() AND created_by = $1 AND revoked_at IS NULL`, [m.user_id])
      await decrement(tx, ctx, 'members')
      await append(tx, auditFor(ctx, { action: self ? 'member.left' : 'member.removed', targetType: 'membership', targetId: membershipId, before: { userId: m.user_id, role: m.cur_key } }))
      await enqueue(tx, { topic: 'event', payload: { name: 'member.removed', orgId: ctx.orgId, data: { membershipId, userId: m.user_id } } }, ctx.orgId)
      await tx.query(`UPDATE users SET last_org_id = NULL WHERE id = $1 AND last_org_id = $2`, [m.user_id, ctx.orgId])
    }, { serializable: true })
  } catch (e) { mapOwnerError(e) }
}

export async function removeMember(ctx: TenantContext, membershipId: string) {
  requirePermission(ctx, 'members.remove')
  assertOrgWritable(ctx)
  if (membershipId === ctx.membershipId) throw new DomainError('VALIDATION', 'Use "Leave organization" to remove yourself.')
  await removeInner(ctx, membershipId, false)
}

export async function leaveOrg(ctx: TenantContext) {
  assertOrgWritable(ctx)
  await removeInner(ctx, ctx.membershipId, true)
}

export async function setMemberStatus(ctx: TenantContext, membershipId: string, status: 'active' | 'suspended') {
  requirePermission(ctx, 'members.remove')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const m = await tx.one<any>(`SELECT m.*, r.rank AS cur_rank FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.id = $1 FOR UPDATE OF m`, [membershipId])
    if (!m) throw new DomainError('NOT_FOUND', 'Member not found')
    if (!canManageMember(ctx.role.rank, m.cur_rank)) throw new DomainError('ROLE_CEILING', 'You cannot change someone ranked above you.')
    if (status === 'suspended' && m.role_id === 'role_sys_owner') throw new DomainError('LAST_OWNER', 'Owners cannot be suspended. Change their role first.')
    await tx.query(`UPDATE memberships SET status = $2, version = version + 1 WHERE id = $1`, [membershipId, status])
    await append(tx, auditFor(ctx, { action: status === 'suspended' ? 'member.suspended' : 'member.reinstated', targetType: 'membership', targetId: membershipId }))
  })
}

/** Cheap change detector for the SSE stream: moves on any join, removal, role or status change. */
export async function membershipStamp(ctx: TenantContext): Promise<string> {
  requirePermission(ctx, 'members.read')
  const r = await withTx(dbCtx(ctx), (tx) => tx.one<{ n: number; max_v: number | null; sum_v: number | null }>(
    `SELECT count(*)::int AS n, max(version)::int AS max_v, COALESCE(sum(version), 0)::bigint AS sum_v FROM memberships WHERE org_id = app_org_id()`), { readOnly: true })
  return `${r?.n ?? 0}:${r?.max_v ?? 0}:${r?.sum_v ?? 0}`
}
