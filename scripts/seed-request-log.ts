// Seeds ~200 plausible API request-log rows over the last 30 days so the Analytics charts have data.
// Called at the end of scripts/seed.ts; also runnable on its own for an already-seeded database:
//   npx tsx scripts/seed-request-log.ts [org-slug]        (default: acme)
// It is a no-op when the organization already has request-log rows.
import { config } from 'dotenv'
config({ path: '.env.local', quiet: true } as any)
const { withTx, closePools } = await import('../src/lib/db')
const { newId } = await import('../src/lib/ids')

/** Small deterministic generator, so every reset produces the same chart. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Real routes of /api/v1 as route templates: [method, route, typical ms, weight]
const ROUTES: [string, string, number, number][] = [
  ['GET', '/orgs/{orgId}/boards', 32, 22],
  ['POST', '/orgs/{orgId}/boards', 58, 6],
  ['GET', '/orgs/{orgId}/boards/{boardId}', 28, 16],
  ['GET', '/orgs/{orgId}/boards/{boardId}/cards', 41, 14],
  ['POST', '/orgs/{orgId}/boards/{boardId}/cards', 63, 10],
  ['GET', '/orgs/{orgId}/usage', 24, 12],
  ['POST', '/orgs/{orgId}/usage/events', 77, 8],
  ['POST', '/orgs/{orgId}/limits/check', 36, 9],
  ['GET', '/orgs/{orgId}/members', 30, 5],
  ['GET', '/orgs/{orgId}/audit', 88, 3],
]

export async function seedRequestLog(orgId: string, count = 200): Promise<number> {
  return withTx({ orgId }, async (tx) => {
    const has = await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM api_request_log WHERE org_id = app_org_id()`)
    if ((has?.n ?? 0) > 0) return 0
    const key = await tx.one<{ id: string }>(`SELECT id FROM api_keys WHERE org_id = app_org_id() ORDER BY created_at LIMIT 1`)
    const rand = mulberry32(20260101)
    const totalWeight = ROUTES.reduce((n, r) => n + r[3], 0)
    const pickRoute = () => {
      let x = rand() * totalWeight
      for (const r of ROUTES) { x -= r[3]; if (x <= 0) return r }
      return ROUTES[0]!
    }
    const ids: string[] = [], methods: string[] = [], routes: string[] = [], statuses: number[] = [], durations: number[] = [], times: string[] = []
    const now = Date.now()
    for (let i = 0; i < count; i++) {
      const [method, route, typical] = pickRoute()
      const roll = rand()
      let status = method === 'POST' ? 201 : 200
      if (roll > 0.985) status = [500, 502, 503][Math.floor(rand() * 3)]!
      else if (roll > 0.955) status = 429
      else if (roll > 0.92) status = 404
      else if (roll > 0.89) status = 422
      else if (roll > 0.87) status = 403
      else if (roll > 0.86) status = 401
      const tail = rand() > 0.94 ? 3 + rand() * 6 : 1
      const duration = Math.max(6, Math.round(typical * (0.6 + rand() * 0.9) * tail * (status >= 500 ? 2.2 : 1)))
      // More traffic lately than a month ago.
      const ageMs = Math.pow(rand(), 1.6) * 30 * 86_400_000
      ids.push(newId('rql')); methods.push(method); routes.push(route); statuses.push(status); durations.push(duration)
      times.push(new Date(now - ageMs).toISOString())
    }
    await tx.query(
      `INSERT INTO api_request_log (id, org_id, api_key_id, method, route, status, duration_ms, created_at)
       SELECT id, $2, $3, m, r, s, d, t FROM unnest($1::text[], $4::text[], $5::text[], $6::int[], $7::int[], $8::timestamptz[]) AS u(id, m, r, s, d, t)`,
      [ids, orgId, key?.id ?? null, methods, routes, statuses, durations, times])
    return count
  })
}

if (process.argv[1]?.endsWith('seed-request-log.ts')) {
  const slug = process.argv[2] ?? 'acme'
  const org = await withTx({}, (tx) => tx.one<{ id: string }>(`SELECT id FROM organizations WHERE slug = $1`, [slug]), { admin: true })
  if (!org) throw new Error(`no organization with slug ${slug}`)
  const n = await seedRequestLog(org.id)
  console.log(n ? `seeded ${n} request-log rows for ${slug}` : `${slug} already has request-log rows`)
  await closePools()
}
