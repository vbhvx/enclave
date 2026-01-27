import { describe, expect, it } from 'vitest'
import { actorFor, call, makeKey } from './helpers'
import { addMember, makeOrg, sql, uniq } from '../helpers'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import { recordApiRequests, apiRequestsUsed } from '@/modules/limits'
import * as usage from '@/app/api/v1/orgs/[orgId]/usage/route'
import * as events from '@/app/api/v1/orgs/[orgId]/usage/events/route'
import * as check from '@/app/api/v1/orgs/[orgId]/limits/check/route'
import * as subscription from '@/app/api/v1/orgs/[orgId]/subscription/route'
import * as keys from '@/app/api/v1/orgs/[orgId]/api-keys/route'
import * as keyId from '@/app/api/v1/orgs/[orgId]/api-keys/[id]/route'
import * as boards from '@/app/api/v1/orgs/[orgId]/boards/route'
import * as audit from '@/app/api/v1/orgs/[orgId]/audit/route'
import * as members from '@/app/api/v1/orgs/[orgId]/members/route'
import * as roles from '@/app/api/v1/orgs/[orgId]/roles/route'
import * as org from '@/app/api/v1/orgs/[orgId]/route'

async function setup() {
  const o = await makeOrg()
  return { ...o, actor: await actorFor(o.user), p: { orgId: o.org.id } }
}

const ev = (n: number, extra: Partial<Record<string, unknown>> = {}) => ({
  metric: 'api_requests', quantity: n, occurredAt: new Date().toISOString(), idempotencyKey: uniq('k'), ...extra,
})

describe('API keys', () => {
  it('creates a key through the API (201, secret once), lists without secrets, revokes (204)', async () => {
    const { actor, p } = await setup()
    const made = await call(keys.POST, '/api/v1', { as: actor, params: p, body: { name: 'CI', scopes: ['usage.read', 'usage.write'] } })
    expect(made.status).toBe(201)
    expect(made.json.data.key).toMatch(/^enc_live_[a-z0-9]{8}_/)
    const list = await call(keys.GET, '/api/v1', { as: actor, params: p })
    expect(list.status).toBe(200)
    expect(JSON.stringify(list.json)).not.toContain(made.json.data.key)
    expect(list.json.data[0].scopes).toEqual(['usage.read', 'usage.write'])
    const bad = await call(keys.POST, '/api/v1', { as: actor, params: p, body: { name: 'Bad', scopes: ['org.delete'] } })
    expect(bad.status).toBe(422)
    expect((await call(keyId.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: { ...p, id: made.json.data.id } })).status).toBe(204)
    // a revoked key stops working
    expect((await call(usage.GET, '/api/v1', { bearer: made.json.data.key, params: p })).status).toBe(401)
  })

  it('a key cannot create keys and a plain member cannot manage them', async () => {
    const { ctx, p } = await setup()
    const key = await makeKey(ctx, ['usage.read'])
    expect((await call(keys.POST, '/api/v1', { bearer: key, params: p, body: { name: 'x', scopes: ['usage.read'] } })).status).toBe(401)
    const m = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    expect((await call(keys.GET, '/api/v1', { as: await actorFor(m.user), params: p })).status).toBe(403)
  })

  it('enforces scopes: allowed route 200, missing scope 403, org mismatch 404, garbage 401', async () => {
    const a = await setup()
    const b = await setup()
    const key = await makeKey(a.ctx, ['usage.read', 'boards.read'])
    expect((await call(usage.GET, '/api/v1', { bearer: key, params: a.p })).status).toBe(200)
    const noScope = await call(members.GET, '/api/v1', { bearer: key, params: a.p })
    expect(noScope.status).toBe(403)
    expect(noScope.json).toMatchObject({ code: 'FORBIDDEN', permission: 'members.read' })
    const noCreate = await call(boards.POST, '/api/v1', { bearer: key, params: a.p, body: { title: 'x' } })
    expect(noCreate.status).toBe(403)
    const other = await call(usage.GET, '/api/v1', { bearer: key, params: b.p })
    expect(other.status).toBe(404)
    expect((await call(usage.GET, '/api/v1', { bearer: 'enc_live_aaaaaaaa_' + 'x'.repeat(30), params: a.p })).status).toBe(401)
    expect((await call(usage.GET, '/api/v1', { bearer: 'not-a-key', params: a.p })).status).toBe(401)
    // key-only restrictions: no org management, no notifications
    const sess = await call(org.PATCH, '/api/v1', { method: 'PATCH', bearer: key, params: a.p, body: { name: 'x' } })
    expect(sess.status).toBe(403)
  })

  it('applies the 600/min throttle headers to key requests', async () => {
    const { ctx, p } = await setup()
    const key = await makeKey(ctx, ['usage.read'])
    const r = await call(usage.GET, '/api/v1', { bearer: key, params: p })
    expect(r.headers.get('ratelimit-limit')).toBe('600')
    expect(Number(r.headers.get('ratelimit-remaining'))).toBeLessThan(600)
  })

  it('meters key requests and answers 429 LIMIT_EXCEEDED (metric api_requests) once the monthly quota is used', async () => {
    const { ctx, actor, p } = await setup()
    const key = await makeKey(ctx, ['usage.read'])
    const before = await apiRequestsUsed(ctx.orgId)
    await call(usage.GET, '/api/v1', { bearer: key, params: p })
    expect(await apiRequestsUsed(ctx.orgId)).toBe(before + 1)
    const limit = (await sql(`SELECT (limits->>'api_requests')::int AS n FROM plans WHERE key = 'free'`))[0].n
    await recordApiRequests(ctx.orgId, limit + 5)
    const r = await call(usage.GET, '/api/v1', { bearer: key, params: p })
    expect(r.status).toBe(429)
    expect(r.json).toMatchObject({ code: 'LIMIT_EXCEEDED', metric: 'api_requests', limit })
    expect(r.headers.get('retry-after')).toMatch(/^\d+$/)
    // sessions are not metered
    expect((await call(usage.GET, '/api/v1', { as: actor, params: p })).status).toBe(200)
  })
})

