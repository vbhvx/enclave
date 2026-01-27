import { describe, expect, it } from 'vitest'
import { actorFor, call, newActor } from './helpers'
import { addMember, makeOrg, makeUser, sql, uniq } from '../helpers'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import * as orgs from '@/app/api/v1/orgs/route'
import * as org from '@/app/api/v1/orgs/[orgId]/route'
import * as archive from '@/app/api/v1/orgs/[orgId]/archive/route'
import * as restore from '@/app/api/v1/orgs/[orgId]/restore/route'
import * as members from '@/app/api/v1/orgs/[orgId]/members/route'
import * as member from '@/app/api/v1/orgs/[orgId]/members/[memberId]/route'
import * as invitations from '@/app/api/v1/orgs/[orgId]/invitations/route'
import * as invitation from '@/app/api/v1/orgs/[orgId]/invitations/[id]/route'
import * as resend from '@/app/api/v1/orgs/[orgId]/invitations/[id]/resend/route'
import * as accept from '@/app/api/v1/invitations/accept/route'
import * as roles from '@/app/api/v1/orgs/[orgId]/roles/route'
import * as role from '@/app/api/v1/orgs/[orgId]/roles/[roleId]/route'
import * as rolePerms from '@/app/api/v1/orgs/[orgId]/roles/[roleId]/permissions/route'

/** An org owned by a fresh user plus the session cookies for that owner. */
async function setup() {
  const owner = await makeOrg()
  const actor = await actorFor(owner.user)
  return { ...owner, actor, id: owner.org.id, p: { orgId: owner.org.id } }
}

