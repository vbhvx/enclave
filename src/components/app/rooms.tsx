export type RoomsState = 'idle' | 'running' | 'denied' | 'leak'

/**
 * Two tenants drawn as separate rooms, with the probe path between them. Same visual language as the
 * landing page demo. The state is also given as text by the caller; the drawing never carries it alone.
 */
export function Rooms({ state, from, to, className }: { state: RoomsState; from: string; to: string; className?: string }) {
  const wall = state === 'leak' ? 'var(--deny)' : 'var(--ink)'
  const label =
    state === 'leak' ? `${from} reaches into ${to}`
    : state === 'denied' ? `${from} is stopped at ${to}’s wall`
    : state === 'running' ? `${from} is trying to reach ${to}`
    : `Two separate tenants, ${from} and ${to}`
  return (
    <svg viewBox="0 0 240 220" role="img" aria-label={label} className={className ?? 'w-full max-w-[15rem]'}>
      <g fill="none" strokeWidth="2.5" strokeLinejoin="round">
        <rect x="8" y="12" width="96" height="84" rx="6" stroke="var(--ink)" />
        <rect x="136" y="124" width="96" height="84" rx="6" stroke={wall} strokeDasharray={state === 'leak' ? '5 5' : undefined} />
      </g>
      <text x="20" y="38" fontSize="13" fontWeight="600" fill="var(--ink)">{clip(from)}</text>
      <text x="148" y="150" fontSize="13" fontWeight="600" fill="var(--ink)">{clip(to)}</text>
      <g fill="var(--muted)">
        <rect x="20" y="52" width="52" height="6" rx="3" /><rect x="20" y="66" width="36" height="6" rx="3" />
        <rect x="148" y="164" width="60" height="6" rx="3" /><rect x="148" y="178" width="40" height="6" rx="3" />
      </g>
      <path d="M70 96 C 70 150, 110 150, 134 150" fill="none" stroke={state === 'leak' ? 'var(--deny)' : 'var(--accent)'} strokeWidth="2.5" strokeDasharray="6 5" opacity={state === 'idle' ? 0.35 : 1} className={state === 'running' ? 'animate-pulse' : ''} />
      {state === 'denied' && <g stroke="var(--deny)" strokeWidth="3.5" strokeLinecap="round"><path d="M126 142l16 16M142 142l-16 16" /></g>}
      {state === 'leak' && <circle cx="148" cy="150" r="6" fill="var(--deny)" />}
    </svg>
  )
}

// Room labels are 13px wide-ish text in an 84px room: keep them to what fits.
const clip = (s: string) => {
  const name = s.replace(/\s*\(sandbox\)$/, '')
  return name.length > 11 ? `${name.slice(0, 10)}…` : name
}
