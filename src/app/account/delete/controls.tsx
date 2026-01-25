'use client'
import { Button } from '@/components/ui/button'
import { ConfirmDestructive } from '@/components/ui/confirm'
import { ActionForm, FormMessage, SubmitButton } from '@/components/ui/form'
import { useToast } from '@/components/ui/toast'
import { sendReauthCodeAction } from '@/app/actions/reauth'
import { deactivateAction, keepAccountAction, requestDeletionAction } from './actions'

const label = (hasPassword: boolean) => (hasPassword ? 'Confirm with your password' : 'Enter the code we emailed you')

/** Accounts that signed up with Google or GitHub have no password, so they confirm with an emailed code. */
function CodeSender({ hasPassword }: { hasPassword: boolean }) {
  const { toast } = useToast()
  if (hasPassword) return null
  return <Button type="button" variant="ghost" size="sm" onClick={async () => { const r = await sendReauthCodeAction(); toast(r?.ok ? 'Code sent. Check your email or the dev inbox.' : r?.error ?? 'Could not send a code', r?.ok ? 'ok' : 'error') }}>Email me a code first</Button>
}

export function DeactivateButton({ hasPassword }: { hasPassword: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ConfirmDestructive trigger={<Button type="button" variant="secondary">Deactivate account</Button>} title="Deactivate your account?"
        description="You are signed out everywhere and your API keys stop working. Your data, memberships and organizations are kept. When you log in again you will be offered to reactivate."
        passwordLabel={label(hasPassword)} submitLabel="Deactivate account" action={deactivateAction} />
      <CodeSender hasPassword={hasPassword} />
    </div>
  )
}

export function DeleteButton({ hasPassword }: { hasPassword: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ConfirmDestructive trigger={<Button type="button" variant="danger">Delete my account</Button>} title="Delete your account permanently?"
        description="This removes your account, every organization where you are the only member, and their boards, files and API keys. It cannot be undone."
        passwordLabel={label(hasPassword)} submitLabel="Delete permanently" action={requestDeletionAction} />
      <CodeSender hasPassword={hasPassword} />
    </div>
  )
}

/** Only reachable by accounts that were scheduled for deletion before deletion became immediate. */
export function KeepAccountForm() {
  return (
    <ActionForm action={keepAccountAction} className="grid gap-3">
      <FormMessage />
      <div><SubmitButton pendingLabel="Restoring">Keep my account</SubmitButton></div>
    </ActionForm>
  )
}
