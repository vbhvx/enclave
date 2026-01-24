import { z } from 'zod'
import { created, handle, page } from '@/lib/api/handler'
import { createOrg, listOrgsForUser } from '@/modules/orgs'

const body = z.object({ name: z.string().max(200), slug: z.string().max(80).optional() }).strict()

export const GET = handle({ auth: 'session' }, async (c) => page((await listOrgsForUser(c.user.id)).filter((o) => !o.isSandbox)))

/** 201; 402 LIMIT_EXCEEDED past 5 organizations, 403 until the email is verified, 409 slug taken, 422. */
export const POST = handle({ auth: 'session', body }, async (c) => {
  const org = await createOrg(c.user, c.body, { ip: c.ip, requestId: c.requestId })
  return created(org, { Location: `/api/v1/orgs/${org.id}` })
})
