import { newId } from '@/lib/ids'
import { env } from '@/lib/env'
import { withTx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { resolveTenantBySlug } from '@/lib/tenant'
import { enforceRateLimit } from '@/lib/rate-limit'
import { append, auditFor } from '@/modules/audit'
import { assertOrgWritable, requirePermission } from '@/modules/rbac'
import { assertAddonEnabled } from '@/modules/addons'
import { listOrgsForUser } from '@/modules/orgs'
import { PROBES, type DenialSource, type ProbeEnv } from './probes'

export interface PeerOrg { id: string; slug: string; name: string; kind: 'sandbox' | 'yours' }

/** Orgs this tenant can be probed against: system sandboxes, plus your other orgs where you may run probes. */
export async function listPeers(ctx: TenantContext): Promise<PeerOrg[]> {
  // Sandbox orgs are system-owned synthetic tenants with fixed ids (migration 0005).
  const sandboxes: PeerOrg[] = [
    { id: 'org_sandbox_northwind', slug: 'sandbox-northwind', name: 'Northwind (sandbox)', kind: 'sandbox' },
    { id: 'org_sandbox_contoso', slug: 'sandbox-contoso', name: 'Contoso (sandbox)', kind: 'sandbox' },
  ]
  const mine = (await listOrgsForUser(ctx.userId)).filter((o) => o.id !== ctx.orgId && !o.isSandbox && o.status === 'active')
  return [...sandboxes, ...mine.map((o) => ({ id: o.id, slug: o.slug, name: o.name, kind: 'yours' as const }))]
}

export const controlRunAvailable = () => Boolean(env().MIGRATOR_DATABASE_URL) && env().NODE_ENV !== 'production'

export interface ProbeResultRow {
  id: string; position: number; key: string; title: string; expected: string; actual: string; passed: boolean; source: DenialSource; detail: string | null
}
export interface ProbeRun {
  id: string; orgA: string; orgB: string; orgBName: string; mode: 'enforced' | 'control'; status: 'running' | 'completed' | 'failed'
  total: number; passed: number; createdAt: Date; finishedAt: Date | null; startedByName: string | null; results: ProbeResultRow[]
}

async function peerData(ctx: TenantContext, peerId: string): Promise<{ orgB: { id: string; slug: string; name: string }; boardIdB: string | null; canaryB: string | null }> {
  const peers = await listPeers(ctx)
  const peer = peers.find((p) => p.id === peerId)
  if (!peer) throw new DomainError('NOT_FOUND', 'That organization is not available for probing.')
  if (peer.kind === 'yours') {
    // Running as another org of yours still requires isolation.run there.
    const r = await resolveTenantBySlug(ctx.userId, peer.slug, { requestId: ctx.requestId })
    if (r.kind !== 'ok' || !r.ctx.permissions.has('isolation.run')) throw new DomainError('FORBIDDEN', `You need the "Run isolation probes" permission in ${peer.name}.`)
  }
  // Read the target's canary and one board id from its own context (the harness acts as that tenant to seed it).
  return withTx({ userId: peer.kind === 'yours' ? ctx.userId : undefined, orgId: peer.id }, async (tx) => {
    let canary = await tx.one<{ secret: string }>(`SELECT secret FROM isolation_canaries WHERE org_id = app_org_id()`)
    if (!canary) {
      const secret = `canary-${peer.slug}-${newId('can').slice(-8).toLowerCase()}`
      await tx.query(`INSERT INTO isolation_canaries (id, org_id, secret) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [newId('can'), peer.id, secret])
      canary = { secret }
    }
    const b = await tx.one<{ id: string }>(`SELECT id FROM demo_boards WHERE org_id = app_org_id() ORDER BY created_at LIMIT 1`)
    return { orgB: { id: peer.id, slug: peer.slug, name: peer.name }, boardIdB: b?.id ?? null, canaryB: canary.secret }
  })
}

async function ensureOwnCanary(ctx: TenantContext) {
  await withTx(dbCtx(ctx), (tx) => tx.query(`INSERT INTO isolation_canaries (id, org_id, secret) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [newId('can'), ctx.orgId, `canary-${ctx.orgSlug}-${newId('can').slice(-8).toLowerCase()}`]))
}

/** Runs the whole battery as tenant A against tenant B and stores each result. */
export async function runProbeSuite(ctx: TenantContext, peerId: string, mode: 'enforced' | 'control' = 'enforced'): Promise<string> {
  requirePermission(ctx, 'isolation.run')
  assertOrgWritable(ctx)
  await assertAddonEnabled(ctx, 'isolation_console')
  if (peerId === ctx.orgId) throw new DomainError('VALIDATION', 'Pick a different organization to probe against.')
  if (mode === 'control' && !controlRunAvailable()) throw new DomainError('FORBIDDEN', 'Control runs are disabled in this environment.')
  await enforceRateLimit('isolation', ctx.orgId, 10, 600)
  await ensureOwnCanary(ctx)
  const peer = await peerData(ctx, peerId)
  const runId = newId('run')
  await withTx(dbCtx(ctx), async (tx) => {
    await tx.query(`INSERT INTO probe_runs (id, org_id, org_a, org_b, mode, started_by, total) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [runId, ctx.orgId, ctx.orgId, peer.orgB.id, mode, ctx.userId, PROBES.length])
    await append(tx, auditFor(ctx, { action: 'isolation.run_started', targetType: 'probe_run', targetId: runId, after: { against: peer.orgB.slug, mode } }))
  })

  const penv: ProbeEnv = { caller: ctx, orgB: peer.orgB, boardIdB: peer.boardIdB, canaryB: peer.canaryB, admin: mode === 'control' }
  let passed = 0
  for (const [i, probe] of PROBES.entries()) {
    let out
    try { out = await probe.run(penv) } catch (e: any) { out = { actual: `probe error: ${e?.message ?? e}`, denied: false } }
    if (out.denied) passed++
    await withTx(dbCtx(ctx), (tx) => tx.query(
      `INSERT INTO probe_results (id, run_id, org_id, position, probe_key, title, expected, actual, passed, denial_source, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [newId('prb'), runId, ctx.orgId, i + 1, probe.key, probe.title, probe.expected, out.actual, out.denied, out.denied ? probe.source : 'none', out.detail ?? null]))
  }
  await withTx(dbCtx(ctx), async (tx) => {
    await tx.query(`UPDATE probe_runs SET status = 'completed', passed = $2, finished_at = now() WHERE id = $1`, [runId, passed])
    await append(tx, auditFor(ctx, { action: 'isolation.run_finished', targetType: 'probe_run', targetId: runId, after: { passed, total: PROBES.length, mode } }))
  })
  return runId
}

const mapRun = (r: any, results: ProbeResultRow[], orgBName: string): ProbeRun => ({
  id: r.id, orgA: r.org_a, orgB: r.org_b, orgBName, mode: r.mode, status: r.status, total: r.total, passed: r.passed, createdAt: r.created_at, finishedAt: r.finished_at, startedByName: r.started_by_name ?? null, results,
})

const BNAMES: Record<string, string> = { org_sandbox_northwind: 'Northwind (sandbox)', org_sandbox_contoso: 'Contoso (sandbox)' }

export async function getRun(ctx: TenantContext, runId: string): Promise<ProbeRun> {
  requirePermission(ctx, 'isolation.run')
  const peers = await listPeers(ctx)
  return withTx(dbCtx(ctx), async (tx) => {
    const r = await tx.one<any>(`SELECT r.*, u.display_name AS started_by_name FROM probe_runs r LEFT JOIN users u ON u.id = r.started_by WHERE r.id = $1`, [runId])
    if (!r) throw new DomainError('NOT_FOUND', 'Run not found')
    const res = await tx.rows(`SELECT * FROM probe_results WHERE run_id = $1 ORDER BY position`, [runId])
    return mapRun(r, res.map((x) => ({ id: x.id, position: x.position, key: x.probe_key, title: x.title, expected: x.expected, actual: x.actual, passed: x.passed, source: x.denial_source, detail: x.detail })), peers.find((p) => p.id === r.org_b)?.name ?? BNAMES[r.org_b] ?? r.org_b)
  }, { readOnly: true })
}

export async function listRuns(ctx: TenantContext, limit = 10): Promise<Omit<ProbeRun, 'results'>[]> {
  requirePermission(ctx, 'isolation.run')
  const peers = await listPeers(ctx)
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(`SELECT r.*, u.display_name AS started_by_name FROM probe_runs r LEFT JOIN users u ON u.id = r.started_by WHERE r.org_id = app_org_id() ORDER BY r.created_at DESC LIMIT ${Math.min(limit, 50)}`), { readOnly: true })
  return rows.map((r) => ({ ...mapRun(r, [], peers.find((p) => p.id === r.org_b)?.name ?? BNAMES[r.org_b] ?? r.org_b) })).map(({ results: _r, ...rest }) => rest)
}

export { PROBES }

// ---------------------------------------------------------------- public demo (landing page)

export interface DemoResult { key: string; title: string; expected: string; actual: string; passed: boolean; source: DenialSource }

/**
 * Runs the real probe battery as the Northwind sandbox against the Contoso sandbox. Nothing is stored and every
 * probe rolls back. `control` swaps in the BYPASSRLS role to show the probes failing when isolation is broken.
 */
export async function runDemoProbes(mode: 'enforced' | 'control'): Promise<{ mode: typeof mode; peerName: string; results: DemoResult[] }> {
  if (mode === 'control' && !controlRunAvailable()) throw new DomainError('FORBIDDEN', 'The control run is only available in development.')
  const caller: TenantContext = {
    requestId: 'demo', userId: 'usr_probe_outsider', orgId: 'org_sandbox_northwind', orgSlug: 'sandbox-northwind', orgName: 'Northwind (sandbox)',
    orgStatus: 'active', planKey: 'free', membershipId: '', role: { id: 'role_sys_viewer', key: 'viewer', name: 'Viewer', rank: 100 },
    permissions: new Set(['boards.read']), via: 'session',
  }
  const penv: ProbeEnv = { caller, orgB: { id: 'org_sandbox_contoso', slug: 'sandbox-contoso' }, boardIdB: 'brd_sbx_ct_1', canaryB: 'canary-contoso-b04e55d8', admin: mode === 'control' }
  const results: DemoResult[] = []
  for (const p of PROBES) {
    let out
    try { out = await p.run(penv) } catch (e: any) { out = { actual: 'probe error', denied: false } }
    results.push({ key: p.key, title: p.title, expected: p.expected, actual: out.actual, passed: out.denied, source: out.denied ? p.source : 'none' })
  }
  return { mode, peerName: 'Contoso (sandbox)', results }
}
