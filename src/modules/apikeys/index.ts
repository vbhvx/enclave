import { randomBytes } from 'node:crypto'
import { newId } from '@/lib/ids'
import { withTx } from '@/lib/db'
import { hashToken, randomToken } from '@/lib/crypto'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { append, auditFor } from '@/modules/audit'
import { assertAddonEnabled } from '@/modules/addons'
import { assertOrgWritable, canGrantPermissions, isPermission, requirePermission } from '@/modules/rbac'

export interface ApiKeyRow { id: string; name: string; prefix: string; scopes: string[]; createdByName: string | null; createdAt: Date; lastUsedAt: Date | null; revokedAt: Date | null }

// API scopes are a subset of org permissions that make sense for programmatic callers.
// `usage.write` is API-only: it is not a role permission (nothing in the DB grants it) and is checked from the key's raw scopes.
export const API_SCOPES = ['usage.read', 'usage.write', 'members.read', 'boards.read', 'boards.create', 'cards.read', 'cards.create', 'audit.read'] as const
export const API_ONLY_SCOPES: readonly string[] = ['usage.write']

export async function listApiKeys(ctx: TenantContext): Promise<ApiKeyRow[]> {
  requirePermission(ctx, 'apikeys.manage')
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(
    `SELECT k.*, u.display_name AS creator FROM api_keys k LEFT JOIN users u ON u.id = k.created_by WHERE k.org_id = app_org_id() ORDER BY k.created_at DESC`), { readOnly: true })
  return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, scopes: r.scopes, createdByName: r.creator, createdAt: r.created_at, lastUsedAt: r.last_used_at, revokedAt: r.revoked_at }))
}

const PREFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const newPrefix = () => Array.from(randomBytes(8), (b) => PREFIX_ALPHABET[b % PREFIX_ALPHABET.length]).join('')

/** The full key is returned exactly once; only its hash is stored. */
export async function createApiKey(ctx: TenantContext, input: { name: string; scopes: string[] }) {
  requirePermission(ctx, 'apikeys.manage')
  assertOrgWritable(ctx)
  if (ctx.via === 'api_key') throw new DomainError('FORBIDDEN', 'API keys cannot create other API keys.')
  await assertAddonEnabled(ctx, 'api_access')
  const { assertEmailVerified } = await import('@/modules/identity')
  await assertEmailVerified(ctx.userId, 'create an API key')
  const name = input.name.trim()
  if (!name || name.length > 60) throw new DomainError('VALIDATION', 'Name must be 1 to 60 characters.', { field: 'name' })
  const scopes = [...new Set(input.scopes)]
  if (!scopes.length) throw new DomainError('VALIDATION', 'Choose at least one scope.', { field: 'scopes' })
  if (scopes.some((s) => !(API_SCOPES as readonly string[]).includes(s) || !(isPermission(s) || API_ONLY_SCOPES.includes(s)))) throw new DomainError('VALIDATION', 'Unknown scope.', { field: 'scopes' })
  // An API-only scope can be granted by anyone who can read usage (it only lets the key report usage).
  if (!canGrantPermissions(ctx.permissions, scopes.map((s) => (API_ONLY_SCOPES.includes(s) ? 'usage.read' : s)))) throw new DomainError('ROLE_CEILING', 'A key cannot carry permissions you do not hold.')
  const prefix = newPrefix()
  const raw = `enc_live_${prefix}_${randomToken(24)}`
  const id = newId('key')
  await withTx(dbCtx(ctx), async (tx) => {
    const n = await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM api_keys WHERE org_id = app_org_id() AND revoked_at IS NULL`)
    if ((n?.n ?? 0) >= 25) throw new DomainError('LIMIT_EXCEEDED', 'An organization can hold up to 25 active API keys.', { metric: 'api_keys', limit: 25, used: n?.n })
    await tx.query(`INSERT INTO api_keys (id, org_id, name, prefix, key_hash, scopes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, ctx.orgId, name, prefix, hashToken(raw), scopes, ctx.userId])
    await append(tx, auditFor(ctx, { action: 'apikey.created', targetType: 'api_key', targetId: id, after: { name, prefix, scopes } }))
  })
  return { id, key: raw, prefix }
}

export async function revokeApiKey(ctx: TenantContext, id: string) {
  requirePermission(ctx, 'apikeys.manage')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const r = await tx.one<any>(`UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING name, prefix`, [id])
    if (!r) throw new DomainError('NOT_FOUND', 'Key not found or already revoked')
    await append(tx, auditFor(ctx, { action: 'apikey.revoked', targetType: 'api_key', targetId: id, before: { name: r.name, prefix: r.prefix } }))
  })
}
