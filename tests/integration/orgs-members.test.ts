import { describe, expect, it } from 'vitest'
import { withTx } from '@/lib/db'
import { createOrg, archiveOrg, restoreOrg, renameOrg, changeSlug, listOrgsForUser } from '@/modules/orgs'
import { changeRole, removeMember, leaveOrg, listMembers } from '@/modules/memberships'
import { createRole, setRolePermissions, deleteRole, listRoles } from '@/modules/rbac/roles'
import { createBoard } from '@/modules/boards'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import { resolveTenantBySlug } from '@/lib/tenant'
import { addMember, ctxFor, makeOrg, makeUser, sql, uniq } from '../helpers'

describe('organizations', () => {
  it('creates an org with the creator as owner, a free subscription and counters', async () => {
    const { ctx, org } = await makeOrg()
    expect(ctx.role.key).toBe('owner')
    expect(ctx.planKey).toBe('free')
    const rows = await sql(`SELECT metric, current_value FROM usage_counters WHERE org_id = $1 ORDER BY metric`, [org.id])
    expect(rows).toEqual([{ metric: 'boards', current_value: 0 }, { metric: 'cards', current_value: 0 }, { metric: 'members', current_value: 1 }])
    expect((await sql(`SELECT plan_id FROM subscriptions WHERE org_id = $1`, [org.id]))[0].plan_id).toBe('plan_free')
  })

  it('requires a verified email', async () => {
    const u = await makeUser({ verified: false })
    await expect(createOrg(u, { name: 'Nope' })).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
  })

  it('enforces unique slugs, reserved words and the per-user org cap', async () => {
    const u = await makeUser()
    const slug = uniq('acme')
    await createOrg(u, { name: 'One', slug })
    await expect(createOrg(await makeUser(), { name: 'Two', slug })).rejects.toMatchObject({ code: 'SLUG_TAKEN' })
    await expect(createOrg(u, { name: 'Admin', slug: 'admin' })).rejects.toMatchObject({ code: 'SLUG_RESERVED' })
    for (let i = 0; i < 4; i++) await createOrg(u, { name: `Extra ${i}` })
    await expect(createOrg(u, { name: 'Sixth' })).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' })
    expect((await listOrgsForUser(u.id)).length).toBe(5)
  })

  it('auto-suffixes a suggested slug when the name is already taken', async () => {
    const name = `Same Name ${uniq()}`
    const a = await createOrg(await makeUser(), { name })
    const b = await createOrg(await makeUser(), { name })
    expect(b.slug).not.toBe(a.slug)
    expect(b.slug.startsWith(a.slug.slice(0, 20))).toBe(true)
  })

  it('renames, redirects an old slug, and rate-limits slug changes', async () => {
    const { ctx, user } = await makeOrg()
    await renameOrg(ctx, 'Renamed Co')
    const oldSlug = ctx.orgSlug
    const newSlug = uniq('moved')
    await changeSlug(ctx, newSlug)
    const redirect = await resolveTenantBySlug(user.id, oldSlug, { requestId: 'r' })
    expect(redirect).toEqual({ kind: 'redirect', slug: newSlug })
    const fresh = await ctxFor(user, newSlug)
    await expect(changeSlug(fresh, uniq('again'))).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('makes an archived org read-only and restores it', async () => {
    const { ctx, user } = await makeOrg()
    await expect(archiveOrg(ctx, 'wrong')).rejects.toMatchObject({ code: 'VALIDATION' })
    await archiveOrg(ctx, ctx.orgSlug)
    const archived = await ctxFor(user, ctx.orgSlug)
    expect(archived.orgStatus).toBe('archived')
    await expect(createBoard(archived, 'blocked')).rejects.toMatchObject({ code: 'ORG_ARCHIVED' })
    await expect(renameOrg(archived, 'x')).rejects.toMatchObject({ code: 'ORG_ARCHIVED' })
    await restoreOrg(archived)
    const back = await ctxFor(user, ctx.orgSlug)
    expect(back.orgStatus).toBe('active')
    await expect(createBoard(back, 'works again')).resolves.toBeTruthy()
  })
})

describe('roles and the last-owner rule', () => {
  it('lets members be listed, promoted and demoted within the role ceiling', async () => {
    const { ctx } = await makeOrg()
    const bob = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const list = await listMembers(ctx)
    expect(list.rows.map((m) => m.roleKey).sort()).toEqual(['member', 'owner'])
    await changeRole(ctx, bob.ctx.membershipId, SYSTEM_ROLE_IDS.admin)
    expect((await ctxFor(bob.user, ctx.orgSlug)).role.key).toBe('admin')
  })

  it('blocks privilege escalation: members cannot promote, admins cannot touch owners', async () => {
    const { ctx } = await makeOrg()
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    const member = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    // a plain member lacks the permission entirely
    await expect(changeRole(member.ctx, member.ctx.membershipId, SYSTEM_ROLE_IDS.owner)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // an admin cannot hand out Owner, nor demote the owner
    await expect(changeRole(admin.ctx, member.ctx.membershipId, SYSTEM_ROLE_IDS.owner)).rejects.toMatchObject({ code: 'ROLE_CEILING' })
    await expect(changeRole(admin.ctx, ctx.membershipId, SYSTEM_ROLE_IDS.member)).rejects.toMatchObject({ code: 'ROLE_CEILING' })
    await expect(removeMember(admin.ctx, ctx.membershipId)).rejects.toMatchObject({ code: 'ROLE_CEILING' })
  })

  it('never lets the last owner leave, be removed or be demoted', async () => {
    const { ctx } = await makeOrg()
    await expect(leaveOrg(ctx)).rejects.toMatchObject({ code: 'LAST_OWNER' })
    await expect(changeRole(ctx, ctx.membershipId, SYSTEM_ROLE_IDS.admin)).rejects.toMatchObject({ code: 'LAST_OWNER' })
    const second = await addMember(ctx, SYSTEM_ROLE_IDS.owner)
    await changeRole(ctx, ctx.membershipId, SYSTEM_ROLE_IDS.admin) // fine now: another owner exists
    await expect(leaveOrg(second.ctx)).rejects.toMatchObject({ code: 'LAST_OWNER' })
  })

  it('survives two owners demoting each other at once: exactly one org owner remains', async () => {
    const { ctx, user } = await makeOrg()
    const second = await addMember(ctx, SYSTEM_ROLE_IDS.owner)
    const results = await Promise.allSettled([
      changeRole(ctx, second.ctx.membershipId, SYSTEM_ROLE_IDS.member),
      changeRole(second.ctx, ctx.membershipId, SYSTEM_ROLE_IDS.member),
    ])
    const ok = results.filter((r) => r.status === 'fulfilled').length
    expect(ok).toBe(1)
    const owners = await sql(`SELECT count(*)::int n FROM memberships WHERE org_id = $1 AND role_id = 'role_sys_owner'`, [ctx.orgId])
    expect(owners[0].n).toBe(1)
    void user
  })

  it('raises last-owner at the database even if a service forgot to check', async () => {
    const { ctx } = await makeOrg()
    await expect(withTx({ userId: ctx.userId, orgId: ctx.orgId }, (tx) =>
      tx.query(`UPDATE memberships SET role_id = 'role_sys_admin' WHERE org_id = $1`, [ctx.orgId]))).rejects.toMatchObject({ constraint: 'last_owner' })
  })

  it('manages custom roles without letting anyone grant what they lack', async () => {
    const { ctx } = await makeOrg()
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    const { id } = await createRole(ctx, { name: 'Support lead', permissions: ['boards.read', 'members.read', 'members.invite'] })
    const roles = await listRoles(ctx)
    expect(roles.find((r) => r.id === id)).toMatchObject({ isSystem: false, rank: 250 })
    // admin does not hold billing.manage so cannot put it in a role
    await expect(createRole(admin.ctx, { name: 'Money', permissions: ['billing.manage'] })).rejects.toMatchObject({ code: 'ROLE_CEILING' })
    await expect(setRolePermissions(ctx, SYSTEM_ROLE_IDS.admin, ['boards.read'])).rejects.toMatchObject({ code: 'SYSTEM_ROLE' })
    await expect(createRole(ctx, { name: 'Bad', permissions: ['not.a.permission'] })).rejects.toMatchObject({ code: 'VALIDATION' })
    const holder = await addMember(ctx, id)
    expect(holder.ctx.permissions.has('members.invite')).toBe(true)
    await setRolePermissions(ctx, id, ['boards.read'])
    // permission cache is versioned by role, so the change is visible immediately
    expect((await ctxFor(holder.user, ctx.orgSlug)).permissions.has('members.invite')).toBe(false)
    await expect(deleteRole(ctx, id)).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('cannot assign a role from another org', async () => {
    const a = await makeOrg()
    const b = await makeOrg()
    const { id } = await createRole(b.ctx, { name: 'B only', permissions: ['boards.read'] })
    const target = await makeUser()
    await expect(withTx({ userId: a.user.id, orgId: a.ctx.orgId }, (tx) =>
      tx.query(`INSERT INTO memberships (id, org_id, user_id, role_id) VALUES ('mem_x', $1, $2, $3)`, [a.ctx.orgId, target.id, id]))).rejects.toBeTruthy()
  })
})