describe('organizations', () => {
  it('creates an org (201), lists it, and reads it back', async () => {
    const a = await newActor()
    const made = await call(orgs.POST, '/api/v1/orgs', { as: a, body: { name: `Api Org ${uniq()}` } })
    expect(made.status).toBe(201)
    expect(made.json.data.id).toMatch(/^org_/)
    expect(made.headers.get('location')).toBe(`/api/v1/orgs/${made.json.data.id}`)
    const list = await call(orgs.GET, '/api/v1/orgs', { as: a })
    expect(list.json.data.map((o: any) => o.id)).toContain(made.json.data.id)
    const one = await call(org.GET, '/api/v1', { as: a, params: { orgId: made.json.data.id } })
    expect(one.status).toBe(200)
    expect(one.json.data).toMatchObject({ id: made.json.data.id, planKey: 'free', role: { key: 'owner' } })
    expect(one.json.data.permissions).toContain('org.archive')
  })

  it('returns 402 LIMIT_EXCEEDED past five organizations and 403 for an unverified email', async () => {
    const a = await newActor()
    for (let i = 0; i < 5; i++) expect((await call(orgs.POST, '/api/v1/orgs', { as: a, body: { name: `Cap ${i} ${uniq()}` } })).status).toBe(201)
    const sixth = await call(orgs.POST, '/api/v1/orgs', { as: a, body: { name: 'Sixth' } })
    expect(sixth.status).toBe(402)
    expect(sixth.json).toMatchObject({ code: 'LIMIT_EXCEEDED', metric: 'organizations', limit: 5 })
    const unverified = await newActor({ verified: false })
    const r = await call(orgs.POST, '/api/v1/orgs', { as: unverified, body: { name: 'Nope' } })
    expect(r.status).toBe(403)
    expect(r.json.code).toBe('EMAIL_NOT_VERIFIED')
  })

  it('a non-member and a missing org are both 404, never 403', async () => {
    const { p } = await setup()
    const outsider = await newActor()
    const notMember = await call(org.GET, '/api/v1', { as: outsider, params: p })
    const missing = await call(org.GET, '/api/v1', { as: outsider, params: { orgId: 'org_01ZZZZZZZZZZZZZZZZZZZZZZZZ' } })
    expect(notMember.status).toBe(404)
    expect(missing.status).toBe(404)
    expect(notMember.json.code).toBe('NOT_FOUND')
    expect(notMember.json.detail).toBe(missing.json.detail)
    const write = await call(members.GET, '/api/v1', { as: outsider, params: p })
    expect(write.status).toBe(404)
  })

  it('requires the CSRF header for cookie mutations but not for GET', async () => {
    const { actor, p } = await setup()
    const noHeader = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: p, body: { name: 'New' }, csrf: false })
    expect(noHeader.status).toBe(403)
    expect(noHeader.json.detail).toContain('CSRF')
    const wrong = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: p, body: { name: 'New' }, csrf: 'something-else' })
    expect(wrong.status).toBe(403)
    const good = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: p, body: { name: 'Renamed Via Api' } })
    expect(good.status).toBe(200)
    expect(good.json.data.name).toBe('Renamed Via Api')
    expect((await call(org.GET, '/api/v1', { as: actor, params: p })).status).toBe(200)
  })

  it('does not require CSRF for bearer calls and refuses cross-origin cookie requests', async () => {
    const { ctx, actor, p } = await setup()
    const { makeKey } = await import('./helpers')
    const key = await makeKey(ctx, ['members.read', 'boards.create', 'boards.read'])
    const r = await call(members.GET, '/api/v1', { bearer: key, params: p })
    expect(r.status).toBe(200)
    const cross = await call(org.GET, '/api/v1', { as: actor, params: p, headers: { origin: 'https://evil.example' } })
    expect(cross.status).toBe(403)
    expect(cross.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('rejects unknown fields on PATCH and an empty PATCH', async () => {
    const { actor, p } = await setup()
    const unknown = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: p, body: { name: 'X', planId: 'plan_scale' } })
    expect(unknown.status).toBe(422)
    expect(unknown.json.field).toBe('planId')
    const empty = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: p, body: {} })
    expect(empty.status).toBe(422)
  })

  it('changes the slug, answers 409 when it is taken and 422 when reserved', async () => {
    const a = await setup()
    const b = await setup()
    const taken = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: a.actor, params: a.p, body: { slug: b.ctx.orgSlug } })
    expect(taken.status).toBe(409)
    expect(taken.json.code).toBe('SLUG_TAKEN')
    const reserved = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: a.actor, params: a.p, body: { slug: 'admin' } })
    expect(reserved.status).toBe(422)
    expect(reserved.json.code).toBe('SLUG_RESERVED')
    const next = uniq('moved')
    const ok = await call(org.PATCH, '/api/v1', { method: 'PATCH', as: a.actor, params: a.p, body: { slug: next } })
    expect(ok.status).toBe(200)
    expect(ok.json.data.slug).toBe(next)
  })

  it('archives (needs the slug), answers 409 when repeated, and restores', async () => {
    const { actor, ctx, p } = await setup()
    const wrong = await call(archive.POST, '/api/v1', { as: actor, params: p, body: { confirm: 'wrong' } })
    expect(wrong.status).toBe(422)
    const done = await call(archive.POST, '/api/v1', { as: actor, params: p, body: { confirm: ctx.orgSlug } })
    expect(done.status).toBe(200)
    const again = await call(archive.POST, '/api/v1', { as: actor, params: p, body: { confirm: ctx.orgSlug } })
    expect(again.status).toBe(409)
    expect(again.json.code).toBe('INVALID_TRANSITION')
    expect((await call(restore.POST, '/api/v1', { method: 'POST', as: actor, params: p })).status).toBe(200)
    const twice = await call(restore.POST, '/api/v1', { method: 'POST', as: actor, params: p })
    expect(twice.status).toBe(409)
  })
})

