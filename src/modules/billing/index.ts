import { newId } from '@/lib/ids'
import { withTx, type Tx } from '@/lib/db'
import { dbCtx, type TenantContext, type PlanKey } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { auditFor, append } from '@/modules/audit'
import { enqueue } from '@/modules/outbox'
import { requirePermission, assertOrgWritable } from '@/modules/rbac'
import { periodStart, type PlanLimits } from '@/modules/limits/rules'

// Billing is a simulated ledger: no real money, no card data. See ADR-7.

export interface Plan { id: string; key: PlanKey; name: string; priceCents: number; sort: number; limits: PlanLimits }
const mapPlan = (r: any): Plan => ({ id: r.id, key: r.key, name: r.name, priceCents: r.price_cents, sort: r.sort, limits: r.limits })

export async function listPlans(): Promise<Plan[]> {
  const rows = await withTx({}, (tx) => tx.rows(`SELECT * FROM plans ORDER BY sort`), { readOnly: true })
  return rows.map(mapPlan)
}

export interface SubscriptionView {
  id: string; planKey: PlanKey; planName: string; status: string; periodStart: Date; periodEnd: Date; cancelAtPeriodEnd: boolean
}

export async function getSubscription(ctx: TenantContext): Promise<SubscriptionView> {
  const r = await withTx(dbCtx(ctx), (tx) => tx.one(
    `SELECT s.*, p.key AS plan_key, p.name AS plan_name FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.org_id = app_org_id()`), { readOnly: true })
  if (!r) throw new DomainError('NOT_FOUND', 'No subscription')
  return { id: r.id, planKey: r.plan_key, planName: r.plan_name, status: r.status, periodStart: r.period_start, periodEnd: r.period_end, cancelAtPeriodEnd: r.cancel_at_period_end }
}

export const nextPeriodEnd = (from: Date) => { const d = new Date(from); d.setUTCMonth(d.getUTCMonth() + 1); return d }

export async function createSubscription(tx: Tx, orgId: string, planId: string) {
  const start = new Date()
  await tx.query(
    `INSERT INTO subscriptions (id, org_id, plan_id, period_start, period_end) VALUES ($1,$2,$3,$4,$5)`,
    [newId('sub'), orgId, planId, start, nextPeriodEnd(start)],
  )
}

