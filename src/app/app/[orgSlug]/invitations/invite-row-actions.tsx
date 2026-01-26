'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmAction } from '@/components/ui/confirm'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { useToastAction } from '@/components/app/toast-action'
import { ActionForm, FormMessage, SubmitButton, type ActionState } from '@/components/ui/form'
import { InviteLinkResult, type InviteResult } from '@/components/app/invite-dialog'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>

export function ResendInvitation({ action, email }: { action: Act; email: string }) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<InviteResult | null>(null)
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setResult(null) }}>
      <DialogTrigger asChild><Button size="sm" variant="secondary" aria-label={`Resend invitation to ${email}`}>Resend</Button></DialogTrigger>
      <DialogContent
        title={result ? 'Invitation sent again' : 'Resend invitation'}
        description={result ? undefined : `We will email ${email} a new link that works for 7 days. The previous link stops working.`}>
        {result ? (
          <InviteLinkResult result={result} heading={`We emailed ${result.email} a new link.`} />
        ) : (
          <ActionForm action={action} className="grid gap-4" onSuccess={(s) => setResult(s.data as unknown as InviteResult)}>
            <FormMessage />
            <div className="flex justify-end gap-2">
              <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
              <SubmitButton pendingLabel="Sending">Resend invitation</SubmitButton>
            </div>
          </ActionForm>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function RevokeInvitation({ action, email }: { action: Act; email: string }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      trigger={<Button size="sm" variant="ghost" aria-label={`Revoke invitation for ${email}`}>Revoke</Button>}
      title="Revoke invitation"
      description={`The link sent to ${email} stops working right away. You can invite them again later.`}
      submitLabel="Revoke invitation"
      action={wrapped}
    />
  )
}
