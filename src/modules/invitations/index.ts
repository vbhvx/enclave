import { newId } from '@/lib/ids'
import { withTx, isUniqueViolation } from '@/lib/db'
import { hashToken, randomToken } from '@/lib/crypto'
import { env } from '@/lib/env'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError, limitExceeded } from '@/lib/errors'
import { enforceRateLimit } from '@/lib/rate-limit'
import { append, auditFor } from '@/modules/audit'
import { drainSoon, enqueue } from '@/modules/outbox'
import { assertOrgWritable, canAssignRole, requirePermission } from '@/modules/rbac'
import { assertWithinLimit, ensureCounters, evaluateLimit, increment, type PlanLimits } from '@/modules/limits'
import { inviteMail } from '@/modules/identity/mail'
import { normalizeEmail, type User } from '@/modules/identity'

export const INVITE_TTL_DAYS = 7
export const inviteLink = (token: string) => `${env().APP_URL}/invite/${token}`

export interface InvitationRow {
  id: string; email: string; roleId: string; roleName: string; status: string; expiresAt: Date; resendCount: number
  invitedByName: string | null; createdAt: Date; lastSentAt: Date; effectiveStatus: 'pending' | 'accepted' | 'revoked' | 'expired'
}

const map = (r: any): InvitationRow => ({
  id: r.id, email: r.email, roleId: r.role_id, roleName: r.role_name, status: r.status, expiresAt: r.expires_at, resendCount: r.resend_count,
  invitedByName: r.inviter_name, createdAt: r.created_at, lastSentAt: r.last_sent_at,
  effectiveStatus: r.status === 'pending' && r.expires_at <= new Date() ? 'expired' : r.status,
})

export async function listInvitations(ctx: TenantContext, status?: string) {
  requirePermission(ctx, 'members.invite')
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(
    `SELECT i.*, r.name AS role_name, u.display_name AS inviter_name FROM invitations i JOIN roles r ON r.id = i.role_id LEFT JOIN users u ON u.id = i.invited_by
      WHERE i.org_id = app_org_id() ${status ? 'AND i.status = $1' : ''} ORDER BY i.created_at DESC LIMIT 200`, status ? [status] : []), { readOnly: true })
  return rows.map(map)
}

