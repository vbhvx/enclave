// Pure limit rules.

export const HARD_METRICS = ['boards', 'members', 'cards'] as const
export type HardMetric = (typeof HARD_METRICS)[number]
export type Metric = HardMetric | 'api_requests'
export const ALL_METRICS: Metric[] = ['boards', 'members', 'cards', 'api_requests']

export const METRIC_LABELS: Record<Metric, string> = {
  boards: 'Boards', members: 'Members', cards: 'Cards', api_requests: 'API requests',
}

export interface PlanLimits { boards: number; members: number; cards: number; api_requests: number }

export function evaluateLimit(limit: number, used: number, delta = 1) {
  const next = used + delta
  return { allowed: next <= limit, next, remaining: Math.max(0, limit - used) }
}

/** Which alert threshold (80% or 100%) a change crossed, if any. */
export function thresholdCrossed(before: number, after: number, limit: number): 80 | 100 | null {
  if (limit <= 0 || after <= before) return null
  if (before < limit && after >= limit) return 100
  const t = Math.ceil(limit * 0.8)
  if (before < t && after >= t) return 80
  return null
}

export type MeterState = 'ok' | 'warning' | 'full' | 'over'
export function meterState(used: number, limit: number): MeterState {
  if (used > limit) return 'over'
  if (used === limit) return 'full'
  if (limit > 0 && used / limit >= 0.8) return 'warning'
  return 'ok'
}

/** First day of the UTC calendar month holding `d`, as YYYY-MM-DD. */
export function periodStart(d = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
}
