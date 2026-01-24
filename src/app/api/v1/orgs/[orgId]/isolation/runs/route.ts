import { z } from 'zod'
import { accepted, handle } from '@/lib/api/handler'
import { runProbeSuite } from '@/modules/isolation'

const body = z.object({ peerId: z.string().min(1).max(80), mode: z.enum(['enforced', 'control']).optional() }).strict()

/**
 * The probe suite runs inline, so the run is already finished when this answers; 202 is kept for the documented
 * contract ("accepted") and the run is read from the Location URL.
 */
export const POST = handle({ auth: 'org', permission: 'isolation.run', body }, async (c) => {
  const runId = await runProbeSuite(c.ctx, c.body.peerId, c.body.mode ?? 'enforced')
  return accepted({ runId }, { Location: `/api/v1/orgs/${c.ctx.orgId}/isolation/runs/${runId}` })
})
