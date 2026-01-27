import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { actorFor, freshIp, makeKey } from './helpers'
import { addMember, makeOrg, sql } from '../helpers'
import { SSE_TIMING } from '@/lib/api/sse'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import * as events from '@/app/api/v1/orgs/[orgId]/events/route'

const defaults = { ...SSE_TIMING }
afterEach(() => Object.assign(SSE_TIMING, defaults))

/** Notification ids share one primary key space, so every test gets its own 20-digit base. */
let base = ''
beforeEach(() => { base = Array.from({ length: 20 }, () => Math.floor(Math.random() * 10)).join('') })
const ntf = (n: number) => `ntf_${base}${String(n).padStart(6, '0')}`

async function setup() {
  const o = await makeOrg()
  return { ...o, actor: await actorFor(o.user), p: { orgId: o.org.id } }
}

const seed = (orgId: string, userId: string, from: number, to: number, title = 'Hello') =>
  sql(`INSERT INTO notifications (id, org_id, user_id, kind, title)
       SELECT 'ntf_' || $6::text || lpad(i::text, 6, '0'), $1, $2, 'test.kind', $5 || ' ' || i FROM generate_series($3::int, $4::int) i`, [orgId, userId, from, to, title, base])

async function open(actor: { cookie: string }, orgId: string, o: { lastEventId?: string; query?: string; bearer?: string } = {}) {
  const headers = new Headers({ 'x-forwarded-for': freshIp() })
  if (actor) headers.set('cookie', actor.cookie)
  if (o.bearer) headers.set('authorization', `Bearer ${o.bearer}`)
  if (o.lastEventId) headers.set('last-event-id', o.lastEventId)
  const ac = new AbortController()
  const res = await events.GET(new Request(`http://localhost:3000/api/v1/orgs/${orgId}/events${o.query ?? ''}`, { headers, signal: ac.signal }), { params: Promise.resolve({ orgId }) })
  return { res, ac }
}

/** Reads until `done(text)` is true or the timeout passes, then cancels the stream. */
async function readUntil(res: Response, done: (text: string) => boolean, ms = 3000) {
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let text = ''
  const deadline = Date.now() + ms
  let ended = false
  try {
    while (!done(text) && Date.now() < deadline) {
      const r = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), Math.max(1, deadline - Date.now())))])
      if (r === null) break
      if (r.done) { ended = true; break }
      text += dec.decode(r.value)
    }
  } finally { if (!ended) await Promise.race([reader.cancel().catch(() => {}), new Promise((r) => setTimeout(r, 500))]) }
  return { text, ended }
}

const parse = (text: string) => text.split('\n\n').filter((b) => b.includes('event:')).map((b) => {
  const f = Object.fromEntries(b.split('\n').filter((l) => l.includes(': ') || l.includes(':')).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1).trim()] }))
  return { id: f.id as string | undefined, event: f.event as string, data: f.data as string }
})

