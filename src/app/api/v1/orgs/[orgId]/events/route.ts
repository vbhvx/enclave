import { z } from 'zod'
import { handle, raw } from '@/lib/api/handler'
import { eventStream, parseLastEventId } from '@/lib/api/sse'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const query = z.object({ lastEventId: z.string().max(64).optional() }).strict()

/** Server-sent events: `notification`, `usage.updated`, `member.changed`, `refetch`. Session only. */
export const GET = handle({ auth: 'org-session', permission: 'notifications.read', query }, async (c) =>
  raw(eventStream(c.ctx, { lastEventId: parseLastEventId(c.req.headers.get('last-event-id') ?? c.query.lastEventId), signal: c.req.signal })))
