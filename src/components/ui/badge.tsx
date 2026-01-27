import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Tone = 'neutral' | 'accent' | 'warn' | 'deny'
const tones: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-ink-2 border-line',
  accent: 'bg-accent-soft text-accent border-transparent',
  warn: 'bg-warn-soft text-warn border-transparent',
  deny: 'bg-deny-soft text-deny border-transparent',
}

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium', tones[tone], className)}>{children}</span>
}

const ROLE_TONE: Record<string, Tone> = { owner: 'accent', admin: 'accent', member: 'neutral', viewer: 'neutral' }
export const RoleBadge = ({ roleKey, name }: { roleKey: string; name: string }) => <Badge tone={ROLE_TONE[roleKey] ?? 'warn'}>{name}</Badge>

const STATUS: Record<string, [Tone, string]> = {
  active: ['accent', 'Active'], archived: ['neutral', 'Archived'], pending_delete: ['deny', 'Deleting'], suspended: ['warn', 'Suspended'],
  pending: ['warn', 'Pending'], accepted: ['accent', 'Accepted'], revoked: ['neutral', 'Revoked'], expired: ['neutral', 'Expired'],
  open: ['accent', 'Open'], closed: ['neutral', 'Closed'], paid: ['accent', 'Paid'], void: ['neutral', 'Void'],
}
export function StatusBadge({ status }: { status: string }) {
  const [tone, label] = STATUS[status] ?? ['neutral', status]
  return <Badge tone={tone}>{label}</Badge>
}
