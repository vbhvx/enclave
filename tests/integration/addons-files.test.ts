import { describe, expect, it } from 'vitest'
import { withTx } from '@/lib/db'
import { resolveTenantByApiKey } from '@/lib/tenant'
import { SYSTEM_ROLE_IDS } from '@/modules/rbac'
import { changePlan } from '@/modules/billing'
import { archiveOrg, scheduleOrgDeletion } from '@/modules/orgs'
import { createApiKey } from '@/modules/apikeys'
import { runProbeSuite, PROBES } from '@/modules/isolation'
import { listAudit } from '@/modules/audit'
import { createBoard, createCard, exportBoard } from '@/modules/boards'
import { assertAddonEnabled, disabledAddons, isAddonEnabled, listAddons, setAddon } from '@/modules/addons'
import { MB, STORAGE_CAP_BYTES, deleteFile, getFile, listFiles, storageSummary, uploadFile } from '@/modules/files'
import { getAnalytics, listRequestLog, recordRequestLog } from '@/modules/analytics'
import { addMember, ctxFor, makeOrg, sql } from '../helpers'

const text = (s: string) => new TextEncoder().encode(s)
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const pngOfSize = (n: number) => { const b = new Uint8Array(n); b.set(PNG); return b }

/** An owner whose organization is on the given plan (the context is re-resolved so it carries the plan). */
async function orgOn(plan: 'free' | 'team' | 'scale') {
  const o = await makeOrg()
  if (plan === 'free') return o
  await changePlan(o.ctx, plan)
  return { ...o, ctx: await ctxFor(o.user, o.org.slug) }
}

