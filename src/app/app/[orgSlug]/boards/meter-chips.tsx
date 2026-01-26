import type { MeterRow } from '@/modules/limits'
import { formatNumber } from '@/lib/utils'
import { cn } from '@/lib/utils'

const NOTE = { ok: '', warning: 'nearing limit', full: 'limit reached', over: 'over limit' } as const

/** "Boards 2 of 3" chips. The state is written out, so the colour is only a hint. */
export function MeterChips({ meters, orgSlug, canSeeUsage }: { meters: MeterRow[]; orgSlug: string; canSeeUsage: boolean }) {
  return (
    <ul className="mb-6 flex flex-wrap gap-2" aria-label="Plan usage">
      {meters.map((m) => (
        <li key={m.metric} className={cn('rounded-full border px-3 py-1 text-[13px]', m.state === 'ok' ? 'border-line bg-surface text-ink-2' : m.state === 'warning' ? 'border-transparent bg-warn-soft text-ink' : 'border-transparent bg-deny-soft text-ink')}>
          <span className="font-medium text-ink">{m.label}</span>{' '}
          <span className="tnum">{formatNumber(m.used)} of {formatNumber(m.limit)}</span>
          {NOTE[m.state] && <span className="font-semibold">, {NOTE[m.state]}</span>}
        </li>
      ))}
      {canSeeUsage && <li className="px-1 py-1 text-[13px]"><a href={`/app/${orgSlug}/usage`} className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">Usage details</a></li>}
    </ul>
  )
}
