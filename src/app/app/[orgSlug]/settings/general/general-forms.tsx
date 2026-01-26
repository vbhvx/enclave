'use client'
import { Button } from '@/components/ui/button'
import { ConfirmAction, ConfirmDestructive } from '@/components/ui/confirm'
import { ActionForm, FormMessage, SubmitButton, TextField, type ActionState } from '@/components/ui/form'
import { useToastAction } from '@/components/app/toast-action'
import { formatDate } from '@/lib/utils'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>

export function RenameForm({ action, name, disabled }: { action: Act; name: string; disabled: boolean }) {
  return (
    <ActionForm action={action} toastOnSuccess className="grid max-w-md gap-4">
      <TextField name="name" label="Organization name" defaultValue={name} required maxLength={80} disabled={disabled} />
      <FormMessage />
      <div><SubmitButton disabled={disabled} pendingLabel="Saving">Save name</SubmitButton></div>
    </ActionForm>
  )
}

export function AddressForm({ action, slug, nextChange, disabled }: { action: Act; slug: string; nextChange: string | null; disabled: boolean }) {
  const waiting = !!nextChange
  return (
    <ActionForm action={action} className="grid max-w-md gap-4">
      <TextField name="slug" label="Address" defaultValue={slug} required minLength={3} maxLength={40} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={disabled || waiting}
        hint={waiting ? `You changed the address recently. You can change it again on ${formatDate(nextChange)}.` : '3 to 40 lowercase letters, numbers and single hyphens.'} />
      <FormMessage />
      <div><SubmitButton disabled={disabled || waiting} pendingLabel="Changing">Change address</SubmitButton></div>
    </ActionForm>
  )
}

export function DangerZone({ status, slug, canArchive, canDelete, deleteAfter, archive, restore, remove, hasPassword }: {
  status: 'active' | 'archived' | 'pending_delete'; slug: string; canArchive: boolean; canDelete: boolean; deleteAfter: string | null
  archive: Act; restore: Act; remove: Act; hasPassword: boolean
}) {
  const pwLabel = hasPassword ? 'Confirm with your password' : 'Enter the code we emailed you (send one from Account, Security)'
  const restoreW = useToastAction(restore)
  const archiveW = useToastAction(archive)
  const removeW = useToastAction(remove)
  return (
    <div className="divide-y divide-line rounded-xl border border-line bg-surface">
      {status !== 'active' && canArchive && (
        <Row title={status === 'archived' ? 'Restore organization' : 'Cancel deletion'}
          text={status === 'archived' ? 'Make the organization active again. Members can edit, invite and create as before.' : `The organization will be deleted on ${deleteAfter ? formatDate(deleteAfter) : 'the scheduled date'}. Restore it before then to keep everything.`}>
          <ConfirmAction tone="primary" trigger={<Button variant="secondary">{status === 'archived' ? 'Restore organization' : 'Restore and cancel deletion'}</Button>}
            title="Restore organization" description="It becomes active again right away." submitLabel="Restore organization" action={restoreW} />
        </Row>
      )}
      {status === 'active' && canArchive && (
        <Row title="Archive organization" text="Makes everything read only. Nobody can create, edit or invite, and meters freeze. You can restore it at any time.">
          <ConfirmDestructive trigger={<Button variant="secondary">Archive organization</Button>} title="Archive organization"
            description="Everything becomes read only until you restore it. Pending invitations cannot be accepted meanwhile." confirmValue={slug} passwordLabel={pwLabel} submitLabel="Archive organization" action={archiveW} />
        </Row>
      )}
      {status !== 'pending_delete' && canDelete && (
        <Row title="Delete organization" text="Schedules permanent deletion of all data after a 30 day grace period. During those 30 days you can restore it. Only owners can do this.">
          <ConfirmDestructive trigger={<Button variant="danger">Delete organization</Button>} title="Delete organization"
            description="Access ends for everyone now. After 30 days the organization and its data are removed for good. You can restore it any time before that."
            confirmValue={slug} passwordLabel={pwLabel} submitLabel="Schedule deletion" action={removeW} />
        </Row>
      )}
      {status === 'pending_delete' && !canArchive && (
        <Row title="Scheduled for deletion" text={`This organization will be deleted on ${deleteAfter ? formatDate(deleteAfter) : 'the scheduled date'}. An owner or admin can restore it before then.`}>{null}</Row>
      )}
    </div>
  )
}

function Row({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="max-w-xl"><p className="text-sm font-semibold text-ink">{title}</p><p className="mt-0.5 text-sm text-ink-2">{text}</p></div>
      {children}
    </div>
  )
}
