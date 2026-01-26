'use client'
import { ActionForm, SubmitButton, useFormResult, type ActionState } from '@/components/ui/form'

export function VerifyChain({ action }: { action: (prev: ActionState) => Promise<ActionState> }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-center gap-3">
      <SubmitButton variant="secondary" pendingLabel="Checking…">Verify log integrity</SubmitButton>
      <Outcome />
    </ActionForm>
  )
}

function Outcome() {
  const s = useFormResult()
  return (
    <p aria-live="polite" role="status" className="text-sm">
      {s?.ok && <span className="font-medium text-accent">{s.message}</span>}
      {s && !s.ok && <span className="font-medium text-deny">{s.error}</span>}
    </p>
  )
}
