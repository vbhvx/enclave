'use client'
import { FormMessage, useFormResult } from '@/components/ui/form'
import { LinkButton } from '@/components/ui/button'
import { Notice } from '@/components/ui/surface'

/** Form message that turns a plan-limit refusal into a notice with the numbers and an upgrade link. */
export function LimitMessage({ canUpgrade }: { canUpgrade: boolean }) {
  const s = useFormResult()
  if (s && !s.ok && s.code === 'LIMIT_EXCEEDED') {
    const upgradeUrl = typeof s.data?.upgradeUrl === 'string' && s.data.upgradeUrl.startsWith('/') ? s.data.upgradeUrl : undefined
    return (
      <Notice tone="warn" title="Plan limit reached"
        action={canUpgrade && upgradeUrl ? <LinkButton href={upgradeUrl} size="sm">Upgrade plan</LinkButton> : undefined}>
        {s.error} {canUpgrade ? 'Upgrade the plan or delete something to make room.' : 'Ask an owner or an admin to upgrade the plan, or delete something to make room.'}
      </Notice>
    )
  }
  return <FormMessage />
}