describe('members', () => {
  it('lists with keyset pagination (limit, cursor, no duplicates)', async () => {
    const { ctx, actor, p } = await setup()
    for (let i = 0; i < 4; i++) await addMember(ctx)
    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const r = await call(members.GET, '/api/v1', { as: actor, params: p, query: { limit: 2, cursor } })
      expect(r.status).toBe(200)
      expect(r.json.data.length).toBeLessThanOrEqual(2)
      seen.push(...r.json.data.map((m: any) => m.id))
      cursor = r.json.meta.nextCursor ?? undefined
      pages++
    } while (cursor && pages < 10)
    expect(seen.length).toBe(5)
    expect(new Set(seen).size).toBe(5)
    expect(pages).toBe(3)
    const bad = await call(members.GET, '/api/v1', { as: actor, params: p, query: { cursor: 'garbage' } })
    expect(bad.status).toBe(422)
    const unknown = await call(members.GET, '/api/v1', { as: actor, params: p, query: { sort: 'name' } })
    expect(unknown.status).toBe(422)
  })

  it('changes a role, enforces the role ceiling, and protects the last owner', async () => {
    const { ctx, actor, p } = await setup()
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    const bob = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const up = await call(member.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: { ...p, memberId: bob.ctx.membershipId }, body: { roleId: SYSTEM_ROLE_IDS.viewer } })
    expect(up.status).toBe(200)
    expect(up.json.data.roleKey).toBe('viewer')
    // an admin cannot promote to owner
    const adminActor = await actorFor(admin.user)
    const ceiling = await call(member.PATCH, '/api/v1', { method: 'PATCH', as: adminActor, params: { ...p, memberId: bob.ctx.membershipId }, body: { roleId: SYSTEM_ROLE_IDS.owner } })
    expect(ceiling.status).toBe(403)
    expect(ceiling.json.code).toBe('ROLE_CEILING')
    // stale version
    const stale = await call(member.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: { ...p, memberId: bob.ctx.membershipId }, body: { roleId: SYSTEM_ROLE_IDS.member, expectedVersion: 1 } })
    expect(stale.status).toBe(409)
    expect(stale.json.code).toBe('VERSION_CONFLICT')
    // the sole owner cannot leave
    const last = await call(member.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: { ...p, memberId: ctx.membershipId } })
    expect(last.status).toBe(409)
    expect(last.json.code).toBe('LAST_OWNER')
  })

  it('removes a member (204) and a plain member cannot (403)', async () => {
    const { ctx, actor, p } = await setup()
    const a = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const b = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const memberActor = await actorFor(a.user)
    const denied = await call(member.DELETE, '/api/v1', { method: 'DELETE', as: memberActor, params: { ...p, memberId: b.ctx.membershipId } })
    expect(denied.status).toBe(403)
    expect(denied.json).toMatchObject({ code: 'FORBIDDEN', permission: 'members.remove' })
    const ok = await call(member.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: { ...p, memberId: b.ctx.membershipId } })
    expect(ok.status).toBe(204)
    expect(ok.text).toBe('')
    const [row] = await sql(`SELECT count(*)::int AS n FROM memberships WHERE id = $1`, [b.ctx.membershipId])
    expect(row.n).toBe(0)
  })
})

