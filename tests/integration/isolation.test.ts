import { describe, expect, it } from 'vitest'
import { withTx } from '@/lib/db'
import { createBoard, createCard, getBoard, listBoards } from '@/modules/boards'
import { runProbeSuite, getRun, PROBES } from '@/modules/isolation'
import { resolveTenantBySlug } from '@/lib/tenant'
import { append, verifyChain } from '@/modules/audit'
import { makeOrg, sql } from '../helpers'

describe('row-level security', () => {
  it('shows nothing when no tenant context is set', async () => {
    await makeOrg()
    const counts = await withTx({}, (tx) => tx.one<any>(`SELECT (SELECT count(*) FROM organizations)::int o, (SELECT count(*) FROM memberships)::int m, (SELECT count(*) FROM audit_log)::int a, (SELECT count(*) FROM demo_boards)::int b`))
    expect(counts).toEqual({ o: 0, m: 0, a: 0, b: 0 })
  })

  it('keeps tenant A from reading, changing or planting rows in tenant B', async () => {
    const a = await makeOrg()
    const b = await makeOrg()
    const { id: boardB } = await createBoard(b.ctx, 'B private roadmap')
    await createCard(b.ctx, boardB, 'B secret card')

    // A sees only its own data, even when it asks for B by id.
    expect(await listBoards(a.ctx)).toHaveLength(0)
    await expect(getBoard(a.ctx, boardB)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await withTx({ userId: a.user.id, orgId: a.ctx.orgId }, async (tx) => {
      expect(await tx.rows(`SELECT * FROM demo_boards WHERE id = $1`, [boardB])).toHaveLength(0)
      expect((await tx.query(`UPDATE demo_boards SET title = 'x' WHERE id = $1`, [boardB])).rowCount).toBe(0)
      expect((await tx.query(`DELETE FROM demo_cards WHERE board_id = $1`, [boardB])).rowCount).toBe(0)
    })
    await expect(withTx({ userId: a.user.id, orgId: a.ctx.orgId }, (tx) =>
      tx.query(`INSERT INTO demo_boards (id, org_id, title) VALUES ('brd_plant', $1, 'planted')`, [b.ctx.orgId]))).rejects.toMatchObject({ code: '42501' })
    expect((await sql(`SELECT count(*)::int n FROM demo_boards WHERE org_id = $1`, [b.ctx.orgId]))[0].n).toBe(1)
  })

  it('answers 404 (not 403) for an org the caller does not belong to', async () => {
    const a = await makeOrg()
    const b = await makeOrg()
    expect((await resolveTenantBySlug(a.user.id, b.org.slug, { requestId: 'r' })).kind).toBe('not_found')
    expect((await resolveTenantBySlug(a.user.id, 'no-such-org-anywhere', { requestId: 'r' })).kind).toBe('not_found')
  })

  it('refuses an org context whose membership belongs to someone else', async () => {
    const a = await makeOrg()
    const b = await makeOrg()
    // A's user id with B's org id: still sees only what RLS allows for org B, which has no row for A.
    await withTx({ userId: a.user.id, orgId: b.ctx.orgId }, async (tx) => {
      const mine = await tx.rows(`SELECT * FROM memberships WHERE user_id = $1 AND org_id = $2`, [a.user.id, b.ctx.orgId])
      expect(mine).toHaveLength(0)
    })
  })

  it('does not let the app role bypass RLS or run DDL', async () => {
    const r = await withTx({}, (tx) => tx.one<any>(`SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user`))
    expect(r).toEqual({ rolbypassrls: false, rolsuper: false })
    await expect(withTx({}, (tx) => tx.query(`CREATE TABLE evil (x int)`))).rejects.toBeTruthy()
  })
})

describe('audit log', () => {
  it('is append-only for the app role and chain-verifies', async () => {
    const { ctx } = await makeOrg()
    await withTx({ userId: ctx.userId, orgId: ctx.orgId }, (tx) => append(tx, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'test.event', after: { password: 'hunter2' } }))
    await expect(withTx({ userId: ctx.userId, orgId: ctx.orgId }, (tx) => tx.query(`UPDATE audit_log SET action = 'forged' WHERE org_id = $1`, [ctx.orgId]))).rejects.toBeTruthy()
    await expect(withTx({ userId: ctx.userId, orgId: ctx.orgId }, (tx) => tx.query(`DELETE FROM audit_log WHERE org_id = $1`, [ctx.orgId]))).rejects.toBeTruthy()
    const v = await verifyChain(ctx)
    expect(v.ok).toBe(true)
    expect(v.checked).toBeGreaterThanOrEqual(2)
    const stored = await sql(`SELECT diff FROM audit_log WHERE org_id = $1 AND action = 'test.event'`, [ctx.orgId])
    expect(JSON.stringify(stored[0].diff)).not.toContain('hunter2')
  })

  it('detects tampering made outside the app role', async () => {
    const { ctx } = await makeOrg()
    await sql(`SELECT set_config('enclave.purge', '1', false)`) // not persisted across pool connections; tamper in one tx below
    await withTx({}, async (tx) => {
      await tx.query(`SELECT set_config('enclave.purge', '1', true)`)
      await tx.query(`UPDATE audit_log SET action = 'org.forged' WHERE id = (SELECT id FROM audit_log WHERE org_id = $1 ORDER BY seq LIMIT 1)`, [ctx.orgId])
    }, { admin: true })
    const v = await verifyChain(ctx)
    expect(v.ok).toBe(false)
    expect(v.firstBad).toBeTruthy()
  })
})

