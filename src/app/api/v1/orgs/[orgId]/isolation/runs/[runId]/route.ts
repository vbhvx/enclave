import { handle, ok } from '@/lib/api/handler'
import { getRun } from '@/modules/isolation'

export const GET = handle({ auth: 'org', permission: 'isolation.run' }, async (c) => ok(await getRun(c.ctx, c.params.runId!)))
