import { newId } from '@/lib/ids'
import { withTx, isUniqueViolation } from '@/lib/db'
import { dbCtx, type TenantContext, type OrgStatus, type PlanKey } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { append, auditFor } from '@/modules/audit'
import { enqueue } from '@/modules/outbox'
import { requirePermission, assertOrgWritable } from '@/modules/rbac'
import { createSubscription, listPlans, nextPeriodEnd, writeInvoice } from '@/modules/billing'
import { ensureCounters, increment } from '@/modules/limits'
import { DELETE_GRACE_DAYS, MAX_ORGS_PER_USER, slugCooldownRemainingMs, slugProblem, slugify } from './rules'

export * from './rules'

export interface OrgSummary {
  id: string; slug: string; name: string; status: OrgStatus; planKey: PlanKey; roleKey: string; roleName: string; isSandbox: boolean; memberCount: number
}

export async function listOrgsForUser(userId: string): Promise<OrgSummary[]> {
  const rows = await withTx({ userId }, (tx) => tx.rows(
    `SELECT o.id, o.slug, o.name, o.status, o.is_sandbox, p.key AS plan_key, m.role_id,
            (SELECT count(*)::int FROM memberships m2 WHERE m2.org_id = o.id AND m2.status = 'active') AS member_count
       FROM memberships m JOIN organizations o ON o.id = m.org_id JOIN plans p ON p.id = o.plan_id
      WHERE m.user_id = app_user_id() AND m.status = 'active' ORDER BY o.created_at`), { readOnly: true })
  // Role names live behind the org context, so resolve system role names here and custom ones lazily.
  const sys: Record<string, [string, string]> = { role_sys_owner: ['owner', 'Owner'], role_sys_admin: ['admin', 'Admin'], role_sys_member: ['member', 'Member'], role_sys_viewer: ['viewer', 'Viewer'] }
  return rows.map((r) => ({
    id: r.id, slug: r.slug, name: r.name, status: r.status, planKey: r.plan_key, isSandbox: r.is_sandbox, memberCount: r.member_count,
    roleKey: sys[r.role_id]?.[0] ?? 'custom', roleName: sys[r.role_id]?.[1] ?? 'Custom role',
  }))
}

