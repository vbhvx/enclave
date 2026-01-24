import { handle, accepted } from '@/lib/api/handler'
import { sendEmailOtp } from '@/modules/identity/mfa'

/** Emails a one-time code to the signed-in (second-factor pending) user. */
export const POST = handle({ auth: 'pending', authFlow: true }, async (c) => {
  await sendEmailOtp(c.user.id)
  return accepted({ sent: true })
})
