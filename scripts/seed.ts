import { config } from 'dotenv'
config({ path: '.env.local' })
config()

const { withGlobalTx, withTx, closePools } = await import('../src/lib/db')
const { signup, getUserById } = await import('../src/modules/identity')
const { createOrg, archiveOrg } = await import('../src/modules/orgs')
const { resolveTenantBySlug } = await import('../src/lib/tenant')
const { invite, acceptInvitation } = await import('../src/modules/invitations')
const { createBoard, createCard, moveCard } = await import('../src/modules/boards')
const { changePlan, addPaymentMethod } = await import('../src/modules/billing')
const { createApiKey } = await import('../src/modules/apikeys')
const { createRole } = await import('../src/modules/rbac/roles')
const { createThread, postMessage } = await import('../src/modules/inbox')
const { recordApiRequest, flushApiCounters } = await import('../src/modules/limits')
const { drain } = await import('../src/modules/outbox')
const { runProbeSuite } = await import('../src/modules/isolation')
const { SYSTEM_ROLE_IDS } = await import('../src/modules/rbac')

export const DEMO_PASSWORD = 'enclave-demo-2026!'
const tokenOf = (link: string) => link.split('/invite/')[1]!

async function user(email: string, name: string) {
  const { userId } = await signup({ email, password: DEMO_PASSWORD, displayName: name }, {})
  await withGlobalTx((tx) => tx.query(`UPDATE users SET email_verified_at = now(), onboarding_done_at = now(), onboarding_step = 'tutorial' WHERE id = $1`, [userId]))
  return (await getUserById(userId))!
}
const ctxOf = async (u: { id: string }, slug: string) => {
  const r = await resolveTenantBySlug(u.id, slug, { requestId: 'seed' })
  if (r.kind !== 'ok') throw new Error(`seed: cannot resolve ${slug}`)
  return r.ctx
}
async function join(ownerCtx: Awaited<ReturnType<typeof ctxOf>>, u: Awaited<ReturnType<typeof user>>, roleId: string) {
  const inv = await invite(ownerCtx, { email: u.email, roleId })
  await acceptInvitation(u, tokenOf(inv.link))
}

const existing = await withGlobalTx((tx) => tx.one(`SELECT 1 FROM users WHERE email = 'demo@enclave.dev'`))
if (existing) { console.log('seed data already present (run `npm run db:reset` to start over)'); await closePools(); process.exit(0) }

const demo = await user('demo@enclave.dev', 'Dana Okafor')
const ada = await user('ada@enclave.dev', 'Ada Lindqvist')
const grace = await user('grace@enclave.dev', 'Grace Mbeki')
const linus = await user('linus@enclave.dev', 'Linus Park')
const maya = await user('maya@enclave.dev', 'Maya Torres')

// Acme: the main demo org, on the Team plan.
const acme = await createOrg(demo, { name: 'Acme Inc', slug: 'acme' })
let ctx = await ctxOf(demo, 'acme')
await changePlan(ctx, 'team'); ctx = await ctxOf(demo, 'acme')
await addPaymentMethod(ctx, 'Demo card (no real card stored)')
await join(ctx, ada, SYSTEM_ROLE_IDS.admin)
await join(ctx, grace, SYSTEM_ROLE_IDS.member)
await join(ctx, linus, SYSTEM_ROLE_IDS.viewer)
const lead = await createRole(ctx, { name: 'Support lead', description: 'Can invite people and read the audit log.', permissions: ['boards.read', 'cards.read', 'cards.create', 'members.read', 'members.invite', 'audit.read', 'usage.read', 'notifications.read', 'inbox.write'] })
await join(ctx, maya, lead.id)
await invite(ctx, { email: 'priya@example.com', roleId: SYSTEM_ROLE_IDS.member })
await invite(ctx, { email: 'jonas@example.com', roleId: SYSTEM_ROLE_IDS.viewer })

const graceCtx = await ctxOf(grace, 'acme')
const roadmap = await createBoard(ctx, 'Q1 roadmap')
const launch = await createBoard(ctx, 'Launch checklist')
await createBoard(graceCtx, 'Customer interviews')
const titles = ['Ship SSO design review', 'Write migration guide', 'Audit export for finance', 'Fix invite email copy', 'Review plan limits for Scale']
const cards: string[] = []
for (const t of titles) cards.push((await createCard(ctx, roadmap.id, t)).id)
for (const t of ['Confirm launch date', 'Press embargo list', 'Status page announcement']) await createCard(graceCtx, launch.id, t)
await moveCard(ctx, cards[0]!, 'doing'); await moveCard(ctx, cards[1]!, 'done')

await createApiKey(ctx, { name: 'Production host app', scopes: ['boards.read', 'boards.create', 'usage.read'] })
await createThread(ctx, { kind: 'team', subject: 'Who owns the Q1 roadmap board?', body: 'Making sure someone is on the hook before we invite the contractors.' })
const t2 = await createThread(graceCtx, { kind: 'team', subject: 'Plan limits before the launch', body: 'We are at 3 boards. Should we move cards to the roadmap board instead of creating more?' })
await postMessage(ctx, t2.id, 'Reuse the roadmap board. We have 50 on Team but I want to keep it tidy.')
await createThread(ctx, { kind: 'support', subject: 'Question about downgrading', body: 'If we move back to Free with 3 boards in use, what happens to the extra data?' })
for (let i = 0; i < 1840; i++) if (i % 4 === 0) await recordApiRequest(ctx.orgId); else await recordApiRequest(ctx.orgId)
await flushApiCounters()

// A second org the demo user owns alone, then archived: shows the read-only state.
await createOrg(demo, { name: 'Acme Labs', slug: 'acme-labs' })
const labs = await ctxOf(demo, 'acme-labs')
await createBoard(labs, 'Prototype tracker')
await archiveOrg(labs, 'acme-labs')

// Northwind: a different tenant. Ada is its owner; the demo user is only a viewer.
await createOrg(ada, { name: 'Northwind Traders', slug: 'northwind' })
const nw = await ctxOf(ada, 'northwind')
await join(nw, demo, SYSTEM_ROLE_IDS.viewer)
const nwBoard = await createBoard(nw, 'Supplier pipeline')
await createCard(nw, nwBoard.id, 'Renegotiate freight contract')
await createCard(nw, nwBoard.id, 'Confidential: Q3 pricing floor')

// One finished isolation run so the console has history.
ctx = await ctxOf(demo, 'acme')
await runProbeSuite(ctx, 'org_sandbox_northwind')

// About 200 API request-log rows for Acme over the last 30 days, so the Analytics charts have data.
const { seedRequestLog } = await import('./seed-request-log')
await seedRequestLog(ctx.orgId)

for (let i = 0; i < 10; i++) await drain(100)
console.log(`seeded. Sign in as demo@enclave.dev / ${DEMO_PASSWORD}`)
console.log('others: ada@ (admin), grace@ (member), linus@ (viewer), maya@ (custom role) @enclave.dev, same password')
void acme; void launch; void withTx
await closePools()
