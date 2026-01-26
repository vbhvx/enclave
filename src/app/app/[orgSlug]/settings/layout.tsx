import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { requireTenant } from '@/lib/server/session'
import { tabsFor } from './tabs'
import { SettingsTabs } from './settings-tabs'

/** Each tab page checks its own permission; the layout only decides which tabs to offer. */
export default async function SettingsLayout({ children, params }: { children: ReactNode; params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug)
  const tabs = tabsFor(ctx)
  if (tabs.length === 0) redirect(`/app/${ctx.orgSlug}/forbidden?need=org.update`)
  return (
    <>
      <SettingsTabs items={tabs.map((t) => ({ key: t.key, label: t.label, href: `/app/${ctx.orgSlug}/settings/${t.key}` }))} />
      {children}
    </>
  )
}
