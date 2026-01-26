'use client'
import { Button } from '@/components/ui/button'
import { ConfirmAction } from '@/components/ui/confirm'
import { ActionForm, FormMessage, SubmitButton, TextField, type ActionState } from '@/components/ui/form'
import { useToastAction } from '@/components/app/toast-action'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>

export function AddPaymentMethod({ action, disabled }: { action: Act; disabled: boolean }) {
  return (
    <ActionForm action={action} toastOnSuccess resetOnSuccess className="flex max-w-lg flex-wrap items-start gap-3">
      <div className="min-w-56 flex-1">
        <TextField name="label" label="Label" required maxLength={60} placeholder="Team card" disabled={disabled}
          hint="A name to recognise it by. Do not type a card number; none is stored." autoComplete="off" />
        <FormMessage className="mt-2" />
      </div>
      <SubmitButton className="mt-[26px]" disabled={disabled} pendingLabel="Adding">Add payment method</SubmitButton>
    </ActionForm>
  )
}

export function RemovePaymentMethod({ action, label }: { action: Act; label: string }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      trigger={<Button size="sm" variant="ghost" className="text-deny" aria-label={`Remove ${label}`}>Remove</Button>}
      title={`Remove ${label}`}
      description="The label is deleted from this organization. Past invoices are not affected."
      submitLabel="Remove payment method"
      action={wrapped}
    />
  )
}
