import { describe, expect, it } from 'vitest'
import { actorFor, call } from './helpers'
import { addMember, makeOrg, newId, sql } from '../helpers'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import * as boards from '@/app/api/v1/orgs/[orgId]/boards/route'
import * as board from '@/app/api/v1/orgs/[orgId]/boards/[boardId]/route'
import * as cards from '@/app/api/v1/orgs/[orgId]/boards/[boardId]/cards/route'
import * as card from '@/app/api/v1/orgs/[orgId]/boards/[boardId]/cards/[cardId]/route'
import * as notifications from '@/app/api/v1/orgs/[orgId]/notifications/route'
import * as markRead from '@/app/api/v1/orgs/[orgId]/notifications/read/route'
import * as runs from '@/app/api/v1/orgs/[orgId]/isolation/runs/route'
import * as run from '@/app/api/v1/orgs/[orgId]/isolation/runs/[runId]/route'

async function setup() {
  const o = await makeOrg()
  return { ...o, actor: await actorFor(o.user), p: { orgId: o.org.id } }
}

describe('boards and cards', () => {
  it('runs the whole board lifecycle through the API', async () => {
    const { actor, p } = await setup()
    const made = await call(boards.POST, '/api/v1', { as: actor, params: p, body: { title: 'Roadmap' } })
    expect(made.status).toBe(201)
    const bp = { ...p, boardId: made.json.data.id }
    const c = await call(cards.POST, '/api/v1', { as: actor, params: bp, body: { title: 'Write docs' } })
    expect(c.status).toBe(201)
    const cp = { ...bp, cardId: c.json.data.id }
    expect((await call(card.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: cp, body: { column: 'doing' } })).json.data).toEqual({ id: c.json.data.id, column: 'doing' })
    const bad = await call(card.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: cp, body: { column: 'archived' } })
    expect(bad.status).toBe(422)
    const got = await call(board.GET, '/api/v1', { as: actor, params: bp })
    expect(got.json.data.cards[0]).toMatchObject({ title: 'Write docs', column: 'doing' })
    expect((await call(boards.GET, '/api/v1', { as: actor, params: p })).json.data[0]).toMatchObject({ title: 'Roadmap', cardCount: 1 })
    expect((await call(card.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: cp })).status).toBe(204)
    expect((await call(card.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: cp })).status).toBe(404)
    expect((await call(board.DELETE, '/api/v1', { method: 'DELETE', as: actor, params: bp })).status).toBe(204)
    expect((await call(board.GET, '/api/v1', { as: actor, params: bp })).status).toBe(404)
  })

  it('a card is only reachable through its own board', async () => {
    const { actor, p } = await setup()
    const a = (await call(boards.POST, '/api/v1', { as: actor, params: p, body: { title: 'A' } })).json.data.id
    const b = (await call(boards.POST, '/api/v1', { as: actor, params: p, body: { title: 'B' } })).json.data.id
    const c = (await call(cards.POST, '/api/v1', { as: actor, params: { ...p, boardId: a }, body: { title: 'x' } })).json.data.id
    const wrong = await call(card.PATCH, '/api/v1', { method: 'PATCH', as: actor, params: { ...p, boardId: b, cardId: c }, body: { column: 'done' } })
    expect(wrong.status).toBe(404)
  })

  it("another tenant's board is a 404 (not 403) even with its exact id", async () => {
    const a = await setup()
    const b = await setup()
    const boardId = (await call(boards.POST, '/api/v1', { as: b.actor, params: b.p, body: { title: 'Secret' } })).json.data.id
    const viaOwnOrg = await call(board.GET, '/api/v1', { as: a.actor, params: { ...a.p, boardId } })
    expect(viaOwnOrg.status).toBe(404)
    const viaTheirOrg = await call(board.GET, '/api/v1', { as: a.actor, params: { ...b.p, boardId } })
    expect(viaTheirOrg.status).toBe(404)
    expect(viaOwnOrg.json.code).toBe('NOT_FOUND')
  })

  it('applies RBAC: viewers cannot create (403), members edit only their own cards (403)', async () => {
    const { ctx, actor, p } = await setup()
    const viewer = await addMember(ctx, SYSTEM_ROLE_IDS.viewer)
    expect((await call(boards.POST, '/api/v1', { as: await actorFor(viewer.user), params: p, body: { title: 'no' } })).status).toBe(403)
    expect((await call(boards.GET, '/api/v1', { as: await actorFor(viewer.user), params: p })).status).toBe(200)
    const boardId = (await call(boards.POST, '/api/v1', { as: actor, params: p, body: { title: 'Team' } })).json.data.id
    const cardId = (await call(cards.POST, '/api/v1', { as: actor, params: { ...p, boardId }, body: { title: 'Owner card' } })).json.data.id
    const member = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const move = await call(card.PATCH, '/api/v1', { method: 'PATCH', as: await actorFor(member.user), params: { ...p, boardId, cardId }, body: { column: 'done' } })
    expect(move.status).toBe(403)
    expect(move.json.code).toBe('FORBIDDEN')
  })

  it('answers 409 ORG_ARCHIVED for writes on an archived org', async () => {
    const { ctx, actor, p } = await setup()
    await sql(`UPDATE organizations SET status = 'archived' WHERE id = $1`, [ctx.orgId])
    const r = await call(boards.POST, '/api/v1', { as: actor, params: p, body: { title: 'late' } })
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('ORG_ARCHIVED')
  })
})