export async function invite(ctx: TenantContext, input: { email: string; roleId: string }) {
  requirePermission(ctx, 'members.invite')
  assertOrgWritable(ctx)
  const email = normalizeEmail(input.email)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' })
  await enforceRateLimit('invite-org', ctx.orgId, 20, 86_400, { failOpen: false })

  const token = randomToken(32)
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000)
  const id = newId('inv')
  try {
    const result = await withTx(dbCtx(ctx), async (tx) => {
      const role = await tx.one<any>(`SELECT id, key, name, rank FROM roles WHERE id = $1`, [input.roleId])
      if (!role) throw new DomainError('NOT_FOUND', 'Role not found', { field: 'roleId' })
      if (!canAssignRole(ctx.role.rank, role.rank)) throw new DomainError('ROLE_CEILING', 'You cannot invite someone to a role ranked above your own.', { field: 'roleId' })

      const already = await tx.one(`SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = app_org_id() AND u.email = $1`, [email])
      if (already) throw new DomainError('CONFLICT', 'That person is already a member.', { field: 'email' })

      // Seats: members plus invitations still waiting. Hard enforcement happens again, under lock, at accept time.
      await ensureCounters(tx, ctx.orgId)
      const c = await tx.one<{ current_value: number; limits: PlanLimits; pending: number }>(
        `SELECT c.current_value, p.limits, (SELECT count(*)::int FROM invitations i WHERE i.org_id = c.org_id AND i.status = 'pending' AND i.expires_at > now()) AS pending
           FROM usage_counters c JOIN organizations o ON o.id = c.org_id JOIN plans p ON p.id = o.plan_id WHERE c.org_id = app_org_id() AND c.metric = 'members'`)
      const seats = c!.current_value + c!.pending
      if (!evaluateLimit(c!.limits.members, seats, 1).allowed) throw limitExceeded('members', c!.limits.members, seats, ctx.orgSlug)

      // A stale pending invite for the same email blocks the unique index; fold expired ones first.
      await tx.query(`UPDATE invitations SET status = 'expired' WHERE org_id = app_org_id() AND email = $1 AND status = 'pending' AND expires_at <= now()`, [email])
      await tx.query(
        `INSERT INTO invitations (id, org_id, email, role_id, token_hash, invited_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, ctx.orgId, email, role.id, hashToken(token), ctx.userId, expiresAt])
      const inviter = await tx.one<{ display_name: string }>(`SELECT display_name FROM users WHERE id = $1`, [ctx.userId])
      await append(tx, auditFor(ctx, { action: 'invitation.created', targetType: 'invitation', targetId: id, after: { email, role: role.key } }))
      await enqueue(tx, { topic: 'email.send', payload: inviteMail(email, ctx.orgName, inviter?.display_name ?? 'A teammate', role.name, token, expiresAt) }, ctx.orgId)
      return { roleName: role.name as string }
    })
    drainSoon()
    // The raw token is returned once so the UI can offer "copy link" if email is delayed.
    return { id, email, roleName: result.roleName, expiresAt, link: inviteLink(token) }
  } catch (e) {
    if (isUniqueViolation(e, 'invitations_one_pending_idx')) throw new DomainError('PENDING_EXISTS', 'There is already a pending invitation for that email. Resend it instead.', { field: 'email' })
    throw e
  }
}

export async function resendInvitation(ctx: TenantContext, invitationId: string) {
  requirePermission(ctx, 'members.invite')
  assertOrgWritable(ctx)
  await enforceRateLimit('invite-resend', invitationId, 3, 3600)
  const token = randomToken(32)
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000)
  await withTx(dbCtx(ctx), async (tx) => {
    // Rotating the token invalidates the old link; the status guard makes a double-click harmless.
    const r = await tx.one<any>(
      `UPDATE invitations SET token_hash = $2, expires_at = $3, resend_count = resend_count + 1, last_sent_at = now()
        WHERE id = $1 AND status = 'pending' AND last_sent_at < now() - interval '30 seconds' RETURNING email, role_id`,
      [invitationId, hashToken(token), expiresAt])
    if (!r) {
      const cur = await tx.one<any>(`SELECT status FROM invitations WHERE id = $1`, [invitationId])
      if (!cur) throw new DomainError('NOT_FOUND', 'Invitation not found')
      if (cur.status !== 'pending') throw new DomainError('INVALID_TRANSITION', `This invitation is ${cur.status}.`)
      throw new DomainError('RATE_LIMITED', 'Wait a moment before resending.', { retryAfter: 30 })
    }
    const role = await tx.one<any>(`SELECT name FROM roles WHERE id = $1`, [r.role_id])
    const inviter = await tx.one<{ display_name: string }>(`SELECT display_name FROM users WHERE id = $1`, [ctx.userId])
    await append(tx, auditFor(ctx, { action: 'invitation.resent', targetType: 'invitation', targetId: invitationId, after: { email: r.email } }))
    await enqueue(tx, { topic: 'email.send', payload: inviteMail(r.email, ctx.orgName, inviter?.display_name ?? 'A teammate', role!.name, token, expiresAt) }, ctx.orgId)
  })
  drainSoon()
  return { link: inviteLink(token), expiresAt }
}

export async function revokeInvitation(ctx: TenantContext, invitationId: string) {
  requirePermission(ctx, 'members.invite')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const r = await tx.one<any>(`UPDATE invitations SET status = 'revoked' WHERE id = $1 AND status = 'pending' RETURNING email`, [invitationId])
    if (!r) throw new DomainError('NOT_FOUND', 'No pending invitation found.')
    await append(tx, auditFor(ctx, { action: 'invitation.revoked', targetType: 'invitation', targetId: invitationId, before: { email: r.email } }))
  })
}

export interface InvitePreview {
  orgName: string; roleName: string; inviterName: string | null; email: string; expiresAt: Date
  state: 'pending' | 'accepted' | 'revoked' | 'expired'
}

/** What the invite landing page shows. Only someone holding the token can see this row (RLS via app.invite_hash). */
export async function previewInvitation(rawToken: string): Promise<InvitePreview | null> {
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(rawToken)) return null
  const h = hashToken(rawToken)
  return withTx({ inviteHash: h }, async (tx) => {
    const r = await tx.one<any>(`SELECT i.*, u.display_name AS inviter_name FROM invitations i LEFT JOIN users u ON u.id = i.invited_by WHERE i.token_hash = $1`, [h])
    if (!r) return null
    await tx.setContext({ inviteHash: h, orgId: r.org_id })
    const o = await tx.one<any>(`SELECT name FROM organizations WHERE id = $1`, [r.org_id])
    const role = await tx.one<any>(`SELECT name FROM roles WHERE id = $1`, [r.role_id])
    return {
      orgName: o?.name ?? 'an organization', roleName: role?.name ?? 'Member', inviterName: r.inviter_name, email: r.email, expiresAt: r.expires_at,
      state: r.status === 'pending' && r.expires_at <= new Date() ? 'expired' : r.status,
    } as InvitePreview
  }, { readOnly: true })
}

/**
 * Accepts an invitation as one transaction: lock the invite, verify state and email, lock the seat counter,
 * insert the membership and mark the invite used. Two tabs or two last-seat accepts cannot both succeed.
 */
export async function acceptInvitation(user: User, rawToken: string, meta: { ip?: string; requestId?: string } = {}) {
  if (!user.emailVerified) throw new DomainError('EMAIL_NOT_VERIFIED', 'Verify your email address to accept an invitation.')
  const h = hashToken(rawToken)
  return withTx({ userId: user.id, inviteHash: h }, async (tx) => {
    const peek = await tx.one<{ org_id: string }>(`SELECT org_id FROM invitations WHERE token_hash = $1`, [h])
    if (!peek) throw new DomainError('TOKEN_INVALID', 'This invitation link is not valid.')
    // Lock under the invitation's own org context: FOR UPDATE also needs the UPDATE policy to pass.
    await tx.setContext({ userId: user.id, orgId: peek.org_id, inviteHash: h })
    const inv = await tx.one<any>(`SELECT * FROM invitations WHERE token_hash = $1 FOR UPDATE`, [h])
    if (!inv) throw new DomainError('TOKEN_INVALID', 'This invitation link is not valid.')
    if (inv.status === 'accepted') throw new DomainError('TOKEN_USED', 'This invitation has already been used.')
    if (inv.status === 'revoked') throw new DomainError('TOKEN_INVALID', 'This invitation was withdrawn.')
    if (inv.status === 'expired' || inv.expires_at <= new Date()) {
      await tx.query(`UPDATE invitations SET status = 'expired' WHERE id = $1`, [inv.id])
      throw new DomainError('TOKEN_EXPIRED', 'This invitation has expired. Ask for a new one.')
    }
    if (normalizeEmail(user.email) !== normalizeEmail(inv.email)) throw new DomainError('EMAIL_MISMATCH', `This invitation was sent to ${inv.email}. Sign in with that address to accept it.`, { invitedEmail: inv.email })
    await tx.setContext({ userId: user.id, orgId: inv.org_id, inviteHash: h })
    const org = await tx.one<any>(`SELECT id, slug, name, status FROM organizations WHERE id = $1`, [inv.org_id])
    if (!org) throw new DomainError('TOKEN_INVALID', 'This invitation link is not valid.')
    if (org.status !== 'active') throw new DomainError('ORG_ARCHIVED', 'This organization is archived, so invitations cannot be accepted right now.')
    const existing = await tx.one(`SELECT 1 FROM memberships WHERE org_id = $1 AND user_id = $2`, [org.id, user.id])
    if (existing) throw new DomainError('CONFLICT', 'You are already a member of this organization.')

    await assertWithinLimit(tx, { orgId: org.id, orgSlug: org.slug }, 'members', 1)
    const memId = newId('mem')
    await tx.query(`INSERT INTO memberships (id, org_id, user_id, role_id) VALUES ($1,$2,$3,$4)`, [memId, org.id, user.id, inv.role_id])
    const upd = await tx.query(`UPDATE invitations SET status = 'accepted', accepted_at = now(), accepted_by = $2 WHERE id = $1 AND status = 'pending'`, [inv.id, user.id])
    if (upd.rowCount !== 1) throw new DomainError('TOKEN_USED', 'This invitation has already been used.')
    await increment(tx, { orgId: org.id, orgName: org.name }, 'members', 1)
    await append(tx, { orgId: org.id, actorUserId: user.id, action: 'invitation.accepted', targetType: 'invitation', targetId: inv.id, after: { role: inv.role_id }, ip: meta.ip, requestId: meta.requestId })
    await append(tx, { orgId: org.id, actorUserId: user.id, action: 'member.added', targetType: 'membership', targetId: memId, ip: meta.ip, requestId: meta.requestId })
    await enqueue(tx, { topic: 'event', payload: { name: 'member.added', orgId: org.id, data: { membershipId: memId, userId: user.id } } }, org.id)
    await enqueue(tx, { topic: 'notify', payload: { orgId: org.id, audience: 'admins', kind: 'member.added', title: `${user.displayName} joined ${org.name}`, body: user.email } }, org.id)
    await tx.query(`UPDATE users SET last_org_id = $2 WHERE id = $1`, [user.id, org.id])
    return { orgId: org.id as string, orgSlug: org.slug as string, orgName: org.name as string }
  }).finally(drainSoon)
}

/** Hourly job. */
export async function expireInvitations(): Promise<number> {
  const r = await withTx({}, (tx) => tx.one<{ n: number }>(`SELECT expire_invitations() AS n`))
  return r?.n ?? 0
}