describe('usage, limits and subscription', () => {
  it('GET usage returns the meters', async () => {
    const { actor, p } = await setup()
    const r = await call(usage.GET, '/api/v1', { as: actor, params: p })
    expect(r.status).toBe(200)
    expect(r.json.data.meters.map((m: any) => m.metric)).toEqual(['boards', 'members', 'cards', 'api_requests'])
  })

  it('limits/check answers allowed true, then false past the plan limit; 422 for an unknown metric', async () => {
    const { actor, p } = await setup()
    const yes = await call(check.POST, '/api/v1', { as: actor, params: p, body: { metric: 'boards' } })
    expect(yes.status).toBe(200)
    expect(yes.json.data).toMatchObject({ allowed: true, used: 0, metric: 'boards' })
    expect(yes.json.data.limit).toBeGreaterThan(0)
    const no = await call(check.POST, '/api/v1', { as: actor, params: p, body: { metric: 'boards', delta: yes.json.data.limit + 1 } })
    expect(no.json.data).toMatchObject({ allowed: false })
    expect((await call(check.POST, '/api/v1', { as: actor, params: p, body: { metric: 'seats' } })).status).toBe(422)
  })

  it('limits/check flips to false once the real counter is full (boards created through the API)', async () => {
    const { actor, p } = await setup()
    const limit = (await call(check.POST, '/api/v1', { as: actor, params: p, body: { metric: 'boards' } })).json.data.limit
    await sql(`UPDATE usage_counters SET current_value = $2 WHERE org_id = $1 AND metric = 'boards'`, [p.orgId, limit])
    const full = await call(check.POST, '/api/v1', { as: actor, params: p, body: { metric: 'boards' } })
    expect(full.json.data).toMatchObject({ allowed: false, used: limit })
    const create = await call(boards.POST, '/api/v1', { as: actor, params: p, body: { title: 'one too many' } })
    expect(create.status).toBe(402)
    expect(create.json).toMatchObject({ code: 'LIMIT_EXCEEDED', metric: 'boards', limit, used: limit })
  })

  it('changes plan (200), reports 409 on the same plan, and denies admins without billing.manage', async () => {
    const { ctx, actor, p } = await setup()
    const up = await call(subscription.PUT, '/api/v1', { method: 'PUT', as: actor, params: p, body: { plan: 'team' } })
    expect(up.status).toBe(200)
    expect(up.json.data).toMatchObject({ from: 'free', to: 'team' })
    const same = await call(subscription.PUT, '/api/v1', { method: 'PUT', as: actor, params: p, body: { plan: 'team' } })
    expect(same.status).toBe(409)
    expect(same.json.code).toBe('INVALID_TRANSITION')
    expect((await call(subscription.PUT, '/api/v1', { method: 'PUT', as: actor, params: p, body: { plan: 'enterprise' } })).status).toBe(422)
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    expect((await call(subscription.PUT, '/api/v1', { method: 'PUT', as: await actorFor(admin.user), params: p, body: { plan: 'scale' } })).status).toBe(403)
  })
})