export async function createOrg(user: { id: string; emailVerified: boolean; displayName: string }, input: { name: string; slug?: string; environment?: 'development' | 'staging' | 'production' }, meta: { ip?: string; requestId?: string } = {}) {
  if (!user.emailVerified) throw new DomainError('EMAIL_NOT_VERIFIED', 'Verify your email address before creating an organization.')
  const name = input.name.trim()
  if (!name || name.length > 80) throw new DomainError('VALIDATION', 'Name must be 1 to 80 characters.', { field: 'name' })
  const requested = (input.slug ?? '').trim().toLowerCase()
  const base = requested || slugify(name)
  const problem = slugProblem(base)
  if (problem === 'reserved') throw new DomainError('SLUG_RESERVED', 'That address is reserved. Choose another.', { field: 'slug' })
  if (problem) throw new DomainError('VALIDATION', 'Use 3 to 40 lowercase letters, numbers and single hyphens.', { field: 'slug' })

  const orgId = newId('org')
  // A plan picked on the pricing page (carried through signup) is applied to the first organization. Billing is simulated.
  const chosen = await withTx({}, (tx) => tx.one<{ plan: string | null }>(`SELECT preferences->>'chosenPlan' AS plan FROM users WHERE id = $1`, [user.id]), { readOnly: true })
  const planKey = chosen?.plan === 'team' || chosen?.plan === 'scale' ? chosen.plan : 'free'
  const plans = await listPlans()
  const startPlan = plans.find((p) => p.key === planKey) ?? plans.find((p) => p.key === 'free')!
  const count = await withTx({ userId: user.id }, (tx) => tx.one<{ n: number }>(
    `SELECT count(*)::int AS n FROM organizations WHERE created_by = app_user_id() AND status <> 'pending_delete' AND is_sandbox = false`), { readOnly: true })
  // created_by rows are only visible through membership; a creator who left an org does not count it, which is intended.
  if ((count?.n ?? 0) >= MAX_ORGS_PER_USER) throw new DomainError('LIMIT_EXCEEDED', `You can own up to ${MAX_ORGS_PER_USER} organizations.`, { metric: 'organizations', limit: MAX_ORGS_PER_USER, used: count?.n })

  // Suggested slugs retry with a numeric suffix only when the user did not choose one explicitly.
  for (let attempt = 0; attempt < (requested ? 1 : 6); attempt++) {
    const slug = attempt === 0 ? base : `${base.slice(0, 36)}-${attempt + 1}`
    try {
      await withTx({ userId: user.id, orgId }, async (tx) => {
        await tx.query(`INSERT INTO organizations (id, slug, name, plan_id, created_by, environment) VALUES ($1,$2,$3,$4,$5,$6)`, [orgId, slug, name, startPlan.id, user.id, input.environment ?? 'production'])
        await createSubscription(tx, orgId, startPlan.id)
        if (startPlan.priceCents > 0) { const now = new Date(); await writeInvoice(tx, orgId, startPlan, now, nextPeriodEnd(now)) }
        await ensureCounters(tx, orgId)
        await tx.query(`INSERT INTO memberships (id, org_id, user_id, role_id) VALUES ($1,$2,$3,'role_sys_owner')`, [newId('mem'), orgId, user.id])
        await increment(tx, { orgId, orgName: name }, 'members', 1)
        await append(tx, { orgId, actorUserId: user.id, action: 'org.created', targetType: 'organization', targetId: orgId, after: { name, slug }, ip: meta.ip, requestId: meta.requestId })
      }, { statementTimeoutMs: 8000 })
      await withTx({}, (tx) => tx.query(`UPDATE users SET last_org_id = $2, preferences = preferences - 'chosenPlan' WHERE id = $1`, [user.id, orgId]))
      return { id: orgId, slug, name }
    } catch (e: any) {
      if (isUniqueViolation(e, 'organizations_slug_key')) {
        if (requested) throw new DomainError('SLUG_TAKEN', 'That address is already taken.', { field: 'slug' })
        continue
      }
      if (e?.constraint === 'organizations_slug_check') throw new DomainError('VALIDATION', 'Use 3 to 40 lowercase letters, numbers and single hyphens.', { field: 'slug' })
      throw e
    }
  }
  throw new DomainError('SLUG_TAKEN', 'Could not find a free address. Choose one.', { field: 'slug' })
}

export async function renameOrg(ctx: TenantContext, name: string) {
  requirePermission(ctx, 'org.update')
  assertOrgWritable(ctx)
  const clean = name.trim()
  if (!clean || clean.length > 80) throw new DomainError('VALIDATION', 'Name must be 1 to 80 characters.', { field: 'name' })
  await withTx(dbCtx(ctx), async (tx) => {
    await tx.query(`UPDATE organizations SET name = $1, version = version + 1 WHERE id = app_org_id()`, [clean])
    await append(tx, auditFor(ctx, { action: 'org.renamed', targetType: 'organization', targetId: ctx.orgId, before: { name: ctx.orgName }, after: { name: clean } }))
  })
}

/** Slug changes are rare and rate-limited; the old slug keeps redirecting for 90 days. */
export async function changeSlug(ctx: TenantContext, newSlug: string) {
  requirePermission(ctx, 'org.update')
  assertOrgWritable(ctx)
  const slug = newSlug.trim().toLowerCase()
  const p = slugProblem(slug)
  if (p === 'reserved') throw new DomainError('SLUG_RESERVED', 'That address is reserved.', { field: 'slug' })
  if (p) throw new DomainError('VALIDATION', 'Use 3 to 40 lowercase letters, numbers and single hyphens.', { field: 'slug' })
  if (slug === ctx.orgSlug) return
  try {
    await withTx(dbCtx(ctx), async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [ctx.orgId])
      const o = await tx.one<{ slug_changed_at: Date | null }>(`SELECT slug_changed_at FROM organizations WHERE id = app_org_id()`)
      const wait = slugCooldownRemainingMs(o?.slug_changed_at ?? null)
      if (wait > 0) throw new DomainError('RATE_LIMITED', `The address can be changed once every 7 days. Try again in ${Math.ceil(wait / 86_400_000)} day(s).`, { retryAfter: Math.ceil(wait / 1000) })
      await tx.query(`INSERT INTO org_slug_history (org_id, old_slug) VALUES ($1,$2)`, [ctx.orgId, ctx.orgSlug])
      await tx.query(`UPDATE organizations SET slug = $1, slug_changed_at = now(), version = version + 1 WHERE id = app_org_id()`, [slug])
      await append(tx, auditFor(ctx, { action: 'org.slug_changed', targetType: 'organization', targetId: ctx.orgId, before: { slug: ctx.orgSlug }, after: { slug } }))
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError('SLUG_TAKEN', 'That address is already taken.', { field: 'slug' })
    throw e
  }
}

