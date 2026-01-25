'use server'
import { revalidatePath } from 'next/cache'
import { DomainError } from '@/lib/errors'
import { resendVerification } from '@/modules/identity'
import type { ActionState } from '@/lib/server/actions'
import { act } from '@/app/_lib/act'
import { authForAction } from '@/app/_lib/auth'

export async function resendVerificationEmailAction(): Promise<ActionState> {
  return act(async () => {
    const { user } = await authForAction({ allowUnverified: true })
    if (user.emailVerified) return { ok: true, message: 'Your email is already verified.' }
    await resendVerification(user.id)
    return { ok: true, message: `We sent a new link to ${user.email}. The older link no longer works.` }
  })
}

/** "I verified, continue": reads the account again and refreshes the page the button was on. */
export async function recheckVerificationAction(path: string): Promise<ActionState> {
  return act(async () => {
    const { user } = await authForAction({ allowUnverified: true })
    if (!user.emailVerified) throw new DomainError('EMAIL_NOT_VERIFIED', 'This email address is not verified yet. Open the link in the email, then try again.')
    if (path.startsWith('/onboarding/') || path.startsWith('/app/')) revalidatePath(path)
    return { ok: true, message: 'Email verified.' }
  })
}
