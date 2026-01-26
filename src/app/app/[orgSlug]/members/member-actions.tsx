'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { ConfirmAction } from '@/components/ui/confirm'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { useToastAction } from '@/components/app/toast-action'
import { ActionForm, FormMessage, SelectField, SubmitButton, useFormResult, type ActionState } from '@/components/ui/form'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>

function ConflictHint() {
  const s = useFormResult()
  const router = useRouter()
  if (!s || s.ok || s.code !== 'VERSION_CONFLICT') return null
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2 text-sm text-ink-2">
      <span>Reload to see the latest role, then try again.</span>
      <Button type="button" size="sm" variant="secondary" onClick={() => router.refresh()}>Refresh page</Button>
    </div>
  )
}

export function ChangeRoleDialog({ action, member, roles }: {
  action: Act
  member: { name: string; roleId: string; version: number }
  roles: { id: string; name: string }[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary" aria-label={`Change role of ${member.name}`}>Change role</Button></DialogTrigger>
      <DialogContent title={`Change role for ${member.name}`} description="The new role applies right away. You can only pick roles up to your own.">
        <ActionForm action={action} className="grid gap-4" toastOnSuccess onSuccess={() => setOpen(false)}>
          <input type="hidden" name="expectedVersion" value={member.version} />
          <SelectField name="roleId" label="Role" defaultValue={member.roleId}>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </SelectField>
          <FormMessage />
          <ConflictHint />
          <div className="flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
            <SubmitButton pendingLabel="Saving">Save role</SubmitButton>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  )
}

export function SuspendMember({ action, name, suspended }: { action: Act; name: string; suspended: boolean }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      tone={suspended ? 'primary' : 'danger'}
      trigger={<Button size="sm" variant="ghost" aria-label={`${suspended ? 'Reinstate' : 'Suspend'} ${name}`}>{suspended ? 'Reinstate' : 'Suspend'}</Button>}
      title={suspended ? `Reinstate ${name}` : `Suspend ${name}`}
      description={suspended ? 'They can sign in to this organization again with their current role.' : 'They keep their seat but cannot open this organization until you reinstate them.'}
      submitLabel={suspended ? 'Reinstate member' : 'Suspend member'}
      action={wrapped}
    />
  )
}

export function RemoveMember({ action, name }: { action: Act; name: string }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      trigger={<Button size="sm" variant="ghost" className="text-deny" aria-label={`Remove ${name}`}>Remove</Button>}
      title={`Remove ${name}`}
      description="They lose access to this organization and any API keys they created are revoked. Their seat is freed."
      submitLabel="Remove member"
      action={wrapped}
    />
  )
}

export function LeaveOrganization({ action, orgName }: { action: Act; orgName: string }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      trigger={<Button variant="secondary">Leave organization</Button>}
      title={`Leave ${orgName}`}
      description="You lose access right away. An owner or admin would need to invite you again. API keys you created are revoked."
      submitLabel="Leave organization"
      action={wrapped}
    />
  )
}
