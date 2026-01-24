import { handle, ok } from '@/lib/api/handler'
import { restoreOrg } from '@/modules/orgs'

/** 403; 409 when the organization is not archived. */
export const POST = handle({ auth: 'org', permission: 'org.archive' }, async (c) => {
  await restoreOrg(c.ctx)
  return ok({ status: 'active' })
})
