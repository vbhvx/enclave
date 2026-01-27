'use client'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { ActionForm, FormMessage, SelectField, SubmitButton, TextField, type ActionState } from '@/components/ui/form'
import { CopyButton } from '@/components/ui/copy-button'
import { formatDateTime } from '@/lib/utils'

export interface InviteRoleOption { id: string; name: string }
export interface InviteResult { link: string; email: string; role?: string; expiresAt: string }

/** Shows a freshly created invite link. The raw token is never stored, so this is the only time it can be copied. */
export function InviteLinkResult({ result, heading, onDone }: { result: InviteResult; heading?: string; onDone?: () => void }) {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-2">
        {heading ?? `We emailed ${result.email}.`} Email may be delayed; you can also share this link yourself.
        It works until <strong className="font-medium text-ink">{formatDateTime(result.expiresAt)}</strong> and is shown only once.
      </p>
      <div className="grid gap-1.5">
        <label htmlFor="invite-link" className="text-sm font-medium text-ink">Invitation link</label>
        <div className="flex gap-2">
          <input id="invite-link" readOnly value={result.link} onFocus={(e) => e.currentTarget.select()}
            className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface-2 px-3 font-mono text-xs text-ink" />
          <CopyButton value={result.link} label="Copy link" size="md" />
        </div>
      </div>
      <div className="flex justify-end">
        <DialogClose asChild><Button type="button" onClick={onDone}>Done</Button></DialogClose>
      </div>
    </div>
  )
}

/**
 * Invite dialog shared by the members page, the invitations page and the dashboard.
 * `action` is the bound server action; `roles` is already limited to roles the actor may assign.
 */
export function InviteDialog({ action, roles, defaultRoleId, label = 'Invite member', variant = 'primary', size = 'md', trigger }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>
  roles: InviteRoleOption[]
  defaultRoleId?: string
  label?: string
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'sm' | 'md'
  trigger?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<InviteResult | null>(null)
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setResult(null) }}>
      <DialogTrigger asChild>{trigger ?? <Button variant={variant} size={size}>{label}</Button>}</DialogTrigger>
      <DialogContent
        title={result ? 'Invitation created' : 'Invite a member'}
        description={result ? undefined : 'They get an email with a link that works for 7 days. They join with the role you choose.'}>
        {result ? (
          <InviteLinkResult result={result} />
        ) : (
          <ActionForm action={action} className="grid gap-4" onSuccess={(s) => setResult(s.data as unknown as InviteResult)}>
            <TextField name="email" label="Email address" type="email" required autoComplete="off" placeholder="name@company.com" />
            <SelectField name="roleId" label="Role" defaultValue={defaultRoleId ?? roles[0]?.id} hint="You can invite people up to your own role.">
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </SelectField>
            <FormMessage />
            <div className="flex justify-end gap-2">
              <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
              <SubmitButton pendingLabel="Sending">Send invitation</SubmitButton>
            </div>
          </ActionForm>
        )}
      </DialogContent>
    </Dialog>
  )
}
