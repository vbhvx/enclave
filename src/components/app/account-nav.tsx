'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const ITEMS = [
  { href: '/account/profile', label: 'Profile' },
  { href: '/account/security', label: 'Security' },
  { href: '/account/sessions', label: 'Active sessions' },
  { href: '/account/connected', label: 'Connected accounts' },
  { href: '/account/delete', label: 'Deactivate or delete' },
]

export function AccountNav() {
  const path = usePathname()
  return (
    <nav aria-label="Account" className="flex gap-1 overflow-x-auto md:grid md:content-start">
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} aria-current={path === i.href ? 'page' : undefined}
          className={cn('whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors', path === i.href ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>{i.label}</Link>
      ))}
    </nav>
  )
}
