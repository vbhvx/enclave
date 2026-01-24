import { z } from 'zod'
import { created, handle, page } from '@/lib/api/handler'
import { createApiKey, listApiKeys } from '@/modules/apikeys'
import { requireRecentAuth } from '@/modules/identity'

const body = z.object({ name: z.string().max(200), scopes: z.array(z.string().max(60)).max(20) }).strict()

export const GET = handle({ auth: 'org', permission: 'apikeys.manage' }, async (c) => page(await listApiKeys(c.ctx)))

/** 201 with the secret, shown once. Needs a recent sign-in (REAUTH_REQUIRED, 403). */
export const POST = handle({ auth: 'org-session', permission: 'apikeys.manage', body }, async (c) => {
  requireRecentAuth(c.session)
  return created(await createApiKey(c.ctx, c.body))
})
