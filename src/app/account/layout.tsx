import Link from 'next/link'
import { Wordmark } from '@/components/brand'
import { AccountShell } from '@/components/app/account-shell'
import { logoutAction } from '@/app/actions/shell'
import { requireAuth } from '@/lib/server/session'

export const dynamic = 'force-dynamic'

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  // Pending-delete people are allowed in here, but each page except /account/delete sends them back.
  const { user } = await requireAuth({ next: '/account/profile', allowPendingDelete: true, allowUnverified: true })
  if (user.status === 'pending_delete') {
    return (
      <div className="mx-auto min-h-dvh max-w-2xl px-4 pb-16 sm:px-6">
        <header className="flex items-center justify-between gap-4 py-5">
          <Wordmark href="/account/delete" />
          <form action={logoutAction}><button type="submit" className="text-sm text-ink-2 hover:text-ink">Log out</button></form>
        </header>
        <main id="main">{children}</main>
        <p className="mt-10 text-[13px] text-muted">Need help? <Link href="/contact" className="underline underline-offset-2">Contact support</Link>.</p>
      </div>
    )
  }
  return <AccountShell user={user} backHref="/app">{children}</AccountShell>
}
