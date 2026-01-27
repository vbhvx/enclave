'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

/**
 * Live unread count. Uses SSE with Last-Event-ID resume; when the stream is blocked it falls back to a 30 s refresh.
 * Delivery is best effort: the server page is always the source of truth.
 */
export function NotificationBell({ orgId, orgSlug, initial }: { orgId: string; orgSlug: string; initial: number }) {
  const router = useRouter()
  const [count, setCount] = useState(initial)
  const [announce, setAnnounce] = useState('')
  const failures = useRef(0)

  useEffect(() => setCount(initial), [initial])

  useEffect(() => {
    let es: EventSource | null = null
    let poll: ReturnType<typeof setInterval> | null = null
    const startPolling = () => { if (!poll) poll = setInterval(() => router.refresh(), 30_000) }
    try {
      es = new EventSource(`/api/v1/orgs/${orgId}/events`)
      es.addEventListener('notification', (e) => {
        setCount((c) => c + 1)
        try { setAnnounce(JSON.parse((e as MessageEvent).data).title ?? 'New notification') } catch { setAnnounce('New notification') }
      })
      for (const name of ['usage.updated', 'member.changed']) es.addEventListener(name, () => router.refresh())
      es.onerror = () => { failures.current += 1; if (failures.current >= 3) { es?.close(); startPolling() } }
      es.onopen = () => { failures.current = 0 }
    } catch { startPolling() }
    return () => { es?.close(); if (poll) clearInterval(poll) }
  }, [orgId, router])

  return (
    <Link href={`/app/${orgSlug}/notifications`} className="relative grid size-10 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}>
      <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6" /><path d="M10 19a2 2 0 0 0 4 0" /></svg>
      {count > 0 && <span aria-hidden className="tnum absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-accent-ink">{count > 9 ? '9+' : count}</span>}
      <span role="status" aria-live="polite" className="sr-only">{announce}</span>
    </Link>
  )
}
