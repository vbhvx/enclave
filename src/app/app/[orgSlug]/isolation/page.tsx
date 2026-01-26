import Link from 'next/link'
import { requireTenant, getRequestMeta } from '@/lib/server/session'
import { resolveTenantBySlug } from '@/lib/tenant'
import { isAddonEnabled } from '@/modules/addons'
import { AddonOffNotice } from '../products/addon-off'
import { controlRunAvailable, listPeers, listRuns } from '@/modules/isolation'
import { PageHeader, SectionTitle, Surface, EmptyState, Notice } from '@/components/ui/surface'
import { Table, THead, TBody, Tr, Th, Td } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { formatDateTime, timeAgo } from '@/lib/utils'
import { RunForm } from './run-form'
import { runProbesAction } from './actions'
import { HowToRead } from './how-to-read'

export default async function IsolationPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'isolation.run', 'isolation')
  if (!(await isAddonEnabled(ctx, 'isolation_console'))) {
    return (<><PageHeader title="Tenant isolation console" description="Check that one organization can never read or change another organization’s data." /><AddonOffNotice addon="isolation_console" ctx={ctx} /></>)
  }

  const meta = await getRequestMeta()
  const [allPeers, runs] = await Promise.all([listPeers(ctx), listRuns(ctx, 10)])
  // Another org of yours is only a valid target if you may run probes there too.
  const peers = (await Promise.all(allPeers.map(async (p) => {
    if (p.kind === 'sandbox') return p
    const r = await resolveTenantBySlug(ctx.userId, p.slug, { requestId: meta.requestId })
    return r.kind === 'ok' && r.ctx.permissions.has('isolation.run') ? p : null
  }))).filter((p) => p !== null)
  const writable = ctx.orgStatus === 'active'

  return (
    <>
      <PageHeader
        title="Tenant isolation console"
        description="Check that one organization can never read or change another organization’s data. The probes run against the real database, with the same rules the rest of the app uses."
      />

      {!writable && (
        <div className="mb-6"><Notice tone="warn" title="This organization is read-only">Probes write a run record, so they are paused while the organization is archived. Past runs stay available below.</Notice></div>
      )}

      {writable && (
        <Surface className="mb-10">
          <RunForm action={runProbesAction.bind(null, orgSlug)} orgName={ctx.orgName} peers={peers.map((p) => ({ id: p.id, name: p.name, kind: p.kind }))} controlAvailable={controlRunAvailable()} />
        </Surface>
      )}

      <section className="mb-10">
        <SectionTitle title="Run history" description="The ten most recent runs for this organization." />
        {runs.length === 0 ? (
          <EmptyState title="No runs yet" description="Pick an organization above and run the probes. The result is saved here so you can show it later." />
        ) : (
          <Table aria-label="Probe runs">
            <THead><Tr><Th>Run</Th><Th>Tested against</Th><Th>Result</Th><Th>Started by</Th><Th>When</Th></Tr></THead>
            <TBody>
              {runs.map((r) => {
                const clean = r.passed === r.total
                return (
                  <Tr key={r.id}>
                    <Td label="Run"><Link href={`/app/${orgSlug}/isolation/runs/${r.id}`} className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">View run</Link>
                      {r.mode === 'control' && <Badge className="ml-2">Control run</Badge>}</Td>
                    <Td label="Against">{r.orgBName}</Td>
                    <Td label="Result" className="tnum">
                      {r.status === 'completed' ? <span className={clean ? 'text-accent' : 'font-semibold text-deny'}>{clean ? 'Passed' : 'Failed'}: {r.passed} of {r.total} denied</span> : <span className="text-ink-2">{r.status === 'running' ? 'Not finished' : 'Run failed'}</span>}
                    </Td>
                    <Td label="Started by">{r.startedByName ?? 'Unknown'}</Td>
                    <Td label="When"><time dateTime={r.createdAt.toISOString()} title={timeAgo(r.createdAt)}>{formatDateTime(r.createdAt)}</time></Td>
                  </Tr>
                )
              })}
            </TBody>
          </Table>
        )}
      </section>

      <HowToRead />
    </>
  )
}