describe('GET /orgs/{orgId}/events (SSE)', () => {
  it('streams with the SSE headers and replays notifications after Last-Event-ID', async () => {
    const { ctx, actor, p } = await setup()
    await seed(ctx.orgId, ctx.userId, 1, 3)
    const { res } = await open(actor, p.orgId, { lastEventId: ntf(1) })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform')
    expect(res.headers.get('x-accel-buffering')).toBe('no')
    const { text } = await readUntil(res, (t) => (t.match(/event: notification/g) ?? []).length >= 2)
    const evts = parse(text)
    expect(evts.map((e) => e.id)).toEqual([ntf(2), ntf(3)])
    expect(evts[0]!.event).toBe('notification')
    expect(JSON.parse(evts[0]!.data)).toEqual({ id: ntf(2), title: 'Hello 2', kind: 'test.kind' })
  })

  it('accepts ?lastEventId= as well as the header and ignores a malformed id', async () => {
    const { ctx, actor, p } = await setup()
    await seed(ctx.orgId, ctx.userId, 1, 2)
    const q = await open(actor, p.orgId, { query: `?lastEventId=${ntf(1)}` })
    expect(parse((await readUntil(q.res, (t) => t.includes('event: notification'))).text).map((e) => e.id)).toEqual([ntf(2)])
    const junk = await open(actor, p.orgId, { lastEventId: "x'; DROP TABLE notifications;--" })
    const { text } = await readUntil(junk.res, () => false, 150)
    expect(text).not.toContain('event: notification')
  })

  it('tells the client to refetch when more than 100 were missed, after replaying 100', async () => {
    const { ctx, actor, p } = await setup()
    await seed(ctx.orgId, ctx.userId, 1, 130)
    const { res } = await open(actor, p.orgId, { lastEventId: ntf(0) })
    const { text } = await readUntil(res, (t) => t.includes('event: refetch'))
    const evts = parse(text)
    expect(evts.filter((e) => e.event === 'notification').length).toBe(100)
    expect(evts.at(-1)!.event).toBe('refetch')
  })

  it('does not refetch when exactly 100 were missed', async () => {
    const { ctx, actor, p } = await setup()
    await seed(ctx.orgId, ctx.userId, 1, 100)
    const { res } = await open(actor, p.orgId, { lastEventId: ntf(0) })
    const { text } = await readUntil(res, () => false, 250)
    expect(parse(text).filter((e) => e.event === 'notification').length).toBe(100)
    expect(text).not.toContain('refetch')
  })

  it("never forwards another user's notifications", async () => {
    const { ctx, actor, p } = await setup()
    const other = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    await seed(ctx.orgId, other.user.id, 1, 2, 'Private')
    await seed(ctx.orgId, ctx.userId, 3, 3, 'Mine')
    const { res } = await open(actor, p.orgId, { lastEventId: ntf(0) })
    const { text } = await readUntil(res, (t) => t.includes('Mine'))
    expect(text).toContain('Mine 3')
    expect(text).not.toContain('Private')
  })

  it('pushes new notifications, usage changes and membership changes as they happen, plus heartbeats', async () => {
    SSE_TIMING.pollMs = 40
    SSE_TIMING.heartbeatMs = 60
    const { ctx, actor, p } = await setup()
    const { res } = await open(actor, p.orgId)
    const pending = readUntil(res, (t) => t.includes('event: notification') && t.includes('event: usage.updated') && t.includes('event: member.changed') && t.includes(': heartbeat'), 4000)
    await new Promise((r) => setTimeout(r, 120))
    await seed(ctx.orgId, ctx.userId, 7, 7, 'Live')
    await sql(`UPDATE usage_counters SET current_value = current_value + 1, updated_at = now() WHERE org_id = $1 AND metric = 'boards'`, [ctx.orgId])
    await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const { text } = await pending
    const evts = parse(text)
    expect(evts.find((e) => e.event === 'notification')).toMatchObject({ id: ntf(7) })
    expect(evts.some((e) => e.event === 'usage.updated')).toBe(true)
    expect(evts.some((e) => e.event === 'member.changed')).toBe(true)
    expect(text).toContain(': heartbeat')
    expect(text).toContain('retry: 40')
  })

  it('closes itself after the max duration so the client reconnects', async () => {
    SSE_TIMING.maxMs = 150
    const { actor, p } = await setup()
    const { res } = await open(actor, p.orgId)
    const { ended } = await readUntil(res, () => false, 2000)
    expect(ended).toBe(true)
  })

  it('stops when the client goes away (abort signal)', async () => {
    SSE_TIMING.pollMs = 20
    const { actor, p } = await setup()
    const { res, ac } = await open(actor, p.orgId)
    const reader = res.body!.getReader()
    await reader.read()
    ac.abort()
    const next = await Promise.race([reader.read(), new Promise<'hang'>((r) => setTimeout(() => r('hang'), 1500))])
    expect(next === 'hang' || (next as ReadableStreamReadResult<Uint8Array>).done).toBe(true)
    await Promise.race([reader.cancel().catch(() => {}), new Promise((r) => setTimeout(r, 500))])
  })

  it('requires a session, membership and is not available to API keys', async () => {
    const { ctx, actor, p } = await setup()
    const none = await events.GET(new Request('http://localhost:3000/x', { headers: { 'x-forwarded-for': freshIp() } }), { params: Promise.resolve(p) })
    expect(none.status).toBe(401)
    expect(none.headers.get('content-type')).toContain('problem+json')
    const outsider = await actorFor((await makeOrg()).user)
    const nm = await open(outsider, p.orgId)
    expect(nm.res.status).toBe(404)
    const key = await makeKey(ctx, ['usage.read'])
    const k = await open({ cookie: '' }, p.orgId, { bearer: key })
    expect(k.res.status).toBe(401)
    void actor
  })
})
