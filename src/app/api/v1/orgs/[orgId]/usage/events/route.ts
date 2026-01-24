import { z } from 'zod'
import { accepted, handle, isoDate } from '@/lib/api/handler'
import { ingestUsageEvents, MAX_USAGE_EVENTS_PER_REQUEST } from '@/modules/limits'

const event = z.object({
  metric: z.literal('api_requests'),
  quantity: z.number().int().min(0).max(1_000_000_000),
  occurredAt: isoDate,
  idempotencyKey: z.string().min(1).max(128),
}).strict()
const body = z.object({ events: z.array(event).min(1).max(MAX_USAGE_EVENTS_PER_REQUEST) }).strict()

/**
 * Up to 500 events, de-duplicated by idempotencyKey. Sessions need billing.manage; API keys need the `usage.write` scope.
 * 202 { accepted, duplicates }. The soft api_requests counter may lag behind by up to a minute.
 */
export const POST = handle({ auth: 'org', permission: 'billing.manage', keyScope: 'usage.write', body }, async (c) =>
  accepted(await ingestUsageEvents(c.ctx, c.body.events)))
