// Pure analytics helpers: range and filter parsing, the route template stored in the request log, and rate maths.

export const RANGES = [7, 14, 30, 90] as const
export type RangeDays = (typeof RANGES)[number]
export const DEFAULT_RANGE: RangeDays = 30
/** Request log rows are removed after this many days (purge_stale_rows). */
export const REQUEST_LOG_RETENTION_DAYS = 35

export function parseRange(v: string | null | undefined): RangeDays {
  const n = Number(v)
  return (RANGES as readonly number[]).includes(n) ? (n as RangeDays) : DEFAULT_RANGE
}

export const STATUS_FILTERS = ['all', 'ok', 'client', 'server', 'errors'] as const
export type StatusFilter = (typeof STATUS_FILTERS)[number]
export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = {
  all: 'All statuses', ok: 'Successful (2xx)', client: 'Client errors (4xx)', server: 'Server errors (5xx)', errors: 'All errors (4xx and 5xx)',
}
export const parseStatusFilter = (v: string | null | undefined): StatusFilter => ((STATUS_FILTERS as readonly string[]).includes(v ?? '') ? (v as StatusFilter) : 'all')

/** [low, high) status bounds for a filter, or null for no filtering. */
export function statusBounds(f: StatusFilter): [number, number] | null {
  switch (f) {
    case 'ok': return [200, 300]
    case 'client': return [400, 500]
    case 'server': return [500, 600]
    case 'errors': return [400, 600]
    default: return null
  }
}

/**
 * `/api/v1/orgs/org_01J8/boards/brd_9?x=1` with params {orgId:'org_01J8', boardId:'brd_9'} becomes
 * `/orgs/{orgId}/boards/{boardId}`. Only the path is read, so query strings and bodies can never reach the log, and
 * every dynamic segment is replaced by its parameter name, so ids never do either.
 */
export function routeTemplate(pathname: string, params: Record<string, string>): string {
  const path = pathname.replace(/^\/api\/v1(?=\/|$)/, '') || '/'
  const byValue = new Map<string, string>()
  for (const [name, value] of Object.entries(params)) if (value && !byValue.has(value)) byValue.set(value, name)
  const out = path.split('/').map((seg) => {
    let decoded = seg
    try { decoded = decodeURIComponent(seg) } catch { /* keep the raw segment */ }
    const name = byValue.get(decoded)
    return name ? `{${name}}` : seg
  }).join('/')
  return out.slice(0, 200)
}

/** Share of requests that ended 4xx or 5xx, as a percentage with one decimal, or null with no requests. */
export function errorRate(errors: number, total: number): number | null {
  return total > 0 ? Math.round((errors / total) * 1000) / 10 : null
}
