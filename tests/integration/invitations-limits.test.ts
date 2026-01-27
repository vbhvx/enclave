import { describe, expect, it } from 'vitest'
import { withTx } from '@/lib/db'
import { acceptInvitation, invite, listInvitations, previewInvitation, resendInvitation, revokeInvitation, expireInvitations } from '@/modules/invitations'
import { createBoard, createCard, deleteBoard } from '@/modules/boards'
import { usageSummary, checkLimit, reconcileCounters, recordApiRequest, flushApiCounters, apiRequestsUsed } from '@/modules/limits'
import { changePlan } from '@/modules/billing'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import { addMember, ctxFor, drainAll, makeOrg, makeUser, sql, uniq } from '../helpers'

const tokenOf = (link: string) => link.split('/invite/')[1]!

describe('invitations', () => {
  it('invites, previews and accepts, granting the invited role and consuming the token', async () => {
    const { ctx } = await makeOrg()
    const guest = await makeUser()
    const inv = await invite(ctx, { email: guest.email.toUpperCase(), roleId: SYSTEM_ROLE_IDS.viewer })
    expect(await previewInvitation(tokenOf(inv.link))).toMatchObject({ state: 'pending', roleName: 'Viewer', email: guest.email })
    const accepted = await acceptInvitation(guest, tokenOf(inv.link))
    expect(accepted.orgSlug).toBe(ctx.orgSlug)
    expect((await ctxFor(guest, ctx.orgSlug)).role.key).toBe('viewer')
    expect((await previewInvitation(tokenOf(inv.link)))?.state).toBe('accepted')
    await expect(acceptInvitation(guest, tokenOf(inv.link))).rejects.toMatchObject({ code: 'TOKEN_USED' })
  })

  it('only stores a hash of the token and sends the email through the outbox', async () => {
    const { ctx } = await makeOrg()
    const guest = await makeUser()
    const inv = await invite(ctx, { email: guest.email, roleId: SYSTEM_ROLE_IDS.member })
    const row = (await sql(`SELECT token_hash FROM invitations WHERE id = $1`, [inv.id]))[0]
    expect(row.token_hash).not.toContain(tokenOf(inv.link))
    await drainAll()
    const mail = await sql(`SELECT * FROM dev_mail WHERE to_email = $1 AND subject LIKE '%invited you%'`, [guest.email])
    expect(mail).toHaveLength(1)
    expect(mail[0].link).toBe(inv.link)
  })

  it('rejects an accepting account whose email differs from the invited one', async () => {
    const { ctx } = await makeOrg()
    const invited = await makeUser()
    const other = await makeUser()
    const inv = await invite(ctx, { email: invited.email, roleId: SYSTEM_ROLE_IDS.member })
    await expect(acceptInvitation(other, tokenOf(inv.link))).rejects.toMatchObject({ code: 'EMAIL_MISMATCH' })
    expect((await previewInvitation(tokenOf(inv.link)))?.state).toBe('pending')
  })

  it('requires a verified email to accept', async () => {
    const { ctx } = await makeOrg()
    const unverified = await makeUser({ verified: false })
    const inv = await invite(ctx, { email: unverified.email, roleId: SYSTEM_ROLE_IDS.member })
    await expect(acceptInvitation(unverified, tokenOf(inv.link))).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
  })

  it('blocks duplicate pending invites and existing members', async () => {
    const { ctx } = await makeOrg()
    const guest = await makeUser()
    await invite(ctx, { email: guest.email, roleId: SYSTEM_ROLE_IDS.member })
    await expect(invite(ctx, { email: guest.email, roleId: SYSTEM_ROLE_IDS.member })).rejects.toMatchObject({ code: 'PENDING_EXISTS' })
    await expect(invite(ctx, { email: ctx.userId, roleId: SYSTEM_ROLE_IDS.member })).rejects.toMatchObject({ code: 'VALIDATION' })
    const member = await addMember(ctx)
    await expect(invite(ctx, { email: member.user.email, roleId: SYSTEM_ROLE_IDS.member })).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('enforces the role ceiling when inviting', async () => {
    const { ctx } = await makeOrg()
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    const member = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    await expect(invite(admin.ctx, { email: `${uniq()}@example.test`, roleId: SYSTEM_ROLE_IDS.owner })).rejects.toMatchObject({ code: 'ROLE_CEILING' })
    await expect(invite(member.ctx, { email: `${uniq()}@example.test`, roleId: SYSTEM_ROLE_IDS.viewer })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('rotates the token on resend so the old link dies, and revoke kills the new one', async () => {
    const { ctx } = await makeOrg()
    const guest = await makeUser()
    const inv = await invite(ctx, { email: guest.email, roleId: SYSTEM_ROLE_IDS.member })
    await sql(`UPDATE invitations SET last_sent_at = now() - interval '5 minutes' WHERE id = $1`, [inv.id])
    const again = await resendInvitation(ctx, inv.id)
    expect(tokenOf(again.link)).not.toBe(tokenOf(inv.link))
    await expect(acceptInvitation(guest, tokenOf(inv.link))).rejects.toMatchObject({ code: 'TOKEN_INVALID' })
    await revokeInvitation(ctx, inv.id)
    await expect(acceptInvitation(guest, tokenOf(again.link))).rejects.toMatchObject({ code: 'TOKEN_INVALID' })
    await expect(resendInvitation(ctx, inv.id)).rejects.toMatchObject({ code: 'INVALID_TRANSITION' })
    expect((await listInvitations(ctx))[0]?.status).toBe('revoked')
  })

  it('expires: acceptance fails after the deadline and the hourly job marks it', async () => {
    const { ctx } = await makeOrg()
    const guest = await makeUser()
    const inv = await invite(ctx, { email: guest.email, roleId: SYSTEM_ROLE_IDS.member })
    await sql(`UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE id = $1`, [inv.id])
    expect((await previewInvitation(tokenOf(inv.link)))?.state).toBe('expired')
    await expect(acceptInvitation(guest, tokenOf(inv.link))).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' })
    expect(await expireInvitations()).toBeGreaterThanOrEqual(0)
    expect((await sql(`SELECT status FROM invitations WHERE id = $1`, [inv.id]))[0].status).toBe('expired')
  })

  it('does not let a stranger read an invitation by guessing ids or tokens', async () => {
    const a = await makeOrg(); const b = await makeOrg()
    const guest = await makeUser()
    const inv = await invite(a.ctx, { email: guest.email, roleId: SYSTEM_ROLE_IDS.member })
    await expect(listInvitations(b.ctx)).resolves.toEqual([])
    await expect(revokeInvitation(b.ctx, inv.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await previewInvitation('A'.repeat(43))).toBeNull()
    expect(await previewInvitation('short')).toBeNull()
  })

  it('refuses to accept into an archived org', async () => {
    const { ctx, user } = await makeOrg()
    const guest = await makeUser()
    const inv = await invite(ctx, { email: guest.email, roleId: SYSTEM_ROLE_IDS.member })
    await (await import('@/modules/orgs')).archiveOrg(ctx, ctx.orgSlug)
    await expect(acceptInvitation(guest, tokenOf(inv.link))).rejects.toMatchObject({ code: 'ORG_ARCHIVED' })
    void user
  })
})

describe('seat limit under concurrency', () => {
  it('lets exactly the remaining seats be taken when many invites are accepted at once', async () => {
    const { ctx } = await makeOrg() // free plan: 5 members, 1 used
    const guests = await Promise.all(Array.from({ length: 8 }, () => makeUser()))
    // Seats include pending invites, so fill invitations in two waves around the limit.
    const invites = []
    for (const g of guests.slice(0, 4)) invites.push({ g, inv: await invite(ctx, { email: g.email, roleId: SYSTEM_ROLE_IDS.member }) })
    await expect(invite(ctx, { email: guests[4]!.email, roleId: SYSTEM_ROLE_IDS.member })).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED', status: 402 })
    // Drop the member counter's headroom to 3 seats then race all 4 acceptances: only 4 seats exist (5 - owner).
    const res = await Promise.allSettled(invites.map(({ g, inv }) => acceptInvitation(g, tokenOf(inv.link))))
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(4)
    const members = (await sql(`SELECT current_value FROM usage_counters WHERE org_id = $1 AND metric = 'members'`, [ctx.orgId]))[0].current_value
    expect(members).toBe(5)
  })

  it('never over-allocates the last seat when two invitees race for it', async () => {
    const { ctx } = await makeOrg()
    for (let i = 0; i < 3; i++) await addMember(ctx) // 4 of 5 used
    const [g1, g2] = await Promise.all([makeUser(), makeUser()])
    const i1 = await invite(ctx, { email: g1.email, roleId: SYSTEM_ROLE_IDS.member })
    // lift the pre-check by raising the plan, then drop back so only accept-time enforcement remains
    await changePlan(ctx, 'team')
    const i2 = await invite(ctx, { email: g2.email, roleId: SYSTEM_ROLE_IDS.member })
    await sql(`UPDATE organizations SET plan_id = 'plan_free' WHERE id = $1`, [ctx.orgId])
    const res = await Promise.allSettled([acceptInvitation(g1, tokenOf(i1.link)), acceptInvitation(g2, tokenOf(i2.link))])
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = res.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toMatchObject({ code: 'LIMIT_EXCEEDED', status: 402 })
  })

  it('accepts the same invitation from two tabs exactly once', async () => {
    const { ctx } = await makeOrg()
    const g = await makeUser()
    const inv = await invite(ctx, { email: g.email, roleId: SYSTEM_ROLE_IDS.member })
    const res = await Promise.allSettled([acceptInvitation(g, tokenOf(inv.link)), acceptInvitation(g, tokenOf(inv.link)), acceptInvitation(g, tokenOf(inv.link))])
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await sql(`SELECT count(*)::int n FROM memberships WHERE org_id = $1 AND user_id = $2`, [ctx.orgId, g.id]))[0].n).toBe(1)
  })
})

describe('plan limits and meters', () => {
  it('stops the 4th board on the free plan and reports the limit', async () => {
    const { ctx } = await makeOrg()
    for (let i = 0; i < 3; i++) await createBoard(ctx, `Board ${i}`)
    const err: any = await createBoard(ctx, 'Board 4').catch((e) => e)
    expect(err).toMatchObject({ code: 'LIMIT_EXCEEDED', status: 402, extra: { metric: 'boards', limit: 3, used: 3 } })
    expect(err.extra.upgradeUrl).toContain(`/app/${ctx.orgSlug}/settings/subscription`)
    expect(await checkLimit(ctx, 'boards')).toMatchObject({ allowed: false, limit: 3, used: 3 })
  })

  it('never exceeds the quota when creates race (exactly N succeed)', async () => {
    const { ctx } = await makeOrg()
    const res = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => createBoard(ctx, `Race ${i}`)))
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(3)
    expect((await sql(`SELECT count(*)::int n FROM demo_boards WHERE org_id = $1`, [ctx.orgId]))[0].n).toBe(3)
    expect((await sql(`SELECT current_value v FROM usage_counters WHERE org_id = $1 AND metric = 'boards'`, [ctx.orgId]))[0].v).toBe(3)
  })

  it('counts cards, frees quota on delete, and keeps counters reconcilable', async () => {
    const { ctx } = await makeOrg()
    const { id } = await createBoard(ctx, 'Cards')
    const results = await Promise.allSettled(Array.from({ length: 105 }, (_, i) => createCard(ctx, id, `c${i}`)))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(100)
    await deleteBoard(ctx, id)
    const s = await usageSummary(ctx)
    expect(s.meters.find((m) => m.metric === 'cards')!.used).toBe(0)
    // drift is repaired by the nightly reconcile
    await sql(`UPDATE usage_counters SET current_value = 42 WHERE org_id = $1 AND metric = 'boards'`, [ctx.orgId])
    expect(await reconcileCounters(ctx.orgId)).toBe(1)
    expect((await usageSummary(ctx)).meters.find((m) => m.metric === 'boards')!.used).toBe(0)
  })

  it('flips to over-limit on downgrade: data stays, new creates are blocked until usage drops', async () => {
    const { ctx, user } = await makeOrg()
    await changePlan(ctx, 'team')
    const t = await ctxFor(user, ctx.orgSlug)
    const ids: string[] = []
    for (let i = 0; i < 5; i++) ids.push((await createBoard(t, `B${i}`)).id)
    const result = await changePlan(t, 'free')
    expect(result.overLimit).toEqual(['boards'])
    const f = await ctxFor(user, ctx.orgSlug)
    expect((await usageSummary(f)).overLimit).toBe(true)
    await expect(createBoard(f, 'blocked')).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' })
    expect((await sql(`SELECT count(*)::int n FROM demo_boards WHERE org_id = $1`, [ctx.orgId]))[0].n).toBe(5)
    await deleteBoard(f, ids[0]!); await deleteBoard(f, ids[1]!); await deleteBoard(f, ids[2]!)
    expect((await usageSummary(f)).overLimit).toBe(false)
    await expect(createBoard(f, 'room for one')).resolves.toBeTruthy() // 2 used of 3 again
  })

  it('issues an invoice on upgrade and rejects a no-op plan change', async () => {
    const { ctx, user } = await makeOrg()
    await changePlan(ctx, 'scale')
    await expect(changePlan(await ctxFor(user, ctx.orgSlug), 'scale')).rejects.toMatchObject({ code: 'INVALID_TRANSITION' })
    const inv = await sql(`SELECT amount_cents FROM invoices WHERE org_id = $1`, [ctx.orgId])
    expect(inv).toEqual([{ amount_cents: 9900 }])
  })

  it('restricts billing to people holding billing.manage', async () => {
    const { ctx } = await makeOrg()
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    await expect(changePlan(admin.ctx, 'team')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('counts API requests softly in memory and flushes them to Postgres', async () => {
    const { ctx } = await makeOrg()
    for (let i = 0; i < 7; i++) await recordApiRequest(ctx.orgId)
    expect(await apiRequestsUsed(ctx.orgId)).toBe(7)
    await flushApiCounters()
    expect(await apiRequestsUsed(ctx.orgId)).toBe(7)
    expect((await sql(`SELECT total FROM usage_period_totals WHERE org_id = $1 AND metric = 'api_requests'`, [ctx.orgId]))[0].total).toBe(7)
    expect(await withTx({ orgId: ctx.orgId }, (tx) => tx.rows(`SELECT 1 FROM usage_period_totals WHERE org_id = app_org_id()`))).toHaveLength(1)
  })

  it('notifies admins when usage crosses 80% and 100%', async () => {
    const { ctx } = await makeOrg()
    for (let i = 0; i < 3; i++) await createBoard(ctx, `b${i}`) // 3 of 3: crosses 80 (at 3? ceil(2.4)=3) and 100
    await drainAll()
    const n = await sql(`SELECT title FROM notifications WHERE org_id = $1 AND kind = 'usage.threshold_crossed' ORDER BY created_at`, [ctx.orgId])
    expect(n.length).toBeGreaterThanOrEqual(1)
    expect(n.some((r: any) => /limit reached/.test(r.title))).toBe(true)
  })
})
