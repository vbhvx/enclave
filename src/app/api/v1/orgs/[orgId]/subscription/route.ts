import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { changePlan, getSubscription } from '@/modules/billing'

const body = z.object({ plan: z.enum(['free', 'team', 'scale']) }).strict()

export const GET = handle({ auth: 'org', permission: 'billing.manage' }, async (c) => ok(await getSubscription(c.ctx)))

/** `{ plan }`. 403, 409 when already on that plan. Downgrades are allowed and report `overLimit`. */
export const PUT = handle({ auth: 'org', permission: 'billing.manage', body }, async (c) => ok(await changePlan(c.ctx, c.body.plan)))
