import type { AuditFilters } from '@/modules/audit'

export type AuditQuery = { q?: string; action?: string; actor?: string; from?: string; to?: string; cursor?: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const day = (v: string | undefined) => (v && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : undefined)

/** URL filters to service filters. "to" is a calendar day and includes that whole day (UTC). */
export function parseAuditFilters(sp: AuditQuery): { filters: AuditFilters; clean: AuditQuery } {
  const from = day(sp.from), to = day(sp.to)
  const cursor = sp.cursor && /^\d{1,15}$/.test(sp.cursor) ? sp.cursor : undefined
  const clean: AuditQuery = { q: sp.q?.trim().slice(0, 100) || undefined, action: sp.action?.slice(0, 80) || undefined, actor: sp.actor?.slice(0, 40) || undefined, from, to, cursor }
  return {
    clean,
    filters: {
      q: clean.q, action: clean.action, actorUserId: clean.actor, cursor,
      from: from ? new Date(`${from}T00:00:00Z`) : undefined,
      to: to ? new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000) : undefined,
    },
  }
}

export const queryString = (q: AuditQuery) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v)
  const s = p.toString()
  return s ? `?${s}` : ''
}
