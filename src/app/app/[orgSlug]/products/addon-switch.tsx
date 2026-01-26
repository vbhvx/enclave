'use client'
import { useFormStatus } from 'react-dom'
import { ActionForm, FormMessage, type ActionState } from '@/components/ui/form'
import { cn } from '@/lib/utils'

function Switch({ enabled, name, disabled }: { enabled: boolean; name: string; disabled?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" role="switch" aria-checked={enabled} aria-label={name} aria-busy={pending || undefined} disabled={disabled || pending}
      className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        enabled ? 'border-accent bg-accent' : 'border-line-strong bg-surface-2')}>
      <span aria-hidden className={cn('block size-4 rounded-full transition-transform motion-reduce:transition-none', enabled ? 'translate-x-[1.375rem] bg-accent-ink' : 'translate-x-1 bg-muted')} />
    </button>
  )
}

/** A real switch: a button with role="switch" inside a form that posts the next state to a server action. */
export function AddonSwitch({ action, addon, name, enabled, disabled }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>
  addon: string; name: string; enabled: boolean; disabled?: boolean
}) {
  return (
    <ActionForm action={action} toastOnSuccess className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="addon" value={addon} />
      <input type="hidden" name="next" value={enabled ? 'off' : 'on'} />
      <Switch enabled={enabled} name={name} disabled={disabled} />
      <span className="text-sm font-medium text-ink" aria-hidden>{enabled ? 'On' : 'Off'}</span>
      <FormMessage />
    </ActionForm>
  )
}
