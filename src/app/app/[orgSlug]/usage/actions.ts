'use server'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { DomainError } from '@/lib/errors'
import { requirePermission } from '@/modules/rbac'
import { ALL_METRICS, checkLimit, type Metric } from '@/modules/limits'

export async function checkLimitAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    requirePermission(ctx, 'usage.read')
    const metric = str(fd, 'metric') as Metric
    if (!ALL_METRICS.includes(metric)) throw new DomainError('VALIDATION', 'Pick one of the listed metrics.', { field: 'metric' })
    const delta = Number(str(fd, 'delta') || '1')
    if (!Number.isInteger(delta) || delta < 1 || delta > 1_000_000) throw new DomainError('VALIDATION', 'Amount must be a whole number from 1 to 1,000,000.', { field: 'delta' })
    const r = await checkLimit(ctx, metric, delta)
    return { ok: true, data: { allowed: r.allowed, limit: r.limit, used: r.used, metric: r.metric, delta } }
  })
}
