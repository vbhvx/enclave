'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

const LABELS: Record<string, string> = {
  dashboard: 'Dashboard', boards: 'Boards', members: 'Members', roles: 'Roles', invitations: 'Invitations', isolation: 'Isolation console',
  audit: 'Activity and audit', usage: 'Usage and limits', analytics: 'Analytics', notifications: 'Notifications', inbox: 'Inbox',
  settings: 'Settings', general: 'General', billing: 'Billing', subscription: 'Subscription', 'api-keys': 'API keys', support: 'Help and support',
  forbidden: 'No access', workspaces: 'Workspaces', explore: 'Explore', runs: 'Run',
}

/** org > section > item, derived from the URL so every page gets it for free. */
export function Breadcrumbs({ orgName, orgSlug }: { orgName: string; orgSlug: string }) {
  const path = usePathname()
  const rest = path.replace(new RegExp(`^/app/${orgSlug}/?`), '').split('/').filter(Boolean)
  const crumbs = rest.map((seg, i) => ({ label: LABELS[seg] ?? decodeURIComponent(seg), href: `/app/${orgSlug}/${rest.slice(0, i + 1).join('/')}`, id: !LABELS[seg] }))
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1 truncate text-sm text-ink-2">
      <ol className="flex items-center gap-1.5 truncate">
        <li className="truncate"><Link href={`/app/${orgSlug}/dashboard`} className="hover:text-ink">{orgName}</Link></li>
        {crumbs.map((c, i) => (
          <li key={c.href} className="flex min-w-0 items-center gap-1.5 truncate">
            <span aria-hidden className="text-muted">/</span>
            {i === crumbs.length - 1 ? <span aria-current="page" className={`truncate font-medium text-ink ${c.id ? 'font-mono text-xs' : ''}`}>{c.label}</span> : <Link href={c.href} className="hover:text-ink">{c.label}</Link>}
          </li>
        ))}
      </ol>
    </nav>
  )
}
