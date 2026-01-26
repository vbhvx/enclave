import { requireTenant } from '@/lib/server/session'
import { can } from '@/modules/rbac'
import { getSubscription, listPlans } from '@/modules/billing'
import { usageSummary, type Metric } from '@/modules/limits'
import { Badge } from '@/components/ui/badge'
import { Notice, PageHeader, SectionTitle, Surface } from '@/components/ui/surface'
import { UsageMeter } from '@/components/ui/meter'
import { formatDate, formatMoney, formatNumber } from '@/lib/utils'
import { changePlanAction, setCancelAction } from './actions'
import { CancelToggle, PlanSwitch, type OverMeter } from './plan-switch'

const ROWS: { metric: Metric; label: string }[] = [
  { metric: 'boards', label: 'Boards' }, { metric: 'members', label: 'Members' }, { metric: 'cards', label: 'Cards' }, { metric: 'api_requests', label: 'API requests per month' },
]

export default async function SubscriptionPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'usage.read', 'settings/subscription')
  const [plans, sub, usage] = await Promise.all([listPlans(), getSubscription(ctx), usageSummary(ctx)])
  const canChange = can(ctx, 'billing.manage') && ctx.orgStatus === 'active'
  const current = plans.find((p) => p.key === sub.planKey)!

  const oversFor = (limits: (typeof plans)[number]['limits']): OverMeter[] =>
    usage.meters.filter((m) => m.used > limits[m.metric]).map((m) => ({ label: m.label, used: m.used, limit: limits[m.metric], hard: m.kind === 'hard' }))

  return (
    <>
      <PageHeader title="Subscription" description="Your plan, its limits, and when it renews." />
      <div className="mb-6 max-w-3xl">
        <Notice title="Billing is simulated">Changing plans records invoices in a ledger so you can see how it works. No payment is taken and no card is charged.</Notice>
      </div>

      <section className="mb-10 max-w-3xl">
        <SectionTitle title={`You are on the ${sub.planName} plan`}
          description={sub.planKey === 'free' ? 'The Free plan does not renew and has no invoices.' : sub.cancelAtPeriodEnd ? `Ends on ${formatDate(sub.periodEnd)}, then returns to Free.` : `Renews on ${formatDate(sub.periodEnd)} at ${formatMoney(current.priceCents)} a month.`} />
        <Surface className="grid gap-5 p-5 sm:grid-cols-2">
          {usage.meters.map((m) => <UsageMeter key={m.metric} label={m.label} used={m.used} limit={m.limit} state={m.state} kind={m.kind} />)}
        </Surface>
        {usage.overLimit && <div className="mt-3"><Notice tone="warn" title="Over the plan limits">Your data is kept. Creating more of the items that are over is blocked until usage drops or the plan changes.</Notice></div>}
      </section>

      <section className="mb-10">
        <SectionTitle title="Plans" description={canChange ? 'Plan changes apply immediately.' : can(ctx, 'billing.manage') ? 'This organization is not active, so the plan cannot change.' : 'Only people who manage billing can change the plan. Ask an owner.'} />
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
            <caption className="sr-only">Plans compared by price and limits</caption>
            <thead className="border-b border-line bg-surface-2/60">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium text-muted"><span className="sr-only">Feature</span></th>
                {plans.map((p) => (
                  <th key={p.id} scope="col" className="px-4 py-3 align-top">
                    <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">{p.name}{p.key === sub.planKey && <Badge tone="accent">Current plan</Badge>}</span>
                    <span className="mt-0.5 block text-sm font-normal text-ink-2">{p.priceCents === 0 ? 'Free' : `${formatMoney(p.priceCents)} per month`}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ROWS.map((r) => (
                <tr key={r.metric}>
                  <th scope="row" className="px-4 py-3 font-normal text-ink-2">{r.label}</th>
                  {plans.map((p) => <td key={p.id} className="tnum px-4 py-3 text-ink">{formatNumber(p.limits[r.metric])}</td>)}
                </tr>
              ))}
              <tr>
                <th scope="row" className="px-4 py-3 font-normal text-ink-2">Fits your usage today</th>
                {plans.map((p) => {
                  const o = oversFor(p.limits)
                  return (
                    <td key={p.id} className="px-4 py-3 text-ink">
                      {p.key === sub.planKey ? <span className="text-ink-2">{o.length ? 'Over: ' + o.map((x) => `${x.label} (${x.used} of ${x.limit})`).join(', ') : 'Yes'}</span>
                        : o.length === 0 ? 'Yes' : <span className="text-deny">No. Over on {o.map((x) => `${x.label} (${x.used} of ${x.limit})`).join(', ')}</span>}
                    </td>
                  )
                })}
              </tr>
              {canChange && (
                <tr>
                  <th scope="row" className="px-4 py-3 font-normal text-ink-2">Switch</th>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3">
                      {p.key === sub.planKey ? <span className="text-ink-2">Current</span> : (
                        <PlanSwitch action={changePlanAction.bind(null, orgSlug, p.key)} planName={p.name} direction={p.sort > current.sort ? 'upgrade' : 'downgrade'} price={`${formatMoney(p.priceCents)} per month`} overs={oversFor(p.limits)} />
                      )}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-3 max-w-2xl text-[13px] text-muted">
          Downgrading below your current usage is allowed. Nothing is deleted; boards, members and cards that are over the new limit stay, and you cannot create more until usage falls under it.
        </p>
      </section>

      {sub.planKey !== 'free' && (
        <section className="max-w-3xl">
          <SectionTitle title="Renewal" />
          {sub.cancelAtPeriodEnd ? (
            <p className="mb-3 text-sm text-ink-2">Your plan is set to end on {formatDate(sub.periodEnd)}. After that the organization is on the Free plan.</p>
          ) : (
            <p className="mb-3 text-sm text-ink-2">Your plan renews on {formatDate(sub.periodEnd)}. You can stop it from renewing and keep it until then.</p>
          )}
          {canChange ? <CancelToggle action={setCancelAction.bind(null, orgSlug, !sub.cancelAtPeriodEnd)} cancel={!sub.cancelAtPeriodEnd} /> : <p className="text-sm text-muted">Only people who manage billing can change renewal.</p>}
        </section>
      )}
    </>
  )
}
