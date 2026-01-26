'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { ConfirmAction } from '@/components/ui/confirm'
import { CopyButton } from '@/components/ui/copy-button'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { ActionForm, Checkbox, FormMessage, SubmitButton, TextField, useFormResult, type ActionState } from '@/components/ui/form'
import { useToastAction } from '@/components/app/toast-action'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>
export interface ScopeOption { value: string; label: string; allowed: boolean }

function ReauthHint() {
  const s = useFormResult()
  const router = useRouter()
  if (!s || s.ok || s.code !== 'REAUTH_REQUIRED') return null
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2 text-sm text-ink-2">
      <span>Your confirmation expired. Reload to confirm again.</span>
      <Button type="button" size="sm" variant="secondary" onClick={() => router.refresh()}>Reload</Button>
    </div>
  )
}

export function CreateKeyDialog({ action, scopes }: { action: Act; scopes: ScopeOption[] }) {
  const [open, setOpen] = useState(false)
  const [made, setMade] = useState<{ key: string; name: string } | null>(null)
  const anyLocked = scopes.some((s) => !s.allowed)
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setMade(null) }}>
      <DialogTrigger asChild><Button>Create API key</Button></DialogTrigger>
      <DialogContent
        title={made ? 'Copy your API key now' : 'Create API key'}
        description={made ? undefined : 'A key acts for this organization with only the scopes you choose.'}>
        {made ? (
          <div className="grid gap-4">
            <p role="alert" className="rounded-lg bg-warn-soft px-3 py-2 text-sm font-medium text-warn">This is the only time the full key is shown. If you lose it, revoke it and create a new one.</p>
            <div className="grid gap-1.5">
              <label htmlFor="new-key" className="text-sm font-medium text-ink">Key for {made.name}</label>
              <div className="flex gap-2">
                <input id="new-key" readOnly value={made.key} onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface-2 px-3 font-mono text-xs text-ink" />
                <CopyButton value={made.key} label="Copy key" size="md" />
              </div>
            </div>
            <div className="flex justify-end"><DialogClose asChild><Button>I have copied it</Button></DialogClose></div>
          </div>
        ) : (
          <ActionForm action={action} className="grid gap-5" onSuccess={(s) => setMade({ key: String(s.data?.key ?? ''), name: String(s.data?.name ?? '') })}>
            <TextField name="name" label="Name" required maxLength={60} placeholder="Reporting script" hint="So you can tell keys apart later." autoComplete="off" />
            <fieldset className="grid gap-2.5">
              <legend className="mb-1 text-sm font-medium text-ink">Scopes</legend>
              {scopes.map((s) => <Checkbox key={s.value} name="scopes" value={s.value} label={s.label} disabled={!s.allowed} hint={!s.allowed ? 'You do not hold this permission, so a key cannot carry it.' : undefined} />)}
              {anyLocked && <p className="text-[13px] text-muted">A key can never do more than the person who creates it.</p>}
            </fieldset>
            <FormMessage />
            <ReauthHint />
            <div className="flex justify-end gap-2">
              <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
              <SubmitButton pendingLabel="Creating">Create key</SubmitButton>
            </div>
          </ActionForm>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function RevokeKeyButton({ action, name }: { action: Act; name: string }) {
  const wrapped = useToastAction(action)
  return (
    <ConfirmAction
      trigger={<Button size="sm" variant="ghost" className="text-deny" aria-label={`Revoke key ${name}`}>Revoke</Button>}
      title={`Revoke ${name}`}
      description="Anything using this key stops working right away. This cannot be undone; create a new key if you need one."
      submitLabel="Revoke key"
      action={wrapped}
    />
  )
}
