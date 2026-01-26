import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { RANGES, REQUEST_LOG_RETENTION_DAYS, STATUS_FILTERS, STATUS_FILTER_LABELS, getAnalytics, listRequestLog, parseRange, parseStatusFilter } from '@/modules/analytics'
import { isAddonEnabled } from '@/modules/addons'
import { usageSummary } from '@/modules/limits'
import { PageHeader, SectionTitle, Surface, EmptyState } from '@/components/ui/surface'
import { UsageMeter } from '@/components/ui/meter'
import { Button, LinkButton } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Table, THead, TBody, Tr, Th, Td } from '@/components/ui/table'
import { formatDateTime, formatNumber, timeAgo, cn } from '@/lib/utils'
import { actionLabel } from '../audit/labels'
import { AddonOffNotice } from '../products/addon-off'
import { BarChart, ChartPanel, HBars, type Point } from './charts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const md = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`

export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { orgSlug } = await params
  const sp = await searchParams
  const { ctx } = await requireTenant(orgSlug, 'analytics.read', 'analytics')
  if (!(await isAddonEnabled(ctx, 'analytics'))) {
    return (<><PageHeader title="Analytics" description="Usage, API errors and latency, and isolation runs." /><AddonOffNotice addon="analytics" ctx={ctx} /></>)
  }
  const range = parseRange(sp.range)
  const status = parseStatusFilter(sp.status)
  const [a, log, usage] = await Promise.all([
    getAnalytics(ctx, { rangeDays: range }), listRequestLog(ctx, { status, limit: 50, rangeDays: range }),
    ctx.permissions.has('usage.read') ? usageSummary(ctx) : Promise.resolve(null),
  ])
  const api = a.api
  const apiDays: Point[] = api.perDay.map((d) => ({ label: md(d.day), short: String(Number(d.day.slice(8, 10))), value: d.requests }))
  const clientErrors = api.errors - api.serverErrors

  const days: Point[] = a.days.map((d) => ({ label: md(d.day), short: String(Number(d.day.slice(8, 10))), value: d.events }))
  const weeks: Point[] = a.memberGrowth.map((w) => ({ label: `Week of ${md(w.week)}`, short: md(w.week), value: w.joined }))
  const months: Point[] = a.apiRequests.map((m) => ({ label: `${MONTHS[Number(m.month.slice(5, 7)) - 1]} ${m.month.slice(0, 4)}`, short: MONTHS[Number(m.month.slice(5, 7)) - 1]!, value: m.total }))
  const eventsInRange = a.days.reduce((n, d) => n + d.events, 0)
  const memberTotal = a.roles.reduce((n, r) => n + r.count, 0)
  const inv = a.invites
  const topMax = Math.max(1, ...a.topActions.map((t) => t.count))
  const rate = inv.acceptanceRate

  return (
    <>
      <PageHeader title="Analytics" description="How this organization is used: activity, API calls, isolation runs, people and quota. Times are in UTC."
        actions={
          <nav aria-label="Time range" className="flex rounded-lg border border-line-strong bg-surface p-0.5">
            {RANGES.map((r) => (
              <Link key={r} href={`/app/${orgSlug}/analytics?range=${r}${status !== 'all' ? `&status=${status}` : ''}`} aria-current={r === range ? 'page' : undefined}
                className={cn('flex h-9 items-center rounded-md px-3 text-sm', r === range ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
                {r} days
              </Link>
            ))}
          </nav>
        } />

      <Surface className="mb-6 p-5">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
          <Stat label="Active members, 30 days" value={formatNumber(a.activeMembers30d)} note="Members who did something that was logged" />
          <Stat label={`Events, ${range} days`} value={formatNumber(eventsInRange)} note="Entries in the audit log" />
          <Stat label="Members" value={formatNumber(memberTotal)} note="Across all roles" />
          <Stat label="Invitations accepted" value={rate === null ? 'None decided yet' : `${rate}%`} note="Of invitations that were accepted, revoked or expired" />
        </dl>
      </Surface>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartPanel title="Activity per day" summary={eventsInRange === 0 ? `No logged activity in the last ${range} days.` : `${formatNumber(eventsInRange)} logged events in the last ${range} days.`}>
          <BarChart title={`Logged events per day, last ${range} days`} data={days} xTitle={`Day of month, ${md(a.days[0]?.day ?? '2000-01-01')} to ${md(a.days.at(-1)?.day ?? '2000-01-01')}`} yTitle="Events" unit="Events" />
        </ChartPanel>

        <ChartPanel title="Members joined per week" summary="Counted by the week each current member joined.">
          {weeks.length === 0 ? <p className="text-sm text-ink-2">No members yet.</p> : <BarChart title="Members who joined, by week" data={weeks} xTitle="Week starting" yTitle="Members joined" unit="Members joined" />}
        </ChartPanel>

        <ChartPanel title="Invitation funnel" summary={inv.sent === 0 ? 'No invitations have been sent.' : rate === null ? `${inv.sent} sent. None has been accepted, revoked or expired yet.` : `${rate}% of decided invitations were accepted.`}>
          {inv.sent === 0
            ? <EmptyState title="No invitations yet" description="Invite someone from the Invitations page to see how many accept." action={ctx.permissions.has('members.invite') ? <LinkButton href={`/app/${orgSlug}/invitations`} size="sm">Invite people</LinkButton> : undefined} />
            : <HBars ariaLabel="Invitation funnel" of={inv.sent} items={[
              { label: 'Sent', value: inv.sent },
              { label: 'Accepted', value: inv.accepted },
              { label: 'Pending', value: inv.pending },
              { label: 'Revoked', value: inv.revoked },
              { label: 'Expired', value: inv.expired },
            ]} />}
        </ChartPanel>

        <ChartPanel title="Members by role" summary={`${formatNumber(memberTotal)} ${memberTotal === 1 ? 'member' : 'members'}.`}>
          {a.roles.length === 0 ? <p className="text-sm text-ink-2">No members yet.</p> : <HBars ariaLabel="Members by role" of={memberTotal} items={a.roles.map((r) => ({ label: r.name, value: r.count }))} />}
        </ChartPanel>

        <ChartPanel title={`Top actions, ${range} days`} summary="The most frequent entries in the audit log.">
          {a.topActions.length === 0 ? <p className="text-sm text-ink-2">Nothing has been logged in the last {range} days.</p> : <HBars ariaLabel="Top actions" of={topMax} items={a.topActions.map((t) => ({ label: actionLabel(t.action), value: t.count }))} />}
        </ChartPanel>

        <ChartPanel title="API requests by month" summary="Requests counted against the plan, per calendar month.">
          {months.length === 0 ? <p className="text-sm text-ink-2">No API requests have been recorded yet. Requests made with an API key show up here.</p> : <BarChart title="API requests per month" data={months} xTitle="Month (UTC)" yTitle="Requests" unit="Requests" />}
        </ChartPanel>
      </div>


      <section className="mb-10 mt-2">
        <SectionTitle title="API requests, errors and latency" description={`Calls made with API keys on /api/v1, last ${range} days. The log keeps ${REQUEST_LOG_RETENTION_DAYS} days, so longer ranges show what is kept.`} />
        <Surface className="mb-6 p-5">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
            <Stat label="API requests" value={formatNumber(api.total)} note={`In the last ${range} days`} />
            <Stat label="Error rate" value={api.errorRate === null ? 'No requests' : `${api.errorRate}%`} note={api.total === 0 ? 'Share of requests answered 4xx or 5xx' : `${formatNumber(api.errors)} of ${formatNumber(api.total)} answered 4xx or 5xx`} />
            <Stat label="Median latency" value={api.p50Ms === null ? 'No requests' : `${formatNumber(api.p50Ms)} ms`} note="Half of requests were faster (p50)" />
            <Stat label="Slow-request latency" value={api.p95Ms === null ? 'No requests' : `${formatNumber(api.p95Ms)} ms`} note="95 in 100 requests were faster (p95)" />
          </dl>
        </Surface>
        <div className="grid gap-6 lg:grid-cols-2">
          <ChartPanel title="Requests per day" summary={api.total === 0 ? `No API requests in the last ${range} days.` : `${formatNumber(api.total)} requests in the last ${range} days.`}>
            {api.total === 0
              ? <EmptyState title="No API requests in this range" description="Calls made with an API key show up here. Create a key in Settings, then call the API with it." action={ctx.permissions.has('apikeys.manage') ? <LinkButton href={`/app/${orgSlug}/settings/api-keys`} size="sm">Open API keys</LinkButton> : undefined} />
              : <BarChart title={`API requests per day, last ${range} days`} data={apiDays} xTitle={`Day of month, ${md(api.perDay[0]?.day ?? '2000-01-01')} to ${md(api.perDay.at(-1)?.day ?? '2000-01-01')}`} yTitle="Requests" unit="Requests" />}
          </ChartPanel>
          <div className="grid content-start gap-6">
            <ChartPanel title="Outcomes" summary="How the requests ended.">
              {api.total === 0 ? <p className="text-sm text-ink-2">Nothing to show yet.</p> : (
                <HBars ariaLabel="Request outcomes" of={api.total} items={[
                  { label: 'Successful (2xx and 3xx)', value: api.total - api.errors },
                  { label: 'Client errors (4xx)', value: clientErrors },
                  { label: 'Server errors (5xx)', value: api.serverErrors },
                ]} />
              )}
            </ChartPanel>
            <ChartPanel title="Isolation runs" summary={a.isolation.runs === 0 ? `No isolation runs in the last ${range} days.` : `${a.isolation.cleanShare}% of runs denied every probe.`}>
              <dl className="grid grid-cols-2 gap-4">
                <Stat label="Runs" value={formatNumber(a.isolation.runs)} note={a.isolation.lastRunAt ? `Latest ${timeAgo(a.isolation.lastRunAt)}` : 'None recorded'} />
                <Stat label="Clean runs" value={a.isolation.cleanShare === null ? 'None yet' : `${formatNumber(a.isolation.cleanRuns)} of ${formatNumber(a.isolation.runs)}`} note="Every probe was denied" />
              </dl>
              {ctx.permissions.has('isolation.run') && <div className="mt-4"><LinkButton href={`/app/${orgSlug}/isolation`} variant="secondary" size="sm">Open isolation console</LinkButton></div>}
            </ChartPanel>
          </div>
        </div>
      </section>

      <section className="mb-10">
        <SectionTitle title="Request log" description="The 50 newest API-key requests in this range. Routes show the template, never ids, query strings or bodies." />
        <form method="get" aria-label="Filter the request log" className="mb-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="range" value={range} />
          <div className="grid gap-1.5">
            <label htmlFor="status" className="text-sm font-medium text-ink">Status</label>
            <Select id="status" name="status" defaultValue={status} className="w-64">
              {STATUS_FILTERS.map((f) => <option key={f} value={f}>{STATUS_FILTER_LABELS[f]}</option>)}
            </Select>
          </div>
          <Button type="submit" variant="secondary">Apply filter</Button>
          {status !== 'all' && <LinkButton href={`/app/${orgSlug}/analytics?range=${range}`} variant="ghost">Clear filter</LinkButton>}
        </form>
        {log.length === 0 ? (
          <EmptyState title={status === 'all' ? 'No requests logged in this range' : 'No requests match this status'} description={status === 'all' ? 'Requests made with an API key appear here within a few seconds.' : 'Choose another status, or clear the filter.'} />
        ) : (
          <Table aria-label="API request log">
            <THead><Tr><Th>Time</Th><Th>Method</Th><Th>Route</Th><Th>Status</Th><Th>Duration</Th><Th>Key</Th></Tr></THead>
            <TBody>
              {log.map((r) => (
                <Tr key={r.id}>
                  <Td label="Time" className="text-ink-2"><time dateTime={r.createdAt.toISOString()} title={formatDateTime(r.createdAt)}>{formatDateTime(r.createdAt)}</time></Td>
                  <Td label="Method" className="font-medium text-ink">{r.method}</Td>
                  <Td label="Route" className="max-w-80 break-all font-mono text-[13px] text-ink-2">{r.route}</Td>
                  <Td label="Status" className="tnum"><span className={r.status >= 500 ? 'font-semibold text-deny' : r.status >= 400 ? 'font-semibold text-warn' : 'text-ink'}>{r.status}</span> <span className="text-[13px] text-muted">{r.status >= 500 ? 'server error' : r.status >= 400 ? 'client error' : 'ok'}</span></Td>
                  <Td label="Duration" className="tnum text-ink-2">{formatNumber(r.durationMs)} ms</Td>
                  <Td label="Key">{r.keyPrefix ? <code className="font-mono text-[13px] text-ink-2">enc_live_{r.keyPrefix}_…</code> : <span className="text-muted">Unknown</span>}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      {usage && (
        <section className="mt-10">
          <SectionTitle title="Quota consumption" description={`${usage.plan.name} plan, this month. Full detail is on the usage page.`}
            actions={<LinkButton href={`/app/${orgSlug}/usage`} variant="secondary" size="sm">Open usage</LinkButton>} />
          <Surface className="grid gap-6 p-5 md:grid-cols-2">
            {usage.meters.map((m) => <UsageMeter key={m.metric} label={m.label} used={m.used} limit={m.limit} state={m.state} kind={m.kind} />)}
          </Surface>
        </section>
      )}
    </>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5"><span className="tnum text-2xl font-semibold tracking-tight text-ink">{value}</span><span className="mt-0.5 block text-[13px] text-ink-2">{note}</span></dd>
    </div>
  )
}
