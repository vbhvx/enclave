import { z } from 'zod'
import { handle, ok } from '@/lib/api/handler'
import { changeSlug, getOrgDetails, renameOrg } from '@/modules/orgs'
import { DomainError } from '@/lib/errors'
import type { TenantContext } from '@/lib/context'

const body = z.object({ name: z.string().max(200).optional(), slug: z.string().max(80).optional() }).strict()

const view = async (ctx: TenantContext) => ({
  ...(await getOrgDetails(ctx)),
  planKey: ctx.planKey,
  role: ctx.role,
  permissions: [...ctx.permissions].sort(),
})

/** Any member (or API key of the org) may read it. 404 for non-members. */
export const GET = handle({ auth: 'org' }, async (c) => ok(await view(c.ctx)))

/** `{ name?, slug? }`. 403, 409 slug taken, 422 reserved/invalid, 429 when the slug was changed in the last 7 days. */
export const PATCH = handle({ auth: 'org', permission: 'org.update', body }, async (c) => {
  if (c.body.name === undefined && c.body.slug === undefined) throw new DomainError('VALIDATION', 'Send a name, a slug, or both.', { field: 'name' })
  // The slug first: it is the step that can be refused, and it should not leave a half-applied rename behind.
  if (c.body.slug !== undefined) await changeSlug(c.ctx, c.body.slug)
  if (c.body.name !== undefined) await renameOrg(c.ctx, c.body.name)
  return ok(await view(c.ctx))
})
