import Link from 'next/link'
import { cn } from '@/lib/utils'

/** Two walled rooms: one tenant boundary drawn twice, offset. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn('size-6', className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="2.5" y="2.5" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="12" height="12" rx="2" className="fill-[var(--bg)]" />
    </svg>
  )
}

export function Wordmark({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn('inline-flex items-center gap-2 font-semibold tracking-tight text-ink', className)} aria-label="Enclave home">
      <Mark className="text-accent" />
      <span className="text-[17px]">Enclave</span>
    </Link>
  )
}
