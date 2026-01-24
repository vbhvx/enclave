import { handle, ok } from '@/lib/api/handler'
import { usageSummary } from '@/modules/limits'

export const GET = handle({ auth: 'org', permission: 'usage.read' }, async (c) => ok(await usageSummary(c.ctx)))
