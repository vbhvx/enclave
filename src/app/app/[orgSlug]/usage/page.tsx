import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { env } from '@/lib/env'
import { usageSummary } from '@/modules/limits'
import { PageHeader, SectionTitle, Surface, Notice, DescriptionList } from '@/components/ui/surface'
import { LinkButton } from '@/components/ui/button'
import { UsageMeter } from '@/components/ui/meter'
import { Badge } from '@/components/ui/badge'
import { formatDate, formatMoney, formatNumber } from '@/lib/utils'
import { checkLimitAction } from './actions'
import { CheckLimit } from './check-limit'

export default async function UsagePage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'usage.read', 'usage')
  const u = await usageSummary(ctx)
  const canBill = ctx.permissions.has('billing.manage')
  const over = u.meters.filter((m) => m.state === 'over')
  const frozen = ctx.orgStatus !== 'active'
  const members = u.meters.find((m) => m.metric === 'members')

  return (
    <>
      <PageHeader
        title="Usage and limits"
        description="What this organization has used against its plan. Boards, members and cards are hard limits. API requests are a soft limit counted per month."
        actions={canBill ? <LinkButton href={`/app/${orgSlug}/settings/subscription`} variant="secondary">Manage plan</LinkButton> : undefined}
      />

      <div className="grid gap-4">
        {frozen && (
          <Notice tone="warn" title="Usage is frozen">
            {ctx.orgName} is {ctx.orgStatus === 'archived' ? 'archived' : 'scheduled for deletion'}, so nothing can be created and the numbers below will not change until it is restored.
          </Notice>
        )}
        {u.overLimit && (
          <Notice tone="deny" title="This organization is over its plan limit"
            action={canBill ? <LinkButton href={`/app/${orgSlug}/settings/subscription`} size="sm">Change plan</LinkButton> : undefined}>
            {over.map((m) => `${m.label}: ${formatNumber(m.used)} in use, plan allows ${formatNumber(m.limit)}`).join('. ')}.
            {' '}Existing data is kept, but you cannot add more of {over.length === 1 ? 'this' : 'these'} until you remove some or move to a bigger plan.
            {!canBill && ' Ask an owner or an admin who manages billing.'}
          </Notice>
        )}

        <Surface className="p-5">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-muted">Current plan</p>
              <p className="text-lg font-semibold text-ink">
                {canBill ? <Link href={`/app/${orgSlug}/settings/subscription`} className="underline decoration-line-strong underline-offset-4 hover:decoration-accent">{u.plan.name}</Link> : u.plan.name}
                <span className="ml-2 text-sm font-normal text-ink-2">{u.plan.priceCents === 0 ? 'Free' : `${formatMoney(u.plan.priceCents)} per month`}</span>
              </p>
            </div>
            <Badge>Month started {formatDate(`${u.period.start}T00:00:00Z`)}</Badge>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            {u.meters.map((m) => <UsageMeter key={m.metric} label={m.label} used={m.used} limit={m.limit} state={m.state} kind={m.kind} />)}
          </div>
        </Surface>

        <Surface className="p-5">
          <h2 className="text-base font-semibold text-ink">How these are counted</h2>
          <div className="mt-3">
            <DescriptionList items={[
              { label: 'Seats', value: <>Members plus pending invitations count toward the member limit. {u.pendingInvites > 0 ? `${u.pendingInvites} pending ${u.pendingInvites === 1 ? 'invitation holds' : 'invitations hold'} a seat right now${members ? `, so ${formatNumber(members.used + u.pendingInvites)} of ${formatNumber(members.limit)} are reserved` : ''}.` : 'No invitations are pending right now.'}</> },
              { label: 'Hard limits', value: 'Creating a board, card or member past its limit is refused with an upgrade link. Nothing is partly created.' },
              { label: 'API requests', value: <>Counted per calendar month in UTC, starting {formatDate(`${u.period.start}T00:00:00Z`)}. The count is eventually consistent, so it can trail real traffic briefly.</> },
            ]} />
          </div>
        </Surface>

        <section>
          <SectionTitle title="Check a limit" description="For developers. Ask whether an amount would fit before your app tries to create it." />
          <Surface className="p-5">
            <CheckLimit action={checkLimitAction.bind(null, orgSlug)} orgId={ctx.orgId} baseUrl={env().APP_URL} />
          </Surface>
        </section>
      </div>
    </>
  )
}
