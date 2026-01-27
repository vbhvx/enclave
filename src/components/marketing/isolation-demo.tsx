'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { runIsolationDemo, type DemoResponse } from '@/app/actions/demo'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Row = Extract<DemoResponse, { ok: true }>['results'][number]
const SOURCE: Record<string, string> = { rls: 'Row-level security', api_guard: 'Service guard', none: 'Not denied' }

/**
 * Runs the real probe battery on the server against two sandbox tenants and reveals the results one by one.
 * Nothing here is mocked: the rows come from Postgres with row-level security on.
 */
export function IsolationDemo({ titles, controlAvailable }: { titles: string[]; controlAvailable: boolean }) {
  const [pending, start] = useTransition()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [shown, setShown] = useState(0)
  const [broken, setBroken] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => () => { if (timer.current) clearInterval(timer.current) }, [])

  const run = (mode: 'enforced' | 'control') => {
    setError(null); setRows(null); setShown(0)
    if (timer.current) clearInterval(timer.current)
    start(async () => {
      const res = await runIsolationDemo(mode)
      if (!res.ok) { setError(res.error); return }
      setRows(res.results)
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reduce) { setShown(res.results.length); return }
      let i = 0
      timer.current = setInterval(() => { i += 1; setShown(i); if (i >= res.results.length && timer.current) clearInterval(timer.current) }, 110)
    })
  }

  const done = rows !== null && shown >= rows.length
  const denied = rows ? rows.slice(0, shown).filter((r) => r.passed).length : 0
  const leaked = rows ? rows.slice(0, shown).filter((r) => !r.passed).length : 0
  const list = rows ?? titles.map((t, i) => ({ key: String(i), title: t, expected: '', actual: '', passed: true, source: 'none' as const }))

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-lift">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <p className="text-sm font-medium text-ink">Northwind tries to read Contoso</p>
        <div className="flex items-center gap-2">
          {controlAvailable && (
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
              <input type="checkbox" checked={broken} onChange={(e) => setBroken(e.target.checked)} className="size-4 accent-[var(--deny)]" />
              Turn row-level security off
            </label>
          )}
          <Button size="sm" onClick={() => run(broken ? 'control' : 'enforced')} loading={pending}>{rows ? 'Run again' : 'Run the check'}</Button>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-0 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <Rooms state={!rows ? 'idle' : done ? (leaked ? 'leak' : 'denied') : 'running'} />
        <ul className="divide-y divide-line border-t border-line md:border-l md:border-t-0" aria-label="Probe results">
          {list.map((r, i) => {
            const visible = rows !== null && i < shown
            return (
              <li key={r.key} className={cn('flex items-start gap-3 px-4 py-2.5 text-sm', visible && 'tick-in')}>
                <span aria-hidden className={cn('mt-1 grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-bold', !visible ? 'border border-line-strong' : r.passed ? 'bg-accent text-accent-ink' : 'bg-deny text-white')}>{visible ? (r.passed ? '✓' : '!') : ''}</span>
                <div className="min-w-0 flex-1">
                  <p className={cn('truncate', visible ? 'text-ink' : 'text-muted')}>{r.title}</p>
                  {visible && <p className="text-[13px] text-ink-2"><span className={r.passed ? 'text-accent' : 'font-semibold text-deny'}>{r.passed ? 'Denied' : 'Leaked'}</span>: {r.actual}{r.passed ? <span className="text-muted"> · {SOURCE[r.source]}</span> : null}</p>}
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      <div aria-live="polite" className="border-t border-line bg-surface-2/60 px-4 py-3 text-sm">
        {error ? <span className="font-medium text-deny">{error}</span>
          : !rows ? <span className="text-ink-2">{titles.length} probes. Each runs as Northwind against Contoso&rsquo;s data, in a transaction that is always rolled back.</span>
          : !done ? <span className="text-ink-2">Running… {shown} of {rows.length}</span>
          : leaked === 0 ? <span className="font-medium text-accent">{denied} of {rows.length} probes denied. Nothing from Contoso was visible.</span>
          : <span className="font-medium text-deny">{leaked} of {rows.length} probes leaked data. This is what a missing policy looks like, and why the check exists.</span>}
      </div>
    </div>
  )
}

function Rooms({ state }: { state: 'idle' | 'running' | 'denied' | 'leak' }) {
  const wall = state === 'leak' ? 'var(--deny)' : 'var(--ink)'
  return (
    <div className="grid place-items-center p-5">
      <svg viewBox="0 0 240 220" role="img" aria-label={state === 'leak' ? 'Northwind reaches into Contoso' : state === 'denied' ? 'Northwind is stopped at Contoso’s wall' : 'Two separate tenants, Northwind and Contoso'} className="w-full max-w-[15rem]">
        <g fill="none" strokeWidth="2.5" strokeLinejoin="round">
          <rect x="8" y="12" width="96" height="84" rx="6" stroke="var(--ink)" />
          <rect x="136" y="124" width="96" height="84" rx="6" stroke={wall} strokeDasharray={state === 'leak' ? '5 5' : undefined} />
        </g>
        <text x="20" y="38" fontSize="13" fontWeight="600" fill="var(--ink)">Northwind</text>
        <text x="148" y="150" fontSize="13" fontWeight="600" fill="var(--ink)">Contoso</text>
        <g fill="var(--muted)"><rect x="20" y="52" width="52" height="6" rx="3" /><rect x="20" y="66" width="36" height="6" rx="3" /><rect x="148" y="164" width="60" height="6" rx="3" /><rect x="148" y="178" width="40" height="6" rx="3" /></g>
        <path d="M70 96 C 70 150, 110 150, 134 150" fill="none" stroke={state === 'leak' ? 'var(--deny)' : 'var(--accent)'} strokeWidth="2.5" strokeDasharray="6 5" opacity={state === 'idle' ? 0.35 : 1} className={state === 'running' ? 'animate-pulse' : ''} />
        {state === 'denied' && <g stroke="var(--deny)" strokeWidth="3.5" strokeLinecap="round"><path d="M126 142l16 16M142 142l-16 16" /></g>}
        {state === 'leak' && <circle cx="148" cy="150" r="6" fill="var(--deny)" />}
      </svg>
    </div>
  )
}
