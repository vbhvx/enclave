import { redirect } from 'next/navigation'
import { homeFor, requireAuth } from '@/lib/server/session'

export const dynamic = 'force-dynamic'

/** /app has no content of its own: it sends you to your last organization, onboarding, or the page you must finish first. */
export default async function AppIndex() {
  const { user } = await requireAuth({ next: '/app', allowPendingDelete: true })
  redirect(await homeFor(user))
}