async function transition(ctx: TenantContext, from: OrgStatus[], to: OrgStatus, action: string, extra = '') {
  await withTx(dbCtx(ctx), async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [ctx.orgId])
    const cur = await tx.one<{ status: OrgStatus }>(`SELECT status FROM organizations WHERE id = app_org_id() FOR UPDATE`)
    if (!cur || !from.includes(cur.status)) throw new DomainError('INVALID_TRANSITION', `The organization is ${cur?.status ?? 'unavailable'}.`)
    await tx.query(`UPDATE organizations SET status = $1, version = version + 1 ${extra} WHERE id = app_org_id()`, [to])
    await append(tx, auditFor(ctx, { action, targetType: 'organization', targetId: ctx.orgId, before: { status: cur.status }, after: { status: to } }))
    await enqueue(tx, { topic: 'event', payload: { name: action, orgId: ctx.orgId, data: {} } }, ctx.orgId)
    await enqueue(tx, { topic: 'notify', payload: { orgId: ctx.orgId, audience: 'admins', kind: action, title: action === 'org.archived' ? 'Organization archived' : action === 'org.restored' ? 'Organization restored' : 'Organization scheduled for deletion', body: ctx.orgName } }, ctx.orgId)
  })
}

export async function archiveOrg(ctx: TenantContext, confirmSlug: string) {
  requirePermission(ctx, 'org.archive')
  if (confirmSlug !== ctx.orgSlug) throw new DomainError('VALIDATION', `Type "${ctx.orgSlug}" to confirm.`, { field: 'confirm' })
  await transition(ctx, ['active'], 'archived', 'org.archived', ', archived_at = now()')
}

export async function restoreOrg(ctx: TenantContext) {
  requirePermission(ctx, 'org.archive')
  await transition(ctx, ['archived', 'pending_delete'], 'active', 'org.restored', ', archived_at = NULL, delete_after = NULL')
}

/** Soft delete with a 30-day grace window; a purge job removes the data afterwards. */
export async function scheduleOrgDeletion(ctx: TenantContext, confirmSlug: string) {
  requirePermission(ctx, 'org.delete')
  if (confirmSlug !== ctx.orgSlug) throw new DomainError('VALIDATION', `Type "${ctx.orgSlug}" to confirm.`, { field: 'confirm' })
  await transition(ctx, ['active', 'archived'], 'pending_delete', 'org.deletion_scheduled', `, delete_after = now() + interval '${DELETE_GRACE_DAYS} days'`)
}

export async function getOrgDetails(ctx: TenantContext) {
  const r = await withTx(dbCtx(ctx), (tx) => tx.one<any>(`SELECT id, slug, name, status, created_at, archived_at, delete_after, slug_changed_at, region, environment FROM organizations WHERE id = app_org_id()`), { readOnly: true })
  if (!r) throw new DomainError('NOT_FOUND', 'Organization not found')
  return { id: r.id as string, slug: r.slug as string, name: r.name as string, status: r.status as OrgStatus, createdAt: r.created_at as Date, archivedAt: r.archived_at as Date | null, deleteAfter: r.delete_after as Date | null, slugChangedAt: r.slug_changed_at as Date | null, region: r.region as string, environment: r.environment as 'development' | 'staging' | 'production' }
}

