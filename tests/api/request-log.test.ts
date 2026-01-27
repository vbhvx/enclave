import { describe, expect, it } from 'vitest'
import { actorFor, call, makeKey } from './helpers'
import { ctxFor, makeOrg, sql } from '../helpers'
import { isAddonEnabled, setAddon } from '@/modules/addons'
import { changePlan } from '@/modules/billing'
import * as usage from '@/app/api/v1/orgs/[orgId]/usage/route'
import * as boards from '@/app/api/v1/orgs/[orgId]/boards/route'
import * as board from '@/app/api/v1/orgs/[orgId]/boards/[boardId]/route'
import * as keys from '@/app/api/v1/orgs/[orgId]/api-keys/route'

type Row = { method: string; route: string; status: number; duration_ms: number; api_key_id: string | null }

/** The log write is fire and forget, so wait for it. */
async function rowsFor(orgId: string, n: number): Promise<Row[]> {
  const q = () => sql<Row>(`SELECT method, route, status, duration_ms, api_key_id FROM api_request_log WHERE org_id = $1 ORDER BY created_at, id`, [orgId])
  for (let i = 0; i < 40; i++) {
    const rows = await q()
    if (rows.length >= n) return rows
    await new Promise((r) => setTimeout(r, 50))
  }
  return q()
}

describe('API request log written by the handler', () => {
  it('records API-key requests as route templates, including errors, and nothing else about the request', async () => {
    const o = await makeOrg()
    const key = await makeKey(o.ctx, ['usage.read', 'boards.read', 'boards.create'])
    const p = { orgId: o.org.id }
    expect((await call(usage.GET, `/api/v1/orgs/${o.org.id}/usage`, { bearer: key, params: p, query: { secret: 1 } })).status).toBe(200)
    expect((await call(boards.POST, `/api/v1/orgs/${o.org.id}/boards`, { bearer: key, params: p, body: { title: 'Private roadmap title' } })).status).toBe(201)
    expect((await call(board.GET, `/api/v1/orgs/${o.org.id}/boards/brd_nope`, { bearer: key, params: { ...p, boardId: 'brd_nope' } })).status).toBe(404)
    const rows = await rowsFor(o.org.id, 3)
    expect(rows.map((r) => [r.method, r.route, r.status])).toEqual([
      ['GET', '/orgs/{orgId}/usage', 200],
      ['POST', '/orgs/{orgId}/boards', 201],
      ['GET', '/orgs/{orgId}/boards/{boardId}', 404],
    ])
    expect(rows.every((r) => r.api_key_id && r.duration_ms >= 0)).toBe(true)
    const everything = JSON.stringify(rows)
    expect(everything).not.toContain(o.org.id)
    expect(everything).not.toContain('brd_nope')
    expect(everything).not.toContain('secret')
    expect(everything).not.toContain('Private roadmap')
  })

  it('does not log session-authenticated requests or rejected keys', async () => {
    const o = await makeOrg()
    const actor = await actorFor(o.user)
    expect((await call(usage.GET, `/api/v1/orgs/${o.org.id}/usage`, { as: actor, params: { orgId: o.org.id } })).status).toBe(200)
    expect((await call(usage.GET, `/api/v1/orgs/${o.org.id}/usage`, { bearer: 'enc_live_aaaaaaaa_' + 'x'.repeat(30), params: { orgId: o.org.id } })).status).toBe(401)
    await new Promise((r) => setTimeout(r, 300))
    expect((await sql(`SELECT count(*)::int n FROM api_request_log WHERE org_id = $1`, [o.org.id]))[0].n).toBe(0)
  })

  it('answers 403 FORBIDDEN to API keys when API access is off, and refuses new keys', async () => {
    const o = await makeOrg()
    const key = await makeKey(o.ctx, ['usage.read'])
    const actor = await actorFor(o.user)
    const p = { orgId: o.org.id }
    await setAddon(o.ctx, 'api_access', false)
    const res = await call(usage.GET, `/api/v1/orgs/${o.org.id}/usage`, { bearer: key, params: p })
    expect(res.status).toBe(403)
    expect(res.json).toMatchObject({ code: 'FORBIDDEN', addon: 'api_access' })
    const made = await call(keys.POST, `/api/v1/orgs/${o.org.id}/api-keys`, { as: actor, params: p, body: { name: 'late', scopes: ['usage.read'] } })
    expect(made.status).toBe(403)
    expect(made.json).toMatchObject({ code: 'FORBIDDEN', addon: 'api_access' })
    await setAddon(o.ctx, 'api_access', true)
    expect((await call(usage.GET, `/api/v1/orgs/${o.org.id}/usage`, { bearer: key, params: p })).status).toBe(200)
  })

  it('keeps a plan-locked add-on off after a downgrade even if it was switched on', async () => {
    const o = await makeOrg()
    await changePlan(o.ctx, 'team')
    const team = await ctxFor(o.user, o.org.slug)
    await setAddon(team, 'analytics', true)
    await changePlan(team, 'free')
    expect(await isAddonEnabled(await ctxFor(o.user, o.org.slug), 'analytics')).toBe(false)
  })
})