describe('isolation probe suite', () => {
  it('passes every probe with RLS enforced, against a sandbox tenant', async () => {
    const { ctx } = await makeOrg()
    const runId = await runProbeSuite(ctx, 'org_sandbox_northwind')
    const run = await getRun(ctx, runId)
    expect(run.status).toBe('completed')
    expect(run.total).toBe(PROBES.length)
    expect(run.results.filter((r) => !r.passed).map((r) => `${r.key}: ${r.actual}`)).toEqual([])
    expect(run.passed).toBe(PROBES.length)
    expect(new Set(run.results.map((r) => r.source))).toEqual(new Set(['rls', 'api_guard']))
  })

  it('catches a leak: the same probes fail when row-level security is bypassed (control run)', async () => {
    const { ctx } = await makeOrg()
    const run = await getRun(ctx, await runProbeSuite(ctx, 'org_sandbox_contoso', 'control'))
    const failed = run.results.filter((r) => !r.passed).map((r) => r.key)
    expect(failed).toEqual(expect.arrayContaining(['read.boards', 'read.cards', 'read.canary', 'write.update', 'write.delete', 'write.insert', 'read.files', 'read.addons', 'read.request_log']))
    expect(run.passed).toBeLessThan(run.total)
    // The control run is rolled back: sandbox data is untouched.
    expect((await sql(`SELECT count(*)::int n FROM demo_boards WHERE org_id = 'org_sandbox_contoso'`))[0].n).toBe(2)
    expect((await sql(`SELECT count(*)::int n FROM demo_boards WHERE title = 'tampered'`))[0].n).toBe(0)
  })

  it('can also probe one of your own other orgs', async () => {
    const a = await makeOrg()
    const second = await (await import('@/modules/orgs')).createOrg(a.user, { name: `Second ${Date.now()}` })
    const run = await getRun(a.ctx, await runProbeSuite(a.ctx, second.id))
    expect(run.passed).toBe(run.total)
  })

  it('requires the isolation.run permission', async () => {
    const { ctx } = await makeOrg()
    const viewer = { ...ctx, permissions: new Set<string>(['boards.read']) }
    await expect(runProbeSuite(viewer, 'org_sandbox_northwind')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})