export async function writeInvoice(tx: Tx, orgId: string, plan: Plan, start: Date, end: Date) {
  if (plan.priceCents === 0) return
  const n = await tx.one<{ n: number }>(`SELECT count(*)::int + 1 AS n FROM invoices WHERE org_id = $1`, [orgId])
  const number = `ENC-${orgId.slice(-6).toUpperCase()}-${String(n!.n).padStart(4, '0')}`
  await tx.query(
    `INSERT INTO invoices (id, org_id, number, plan_id, amount_cents, period_start, period_end) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [newId('inf'), orgId, number, plan.id, plan.priceCents, start, end],
  )
}

/** Plan changes apply immediately. Downgrading below current usage is allowed and flips the org to over-limit. */
export async function changePlan(ctx: TenantContext, planKey: PlanKey) {
  requirePermission(ctx, 'billing.manage')
  assertOrgWritable(ctx)
  return withTx(dbCtx(ctx), async (tx) => {
    const plans = (await tx.rows(`SELECT * FROM plans`)).map(mapPlan)
    const target = plans.find((p) => p.key === planKey)
    if (!target) throw new DomainError('NOT_FOUND', 'Unknown plan')
    const cur = await tx.one<{ plan_id: string }>(`SELECT plan_id FROM subscriptions WHERE org_id = app_org_id() FOR UPDATE`)
    if (!cur) throw new DomainError('NOT_FOUND', 'No subscription')
    if (cur.plan_id === target.id) throw new DomainError('INVALID_TRANSITION', `Already on the ${target.name} plan`)
    const from = plans.find((p) => p.id === cur.plan_id)!
    const start = new Date()
    const end = nextPeriodEnd(start)
    await tx.query(`UPDATE subscriptions SET plan_id = $1, status = 'active', cancel_at_period_end = false, period_start = $2, period_end = $3, updated_at = now() WHERE org_id = app_org_id()`, [target.id, start, end])
    await tx.query(`UPDATE organizations SET plan_id = $1 WHERE id = app_org_id()`, [target.id])
    await writeInvoice(tx, ctx.orgId, target, start, end)
    const over = await overLimitMetrics(tx, ctx.orgId, target.limits)
    await append(tx, auditFor(ctx, { action: 'plan.changed', targetType: 'subscription', targetId: ctx.orgId, before: { plan: from.key }, after: { plan: target.key, overLimit: over } }))
    await enqueue(tx, { topic: 'event', payload: { name: 'plan.changed', orgId: ctx.orgId, data: { from: from.key, to: target.key } } }, ctx.orgId)
    if (over.length) {
      await enqueue(tx, { topic: 'notify', payload: { orgId: ctx.orgId, audience: 'admins', kind: 'plan.over_limit', title: 'Organization is over its plan limits', body: `${over.join(', ')} exceed the ${target.name} plan. Existing data is kept; new items are blocked until usage drops.` } }, ctx.orgId)
    }
    return { from: from.key, to: target.key, overLimit: over }
  })
}

export async function overLimitMetrics(tx: Tx, orgId: string, limits: PlanLimits): Promise<string[]> {
  const rows = await tx.rows<{ metric: keyof PlanLimits; current_value: number }>(`SELECT metric, current_value FROM usage_counters WHERE org_id = $1`, [orgId])
  return rows.filter((r) => r.current_value > limits[r.metric]).map((r) => r.metric)
}

export async function setCancelAtPeriodEnd(ctx: TenantContext, cancel: boolean) {
  requirePermission(ctx, 'billing.manage')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const r = await tx.one<{ plan_id: string }>(`SELECT plan_id FROM subscriptions WHERE org_id = app_org_id() FOR UPDATE`)
    if (r?.plan_id === 'plan_free') throw new DomainError('INVALID_TRANSITION', 'The Free plan has nothing to cancel')
    await tx.query(`UPDATE subscriptions SET cancel_at_period_end = $1, status = $2, updated_at = now() WHERE org_id = app_org_id()`, [cancel, cancel ? 'canceling' : 'active'])
    await append(tx, auditFor(ctx, { action: cancel ? 'subscription.cancel_scheduled' : 'subscription.cancel_undone', targetType: 'subscription', targetId: ctx.orgId }))
  })
}

export interface InvoiceRow { id: string; number: string; planName: string; amountCents: number; status: string; periodStart: Date; periodEnd: Date; createdAt: Date }
export async function listInvoices(ctx: TenantContext): Promise<InvoiceRow[]> {
  requirePermission(ctx, 'billing.manage')
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(`SELECT i.*, p.name AS plan_name FROM invoices i JOIN plans p ON p.id = i.plan_id WHERE i.org_id = app_org_id() ORDER BY i.created_at DESC`), { readOnly: true })
  return rows.map((r) => ({ id: r.id, number: r.number, planName: r.plan_name, amountCents: r.amount_cents, status: r.status, periodStart: r.period_start, periodEnd: r.period_end, createdAt: r.created_at }))
}

export interface PaymentMethodRow { id: string; label: string; isDefault: boolean }
export async function listPaymentMethods(ctx: TenantContext): Promise<PaymentMethodRow[]> {
  requirePermission(ctx, 'billing.manage')
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(`SELECT * FROM payment_methods WHERE org_id = app_org_id() ORDER BY created_at`), { readOnly: true })
  return rows.map((r) => ({ id: r.id, label: r.label, isDefault: r.is_default }))
}

export async function addPaymentMethod(ctx: TenantContext, label: string) {
  requirePermission(ctx, 'billing.manage')
  assertOrgWritable(ctx)
  const clean = label.trim()
  if (!clean || clean.length > 60) throw new DomainError('VALIDATION', 'Label must be 1 to 60 characters')
  await withTx(dbCtx(ctx), async (tx) => {
    const n = await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM payment_methods WHERE org_id = app_org_id()`)
    const id = newId('pay')
    await tx.query(`INSERT INTO payment_methods (id, org_id, label, is_default) VALUES ($1,$2,$3,$4)`, [id, ctx.orgId, clean, n!.n === 0])
    await append(tx, auditFor(ctx, { action: 'billing.payment_method_added', targetType: 'payment_method', targetId: id }))
  })
}

export async function removePaymentMethod(ctx: TenantContext, id: string) {
  requirePermission(ctx, 'billing.manage')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const r = await tx.query(`DELETE FROM payment_methods WHERE id = $1`, [id])
    if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Payment method not found')
    await tx.query(`UPDATE payment_methods SET is_default = true WHERE id = (SELECT id FROM payment_methods WHERE org_id = app_org_id() ORDER BY created_at LIMIT 1) AND NOT EXISTS (SELECT 1 FROM payment_methods WHERE org_id = app_org_id() AND is_default)`)
    await append(tx, auditFor(ctx, { action: 'billing.payment_method_removed', targetType: 'payment_method', targetId: id }))
  })
}

/** Nightly: renew or end subscriptions whose period has finished. Returns how many changed. */
export async function renewDueSubscriptions(): Promise<number> {
  const due = await withTx({}, (tx) => tx.rows<{ org_id: string }>(`SELECT org_id FROM jobs_due_subscriptions()`), { readOnly: true })
  let n = 0
  for (const { org_id } of due) {
    await withTx({ orgId: org_id }, async (tx) => {
      const s = await tx.one<any>(`SELECT * FROM subscriptions WHERE org_id = app_org_id() AND period_end < now() FOR UPDATE`)
      if (!s) return
      const start = new Date(s.period_end)
      const end = nextPeriodEnd(start)
      const planId = s.cancel_at_period_end ? 'plan_free' : s.plan_id
      await tx.query(`UPDATE subscriptions SET plan_id = $1, period_start = $2, period_end = $3, cancel_at_period_end = false, status = 'active', updated_at = now() WHERE org_id = app_org_id()`, [planId, start, end])
      await tx.query(`UPDATE organizations SET plan_id = $1 WHERE id = app_org_id()`, [planId])
      const plan = mapPlan((await tx.one(`SELECT * FROM plans WHERE id = $1`, [planId]))!)
      await writeInvoice(tx, org_id, plan, start, end)
      await append(tx, { orgId: org_id, action: s.cancel_at_period_end ? 'subscription.ended' : 'subscription.renewed', targetType: 'subscription', targetId: org_id })
      n++
    })
  }
  return n
}

export { periodStart }