describe('add-ons', () => {
  it('lists every add-on: plan-allowed ones on by default, plan-locked ones off with a reason', async () => {
    const { ctx } = await orgOn('free')
    const list = await listAddons(ctx)
    const by = Object.fromEntries(list.map((a) => [a.key, a]))
    expect(by.api_access).toMatchObject({ enabled: true, locked: false })
    expect(by.isolation_console).toMatchObject({ enabled: true, locked: false })
    expect(by.analytics).toMatchObject({ enabled: false, locked: true, lockedReason: 'Analytics needs the Team plan or higher.' })
    expect(by.audit_export!.locked).toBe(true)
    expect(by.file_storage_plus).toMatchObject({ locked: true, lockedReason: 'Extra file storage needs the Scale plan or higher.' })
    expect([...(await disabledAddons(ctx))].sort()).toEqual(['analytics', 'audit_export', 'file_storage_plus'])
  })

  it('turns an add-on off and on, writes audit entries, and survives a plan lock', async () => {
    const { ctx } = await orgOn('team')
    expect(await isAddonEnabled(ctx, 'analytics')).toBe(true)
    const off = await setAddon(ctx, 'analytics', false)
    expect(off).toMatchObject({ key: 'analytics', enabled: false })
    expect(await isAddonEnabled(ctx, 'analytics')).toBe(false)
    await expect(assertAddonEnabled(ctx, 'analytics')).rejects.toMatchObject({ code: 'FORBIDDEN', extra: { addon: 'analytics' } })
    expect((await setAddon(ctx, 'analytics', true)).enabled).toBe(true)
    expect(await isAddonEnabled(ctx, 'analytics')).toBe(true)
    const actions = (await listAudit(ctx, { limit: 20 })).rows.map((r) => r.action)
    expect(actions).toEqual(expect.arrayContaining(['addon.enabled', 'addon.disabled']))
  })

  it('refuses a plan-locked add-on with FORBIDDEN and an upgrade link', async () => {
    const { ctx } = await orgOn('free')
    await expect(setAddon(ctx, 'analytics', true)).rejects.toMatchObject({
      code: 'FORBIDDEN', status: 403, extra: { upgradeUrl: `/app/${ctx.orgSlug}/settings/subscription` },
    })
    expect(await isAddonEnabled(ctx, 'analytics')).toBe(false)
    await expect(setAddon(ctx, 'nonsense', true)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('needs org.update to change and usage.read to view; archived organizations are read-only', async () => {
    const o = await orgOn('team')
    const member = await addMember(o.ctx, SYSTEM_ROLE_IDS.member)
    expect((await listAddons(member.ctx)).length).toBe(5)
    await expect(setAddon(member.ctx, 'api_access', false)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const noUsage = { ...member.ctx, permissions: new Set<string>(['boards.read']) }
    await expect(listAddons(noUsage)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await archiveOrg(o.ctx, o.ctx.orgSlug)
    const archived = await ctxFor(o.user, o.org.slug)
    await expect(setAddon(archived, 'api_access', false)).rejects.toMatchObject({ code: 'ORG_ARCHIVED' })
  })

  it('keeps one organization’s choices away from another', async () => {
    const a = await orgOn('team')
    const b = await orgOn('team')
    await setAddon(a.ctx, 'analytics', false)
    expect(await isAddonEnabled(b.ctx, 'analytics')).toBe(true)
  })

  it('api_access off blocks creating keys and makes existing keys answer FORBIDDEN', async () => {
    const { ctx } = await orgOn('free')
    const { key } = await createApiKey(ctx, { name: 'before', scopes: ['usage.read'] })
    expect((await resolveTenantByApiKey(key, { requestId: 'r' })).orgId).toBe(ctx.orgId)
    await setAddon(ctx, 'api_access', false)
    await expect(createApiKey(ctx, { name: 'after', scopes: ['usage.read'] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(resolveTenantByApiKey(key, { requestId: 'r' })).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })
    // A wrong secret is still a plain 401, so the add-on state is not revealed to strangers.
    await expect(resolveTenantByApiKey(key.slice(0, -4) + 'zzzz', { requestId: 'r' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await setAddon(ctx, 'api_access', true)
    expect((await resolveTenantByApiKey(key, { requestId: 'r' })).orgId).toBe(ctx.orgId)
  })

  it('isolation_console off refuses to start a run', async () => {
    const { ctx } = await orgOn('free')
    await setAddon(ctx, 'isolation_console', false)
    await expect(runProbeSuite(ctx, 'org_sandbox_northwind')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('files', () => {
  it('uploads, lists without bytes, downloads the same bytes and audits it', async () => {
    const { ctx } = await orgOn('free')
    const body = text('name,qty\nwidget,3\n')
    const f = await uploadFile(ctx, { name: '../reports/Q1 sales.csv', mime: 'text/csv; charset=utf-8', bytes: body })
    expect(f).toMatchObject({ name: 'Q1 sales.csv', mime: 'text/csv', size: body.length })
    const list = await listFiles(ctx)
    expect(list.map((x) => x.id)).toEqual([f.id])
    expect(JSON.stringify(list)).not.toContain('widget')
    const got = await getFile(ctx, f.id)
    expect(Buffer.from(got.bytes).toString()).toBe('name,qty\nwidget,3\n')
    const stored = (await sql(`SELECT sha256, octet_length(content) AS n FROM org_files WHERE id = $1`, [f.id]))[0]
    expect(stored.n).toBe(body.length)
    expect(stored.sha256).toMatch(/^[0-9a-f]{64}$/)
    const actions = (await listAudit(ctx, { limit: 20 })).rows.map((r) => r.action)
    expect(actions).toEqual(expect.arrayContaining(['file.uploaded', 'file.downloaded']))
    expect((await storageSummary(ctx)).usedBytes).toBe(body.length)
  })

  it('answers NOT_FOUND for another organization’s file, and row-level security hides it', async () => {
    const a = await orgOn('free')
    const b = await orgOn('free')
    const fb = await uploadFile(b.ctx, { name: 'secret.txt', mime: 'text/plain', bytes: text('B only') })
    await expect(getFile(a.ctx, fb.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(deleteFile(a.ctx, fb.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await listFiles(a.ctx)).toHaveLength(0)
    await withTx({ userId: a.user.id, orgId: a.ctx.orgId }, async (tx) => {
      expect(await tx.rows(`SELECT id FROM org_files WHERE id = $1`, [fb.id])).toHaveLength(0)
      expect(await tx.rows(`SELECT content FROM org_files WHERE org_id = $1`, [b.ctx.orgId])).toHaveLength(0)
      expect((await tx.query(`UPDATE org_files SET name = 'x' WHERE id = $1`, [fb.id])).rowCount).toBe(0)
      expect((await tx.query(`DELETE FROM org_files WHERE id = $1`, [fb.id])).rowCount).toBe(0)
    })
    await expect(withTx({ userId: a.user.id, orgId: a.ctx.orgId }, (tx) =>
      tx.query(`INSERT INTO org_files (id, org_id, name, mime, size, sha256) VALUES ('fil_plant', $1, 'x.txt', 'text/plain', 1, 'x')`, [b.ctx.orgId]))).rejects.toMatchObject({ code: '42501' })
    expect((await sql(`SELECT count(*)::int n FROM org_files WHERE org_id = $1`, [b.ctx.orgId]))[0].n).toBe(1)
  })

  it('shows the new tables to the isolation probes, which all pass', async () => {
    const { ctx } = await orgOn('free')
    const keys = PROBES.map((p) => p.key)
    expect(keys).toEqual(expect.arrayContaining(['read.files', 'read.addons', 'read.request_log']))
    const run = (await import('@/modules/isolation')).getRun
    const result = await run(ctx, await runProbeSuite(ctx, 'org_sandbox_contoso'))
    expect(result.results.filter((r) => ['read.files', 'read.addons', 'read.request_log'].includes(r.key)).every((r) => r.passed)).toBe(true)
    expect(result.passed).toBe(result.total)
  })

  it('rejects disallowed types, mismatched content, bad names and oversize files with 422', async () => {
    const { ctx } = await orgOn('free')
    const bad = async (input: Parameters<typeof uploadFile>[1]) => uploadFile(ctx, input).then(() => null, (e) => e)
    const html = await bad({ name: 'page.html', mime: 'text/html', bytes: text('<script>alert(1)</script>') })
    expect(html).toMatchObject({ code: 'VALIDATION', status: 422, extra: { field: 'file' } })
    expect(await bad({ name: 'logo.svg', mime: 'image/svg+xml', bytes: text('<svg/>') })).toMatchObject({ status: 422 })
    expect(await bad({ name: 'fake.png', mime: 'image/png', bytes: text('not a png at all') })).toMatchObject({ status: 422 })
    expect(await bad({ name: 'fake.pdf', mime: 'application/pdf', bytes: PNG })).toMatchObject({ status: 422 })
    expect(await bad({ name: 'empty.txt', mime: 'text/plain', bytes: new Uint8Array() })).toMatchObject({ status: 422 })
    const tooBig = await bad({ name: 'big.png', mime: 'image/png', bytes: pngOfSize(2 * MB + 1) })
    expect(tooBig).toMatchObject({ code: 'VALIDATION', status: 422 })
    expect(tooBig.message).toMatch(/2\.0 MB/)
    expect(await listFiles(ctx)).toHaveLength(0)
    const ok = await uploadFile(ctx, { name: 'exactly.png', mime: 'image/png', bytes: pngOfSize(2 * MB) })
    expect(ok.size).toBe(2 * MB)
  })

  it('raises the per-file cap to 10 MB only with the Scale plan and the Extra file storage add-on on', async () => {
    const team = await orgOn('team')
    await expect(uploadFile(team.ctx, { name: 'a.png', mime: 'image/png', bytes: pngOfSize(3 * MB) })).rejects.toMatchObject({ status: 422 })
    const scale = await orgOn('scale')
    expect((await storageSummary(scale.ctx)).perFileCapBytes).toBe(10 * MB)
    const f = await uploadFile(scale.ctx, { name: 'a.png', mime: 'image/png', bytes: pngOfSize(5 * MB) })
    expect(f.size).toBe(5 * MB)
    await expect(uploadFile(scale.ctx, { name: 'b.png', mime: 'image/png', bytes: pngOfSize(10 * MB + 1) })).rejects.toMatchObject({ status: 422 })
    await setAddon(scale.ctx, 'file_storage_plus', false)
    expect((await storageSummary(scale.ctx)).perFileCapBytes).toBe(2 * MB)
    await expect(uploadFile(scale.ctx, { name: 'c.png', mime: 'image/png', bytes: pngOfSize(3 * MB) })).rejects.toMatchObject({ status: 422 })
  })

  it('stops at the plan’s total storage with LIMIT_EXCEEDED and an upgrade link', async () => {
    const { ctx } = await orgOn('free')
    await sql(`INSERT INTO org_files (id, org_id, name, mime, size, sha256) VALUES ('fil_fill_${ctx.orgId}', $1, 'filler.txt', 'text/plain', $2, 'x')`, [ctx.orgId, STORAGE_CAP_BYTES.free - 100])
    await expect(uploadFile(ctx, { name: 'fits.txt', mime: 'text/plain', bytes: text('x'.repeat(100)) })).resolves.toBeTruthy()
    const e = await uploadFile(ctx, { name: 'nope.txt', mime: 'text/plain', bytes: text('x') }).then(() => null, (err) => err)
    expect(e).toMatchObject({ code: 'LIMIT_EXCEEDED', extra: { metric: 'file_storage', limit: STORAGE_CAP_BYTES.free, upgradeUrl: `/app/${ctx.orgSlug}/settings/subscription` } })
  })

  it('lets the uploader or anyone with org.update delete, and nobody else', async () => {
    const o = await orgOn('free')
    const m1 = await addMember(o.ctx, SYSTEM_ROLE_IDS.member)
    const m2 = await addMember(o.ctx, SYSTEM_ROLE_IDS.member)
    const viewer = await addMember(o.ctx, SYSTEM_ROLE_IDS.viewer)
    const admin = await addMember(o.ctx, SYSTEM_ROLE_IDS.admin)
    const mine = await uploadFile(m1.ctx, { name: 'mine.txt', mime: 'text/plain', bytes: text('1') })
    await expect(deleteFile(m2.ctx, mine.id)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(deleteFile(viewer.ctx, mine.id)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect((await listFiles(viewer.ctx)).length).toBe(1) // viewers read
    await expect(uploadFile(viewer.ctx, { name: 'v.txt', mime: 'text/plain', bytes: text('v') })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await deleteFile(m1.ctx, mine.id)
    const theirs = await uploadFile(m2.ctx, { name: 'theirs.txt', mime: 'text/plain', bytes: text('2') })
    await deleteFile(admin.ctx, theirs.id)
    expect(await listFiles(o.ctx)).toHaveLength(0)
    expect((await listAudit(o.ctx, { limit: 30 })).rows.filter((r) => r.action === 'file.deleted')).toHaveLength(2)
  })

  it('is read-only in an archived organization', async () => {
    const o = await orgOn('free')
    const f = await uploadFile(o.ctx, { name: 'a.txt', mime: 'text/plain', bytes: text('a') })
    await archiveOrg(o.ctx, o.ctx.orgSlug)
    const archived = await ctxFor(o.user, o.org.slug)
    await expect(uploadFile(archived, { name: 'b.txt', mime: 'text/plain', bytes: text('b') })).rejects.toMatchObject({ code: 'ORG_ARCHIVED' })
    await expect(deleteFile(archived, f.id)).rejects.toMatchObject({ code: 'ORG_ARCHIVED' })
    expect((await getFile(archived, f.id)).bytes.length).toBe(1)
  })

  it('is removed with its organization (purge_org covers the new tables)', async () => {
    const o = await orgOn('team')
    await uploadFile(o.ctx, { name: 'a.txt', mime: 'text/plain', bytes: text('a') })
    await setAddon(o.ctx, 'analytics', false)
    await recordRequestLog({ orgId: o.ctx.orgId, apiKeyId: null, method: 'GET', route: '/orgs/{orgId}/boards', status: 200, durationMs: 5 })
    await scheduleOrgDeletion(o.ctx, o.ctx.orgSlug)
    await sql(`UPDATE organizations SET delete_after = now() - interval '1 minute' WHERE id = $1`, [o.ctx.orgId])
    await withTx({}, (tx) => tx.query(`SELECT purge_org($1)`, [o.ctx.orgId]))
    for (const t of ['org_files', 'org_addons', 'api_request_log']) {
      expect((await sql(`SELECT count(*)::int n FROM ${t} WHERE org_id = $1`, [o.ctx.orgId]))[0].n).toBe(0)
    }
    expect((await sql(`SELECT count(*)::int n FROM organizations WHERE id = $1`, [o.ctx.orgId]))[0].n).toBe(0)
  })
})

describe('request log and analytics', () => {
  const log = (orgId: string, status: number, durationMs: number, route = '/orgs/{orgId}/boards', method = 'GET') =>
    recordRequestLog({ orgId, apiKeyId: null, method, route, status, durationMs })

  it('keeps each organization’s log private under row-level security', async () => {
    const a = await orgOn('team')
    const b = await orgOn('team')
    await log(b.ctx.orgId, 200, 10)
    await log(a.ctx.orgId, 200, 10)
    expect((await listRequestLog(a.ctx)).length).toBe(1)
    await withTx({ userId: a.user.id, orgId: a.ctx.orgId }, async (tx) => {
      expect(await tx.rows(`SELECT * FROM api_request_log WHERE org_id = $1`, [b.ctx.orgId])).toHaveLength(0)
      expect((await tx.query(`DELETE FROM api_request_log WHERE org_id = $1`, [b.ctx.orgId])).rowCount).toBe(0)
    })
    await expect(withTx({ userId: a.user.id, orgId: a.ctx.orgId }, (tx) =>
      tx.query(`INSERT INTO api_request_log (id, org_id, method, route, status, duration_ms) VALUES ('rql_plant', $1, 'GET', '/x', 200, 1)`, [b.ctx.orgId]))).rejects.toMatchObject({ code: '42501' })
    expect((await withTx({}, (tx) => tx.rows(`SELECT 1 FROM api_request_log`))).length).toBe(0) // no context, nothing visible
  })

  it('computes error rate, percentiles and per-day counts, and filters by status class', async () => {
    const { ctx } = await orgOn('team')
    for (const d of [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) await log(ctx.orgId, 200, d)
    await log(ctx.orgId, 404, 15, '/orgs/{orgId}/boards/{boardId}')
    await log(ctx.orgId, 500, 400, '/orgs/{orgId}/usage')
    const a = await getAnalytics(ctx, { rangeDays: 7 })
    expect(a.rangeDays).toBe(7)
    expect(a.api.total).toBe(12)
    expect(a.api.errors).toBe(2)
    expect(a.api.serverErrors).toBe(1)
    expect(a.api.errorRate).toBe(16.7)
    expect(a.api.p50Ms).toBe(Math.round(a.api.p50Ms!)) // an integer
    expect(a.api.p50Ms!).toBeGreaterThanOrEqual(40)
    expect(a.api.p50Ms!).toBeLessThanOrEqual(60)
    expect(a.api.p95Ms!).toBeGreaterThan(a.api.p50Ms!)
    expect(a.api.perDay).toHaveLength(7)
    expect(a.api.perDay.reduce((n, d) => n + d.requests, 0)).toBe(12)
    expect(a.days).toHaveLength(7)
    // old fields remain
    expect(a).toEqual(expect.objectContaining({ memberGrowth: expect.any(Array), invites: expect.any(Object), roles: expect.any(Array), topActions: expect.any(Array), apiRequests: expect.any(Array) }))
    expect((await listRequestLog(ctx, { status: 'client' })).map((r) => r.status)).toEqual([404])
    expect((await listRequestLog(ctx, { status: 'server' })).map((r) => r.status)).toEqual([500])
    expect((await listRequestLog(ctx, { status: 'errors' })).length).toBe(2)
    expect((await listRequestLog(ctx, { status: 'ok' })).length).toBe(10)
    expect((await listRequestLog(ctx, { limit: 3 })).length).toBe(3)
    expect((await getAnalytics(ctx)).days).toHaveLength(14) // defaults unchanged without a range
  })

  it('counts isolation runs in the range and the share that were clean', async () => {
    const { ctx } = await orgOn('team')
    await runProbeSuite(ctx, 'org_sandbox_northwind')
    const a = await getAnalytics(ctx, { rangeDays: 7 })
    expect(a.isolation).toMatchObject({ runs: 1, cleanRuns: 1, cleanShare: 100 })
  })

  it('needs analytics.read to read the log', async () => {
    const o = await orgOn('team')
    const viewer = await addMember(o.ctx, SYSTEM_ROLE_IDS.viewer)
    await expect(listRequestLog(viewer.ctx)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('purge_stale_rows removes request-log rows older than 35 days and keeps newer ones', async () => {
    const { ctx } = await orgOn('team')
    await sql(
      `INSERT INTO api_request_log (id, org_id, method, route, status, duration_ms, created_at) VALUES
        ('rql_old_${ctx.orgId}', $1, 'GET', '/orgs/{orgId}/boards', 200, 5, now() - interval '36 days'),
        ('rql_edge_${ctx.orgId}', $1, 'GET', '/orgs/{orgId}/boards', 200, 5, now() - interval '34 days'),
        ('rql_new_${ctx.orgId}', $1, 'GET', '/orgs/{orgId}/boards', 200, 5, now() - interval '1 hour')`, [ctx.orgId])
    const n = (await withTx({}, (tx) => tx.one<{ purge_stale_rows: number }>(`SELECT purge_stale_rows()`)))!.purge_stale_rows
    expect(n).toBeGreaterThanOrEqual(1)
    const left = (await sql<{ id: string }>(`SELECT id FROM api_request_log WHERE org_id = $1 ORDER BY id`, [ctx.orgId])).map((r) => r.id)
    expect(left).toEqual([`rql_edge_${ctx.orgId}`, `rql_new_${ctx.orgId}`])
  })
})

describe('board export', () => {
  it('returns the board and its cards for this organization only, and audits it', async () => {
    const a = await orgOn('free')
    const b = await orgOn('free')
    const { id } = await createBoard(a.ctx, 'Roadmap')
    await createCard(a.ctx, id, 'Ship it')
    const out = await exportBoard(a.ctx, id)
    expect(out.organization).toEqual({ name: a.ctx.orgName, slug: a.ctx.orgSlug })
    expect(out.board).toMatchObject({ id, title: 'Roadmap' })
    expect(out.cards).toHaveLength(1)
    expect(out.cards[0]).toMatchObject({ title: 'Ship it', column: 'todo' })
    expect(Date.parse(out.exportedAt)).not.toBeNaN()
    await expect(exportBoard(b.ctx, id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await listAudit(a.ctx, { limit: 10 })).rows.map((r) => r.action)).toContain('board.exported')
  })
})
