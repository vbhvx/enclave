import { redirect } from 'next/navigation'
import { requireTenant } from '@/lib/server/session'
import { tabsFor } from './tabs'

export default async function SettingsIndex({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, undefined, 'settings')
  const first = tabsFor(ctx)[0]
  redirect(first ? `/app/${ctx.orgSlug}/settings/${first.key}` : `/app/${ctx.orgSlug}/forbidden?need=org.update`)
}
