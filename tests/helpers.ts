import { newId } from '@/lib/ids'
import { withGlobalTx, withTx } from '@/lib/db'
import { signup, getUserById, type User } from '@/modules/identity'
import { createOrg } from '@/modules/orgs'
import { resolveTenantBySlug } from '@/lib/tenant'
import { invite, acceptInvitation } from '@/modules/invitations'
import type { TenantContext } from '@/lib/context'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import { drain } from '@/modules/outbox'

export const PASSWORD = 'correct horse battery staple'
let n = 0
export const uniq = (p = 'x') => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

export async function makeUser(opts: { verified?: boolean; name?: string } = {}): Promise<User> {
  const email = `${uniq('u')}@example.test`
  const { userId } = await signup({ email, password: PASSWORD, displayName: opts.name ?? 'Test User' }, { ip: `10.${n % 250}.${(n * 7) % 250}.1` })
  if (opts.verified !== false) await withGlobalTx((tx) => tx.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [userId]))
  return (await getUserById(userId))!
}

export async function ctxFor(user: User, slug: string): Promise<TenantContext> {
  const r = await resolveTenantBySlug(user.id, slug, { requestId: uniq('req') })
  if (r.kind !== 'ok') throw new Error(`cannot resolve ${slug} for ${user.email}: ${r.kind}`)
  return r.ctx
}

export async function makeOrg(owner?: User, name = 'Acme Inc') {
  const user = owner ?? (await makeUser())
  const org = await createOrg(user, { name: `${name} ${uniq()}` })
  return { user, org, ctx: await ctxFor(user, org.slug) }
}

/** Invites `email` to the org and accepts as that user. Returns the member's context. */
export async function addMember(ownerCtx: TenantContext, roleId: string = SYSTEM_ROLE_IDS.member, existing?: User) {
  const u = existing ?? (await makeUser())
  const inv = await invite(ownerCtx, { email: u.email, roleId })
  const token = inv.link.split('/invite/')[1]!
  await acceptInvitation(u, token)
  return { user: u, ctx: await ctxFor(u, ownerCtx.orgSlug) }
}

export const sql = <T extends Record<string, any> = any>(q: string, p: unknown[] = []) => withTx({}, (tx) => tx.rows<T>(q, p), { admin: true })
export { newId, drain }

/** Drains the whole outbox (other tests leave jobs behind in the shared test database). */
export async function drainAll() {
  for (let i = 0; i < 50; i++) { const r = await drain(200); if (!r.processed && !r.failed) return }
}
