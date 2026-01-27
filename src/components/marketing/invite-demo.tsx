'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

type State = 'pending' | 'accepted' | 'revoked' | 'expired'
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('')

/** A sample invitation (made-up address and token) that follows the same state machine as the real one. */
export function InviteDemo() {
  const [state, setState] = useState<State>('pending')
  const [token, setToken] = useState('7q3k9d2f41ae7c05')
  const [resends, setResends] = useState(0)
  const [log, setLog] = useState<string[]>(['Invitation created for sam@example.com as Member. Expires in 7 days.'])
  const note = (m: string) => setLog((l) => [m, ...l].slice(0, 5))
  const dead = state !== 'pending'

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-ink">sam@example.com <span className="text-muted">· Member</span></p>
          <StatusBadge status={state} />
        </div>
        <p className="mt-4 text-[13px] text-muted">Invite link</p>
        <p className={cn('mt-1 break-all rounded-lg bg-surface-2 px-3 py-2 font-mono text-[13px]', dead && 'text-muted line-through')}>enclave.example/invite/{token}…</p>
        <p className="mt-2 text-[13px] text-muted">Resent {resends} {resends === 1 ? 'time' : 'times'}. Only a hash of the token is stored.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={dead} onClick={() => { setToken('7q3k' + rand()); setResends((n) => n + 1); note('Resent. The old link stopped working and the new one is valid for 7 days.') }}>Resend</Button>
          <Button size="sm" variant="secondary" disabled={dead} onClick={() => { setState('revoked'); note('Revoked. The link no longer works.') }}>Revoke</Button>
          <Button size="sm" variant="secondary" disabled={dead} onClick={() => { setState('expired'); note('Seven days passed. Accepting now fails with 410 TOKEN_EXPIRED.') }}>Let it expire</Button>
          <Button size="sm" disabled={dead} onClick={() => { setState('accepted'); note('Accepted by sam@example.com. A seat was taken under lock, then the link was used up.') }}>Accept as Sam</Button>
          {dead && <Button size="sm" variant="ghost" onClick={() => { setState('pending'); setToken('7q3k' + rand()); setResends(0); setLog(['Started over with a new invitation.']) }}>Start over</Button>}
        </div>
      </div>
      <div>
        <p className="text-sm font-semibold text-ink">What just happened</p>
        <ol aria-live="polite" className="mt-3 grid gap-2">
          {log.map((l, i) => <li key={l + i} className={cn('border-l-2 pl-3 text-sm', i === 0 ? 'border-accent text-ink' : 'border-line text-ink-2')}>{l}</li>)}
        </ol>
        <p className="mt-5 text-sm text-ink-2">Accepting needs a signed-in account whose verified email matches the invite. A link forwarded to someone else gets a clear 403, not access.</p>
      </div>
    </div>
  )
}
