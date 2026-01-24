import { withTx } from './db'
import { DomainError } from './errors'
import { hashToken } from './crypto'
import type { TenantContext, OrgStatus, PlanKey } from './context'
import { loadPermissions } from '@/modules/rbac'
import { isPermission } from '@/modules/rbac/rules'
import { ADDON_BY_KEY, addonOffMessage, resolveAddonState } from '@/modules/addons/rules'

export type RequestMeta = { requestId: string; ip?: string }

export type ResolveResult =
  | { kind: 'ok'; ctx: TenantContext }
  | { kind: 'redirect'; slug: string }
  | { kind: 'not_found' }

/**
 * Resolves the active org for a signed-in user. A non-member and a non-existent org are indistinguishable
 * (both "not found") so org existence never leaks. An old slug redirects for members.
 */
export async function resolveTenantBySlug(userId: string, slug: string, meta: RequestMeta): Promise<ResolveResult> {
  return withTx({ userId }, async (tx) => {
    const org = await tx.one<any>(
      `SELECT o.id, o.slug, o.name, o.status, p.key AS plan_key, m.id AS mem_id, m.role_id
         FROM organizations o
         JOIN memberships m ON m.org_id = o.id AND m.user_id = app_user_id() AND m.status = 'active'
         JOIN plans p ON p.id = o.plan_id
        WHERE o.slug = $1`, [slug])
    if (!org) {
      const moved = await tx.one<{ slug: string }>(
        `SELECT o.slug FROM org_slug_history h
           JOIN organizations o ON o.id = h.org_id
           JOIN memberships m ON m.org_id = o.id AND m.user_id = app_user_id() AND m.status = 'active'
          WHERE h.old_slug = $1 AND h.changed_at > now() - interval '90 days'`, [slug])
      return moved ? { kind: 'redirect', slug: moved.slug } : { kind: 'not_found' }
    }
    await tx.setContext({ userId, orgId: org.id })
    const role = await tx.one<any>('SELECT id, key, name, rank, version FROM roles WHERE id = $1', [org.role_id])
    if (!role) return { kind: 'not_found' }
    const permissions = await loadPermissions(tx, role.id, role.version)
    const ctx: TenantContext = {
      requestId: meta.requestId, ip: meta.ip, userId, orgId: org.id, orgSlug: org.slug, orgName: org.name,
      orgStatus: org.status as OrgStatus, planKey: org.plan_key as PlanKey, membershipId: org.mem_id,
      role: { id: role.id, key: role.key, name: role.name, rank: role.rank }, permissions, via: 'session',
    }
    return { kind: 'ok', ctx }
  }, { readOnly: true })
}

/**
 * Same as resolveTenantBySlug but addressed by org id (REST routes). A non-member and a missing org are both
 * "not found" so org existence never leaks (404, never 403).
 */
export async function resolveTenantByOrgId(userId: string, orgId: string, meta: RequestMeta): Promise<ResolveResult> {
  if (!orgId || orgId.length > 80) return { kind: 'not_found' }
  return withTx({ userId }, async (tx) => {
    const org = await tx.one<any>(
      `SELECT o.id, o.slug, o.name, o.status, p.key AS plan_key, m.id AS mem_id, m.role_id
         FROM organizations o
         JOIN memberships m ON m.org_id = o.id AND m.user_id = app_user_id() AND m.status = 'active'
         JOIN plans p ON p.id = o.plan_id
        WHERE o.id = $1`, [orgId])
    if (!org) return { kind: 'not_found' }
    await tx.setContext({ userId, orgId: org.id })
    const role = await tx.one<any>('SELECT id, key, name, rank, version FROM roles WHERE id = $1', [org.role_id])
    if (!role) return { kind: 'not_found' }
    const permissions = await loadPermissions(tx, role.id, role.version)
    const ctx: TenantContext = {
      requestId: meta.requestId, ip: meta.ip, userId, orgId: org.id, orgSlug: org.slug, orgName: org.name,
      orgStatus: org.status as OrgStatus, planKey: org.plan_key as PlanKey, membershipId: org.mem_id,
      role: { id: role.id, key: role.key, name: role.name, rank: role.rank }, permissions, via: 'session',
    }
    return { kind: 'ok', ctx }
  }, { readOnly: true })
}

/** Org context for API keys: the key fixes the org, so no slug or id from the caller is trusted. */
export async function resolveTenantByApiKey(rawKey: string, meta: RequestMeta): Promise<TenantContext> {
  // enc_live_<prefix>_<secret>
  const m = /^enc_live_([a-z0-9]{8})_([A-Za-z0-9_-]{20,})$/.exec(rawKey)
  if (!m) throw new DomainError('UNAUTHENTICATED', 'Invalid API key')
  const hash = hashToken(rawKey)
  // The key row is found by prefix with no tenant context; RLS hides it, so a narrowly scoped lookup uses the key's org after hash match.
  const found = await withTx({}, (tx) => tx.one<{ org_id: string }>(`SELECT org_id FROM api_key_lookup($1)`, [m[1]]), { readOnly: true })
  if (!found) throw new DomainError('UNAUTHENTICATED', 'Invalid API key')
  return withTx({ orgId: found.org_id }, async (tx) => {
    const k = await tx.one<any>(
      `SELECT k.id, k.scopes, k.created_by, k.key_hash, o.slug, o.name, o.status, p.key AS plan_key
         FROM api_keys k JOIN organizations o ON o.id = k.org_id JOIN plans p ON p.id = o.plan_id
        WHERE k.prefix = $1 AND k.revoked_at IS NULL`, [m[1]])
    if (!k || k.key_hash !== hash) throw new DomainError('UNAUTHENTICATED', 'Invalid API key')
    // The api_access add-on: when it is off (or the plan does not allow it) every key answers 403, nothing else changes.
    const addon = await tx.one<{ enabled: boolean }>(`SELECT enabled FROM org_addons WHERE org_id = app_org_id() AND addon_key = 'api_access'`)
    if (!resolveAddonState(ADDON_BY_KEY.get('api_access')!, k.plan_key as PlanKey, addon?.enabled).enabled) {
      throw new DomainError('FORBIDDEN', addonOffMessage('API access'), { addon: 'api_access', productsUrl: `/app/${k.slug}/products` })
    }
    await tx.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval \'1 minute\')', [k.id])
    return {
      requestId: meta.requestId, ip: meta.ip, userId: k.created_by, orgId: found.org_id, orgSlug: k.slug, orgName: k.name,
      orgStatus: k.status as OrgStatus, planKey: k.plan_key as PlanKey, membershipId: '', via: 'api_key', apiKeyId: k.id, apiKeyScopes: new Set<string>(k.scopes as string[]),
      role: { id: 'api_key', key: 'api_key', name: 'API key', rank: 0 },
      permissions: new Set<string>((k.scopes as string[]).filter(isPermission)),
    } satisfies TenantContext
  })
}
