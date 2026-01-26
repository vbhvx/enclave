import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireTenant } from '@/lib/server/session'
import { isDomainError } from '@/lib/errors'
import { getRun } from '@/modules/isolation'
import { isAddonEnabled } from '@/modules/addons'
import { AddonOffNotice } from '../../../products/addon-off'
import { PageHeader } from '@/components/ui/surface'
import { LinkButton } from '@/components/ui/button'
import { RunView } from './run-view'
import { HowToRead } from '../../how-to-read'

export default async function RunPage({ params, searchParams }: { params: Promise<{ orgSlug: string; runId: string }>; searchParams: Promise<{ fresh?: string }> }) {
  const { orgSlug, runId } = await params
  const { fresh } = await searchParams
  const { ctx } = await requireTenant(orgSlug, 'isolation.run', `isolation/runs/${runId}`)
  if (!(await isAddonEnabled(ctx, 'isolation_console'))) {
    return (<><PageHeader title="Tenant isolation console" description="Check that one organization can never read or change another organization’s data." /><AddonOffNotice addon="isolation_console" ctx={ctx} /></>)
  }
  const run = await getRun(ctx, runId).catch((e) => { if (isDomainError(e) && e.code === 'NOT_FOUND') notFound(); throw e })
  // Only a run that just finished is replayed row by row; opening an old run shows everything at once.
  const animate = fresh === '1' && run.status === 'completed' && Date.now() - run.createdAt.getTime() < 120_000

  return (
    <>
      <nav aria-label="Back" className="mb-3 text-sm"><Link href={`/app/${orgSlug}/isolation`} className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">Back to the isolation console</Link></nav>
      <PageHeader
        title={`${ctx.orgName} against ${run.orgBName}`}
        description={run.mode === 'control' ? 'Control run: row-level security was bypassed on purpose to show that the probes can detect a leak.' : 'Each probe tried to read, change or write data that belongs to the other organization.'}
        actions={<LinkButton href={`/app/${orgSlug}/isolation`} variant="secondary">Run again</LinkButton>}
      />
      <RunView
        orgName={ctx.orgName}
        animate={animate}
        run={{
          id: run.id, mode: run.mode, status: run.status, total: run.total, passed: run.passed, orgBName: run.orgBName,
          createdAt: run.createdAt.toISOString(), finishedAt: run.finishedAt?.toISOString() ?? null, startedByName: run.startedByName,
          results: run.results.map((r) => ({ position: r.position, title: r.title, expected: r.expected, actual: r.actual, passed: r.passed, source: r.source, detail: r.detail })),
        }}
      />
      <div className="mt-10"><HowToRead /></div>
    </>
  )
}
