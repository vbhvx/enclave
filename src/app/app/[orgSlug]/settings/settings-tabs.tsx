'use client'
import { usePathname } from 'next/navigation'
import { TabNav } from '@/components/ui/tabs'

export function SettingsTabs({ items }: { items: { href: string; label: string; key: string }[] }) {
  const path = usePathname()
  const current = items.find((i) => path === i.href || path.startsWith(`${i.href}/`))?.key ?? ''
  return <TabNav items={items} current={current} />
}
