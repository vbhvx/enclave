import { handle, noContent } from '@/lib/api/handler'
import { revokeApiKey } from '@/modules/apikeys'

export const DELETE = handle({ auth: 'org', permission: 'apikeys.manage' }, async (c) => {
  await revokeApiKey(c.ctx, c.params.id!)
  return noContent()
})
