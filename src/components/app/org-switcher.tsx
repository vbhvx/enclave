'use client'
import Link from 'next/link'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/menu'
import { Badge } from '@/components/ui/badge'
import { initials } from '@/lib/utils'

export interface SwitcherOrg { slug: string; name: string; planKey: string; roleName: string; status: string }

export function OrgSwitcher({ current, orgs }: { current: { slug: string; name: string }; orgs: SwitcherOrg[] }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" aria-label={`Switch organization. Current: ${current.name}`} className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-2">
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-xs font-semibold text-accent-ink">{initials(current.name)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink">{current.name}</span>
            <span className="block truncate text-xs text-muted">/{current.slug}</span>
          </span>
          <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" /></svg>
        </button>
      </MenuTrigger>
      <MenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-64">
        <MenuLabel>Your organizations</MenuLabel>
        {orgs.map((o) => (
          <MenuItem key={o.slug} asChild>
            <Link href={`/app/${o.slug}/dashboard`} aria-current={o.slug === current.slug ? 'true' : undefined} className="justify-between">
              <span className="min-w-0"><span className="block truncate font-medium">{o.name}</span><span className="block text-xs text-muted">{o.roleName}</span></span>
              <span className="flex items-center gap-1.5">{o.status !== 'active' && <Badge>{o.status === 'archived' ? 'Archived' : 'Deleting'}</Badge>}<Badge tone={o.planKey === 'free' ? 'neutral' : 'accent'} className="capitalize">{o.planKey}</Badge></span>
            </Link>
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem asChild><Link href="/app/new">Create organization</Link></MenuItem>
      </MenuContent>
    </Menu>
  )
}
