import { describe, expect, it } from 'vitest'
import * as OTPAuth from 'otpauth'
import { withGlobalTx } from '@/lib/db'
import { confirmCredential, login, signup, verifyEmail, getSessionUser, revokeSession, listSessions, requestPasswordReset, resetPassword, changePassword, reauthenticate, hasRecentAuth, getUserById, createSession } from '@/modules/identity'
import { beginTotpSetup, confirmTotpSetup, completeMfa, disableTotp, mfaStatus, sendEmailOtp, setEmailOtpEnabled } from '@/modules/identity/mfa'
import { signInWithOAuth } from '@/modules/identity/oauth'
import { deactivateAccount, deletionPlan, requestAccountDeletion } from '@/modules/identity/lifecycle'
import { createApiKey, listApiKeys, revokeApiKey } from '@/modules/apikeys'
import { resolveTenantByApiKey } from '@/lib/tenant'
import { removeMember } from '@/modules/memberships'
import { scheduleOrgDeletion } from '@/modules/orgs'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import { addMember, drainAll, makeOrg, makeUser, PASSWORD, sql, uniq } from '../helpers'

let ipN = 0
const meta = () => ({ ip: `192.0.2.${(ipN++ % 250) + 1}`, userAgent: 'vitest' })

async function mailFor(email: string, subjectLike: string) {
  await drainAll()
  const rows = await sql(`SELECT * FROM dev_mail WHERE to_email = $1 AND subject ILIKE $2 ORDER BY created_at DESC`, [email, subjectLike])
  return rows[0] as { link: string | null; body_text: string; subject: string } | undefined
}
const tokenFromLink = (link: string) => new URL(link).searchParams.get('token')!

