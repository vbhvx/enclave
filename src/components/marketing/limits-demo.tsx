'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { UsageMeter } from '@/components/ui/meter'
import { evaluateLimit, meterState } from '@/modules/limits/rules'
import { cn } from '@/lib/utils'

interface Plan { key: string; name: string; boards: number; priceCents: number }

/** Sample plan and counter: the check is the same pure function the transactional create path uses. */
export function LimitsDemo({ plans }: { plans: Plan[] }) {
  const [planKey, setPlanKey] = useState(plans[0]!.key)
  const [used, setUsed] = useState(2)
  const [last, setLast] = useState<null | { allowed: boolean; body?: string }>(null)
  const plan = plans.find((p) => p.key === planKey)!
  const state = meterState(used, plan.boards)

  const create = () => {
    const r = evaluateLimit(plan.boards, used, 1)
    if (r.allowed) { setUsed(used + 1); setLast({ allowed: true }); return }
    setLast({ allowed: false, body: JSON.stringify({ status: 402, code: 'LIMIT_EXCEEDED', metric: 'boards', limit: plan.boards, used, upgradeUrl: '/app/acme/settings/subscription' }, null, 2) })
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
      <div className="rounded-2xl border border-line bg-surface p-5">
        <fieldset>
          <legend className="text-sm font-medium text-ink">Plan for this sample org</legend>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
            {plans.map((p) => (
              <label key={p.key} className={cn('cursor-pointer rounded-lg px-2 py-2 text-center text-sm transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)]', p.key === planKey ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-2')}>
                <input type="radio" name="plan" value={p.key} checked={p.key === planKey} onChange={() => { setPlanKey(p.key); setLast(null) }} className="sr-only" />
                {p.name}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-6"><UsageMeter label="Boards" used={used} limit={plan.boards} state={state} /></div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={create}>Create a board</Button>
          <Button variant="ghost" onClick={() => { setUsed(0); setLast(null) }}>Delete all boards</Button>
        </div>
        {state === 'over' && <p className="mt-3 text-[13px] text-ink-2">Over the limit after a downgrade: nothing is deleted, but new boards are blocked until usage falls.</p>}
        <div className="mt-4"><Button size="sm" variant="secondary" className="h-auto whitespace-normal py-2 text-left" onClick={() => { setPlanKey(plans[0]!.key); setUsed(Math.max(used, 5)); setLast(null) }}>Simulate a downgrade to {plans[0]!.name} with 5 boards</Button></div>
      </div>

      <div aria-live="polite">
        <p className="text-sm font-semibold text-ink">What your app receives</p>
        {last === null && <p className="mt-2 text-sm text-ink-2">Create boards until the meter fills. The next create is refused inside the same transaction that would have made it, so two people clicking at once cannot both take the last slot.</p>}
        {last?.allowed && <p className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-sm text-ink"><span className="font-semibold text-accent">201 Created.</span> The board was inserted and the counter went to {used}.</p>}
        {last && !last.allowed && (
          <>
            <p className="mt-2 text-sm text-ink-2"><span className="font-semibold text-deny">402 LIMIT_EXCEEDED.</span> A stable code, the limit, current use and where to upgrade.</p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-ink p-4 font-mono text-[12.5px] leading-relaxed text-bg" tabIndex={0}>{last.body}</pre>
          </>
        )}
      </div>
    </div>
  )
}