describe('POST usage/events', () => {
  it('ingests, de-duplicates by idempotency key, and moves the soft counter by the new quantity only', async () => {
    const { ctx, p } = await setup()
    const key = await makeKey(ctx, ['usage.write', 'usage.read'])
    const e1 = ev(7); const e2 = ev(3)
    const before = await apiRequestsUsed(ctx.orgId)
    const first = await call(events.POST, '/api/v1', { bearer: key, params: p, body: { events: [e1, e2] } })
    expect(first.status).toBe(202)
    expect(first.json.data).toEqual({ accepted: 2, duplicates: 0 })
    const used1 = await apiRequestsUsed(ctx.orgId)
    // the two metered requests themselves count 1 each (this request); events add 10
    expect(used1 - before).toBe(10 + 1)
    const again = await call(events.POST, '/api/v1', { bearer: key, params: p, body: { events: [e1, e2, ev(5)] } })
    expect(again.json.data).toEqual({ accepted: 1, duplicates: 2 })
    expect(await apiRequestsUsed(ctx.orgId) - used1).toBe(5 + 1)
    const [row] = await sql(`SELECT count(*)::int AS n FROM usage_events WHERE org_id = $1`, [ctx.orgId])
    expect(row.n).toBe(3)
    // duplicates inside one request
    const dup = ev(1)
    const within = await call(events.POST, '/api/v1', { bearer: key, params: p, body: { events: [dup, dup] } })
    expect(within.json.data).toEqual({ accepted: 1, duplicates: 1 })
  })

  it('validates: 422 for >500 events, unknown fields, bad metric, negative quantity, bad date', async () => {
    const { ctx, p } = await setup()
    const key = await makeKey(ctx, ['usage.write'])
    const many = await call(events.POST, '/api/v1', { bearer: key, params: p, body: { events: Array.from({ length: 501 }, () => ev(1)) } })
    expect(many.status).toBe(422)
    for (const bad of [ev(1, { extra: 1 }), ev(1, { metric: 'boards' }), ev(-1), ev(1, { occurredAt: 'yesterday' }), ev(1, { idempotencyKey: '' })]) {
      const r = await call(events.POST, '/api/v1', { bearer: key, params: p, body: { events: [bad] } })
      expect(r.status).toBe(422)
      expect(r.json.code).toBe('VALIDATION')
    }
    expect((await call(events.POST, '/api/v1', { bearer: key, params: p, body: { events: [] } })).status).toBe(422)
    const ok500 = await call(events.POST, '/api/v1', { bearer: key, params: p, body: { events: Array.from({ length: 500 }, () => ev(0)) } })
    expect(ok500.json.data.accepted).toBe(500)
  })

  it('needs usage.write for keys and billing.manage for sessions', async () => {
    const { ctx, actor, p } = await setup()
    const readOnly = await makeKey(ctx, ['usage.read'])
    const no = await call(events.POST, '/api/v1', { bearer: readOnly, params: p, body: { events: [ev(1)] } })
    expect(no.status).toBe(403)
    expect(no.json.permission).toBe('usage.write')
    expect((await call(events.POST, '/api/v1', { as: actor, params: p, body: { events: [ev(1)] } })).status).toBe(202)
    const admin = await addMember(ctx, SYSTEM_ROLE_IDS.admin)
    expect((await call(events.POST, '/api/v1', { as: await actorFor(admin.user), params: p, body: { events: [ev(1)] } })).status).toBe(403)
  })
})

describe('audit', () => {
  it('lists with keyset pagination and filters; members without audit.read get 403', async () => {
    const { ctx, actor, p } = await setup()
    for (let i = 0; i < 3; i++) await call(boards.POST, '/api/v1', { as: actor, params: p, body: { title: `b${i}` } })
    for (let i = 0; i < 3; i++) await call(roles.POST, '/api/v1', { as: actor, params: p, body: { name: `Role ${i}`, permissions: ['boards.read'] } })
    const all = await call(audit.GET, '/api/v1', { as: actor, params: p, query: { limit: 100 } })
    expect(all.status).toBe(200)
    const total = all.json.data.length
    expect(total).toBeGreaterThanOrEqual(7)
    const seen: number[] = []
    let cursor: string | undefined
    let guard = 0
    do {
      const r = await call(audit.GET, '/api/v1', { as: actor, params: p, query: { limit: 2, cursor } })
      seen.push(...r.json.data.map((x: any) => x.seq))
      cursor = r.json.meta.nextCursor ?? undefined
    } while (cursor && ++guard < 20)
    expect(seen.length).toBe(total)
    expect(new Set(seen).size).toBe(total)
    expect([...seen].sort((a, b) => b - a)).toEqual(seen)
    const filtered = await call(audit.GET, '/api/v1', { as: actor, params: p, query: { action: 'board.created', actor: ctx.userId } })
    expect(filtered.json.data.length).toBe(3)
    expect(filtered.json.data.every((r: any) => r.action === 'board.created')).toBe(true)
    const future = await call(audit.GET, '/api/v1', { as: actor, params: p, query: { from: new Date(Date.now() + 86_400_000).toISOString() } })
    expect(future.json.data).toEqual([])
    expect((await call(audit.GET, '/api/v1', { as: actor, params: p, query: { from: 'yesterday' } })).status).toBe(422)
    const m = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    expect((await call(audit.GET, '/api/v1', { as: await actorFor(m.user), params: p })).status).toBe(403)
  })
})