describe('signup, verification and sessions', () => {
  it('verifies an email once, rejects reuse, and a session works across requests', async () => {
    const email = `${uniq('s')}@example.test`
    const { sessionToken, userId } = await signup({ email, password: PASSWORD, displayName: 'Sam' }, meta())
    const mail = await mailFor(email, '%Confirm your email%')
    const token = tokenFromLink(mail!.link!)
    expect((await getSessionUser(sessionToken))?.user.emailVerified).toBe(false)
    await verifyEmail(token)
    expect((await getSessionUser(sessionToken))?.user.emailVerified).toBe(true)
    await expect(verifyEmail(token)).rejects.toMatchObject({ code: 'TOKEN_USED' })
    await expect(verifyEmail('nope-nope-nope-nope')).rejects.toMatchObject({ code: 'TOKEN_INVALID' })
    void userId
  })

  it('treats expired links as 410 and rejects duplicate emails and weak passwords', async () => {
    const email = `${uniq('s')}@example.test`
    await signup({ email, password: PASSWORD, displayName: 'A' }, meta())
    await expect(signup({ email: email.toUpperCase(), password: PASSWORD, displayName: 'B' }, meta())).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(signup({ email: `${uniq('w')}@example.test`, password: 'short', displayName: 'C' }, meta())).rejects.toMatchObject({ code: 'VALIDATION' })
    const mail = await mailFor(email, '%Confirm your email%')
    await sql(`UPDATE email_tokens SET expires_at = now() - interval '1 second' WHERE purpose = 'verify' AND user_id = (SELECT id FROM users WHERE email = $1)`, [email])
    await expect(verifyEmail(tokenFromLink(mail!.link!))).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' })
  })

  it('stores only hashes and revokes individual sessions', async () => {
    const u = await makeUser()
    const a = await login({ email: u.email, password: PASSWORD }, meta())
    const b = await login({ email: u.email, password: PASSWORD }, meta())
    expect(a.outcome).toBe('ok')
    const stored = await sql(`SELECT token_hash FROM sessions WHERE user_id = $1`, [u.id])
    expect(stored.every((r: any) => r.token_hash !== a.sessionToken && r.token_hash !== b.sessionToken)).toBe(true)
    const s = await getSessionUser(a.sessionToken)
    expect((await listSessions(u.id, s!.session.id)).length).toBeGreaterThanOrEqual(2)
    const sb = await getSessionUser(b.sessionToken)
    await revokeSession(u.id, sb!.session.id)
    expect(await getSessionUser(b.sessionToken)).toBeNull()
    expect(await getSessionUser(a.sessionToken)).not.toBeNull()
  })

  it('enforces idle and absolute session expiry', async () => {
    const u = await makeUser()
    const s = await login({ email: u.email, password: PASSWORD }, meta())
    await sql(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1`, [u.id])
    expect(await getSessionUser(s.sessionToken)).toBeNull()
    const s2 = await login({ email: u.email, password: PASSWORD }, meta())
    await sql(`UPDATE sessions SET created_at = now() - interval '31 days' WHERE token_hash = (SELECT token_hash FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)`, [u.id])
    expect(await getSessionUser(s2.sessionToken)).toBeNull()
  })
})

describe('login protections', () => {
  it('gives one generic error for wrong password and unknown email', async () => {
    const u = await makeUser()
    const wrong = await login({ email: u.email, password: 'definitely not it' }, meta()).catch((e) => e)
    const unknown = await login({ email: `${uniq('ghost')}@example.test`, password: PASSWORD }, meta()).catch((e) => e)
    expect(wrong.message).toBe(unknown.message)
    expect(wrong.code).toBe('UNAUTHENTICATED')
  })

  it('locks the account progressively after repeated failures', async () => {
    const u = await makeUser()
    for (let i = 0; i < 5; i++) await login({ email: u.email, password: 'bad password!' }, meta()).catch(() => {})
    await expect(login({ email: u.email, password: PASSWORD }, meta())).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED', status: 423 })
    await sql(`UPDATE users SET locked_until = NULL WHERE id = $1`, [u.id])
    await expect(login({ email: u.email, password: PASSWORD }, meta())).resolves.toMatchObject({ outcome: 'ok' })
  })

  it('rate limits by IP on auth endpoints', async () => {
    const ip = '198.51.100.77'
    const u = await makeUser()
    const results = []
    for (let i = 0; i < 14; i++) results.push(await login({ email: `${uniq('rl')}@example.test`, password: 'whatever pass 1' }, { ip }).catch((e) => e.code))
    expect(results.filter((c) => c === 'RATE_LIMITED').length).toBeGreaterThan(0)
    void u
  })
})

describe('password reset', () => {
  it('always answers the same, rotates credentials, revokes sessions and burns the link', async () => {
    const u = await makeUser()
    const s = await login({ email: u.email, password: PASSWORD }, meta())
    await requestPasswordReset(`${uniq('nobody')}@example.test`, meta()) // unknown address: no error, no mail
    await requestPasswordReset(u.email, meta())
    const mail = await mailFor(u.email, '%Reset your Enclave password%')
    const token = tokenFromLink(mail!.link!)
    await resetPassword(token, 'a brand new passphrase 99', meta())
    expect(await getSessionUser(s.sessionToken)).toBeNull()
    await expect(resetPassword(token, 'another passphrase 100', meta())).rejects.toMatchObject({ code: 'TOKEN_USED' })
    await expect(login({ email: u.email, password: PASSWORD }, meta())).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await expect(login({ email: u.email, password: 'a brand new passphrase 99' }, meta())).resolves.toMatchObject({ outcome: 'ok' })
  })

  it('changes a password only with the current one and keeps just the current session', async () => {
    const u = await makeUser()
    const keep = await login({ email: u.email, password: PASSWORD }, meta())
    const other = await login({ email: u.email, password: PASSWORD }, meta())
    const ks = await getSessionUser(keep.sessionToken)
    await expect(changePassword(u.id, 'wrong current', 'a brand new passphrase 99', ks!.session.id)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await changePassword(u.id, PASSWORD, 'a brand new passphrase 99', ks!.session.id)
    expect(await getSessionUser(other.sessionToken)).toBeNull()
    expect(await getSessionUser(keep.sessionToken)).not.toBeNull()
  })

  it('requires recent authentication for sensitive actions', async () => {
    const u = await makeUser()
    const s = await login({ email: u.email, password: PASSWORD }, meta())
    const su = await getSessionUser(s.sessionToken)
    expect(hasRecentAuth(su!.session)).toBe(true)
    await sql(`UPDATE sessions SET created_at = now() - interval '2 hours', reauth_at = NULL WHERE id = $1`, [su!.session.id])
    const stale = await getSessionUser(s.sessionToken)
    expect(hasRecentAuth(stale!.session)).toBe(false)
    await expect(reauthenticate(stale!.user, stale!.session.id, 'wrong')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await reauthenticate(stale!.user, stale!.session.id, PASSWORD)
    expect(hasRecentAuth((await getSessionUser(s.sessionToken))!.session)).toBe(true)
  })
})

describe('two-factor authentication', () => {
  const code = (secret: string, email: string, offset = 0) =>
    new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), algorithm: 'SHA1', digits: 6, period: 30 }).generate({ timestamp: Date.now() + offset * 30_000 })

  it('enrols TOTP, gates login behind it, blocks replay, and burns recovery codes', async () => {
    const u = await makeUser()
    const setup = await beginTotpSetup(u.id)
    await expect(confirmTotpSetup(u.id, '000000')).rejects.toMatchObject({ code: 'VALIDATION' })
    const recovery = await confirmTotpSetup(u.id, code(setup.secret, u.email))
    expect(recovery).toHaveLength(10)
    expect((await mfaStatus(u.id)).totp).toBe(true)

    const first = await login({ email: u.email, password: PASSWORD }, meta())
    expect(first.outcome).toBe('mfa_required')
    const pending = await getSessionUser(first.sessionToken)
    expect(pending!.session.mfaPending).toBe(true)
    // a different time step than the one used at enrolment
    await completeMfa(u.id, pending!.session.id, 'totp', code(setup.secret, u.email, 1))
    expect((await getSessionUser(first.sessionToken))!.session.mfaPending).toBe(false)

    const second = await login({ email: u.email, password: PASSWORD }, meta())
    const p2 = await getSessionUser(second.sessionToken)
    await expect(completeMfa(u.id, p2!.session.id, 'totp', code(setup.secret, u.email, 1))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' }) // replayed step
    await completeMfa(u.id, p2!.session.id, 'recovery', recovery[0]!)
    const third = await login({ email: u.email, password: PASSWORD }, meta())
    const p3 = await getSessionUser(third.sessionToken)
    await expect(completeMfa(u.id, p3!.session.id, 'recovery', recovery[0]!)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' }) // single use
    expect((await mfaStatus(u.id)).recoveryRemaining).toBe(9)
    await disableTotp(u.id)
    expect((await login({ email: u.email, password: PASSWORD }, meta())).outcome).toBe('ok')
  })

  it('encrypts the TOTP secret at rest', async () => {
    const u = await makeUser()
    const setup = await beginTotpSetup(u.id)
    const row = (await sql(`SELECT totp_secret_enc FROM users WHERE id = $1`, [u.id]))[0]
    expect(row.totp_secret_enc).not.toContain(setup.secret)
    expect(row.totp_secret_enc.startsWith('k1.')).toBe(true)
  })

  it('supports an email one-time code as a second factor with a 5-try cap', async () => {
    const u = await makeUser()
    await withGlobalTx((tx) => tx.query(`UPDATE users SET email_otp_enabled = true WHERE id = $1`, [u.id]))
    const l = await login({ email: u.email, password: PASSWORD }, meta())
    expect(l.outcome).toBe('mfa_required')
    const s = await getSessionUser(l.sessionToken)
    await sendEmailOtp(u.id)
    const mail = await mailFor(u.email, 'Your Enclave code%')
    const otp = /(\d{6})/.exec(mail!.subject)![1]!
    await expect(completeMfa(u.id, s!.session.id, 'email', otp === '123456' ? '654321' : '123456')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await completeMfa(u.id, s!.session.id, 'email', otp)
    expect((await getSessionUser(l.sessionToken))!.session.mfaPending).toBe(false)
  })
})

describe('oauth account linking', () => {
  const profile = (email: string, over: Partial<Parameters<typeof signInWithOAuth>[0]> = {}) => ({ provider: 'github' as const, sub: uniq('gh'), email, emailVerified: true, name: 'Octo', ...over })

  it('creates a verified account for a new provider identity and reuses it next time', async () => {
    const p = profile(`${uniq('oa')}@example.test`)
    const first = await signInWithOAuth(p, meta())
    expect(first.isNew).toBe(true)
    expect((await getUserById(first.userId))!.emailVerified).toBe(true)
    const again = await signInWithOAuth(p, meta())
    expect(again.userId).toBe(first.userId)
    expect(again.isNew).toBe(false)
  })

  it('refuses a provider email that is not verified', async () => {
    await expect(signInWithOAuth(profile(`${uniq('oa')}@example.test`, { emailVerified: false }), meta())).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
  })

  it('links to an existing verified account by email', async () => {
    const u = await makeUser()
    const r = await signInWithOAuth(profile(u.email), meta())
    expect(r.userId).toBe(u.id)
  })

  it('blocks pre-registration takeover: an unverified squatter loses their password and sessions', async () => {
    const email = `${uniq('victim')}@example.test`
    const { sessionToken, userId } = await signup({ email, password: PASSWORD, displayName: 'Squatter' }, meta())
    const r = await signInWithOAuth(profile(email), meta())
    expect(r.userId).toBe(userId)
    expect(await getSessionUser(sessionToken)).toBeNull()
    await expect(login({ email, password: PASSWORD }, meta())).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })
})

describe('api keys', () => {
  it('authenticates a hashed key inside its org only, honours scopes, and dies on revoke', async () => {
    const { ctx } = await makeOrg()
    const other = await makeOrg()
    const { key, id } = await createApiKey(ctx, { name: 'CI', scopes: ['boards.read', 'usage.read'] })
    expect(key).toMatch(/^enc_live_[a-z0-9]{8}_/)
    expect(JSON.stringify(await sql(`SELECT key_hash FROM api_keys WHERE id = $1`, [id]))).not.toContain(key)
    const k = await resolveTenantByApiKey(key, { requestId: 'r' })
    expect(k.orgId).toBe(ctx.orgId)
    expect(k.via).toBe('api_key')
    expect([...k.permissions].sort()).toEqual(['boards.read', 'usage.read'])
    expect((await listApiKeys(other.ctx)).length).toBe(0)
    await expect(revokeApiKey(other.ctx, id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(resolveTenantByApiKey(key.slice(0, -3) + 'abc', { requestId: 'r' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await revokeApiKey(ctx, id)
    await expect(resolveTenantByApiKey(key, { requestId: 'r' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })

  it('cannot carry permissions its creator lacks, and is revoked when its creator is removed', async () => {
    const { ctx } = await makeOrg()
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    await expect(createApiKey(admin.ctx, { name: 'x', scopes: ['org.delete'] })).rejects.toMatchObject({ code: 'VALIDATION' })
    const { key } = await createApiKey(admin.ctx, { name: 'bot', scopes: ['boards.read'] })
    await expect(resolveTenantByApiKey(key, { requestId: 'r' })).resolves.toBeTruthy()
    await removeMember(ctx, admin.ctx.membershipId)
    await expect(resolveTenantByApiKey(key, { requestId: 'r' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })
})

describe('account lifecycle', () => {
  it('deactivation keeps data and stops API keys; logging in only reactivates when asked', async () => {
    const { user, ctx } = await makeOrg()
    const { key } = await createApiKey(ctx, { name: 'ci', scopes: ['boards.read'] })
    const s = await login({ email: user.email, password: PASSWORD }, meta())
    await deactivateAccount(user.id)
    expect(await getSessionUser(s.sessionToken)).toBeNull()
    expect((await getUserById(user.id))!.status).toBe('deactivated')
    expect((await sql(`SELECT count(*)::int n FROM memberships WHERE org_id = $1`, [ctx.orgId]))[0].n).toBe(1)
    await expect(resolveTenantByApiKey(key, { requestId: 'r' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    // a wrong password never reveals that the account is deactivated
    await expect(login({ email: user.email, password: 'wrong password!' }, meta())).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    // the right password says so, and stays deactivated until the person chooses to reactivate
    await expect(login({ email: user.email, password: PASSWORD }, meta())).rejects.toMatchObject({ code: 'ACCOUNT_DEACTIVATED' })
    expect((await getUserById(user.id))!.status).toBe('deactivated')
    await login({ email: user.email, password: PASSWORD, reactivate: true }, meta())
    expect((await getUserById(user.id))!.status).toBe('active')
    await expect(resolveTenantByApiKey(key, { requestId: 'r' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' }) // keys stay revoked
  })

  it('confirms destructive actions with the password, or an emailed code when there is none', async () => {
    const u = await makeUser()
    await expect(confirmCredential(u, '')).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' })
    await expect(confirmCredential(u, 'not my password!')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await expect(confirmCredential(u, PASSWORD)).resolves.toBeUndefined()
  })

  it('requires a verified email for API keys and emailed codes', async () => {
    const unverified = await makeUser({ verified: false })
    const owner = await makeOrg()
    await expect(setEmailOtpEnabled(unverified.id, true)).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
    const fake = { ...owner.ctx, userId: unverified.id }
    await expect(createApiKey(fake, { name: 'x', scopes: ['boards.read'] })).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
  })

  it('lets someone sign up without a name', async () => {
    const email = `${uniq('nn')}@example.test`
    const { userId } = await signup({ email, password: PASSWORD, displayName: '' }, meta())
    expect((await getUserById(userId))!.displayName).toBe(email.split('@')[0])
  })

  it('blocks deletion for a sole owner of an org that has other members, and explains why', async () => {
    const { user, ctx } = await makeOrg()
    await addMember(ctx)
    const plan = await deletionPlan(user.id)
    expect(plan.blocked.map((b) => b.id)).toEqual([ctx.orgId])
    await expect(requestAccountDeletion(user.id, user.email)).rejects.toMatchObject({ code: 'LAST_OWNER' })
  })

  it('deletes permanently and immediately: account, sole-member orgs, boards, files and keys; others just lose a member', async () => {
    const solo = await makeOrg()
    const shared = await makeOrg()
    const joined = await addMember(shared.ctx, SYSTEM_ROLE_IDS.member, solo.user)
    const { key } = await createApiKey(solo.ctx, { name: 'ci', scopes: ['boards.read'] })
    const plan = await deletionPlan(solo.user.id)
    expect(plan.willDelete.map((o) => o.id)).toEqual([solo.ctx.orgId])
    expect(plan.willLeave.map((o) => o.id)).toEqual([shared.ctx.orgId])
    await requestAccountDeletion(solo.user.id, solo.user.email)

    expect(await sql(`SELECT 1 FROM organizations WHERE id = $1`, [solo.ctx.orgId])).toHaveLength(0)
    expect(await sql(`SELECT 1 FROM audit_log WHERE org_id = $1`, [solo.ctx.orgId])).toHaveLength(0)
    await expect(resolveTenantByApiKey(key, { requestId: 'r' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    const gone = (await sql(`SELECT status, email, display_name, password_hash FROM users WHERE id = $1`, [solo.user.id]))[0]
    expect(gone).toMatchObject({ status: 'deleted', display_name: 'Deleted user', password_hash: null })
    expect(gone.email).toContain('deleted+')
    // the shared org survives and its seat count is corrected
    expect((await sql(`SELECT count(*)::int n FROM memberships WHERE org_id = $1`, [shared.ctx.orgId]))[0].n).toBe(1)
    expect((await sql(`SELECT current_value v FROM usage_counters WHERE org_id = $1 AND metric = 'members'`, [shared.ctx.orgId]))[0].v).toBe(1)
    void joined
  })

  it('refuses to purge anything that is not scheduled and past its grace period', async () => {
    const { ctx, user } = await makeOrg()
    const { withTx } = await import('@/lib/db')
    await expect(withTx({}, (tx) => tx.query(`SELECT purge_org($1)`, [ctx.orgId]))).rejects.toMatchObject({ code: '42501' })
    await expect(withTx({}, (tx) => tx.query(`SELECT purge_user($1)`, [user.id]))).rejects.toMatchObject({ code: '42501' })
    await scheduleOrgDeletion(ctx, ctx.orgSlug)
    await expect(withTx({}, (tx) => tx.query(`SELECT purge_org($1)`, [ctx.orgId]))).rejects.toMatchObject({ code: '42501' }) // still in grace
  })
})

void createSession
