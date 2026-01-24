import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { archiveOrg } from '@/modules/orgs'

/** `{ confirm: "<org slug>" }`. 403, 409 when already archived. */
const body = z.object({ confirm: z.string().max(80) }).strict()

export const POST = handle({ auth: 'org', permission: 'org.archive', body }, async (c) => {
  await archiveOrg(c.ctx, c.body.confirm)
  return ok({ status: 'archived' })
})
