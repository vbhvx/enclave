import Link from 'next/link'
import type { ReactNode } from 'react'
import { cookies } from 'next/headers'
import { Wordmark } from '@/components/brand'
import { UserMenu } from './user-menu'
import { AccountNav } from './account-nav'
import { VerifyBanner } from './verify-banner'
import { THEME_COOKIE } from '@/lib/server/session'
import type { User } from '@/modules/identity'

/** Frame for pages that belong to a person, not an org: /account/** and /app/new. */
export async function AccountShell({ user, children, backHref = '/app' }: { user: User; children: ReactNode; backHref?: string }) {
  const t = (await cookies()).get(THEME_COOKIE)?.value
  return (
    <div className="min-h-dvh">
      {!user.emailVerified && <VerifyBanner email={user.email} showDevInbox={process.env.NODE_ENV !== 'production' && !process.env.RESEND_API_KEY} />}
      <header className="flex h-16 items-center justify-between gap-4 border-b border-line px-4 sm:px-6">
        <div className="flex items-center gap-4"><Wordmark href={backHref} /><Link href={backHref} className="text-sm text-ink-2 hover:text-ink">Back to console</Link></div>
        <UserMenu name={user.displayName} email={user.email} theme={t === 'light' || t === 'dark' ? t : 'system'} />
      </header>
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:px-6 md:grid-cols-[13rem_1fr]">
        <AccountNav />
        <main id="main" className="min-w-0">{children}</main>
      </div>
    </div>
  )
}
