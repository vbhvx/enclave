'use client'
import { useEffect, useState } from 'react'
import { Rooms } from '@/components/app/rooms'
import { Notice, Surface } from '@/components/ui/surface'
import { Table, THead, TBody, Tr, Th, Td } from '@/components/ui/table'
import { cn, formatDateTime, timeAgo } from '@/lib/utils'

interface Result { position: number; title: string; expected: string; actual: string; passed: boolean; source: 'rls' | 'api_guard' | 'none'; detail: string | null }
interface RunData {
  id: string; mode: 'enforced' | 'control'; status: 'running' | 'completed' | 'failed'; total: number; passed: number; orgBName: string
  createdAt: string; finishedAt: string | null; startedByName: string | null; results: Result[]
}

const SOURCE = { rls: 'Row-level security', api_guard: 'Service guard', none: 'Not denied' } as const

export function RunView({ run, orgName, animate }: { run: RunData; orgName: string; animate: boolean }) {
  const total = run.results.length
  const [shown, setShown] = useState(animate ? 0 : total)

  // Results are already stored; reveal them one by one so the run reads as it happened. Skipped for reduced motion.
  useEffect(() => {
    if (!animate) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(total); return }
    let i = 0
    const t = setInterval(() => { i += 1; setShown(i); if (i >= total) clearInterval(t) }, 140)
    return () => clearInterval(t)
  }, [animate, total])

  const done = shown >= total
  const visible = run.results.slice(0, shown)
  const denied = visible.filter((r) => r.passed).length
  const failed = visible.length - denied
  const control = run.mode === 'control'
  const finalState = !done ? 'running' : failed > 0 ? 'leak' : 'denied'
  const duration = run.finishedAt ? Math.max(0, new Date(run.finishedAt).getTime() - new Date(run.createdAt).getTime()) : null

  const summary = !done ? `Checking… ${shown} of ${total} probes done`
    : `${denied} of ${total} probes denied`
  const announce = !done ? '' : failed === 0 ? `${denied} of ${total} probes denied. Nothing from ${run.orgBName} was visible or changed.`
    : control ? `${failed} of ${total} probes got through. That is expected in a control run.` : `${failed} of ${total} probes were not denied. Isolation failed.`

  return (
    <div className="grid gap-6">
      {run.status !== 'completed' && (
        <Notice tone="warn" title={run.status === 'running' ? 'This run did not finish' : 'This run failed'}>Results below are only the probes that were recorded. Start a new run to get a full result.</Notice>
      )}

      {done && failed > 0 && !control && (
        <Notice tone="deny" title={`Isolation failed: ${failed} ${failed === 1 ? 'probe was' : 'probes were'} not denied`}>
          <span className="block"><strong className="font-semibold">Failed</strong> means a query could see or change {run.orgBName}&rsquo;s data from {orgName}. Check that row-level security is enabled and forced on the tables behind the failed probes, that each policy compares <span className="font-mono text-[13px]">org_id</span> with the acting organization, and that the app connects with a role that cannot bypass it. Fix it before shipping.</span>
        </Notice>
      )}
      {done && control && (
        <Notice tone="accent" title="This was a control run">
          Row-level security was bypassed on purpose, so the row-level probes are expected to fail. That shows the probes can detect a leak, which is what makes a clean normal run meaningful. Nothing was written.
        </Notice>
      )}

      <Surface className="grid gap-4 p-5 md:grid-cols-[15rem_1fr] md:items-center">
        <div className="justify-self-center"><Rooms state={finalState} from={orgName} to={run.orgBName} /></div>
        <div>
          <p className={cn('tnum text-2xl font-semibold tracking-tight', done && (failed === 0 ? 'text-accent' : control ? 'text-ink' : 'text-deny'))} aria-hidden>{summary}</p>
          <p className="sr-only" aria-live="polite" role="status">{announce}</p>
          <p className="mt-1 text-sm text-ink-2">
            {done ? (failed === 0 ? `${orgName} could not read or change anything that belongs to ${run.orgBName}.` : control ? 'Some probes got through because row-level security was off.' : `Some probes got through to ${run.orgBName}’s data.`) : `${orgName} is trying to reach ${run.orgBName}’s data.`}
          </p>
          <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt className="text-[13px] text-muted">Started by</dt><dd className="text-ink">{run.startedByName ?? 'Unknown'}</dd></div>
            <div><dt className="text-[13px] text-muted">Started</dt><dd className="text-ink"><time dateTime={run.createdAt} title={timeAgo(run.createdAt)}>{formatDateTime(run.createdAt)}</time></dd></div>
            <div><dt className="text-[13px] text-muted">Run time</dt><dd className="tnum text-ink">{duration === null ? 'Not finished' : duration < 1000 ? `${duration} ms` : `${(duration / 1000).toFixed(1)} s`}</dd></div>
            <div><dt className="text-[13px] text-muted">Mode</dt><dd className="text-ink">{control ? 'Control run (row-level security bypassed)' : 'Normal run (row-level security on)'}</dd></div>
          </dl>
        </div>
      </Surface>

      <Table aria-label="Probe results">
        <THead>
          <Tr><Th className="w-10">#</Th><Th>Probe</Th><Th>Expected</Th><Th>Actual</Th><Th>Result</Th><Th>Denial source</Th></Tr>
        </THead>
        <TBody>
          {run.results.map((r, i) => {
            const on = i < shown
            return (
              <Tr key={r.position} className={cn(on && animate && 'tick-in')}>
                <Td label="Number" className="tnum text-muted">{r.position}</Td>
                <Td label="Probe" className="font-medium text-ink">{r.title}</Td>
                <Td label="Expected" className="text-ink-2">{r.expected}</Td>
                <Td label="Actual" className="text-ink-2">{on ? <>{r.actual}{r.detail && <span className="block text-[13px] text-muted">{r.detail}</span>}</> : <span className="text-muted">Waiting</span>}</Td>
                <Td label="Result">{on ? <ResultMark passed={r.passed} /> : <span className="text-muted">Pending</span>}</Td>
                <Td label="Denial source" className="text-ink-2">{on ? SOURCE[r.source] : ''}</Td>
              </Tr>
            )
          })}
        </TBody>
      </Table>
    </div>
  )
}

/** Text first, shape second (check or cross in a ring); colour only reinforces. */
function ResultMark({ passed }: { passed: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 font-medium', passed ? 'text-accent' : 'text-deny')}>
      <svg viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {passed ? <><circle cx="8" cy="8" r="6.5" /><path d="M5 8.2l2 2L11 6" /></> : <><rect x="1.8" y="1.8" width="12.4" height="12.4" rx="2" /><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" /></>}
      </svg>
      {passed ? 'Denied' : 'Not denied'}
    </span>
  )
}
