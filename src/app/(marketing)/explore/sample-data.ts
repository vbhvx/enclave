import { createHash } from 'node:crypto'
import { PERMISSIONS, SYSTEM_ROLE_RANK, rankForPermissions } from '@/modules/rbac/rules'

// Hand-written sample data for the Explore page. Everything here is invented: example.com addresses,
// ids that spell out SAMPLE, and fixed dates. None of it was exported from a real organization.

const NOTE = 'Sample data. People, addresses and ids are made up for illustration. Do not import into a real organization.'

const day = (d: string) => new Date(`${d}Z`)
const plusDays = (iso: string, n: number) => new Date(day(iso).getTime() + n * 86_400_000).toISOString()

// ------------------------------------------------------------------ org-with-members

const supportLead = ['members.read', 'usage.read', 'boards.read', 'cards.read', 'cards.create', 'cards.edit_own', 'cards.edit_any', 'cards.delete', 'notifications.read', 'inbox.write', 'support.write']

const orgWithMembers = {
  sample: true,
  note: NOTE,
  organization: { id: 'org_SAMPLE0000000001', slug: 'northlight', name: 'Northlight Studio', status: 'active', plan: 'team', createdAt: '2026-01-05T09:00:00.000Z' },
  roles: [
    ...(['owner', 'admin', 'member', 'viewer'] as const).map((key) => ({
      id: `role_sys_${key}`, key, name: key[0]!.toUpperCase() + key.slice(1), isSystem: true, rank: SYSTEM_ROLE_RANK[key],
    })),
    { id: 'rol_SAMPLE0000000001', key: 'support_lead', name: 'Support lead', isSystem: false, rank: rankForPermissions(supportLead), permissions: supportLead },
  ],
  members: [
    { id: 'mem_SAMPLE0000000001', name: 'Priya Example', email: 'priya@example.com', roleKey: 'owner', status: 'active', joinedAt: '2026-01-05T09:00:00.000Z' },
    { id: 'mem_SAMPLE0000000002', name: 'Tomas Example', email: 'tomas@example.com', roleKey: 'admin', status: 'active', joinedAt: '2026-01-06T10:12:00.000Z' },
    { id: 'mem_SAMPLE0000000003', name: 'Wen Example', email: 'wen@example.com', roleKey: 'member', status: 'active', joinedAt: '2026-01-08T14:40:00.000Z' },
    { id: 'mem_SAMPLE0000000004', name: 'Dana Example', email: 'dana@example.com', roleKey: 'support_lead', status: 'active', joinedAt: '2026-01-12T08:25:00.000Z' },
    { id: 'mem_SAMPLE0000000005', name: 'Kofi Example', email: 'kofi@example.com', roleKey: 'viewer', status: 'suspended', joinedAt: '2026-01-14T16:05:00.000Z' },
  ],
  invitations: [
    { id: 'inv_SAMPLE0000000001', email: 'lena@example.com', roleKey: 'member', status: 'pending', sentAt: '2026-01-20T09:00:00.000Z', expiresAt: plusDays('2026-01-20T09:00:00.000', 7), resendCount: 0 },
    { id: 'inv_SAMPLE0000000002', email: 'omar@example.com', roleKey: 'viewer', status: 'pending', sentAt: '2026-01-21T11:30:00.000Z', expiresAt: plusDays('2026-01-21T11:30:00.000', 7), resendCount: 1 },
    { id: 'inv_SAMPLE0000000003', email: 'sam@example.com', roleKey: 'admin', status: 'expired', sentAt: '2026-01-06T09:00:00.000Z', expiresAt: plusDays('2026-01-06T09:00:00.000', 7), resendCount: 0 },
    { id: 'inv_SAMPLE0000000004', email: 'rhys@example.com', roleKey: 'member', status: 'revoked', sentAt: '2026-01-16T09:00:00.000Z', expiresAt: plusDays('2026-01-16T09:00:00.000', 7), resendCount: 0 },
  ],
  usage: { boards: 6, members: 5, cards: 212, note: 'Counts of boards and cards are made up. Members and pending invitations would both take seats against the Team limit of 25.' },
}

// ------------------------------------------------------------------ usage-events

const eventRows: [string, number][] = [
  ['2026-01-02T08:01:12.000Z', 120], ['2026-01-02T14:22:40.000Z', 85], ['2026-01-03T09:10:05.000Z', 240], ['2026-01-05T11:45:31.000Z', 60],
  ['2026-01-07T07:30:00.000Z', 310], ['2026-01-09T16:12:18.000Z', 95], ['2026-01-12T10:00:44.000Z', 410], ['2026-01-14T13:37:09.000Z', 150],
  ['2026-01-16T09:05:51.000Z', 275], ['2026-01-19T15:48:27.000Z', 130], ['2026-01-21T12:20:03.000Z', 520], ['2026-01-23T18:02:36.000Z', 90],
]
const events = eventRows.map(([occurredAt, quantity], n) => ({
  id: `evt_SAMPLE${String(n + 1).padStart(10, '0')}`, orgId: 'org_SAMPLE0000000001', metric: 'api_requests', quantity,
  idempotencyKey: `sample-batch-${String(n + 1).padStart(3, '0')}`, occurredAt,
}))
const apiTotal = events.reduce((a, x) => a + x.quantity, 0)

