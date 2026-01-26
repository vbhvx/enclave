'use client'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmAction } from '@/components/ui/confirm'
import { useToastAction } from '@/components/app/toast-action'
import type { ActionState } from '@/components/ui/form'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>

export interface OverMeter { label: string; used: number; limit: number; hard: boolean }

export function PlanSwitch({ action, planName, direction, price, overs }: { action: Act; planName: string; direction: 'upgrade' | 'downgrade'; price: string; overs: OverMeter[] }) {
  const wrapped = useToastAction(action)
  let description: ReactNode
  if (direction === 'upgrade') {
    description = `Move to the ${planName} plan (${price}) right away. This is a simulated change: a sample invoice is recorded and no payment is taken.`
  } else if (overs.length === 0) {
    description = `Move to the ${planName} plan right away. Your current usage fits within its limits.`
  } else {
    description = (
      <span className="block">
        <span className="block">Move to the {planName} plan right away. These would be over the new limits:</span>
        <span className="mt-2 block">
          {overs.map((o) => <span key={o.label} className="block tnum font-medium text-ink">{o.label}: {o.used} used, limit {o.limit}</span>)}
        </span>
        <span className="mt-2 block">Your data stays. {overs.some((o) => o.hard) ? 'Creating new boards, members or cards that are over is blocked until usage drops or you upgrade again.' : 'API calls over the monthly limit will be limited.'}</span>
      </span>
    )
  }
  return (
    <ConfirmAction
      tone={direction === 'upgrade' ? 'primary' : 'danger'}
      trigger={<Button variant={direction === 'upgrade' ? 'primary' : 'secondary'} size="sm">{direction === 'upgrade' ? 'Upgrade' : 'Downgrade'} to {planName}</Button>}
      title={`${direction === 'upgrade' ? 'Upgrade' : 'Downgrade'} to ${planName}`}
      description={description}
      submitLabel={`${direction === 'upgrade' ? 'Upgrade' : 'Downgrade'} to ${planName}`}
      action={wrapped}
    />
  )
}

export function CancelToggle({ action, cancel }: { action: Act; cancel: boolean }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      tone={cancel ? 'danger' : 'primary'}
      trigger={<Button variant="secondary">{cancel ? 'Cancel at period end' : 'Keep my plan'}</Button>}
      title={cancel ? 'Cancel at period end' : 'Keep your plan'}
      description={cancel ? 'Nothing changes today. At the end of the current period the organization returns to the Free plan, and anything over the Free limits is kept but cannot grow.' : 'Your plan will renew at the end of the current period instead of ending.'}
      submitLabel={cancel ? 'Cancel at period end' : 'Keep my plan'}
      action={wrapped}
    />
  )
}
