import Link from 'next/link'
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import type { TenantContext } from '@/lib/context'
import type { User } from '@/modules/identity'
import { listOrgsForUser } from '@/modules/orgs'
import { unreadCount } from '@/modules/notifications'
import { Wordmark } from '@/components/brand'
import { Notice } from '@/components/ui/surface'
import { THEME_COOKIE } from '@/lib/server/session'
import { NAV } from './nav'
import { SidebarNav, type NavGroupView } from './sidebar-nav'
import { OrgSwitcher } from './org-switcher'
import { CommandPalette, type PaletteItem } from './command-palette'
import { NotificationBell } from './notification-bell'
import { UserMenu } from './user-menu'
import { MobileNav } from './mobile-nav'
import { SearchButton } from './search-button'
import { VerifyBanner } from './verify-banner'
import { Breadcrumbs } from './breadcrumbs'

/** Left sidebar scoped to the active org, with the switcher on top; top bar carries search, notifications and the user menu. */
export async function AppShell({ ctx, user, children }: { ctx: TenantContext; user: User; children: ReactNode }) {
  const [orgs, unread, themeCookie] = await Promise.all([
    listOrgsForUser(user.id), ctx.permissions.has('notifications.read') ? unreadCount(ctx) : Promise.resolve(0), cookies().then((c) => c.get(THEME_COOKIE)?.value),
  ])
  const theme = themeCookie === 'light' || themeCookie === 'dark' ? themeCookie : 'system'
  const visible = orgs.filter((o) => !o.isSandbox)

  const groups: NavGroupView[] = NAV
    .map((g) => ({ label: g.label, items: g.items.filter((i) => !i.permission || ctx.permissions.has(i.permission)).map((i) => ({ key: i.key, label: i.label, href: i.href(ctx.orgSlug) })) }))
    .filter((g) => g.items.length)

  const palette: PaletteItem[] = [
    ...groups.flatMap((g) => g.items.map((i) => ({ id: `nav-${i.key}`, label: i.label, href: i.href, group: g.label, hint: `Go to ${ctx.orgName}` }))),
    ...visible.filter((o) => o.slug !== ctx.orgSlug).map((o) => ({ id: `org-${o.slug}`, label: `Switch to ${o.name}`, href: `/app/${o.slug}/dashboard`, group: 'Organizations', hint: o.roleName })),
    { id: 'new-org', label: 'Create organization', href: '/app/new', group: 'Actions' },
    { id: 'acct', label: 'Account security', href: '/account/security', group: 'Account' },
    { id: 'docs', label: 'Documentation', href: '/docs', group: 'Help' },
  ]

  const sidebar = (
    <div className="flex h-full flex-col gap-5">
      <OrgSwitcher current={{ slug: ctx.orgSlug, name: ctx.orgName }} orgs={visible.map((o) => ({ slug: o.slug, name: o.name, planKey: o.planKey, roleName: o.roleName, status: o.status }))} />
      <SidebarNav groups={groups} />
    </div>
  )

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[17rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-line bg-bg p-4 md:block">
        <div className="mb-5 px-1"><Wordmark href={`/app/${ctx.orgSlug}/dashboard`} /></div>
        {sidebar}
      </aside>
      <div className="min-w-0">
        {!user.emailVerified && <VerifyBanner email={user.email} showDevInbox={process.env.NODE_ENV !== 'production' && !process.env.RESEND_API_KEY} />}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-line bg-[color-mix(in_srgb,var(--bg)_90%,transparent)] px-3 backdrop-blur sm:px-6">
          <MobileNav>
            <div className="mb-5 px-1"><Wordmark href={`/app/${ctx.orgSlug}/dashboard`} /></div>
            {sidebar}
          </MobileNav>
          <Breadcrumbs orgName={ctx.orgName} orgSlug={ctx.orgSlug} />
          <SearchButton />
          {ctx.permissions.has('notifications.read') && <NotificationBell orgId={ctx.orgId} orgSlug={ctx.orgSlug} initial={unread} />}
          <UserMenu name={user.displayName} email={user.email} theme={theme} />
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
          {ctx.orgStatus !== 'active' && (
            <div className="mb-6">
              <Notice tone={ctx.orgStatus === 'archived' ? 'warn' : 'deny'} title={ctx.orgStatus === 'archived' ? 'This organization is archived and read-only.' : 'This organization is scheduled for deletion.'}
                action={ctx.permissions.has('org.archive') ? <Link href={`/app/${ctx.orgSlug}/settings/general`} className="text-sm font-medium underline">Manage in settings</Link> : undefined}>
                Meters are frozen and invitations cannot be accepted until it is restored.
              </Notice>
            </div>
          )}
          {children}
        </main>
      </div>
      <CommandPalette items={palette} />
    </div>
  )
}
