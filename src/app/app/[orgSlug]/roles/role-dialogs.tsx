'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmAction } from '@/components/ui/confirm'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { ActionForm, Checkbox, FormMessage, SubmitButton, TextAreaField, TextField, type ActionState } from '@/components/ui/form'
import { useToastAction } from '@/components/app/toast-action'
import { PERMISSION_GROUPS, PERMISSION_LABELS } from '@/modules/rbac/rules'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>

/**
 * Permission checkboxes grouped by area. You cannot grant what you do not hold, so those boxes are disabled.
 * A disabled box is not submitted, so a held-by-the-role permission you cannot manage gets a hidden twin to keep it.
 */
function PermissionPicker({ actor, initial }: { actor: string[]; initial: string[] }) {
  const mine = new Set(actor)
  const has = new Set(initial)
  const locked = PERMISSION_GROUPS.flatMap((g) => g.permissions).some((p) => !mine.has(p))
  return (
    <div className="grid gap-4">
      {locked && <p className="rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink-2">Greyed-out permissions are ones you do not hold yourself, so you cannot grant them. Ask an owner if the role needs them.</p>}
      {PERMISSION_GROUPS.map((g) => (
        <fieldset key={g.label} className="grid gap-2.5">
          <legend className="mb-1 text-sm font-semibold text-ink">{g.label}</legend>
          {g.permissions.map((p) => {
            const allowed = mine.has(p)
            return (
              <div key={p}>
                <Checkbox name="permissions" value={p} label={PERMISSION_LABELS[p]} defaultChecked={has.has(p)} disabled={!allowed} hint={!allowed ? (has.has(p) ? 'Already on this role. You cannot change it.' : 'You do not hold this permission.') : undefined} />
                {!allowed && has.has(p) && <input type="hidden" name="permissions" value={p} />}
              </div>
            )
          })}
        </fieldset>
      ))}
    </div>
  )
}

export function CreateRoleDialog({ action, actorPermissions }: { action: Act; actorPermissions: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button>Create custom role</Button></DialogTrigger>
      <DialogContent className="max-w-2xl" title="Create custom role" description="Pick exactly what this role can do. You can change the permissions later.">
        <ActionForm action={action} className="grid gap-5" toastOnSuccess onSuccess={() => setOpen(false)}>
          <TextField name="name" label="Role name" required maxLength={60} placeholder="Support lead" />
          <TextAreaField name="description" label="Description" optional maxLength={200} hint="Shown on the roles page." />
          <PermissionPicker actor={actorPermissions} initial={[]} />
          <FormMessage />
          <div className="flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
            <SubmitButton pendingLabel="Creating">Create role</SubmitButton>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  )
}

export function EditRoleDialog({ action, roleName, current, actorPermissions }: { action: Act; roleName: string; current: string[]; actorPermissions: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary" aria-label={`Edit permissions for ${roleName}`}>Edit permissions</Button></DialogTrigger>
      <DialogContent className="max-w-2xl" title={`Edit ${roleName}`} description="Changes apply to everyone with this role right away.">
        <ActionForm action={action} className="grid gap-5" toastOnSuccess onSuccess={() => setOpen(false)}>
          <PermissionPicker actor={actorPermissions} initial={current} />
          <FormMessage />
          <div className="flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
            <SubmitButton pendingLabel="Saving">Save permissions</SubmitButton>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteRoleButton({ action, roleName, memberCount }: { action: Act; roleName: string; memberCount: number }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      trigger={<Button size="sm" variant="ghost" className="text-deny" aria-label={`Delete role ${roleName}`}>Delete</Button>}
      title={`Delete ${roleName}`}
      description={memberCount > 0
        ? `${memberCount} ${memberCount === 1 ? 'person has' : 'people have'} this role. Change their role first, otherwise the delete will be refused.`
        : 'This removes the role. Pending invitations that use it must be revoked first.'}
      submitLabel="Delete role"
      action={wrapped}
    />
  )
}