describe('notifications', () => {
  it("lists only the caller's notifications and marks them read", async () => {
    const { ctx, actor, p } = await setup()
    const other = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    const mine = newId('ntf'); const theirs = newId('ntf')
    await sql(`INSERT INTO notifications (id, org_id, user_id, kind, title) VALUES ($1,$2,$3,'x','Mine'), ($4,$2,$5,'x','Theirs')`, [mine, ctx.orgId, ctx.userId, theirs, other.user.id])
    const list = await call(notifications.GET, '/api/v1', { as: actor, params: p, query: { unread: 'true' } })
    expect(list.json.data.map((n: any) => n.title)).toEqual(['Mine'])
    expect((await call(markRead.POST, '/api/v1', { as: actor, params: p, body: { id: mine } })).status).toBe(200)
    expect((await call(notifications.GET, '/api/v1', { as: actor, params: p, query: { unread: 'true' } })).json.data).toEqual([])
    const [row] = await sql(`SELECT read_at FROM notifications WHERE id = $1`, [theirs])
    expect(row.read_at).toBeNull()
  })

  it('refuses API keys (per-user data)', async () => {
    const { ctx, p } = await setup()
    const { makeKey } = await import('./helpers')
    const key = await makeKey(ctx, ['usage.read'])
    expect((await call(notifications.GET, '/api/v1', { bearer: key, params: p })).status).toBe(401)
  })
})

describe('isolation runs', () => {
  it('starts a run (202 + Location), reads it back, and 404s for unknown runs', async () => {
    const { actor, p } = await setup()
    const start = await call(runs.POST, '/api/v1', { as: actor, params: p, body: { peerId: 'org_sandbox_northwind' } })
    expect(start.status).toBe(202)
    const runId = start.json.data.runId
    expect(start.headers.get('location')).toBe(`/api/v1/orgs/${p.orgId}/isolation/runs/${runId}`)
    const got = await call(run.GET, '/api/v1', { as: actor, params: { ...p, runId } })
    expect(got.status).toBe(200)
    expect(got.json.data).toMatchObject({ id: runId, status: 'completed', mode: 'enforced' })
    expect(got.json.data.passed).toBe(got.json.data.total)
    expect(got.json.data.results.length).toBe(got.json.data.total)
    expect((await call(run.GET, '/api/v1', { as: actor, params: { ...p, runId: 'run_missing' } })).status).toBe(404)
    expect((await call(runs.POST, '/api/v1', { as: actor, params: p, body: { peerId: p.orgId } })).status).toBe(422)
    expect((await call(runs.POST, '/api/v1', { as: actor, params: p, body: { peerId: 'org_nobody' } })).status).toBe(404)
  })

  it('needs isolation.run (403 for members) and rejects unknown fields', async () => {
    const { ctx, actor, p } = await setup()
    const m = await addMember(ctx, SYSTEM_ROLE_IDS.member)
    expect((await call(runs.POST, '/api/v1', { as: await actorFor(m.user), params: p, body: { peerId: 'org_sandbox_northwind' } })).status).toBe(403)
    const extra = await call(runs.POST, '/api/v1', { as: actor, params: p, body: { peerId: 'org_sandbox_northwind', asRoot: true } })
    expect(extra.status).toBe(422)
    expect(extra.json.field).toBe('asRoot')
  })
})