describe('invitations over the API', () => {
  it('create -> accept (as the invitee) -> member list, with 409 on a duplicate and 403 for members', async () => {
    const { ctx, actor, p } = await setup()
    const invitee = await makeUser()
    const created = await call(invitations.POST, '/api/v1', { as: actor, params: p, body: { email: invitee.email, roleId: SYSTEM_ROLE_IDS.member } })
    expect(created.status).toBe(201)
    expect(created.json.data.link).toContain('/invite/')
    const dup = await call(invitations.POST, '/api/v1', { as: actor, params: p, body: { email: invitee.email, roleId: SYSTEM_ROLE_IDS.member } })
    expect(dup.status).toBe(409)
    expect(dup.json.code).toBe('PENDING_EXISTS')
    const pending = await call(invitations.GET, '/api/v1', { as: actor, params: p, query: { status: 'pending' } })
    expect(pending.json.data.map((i: any) => i.email)).toContain(invitee.email)

    const token = created.json.data.link.split('/invite/')[1]
    const inviteeActor = await actorFor(invitee)
    const wrongUser = await call(accept.POST, '/api/v1/invitations/accept', { as: await newActor(), body: { token } })
    expect(wrongUser.status).toBe(403)
    expect(wrongUser.json.code).toBe('EMAIL_MISMATCH')
    const done = await call(accept.POST, '/api/v1/invitations/accept', { as: inviteeActor, body: { token } })
    expect(done.status).toBe(200)
    expect(done.json.data).toMatchObject({ orgId: ctx.orgId, orgSlug: ctx.orgSlug })
    const used = await call(accept.POST, '/api/v1/invitations/accept', { as: inviteeActor, body: { token } })
    expect(used.status).toBe(409)
    const list = await call(members.GET, '/api/v1', { as: inviteeActor, params: p })
    expect(list.status).toBe(200)
    expect(list.json.data.map((m: any) => m.email)).toContain(invitee.email)
    // a plain member may not invite
    const denied = await call(invitations.GET, '/api/v1', { as: inviteeActor, params: p })
    expect(denied.status).toBe(403)
  })

  it('resends (409 when not pending) and revokes (204, then 404)', async () => {
    const { ctx, actor, p } = await setup()
    const inv = await call(invitations.POST, '/api/v1', { as: actor, params: p, body: { email: `${uniq('r')}@example.test`, roleId: SYSTEM_ROLE_IDS.viewer } })
    const id = inv.json.data.id
    await sql(`UPDATE invitations SET last_sent_at = now() - interval '5 minutes' WHERE id = $1`, [id])
    const re = await call(resend.POST, '/api/v1', { method: 'POST', as: actor, params: { ...p, id } })
    expect(re.status).toBe(200)
    expect(re.json.data.link).toContain('/invite/')
    expect((await call(invitation.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: { ...p, id } })).status).toBe(204)
    const gone = await call(invitation.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: { ...p, id } })
    expect(gone.status).toBe(404)
    const notPending = await call(resend.POST, '/api/v1', { method: 'POST', as: actor, params: { ...p, id } })
    expect(notPending.status).toBe(409)
    void ctx
  })
})

describe('roles', () => {
  it('creates a custom role, reads and replaces its permissions, deletes it', async () => {
    const { actor, p } = await setup()
    const made = await call(roles.POST, '/api/v1', { as: actor, params: p, body: { name: 'Auditor', permissions: ['audit.read', 'members.read'] } })
    expect(made.status).toBe(201)
    const roleId = made.json.data.id
    const rp = { ...p, roleId }
    const get = await call(rolePerms.GET, '/api/v1', { as: actor, params: rp })
    expect(get.json.data.permissions).toEqual(['audit.read', 'members.read'])
    const put = await call(rolePerms.PUT, '/api/v1', { method: 'PUT', as: actor, params: rp, body: { permissions: ['audit.read'] } })
    expect(put.status).toBe(200)
    expect(put.json.data.permissions).toEqual(['audit.read'])
    const bad = await call(rolePerms.PUT, '/api/v1', { method: 'PUT', as: actor, params: rp, body: { permissions: ['everything'] } })
    expect(bad.status).toBe(422)
    const list = await call(roles.GET, '/api/v1', { as: actor, params: p })
    expect(list.json.data.map((r: any) => r.id)).toContain(roleId)
    expect((await call(role.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: rp })).status).toBe(204)
    expect((await call(rolePerms.GET, '/api/v1', { as: actor, params: rp })).status).toBe(404)
  })

  it('refuses to edit or delete built-in roles (409) and denies plain members (403)', async () => {
    const { ctx, actor, p } = await setup()
    const sys = await call(rolePerms.PUT, '/api/v1', { method: 'PUT', as: actor, params: { ...p, roleId: SYSTEM_ROLE_IDS.viewer }, body: { permissions: ['boards.read'] } })
    expect(sys.status).toBe(409)
    expect(sys.json.code).toBe('SYSTEM_ROLE')
    const del = await call(role.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: { ...p, roleId: SYSTEM_ROLE_IDS.viewer } })
    expect(del.status).toBe(409)
    const m = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const denied = await call(roles.POST, '/api/v1', { as: await actorFor(m.user), params: p, body: { name: 'X', permissions: [] } })
    expect(denied.status).toBe(403)
    expect(denied.json.code).toBe('FORBIDDEN')
  })
})
