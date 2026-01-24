import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { ALL_METRICS, checkLimit, type Metric } from '@/modules/limits'

const body = z.object({
  metric: z.enum(ALL_METRICS as [Metric, ...Metric[]]),
  delta: z.number().int().min(0).max(1_000_000).optional(),
}).strict()

/** Does not reserve anything. Returns `{ allowed, limit, used, metric }`. */
export const POST = handle({ auth: 'org', permission: 'usage.read', body }, async (c) => ok(await checkLimit(c.ctx, c.body.metric, c.body.delta ?? 1)))