const usageEvents = {
  sample: true,
  note: NOTE + ' Twelve batched events stand in for a month of traffic; the period total below is their sum.',
  organization: { id: 'org_SAMPLE0000000001', plan: 'team' },
  limits: { boards: 50, members: 25, cards: 5000, api_requests: 100000, source: 'Team plan limits as seeded in this build' },
  events,
  periodTotals: [{ metric: 'api_requests', periodStart: '2026-01-01', total: apiTotal, kind: 'soft', limit: 100000, percentOfLimit: Math.round((apiTotal / 100000) * 1000) / 10 }],
  counters: [
    { metric: 'boards', currentValue: 6, kind: 'hard', limit: 50 },
    { metric: 'members', currentValue: 5, kind: 'hard', limit: 25 },
    { metric: 'cards', currentValue: 212, kind: 'hard', limit: 5000 },
  ],
}

// ------------------------------------------------------------------ audit-trail

type Draft = { action: string; actor: { id: string; name: string } | null; targetType: string; targetId: string; before?: unknown; after?: unknown; at: string }
const priya = { id: 'usr_SAMPLE0000000001', name: 'Priya Example' }
const tomas = { id: 'usr_SAMPLE0000000002', name: 'Tomas Example' }
const drafts: Draft[] = [
  { action: 'org.created', actor: priya, targetType: 'organization', targetId: 'org_SAMPLE0000000001', after: { name: 'Northlight Studio', slug: 'northlight' }, at: '2026-01-05T09:00:00.000Z' },
  { action: 'invitation.created', actor: priya, targetType: 'invitation', targetId: 'inv_SAMPLE0000000003', after: { email: 'sam@example.com', role: 'admin' }, at: '2026-01-06T09:00:00.000Z' },
  { action: 'role.created', actor: priya, targetType: 'role', targetId: 'rol_SAMPLE0000000001', after: { name: 'Support lead', permissions: supportLead }, at: '2026-01-10T13:20:00.000Z' },
  { action: 'member.role_changed', actor: priya, targetType: 'membership', targetId: 'mem_SAMPLE0000000004', before: { role: 'member' }, after: { role: 'support_lead' }, at: '2026-01-12T08:30:00.000Z' },
  { action: 'plan.changed', actor: priya, targetType: 'subscription', targetId: 'org_SAMPLE0000000001', before: { plan: 'free' }, after: { plan: 'team', overLimit: [] }, at: '2026-01-13T10:00:00.000Z' },
  { action: 'apikey.created', actor: tomas, targetType: 'api_key', targetId: 'key_SAMPLE0000000001', after: { name: 'Usage sync', prefix: 'sample01', scopes: ['usage.read', 'boards.read'] }, at: '2026-01-15T15:45:00.000Z' },
  { action: 'invitation.created', actor: tomas, targetType: 'invitation', targetId: 'inv_SAMPLE0000000004', after: { email: 'rhys@example.com', role: 'member' }, at: '2026-01-16T09:00:00.000Z' },
  { action: 'invitation.revoked', actor: tomas, targetType: 'invitation', targetId: 'inv_SAMPLE0000000004', before: { email: 'rhys@example.com' }, at: '2026-01-18T09:12:00.000Z' },
  { action: 'isolation.run_started', actor: tomas, targetType: 'probe_run', targetId: 'run_SAMPLE0000000001', after: { against: 'sandbox-northwind', mode: 'enforced' }, at: '2026-01-22T17:00:00.000Z' },
]
// Chain order is time order.
drafts.sort((a, b) => a.at.localeCompare(b.at))

let prev: string | null = null
const auditEntries = drafts.map((d, n) => {
  const id = `aud_SAMPLE${String(n + 1).padStart(10, '0')}`
  const diff = d.before === undefined && d.after === undefined ? null : { before: d.before ?? null, after: d.after ?? null }
  const input = [prev ?? '', id, 'org_SAMPLE0000000001', d.actor?.id ?? '', d.action, d.targetType, d.targetId, diff ? JSON.stringify(diff) : '', d.at].join('|')
  const hash = createHash('sha256').update(input).digest('hex')
  const entry = { seq: n + 1, id, orgId: 'org_SAMPLE0000000001', actor: d.actor, action: d.action, targetType: d.targetType, targetId: d.targetId, diff, createdAt: d.at, prevHash: prev, hash }
  prev = hash
  return entry
})

const auditTrail = {
  sample: true,
  note: NOTE + ' The hashes are illustrative: this route computes them with SHA-256 over the fields shown in hashInput. The database computes its own chain over its own encoding, so these values will not verify there.',
  hashInput: 'prevHash | id | orgId | actorId | action | targetType | targetId | diff (JSON) | createdAt',
  entries: auditEntries,
}

export const SAMPLES = {
  'org-with-members': { title: 'Organization with members', description: 'One organization, its four built-in roles plus a custom one, five members and four invitations.', body: orgWithMembers },
  'usage-events': { title: 'Usage events', description: 'Twelve batched API-request events, the monthly total they add up to, and the hard counters, against Team plan limits.', body: usageEvents },
  'audit-trail': { title: 'Audit trail', description: 'Nine audit entries with action names this build writes, linked by an illustrative SHA-256 hash chain.', body: auditTrail },
} as const

export type SampleName = keyof typeof SAMPLES
export const isSampleName = (n: string): n is SampleName => Object.hasOwn(SAMPLES, n)

// Guard against drift: a sample role must only use permissions that exist.
for (const p of supportLead) if (!(PERMISSIONS as readonly string[]).includes(p)) throw new Error(`sample uses unknown permission ${p}`)
