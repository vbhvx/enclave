import { withGlobalTx, withTx } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { append } from '@/modules/audit'
import { enqueue, drainSoon } from '@/modules/outbox'
import { revokeAllSessions } from './index'
import { reconcileCounters } from '@/modules/limits'
import { accountDeletionMail } from './mail'

export const DELETE_GRACE_DAYS = 30

/** API keys created by this person stop working when they leave (deactivate or delete). Keys live inside orgs, so revoke org by org. */
async function revokeKeysOf(userId: string) {
  const orgs = await withTx({ userId }, (tx) => tx.rows<{ org_id: string }>(`SELECT org_id FROM memberships WHERE user_id = app_user_id()`), { readOnly: true })
  for (const o of orgs) {
    await withTx({ userId, orgId: o.org_id }, async (tx) => {
      const r = await tx.query(`UPDATE api_keys SET revoked_at = now() WHERE org_id = app_org_id() AND created_by = $1 AND revoked_at IS NULL`, [userId])
      if (r.rowCount) await append(tx, { orgId: o.org_id, actorUserId: userId, action: 'apikey.revoked_on_leave', after: { count: r.rowCount } })
    })
  }
}

export async function deactivateAccount(userId: string) {
  await revokeKeysOf(userId)
  await withGlobalTx(async (tx) => {
    await tx.query(`UPDATE users SET status = 'deactivated', deactivated_at = now() WHERE id = $1 AND status = 'active'`, [userId])
    await revokeAllSessions(tx, userId)
    await append(tx, { actorUserId: userId, action: 'account.deactivated' })
  })
}

export interface DeletionPlan {
  /** Orgs where you are the only member: they are scheduled for deletion with you. */
  willDelete: { id: string; name: string }[]
  /** Orgs where you are the only owner but others remain: ownership must move first. */
  blocked: { id: string; name: string; slug: string; members: number }[]
  /** Everything else: you are simply removed. */
  willLeave: { id: string; name: string }[]
}

export async function deletionPlan(userId: string): Promise<DeletionPlan> {
  const rows = await withTx({ userId }, (tx) => tx.rows<any>(
    `SELECT o.id, o.name, o.slug, m.role_id,
            (SELECT count(*)::int FROM memberships x WHERE x.org_id = o.id) AS members,
            (SELECT count(*)::int FROM memberships x WHERE x.org_id = o.id AND x.role_id = 'role_sys_owner' AND x.status = 'active') AS owners
       FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = app_user_id() AND o.status <> 'pending_delete' AND NOT o.is_sandbox`), { readOnly: true })
  const plan: DeletionPlan = { willDelete: [], blocked: [], willLeave: [] }
  for (const r of rows) {
    // RLS limits the member counts above to rows visible with only a user context (your own membership),
    // so recount per org under that org's context.
    const counts = await withTx({ userId, orgId: r.id }, (tx) => tx.one<{ members: number; owners: number }>(
      `SELECT count(*)::int AS members, count(*) FILTER (WHERE role_id = 'role_sys_owner' AND status = 'active')::int AS owners FROM memberships WHERE org_id = app_org_id()`), { readOnly: true })
    const soleOwner = r.role_id === 'role_sys_owner' && (counts?.owners ?? 0) <= 1
    if (soleOwner && (counts?.members ?? 1) <= 1) plan.willDelete.push({ id: r.id, name: r.name })
    else if (soleOwner) plan.blocked.push({ id: r.id, name: r.name, slug: r.slug, members: counts!.members })
    else plan.willLeave.push({ id: r.id, name: r.name })
  }
  return plan
}

/**
 * Permanent, immediate deletion (no grace period). Organizations where this person is the only member are removed with
 * them, along with their boards, files and API keys; in every other organization they are simply removed.
 * The caller must have confirmed the password and passed the ownership check below.
 */
export async function requestAccountDeletion(userId: string, email: string) {
  const plan = await deletionPlan(userId)
  if (plan.blocked.length) throw new DomainError('LAST_OWNER', `Transfer ownership of ${plan.blocked.map((b) => b.name).join(', ')} before deleting your account.`, { blocked: plan.blocked })
  await revokeKeysOf(userId)
  for (const o of plan.willDelete) {
    await withTx({ userId, orgId: o.id }, async (tx) => {
      await tx.query(`UPDATE organizations SET status = 'pending_delete', delete_after = now() - interval '1 second' WHERE id = app_org_id()`)
      await append(tx, { orgId: o.id, actorUserId: userId, action: 'org.deleted', targetType: 'organization', targetId: o.id, after: { reason: 'owner account deleted' } })
    })
  }
  await withGlobalTx(async (tx) => {
    await tx.query(`UPDATE users SET status = 'pending_delete', delete_after = now() - interval '1 second' WHERE id = $1`, [userId])
    await revokeAllSessions(tx, userId)
    await enqueue(tx, { topic: 'email.send', payload: accountDeletionMail(email) })
  })
  // The SQL purge functions refuse anything not due, which is why the dates above are set just in the past.
  for (const o of plan.willDelete) await withGlobalTx((tx) => tx.query('SELECT purge_org($1)', [o.id]))
  await withGlobalTx((tx) => tx.query('SELECT purge_user($1)', [userId]))
  for (const o of plan.willLeave) await reconcileCounters(o.id).catch(() => {})
  drainSoon()
  return { plan }
}

export async function cancelAccountDeletion(userId: string) {
  const orgs = await withTx({ userId }, (tx) => tx.rows<{ id: string }>(`SELECT o.id FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = app_user_id() AND o.status = 'pending_delete'`))
  for (const o of orgs) {
    await withTx({ userId, orgId: o.id }, async (tx) => {
      await tx.query(`UPDATE organizations SET status = 'active', delete_after = NULL WHERE id = app_org_id() AND status = 'pending_delete'`)
      await append(tx, { orgId: o.id, actorUserId: userId, action: 'org.restored', targetType: 'organization', targetId: o.id })
    })
  }
  await withGlobalTx(async (tx) => {
    await tx.query(`UPDATE users SET status = 'active', delete_after = NULL WHERE id = $1 AND status = 'pending_delete'`, [userId])
    await append(tx, { actorUserId: userId, action: 'account.deletion_cancelled' })
  })
}
