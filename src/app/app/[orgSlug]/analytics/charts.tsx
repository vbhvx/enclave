import { useId, type ReactNode } from 'react'
import { Surface } from '@/components/ui/surface'
import { formatNumber } from '@/lib/utils'

export interface Point { label: string; short: string; value: number }

const niceMax = (n: number) => {
  if (n <= 4) return 4
  const pow = 10 ** Math.floor(Math.log10(n))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= n) return m * pow
  return n
}

/** Panel with a heading, an optional one-line reading of the chart, and the chart itself. */
export function ChartPanel({ title, summary, children }: { title: string; summary?: ReactNode; children: ReactNode }) {
  return (
    <Surface className="p-5">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {summary && <p className="mt-0.5 text-sm text-ink-2">{summary}</p>}
      <div className="mt-4">{children}</div>
    </Surface>
  )
}

/**
 * Vertical bars in one accent colour. Hand-written SVG: labelled axes, the peak and the latest bar labelled directly,
 * and the same numbers in a visually hidden table for screen readers.
 */
export function BarChart({ title, data, xTitle, yTitle, unit }: { title: string; data: Point[]; xTitle: string; yTitle: string; unit: string }) {
  const id = useId()
  const W = 360, H = 210, L = 46, R = 8, T = 20, B = 44
  const iw = W - L - R, ih = H - T - B
  const max = Math.max(0, ...data.map((d) => d.value))
  const top = niceMax(max)
  const slot = iw / Math.max(1, data.length)
  const bw = Math.min(26, slot * 0.68)
  const y = (v: number) => T + ih - (v / top) * ih
  const ticks = [0, top / 2, top]
  const peak = data.findIndex((d) => d.value === max && max > 0)
  const last = data.length - 1
  // Long ranges (up to 90 bars) would overprint their labels, so only every nth bar, counting back from the latest, is labelled below the axis.
  const every = Math.max(1, Math.ceil(data.length / 16))

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}t ${id}d`} className="h-auto w-full">
        <title id={`${id}t`}>{title}</title>
        <desc id={`${id}d`}>{`${yTitle} by ${xTitle.toLowerCase()}. Highest value ${formatNumber(max)}. The same numbers are in the table that follows.`}</desc>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={L - 6} y={y(t) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted)" className="tnum">{formatNumber(Math.round(t))}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = L + slot * i + slot / 2
          const h = (d.value / top) * ih
          return (
            <g key={d.label}>
              {d.value > 0 && <rect x={cx - bw / 2} y={T + ih - h} width={bw} height={h} rx="2" fill="var(--accent)" />}
              {(i === peak || (i === last && d.value > 0)) && (
                <text x={cx} y={T + ih - h - 5} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--ink)" className="tnum">{formatNumber(d.value)}</text>
              )}
              {(last - i) % every === 0 && <text x={cx} y={T + ih + 14} textAnchor="middle" fontSize="10.5" fill="var(--ink-2)">{d.short}</text>}
            </g>
          )
        })}
        <text x={L + iw / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{xTitle}</text>
        <text transform={`translate(11 ${T + ih / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fill="var(--muted)">{yTitle}</text>
      </svg>
      <figcaption className="sr-only">{title}</figcaption>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead><tr><th scope="col">{xTitle}</th><th scope="col">{unit}</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.label}><th scope="row">{d.label}</th><td>{d.value}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

/** Horizontal bars with the number printed at the end of every row. `of` sets what a full bar means. */
export function HBars({ items, of, ariaLabel, suffix }: { items: { label: string; value: number; note?: string }[]; of: number; ariaLabel: string; suffix?: string }) {
  return (
    <ul aria-label={ariaLabel} className="grid gap-3">
      {items.map((i) => {
        const pct = of > 0 ? Math.max(i.value > 0 ? 2 : 0, Math.round((i.value / of) * 100)) : 0
        return (
          <li key={i.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-ink">{i.label}</span>
              <span className="tnum shrink-0 font-semibold text-ink">{formatNumber(i.value)}{suffix}{i.note && <span className="ml-1.5 font-normal text-muted">{i.note}</span>}</span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-2 ring-1 ring-inset ring-line" aria-hidden>
              <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
