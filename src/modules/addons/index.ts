import { withTx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { append, auditFor } from '@/modules/audit'
import { assertOrgWritable, requirePermission } from '@/modules/rbac'
import { ADDONS, ADDON_BY_KEY, addonOffMessage, isAddonKey, resolveAddonState, type AddonDef, type AddonKey, type AddonState } from './rules'

export * from './rules'

export interface AddonRow extends AddonDef, AddonState {}

async function storedChoices(ctx: Pick<TenantContext, 'userId' | 'orgId'>): Promise<Map<string, boolean>> {
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows<{ addon_key: string; enabled: boolean }>(`SELECT addon_key, enabled FROM org_addons WHERE org_id = app_org_id()`), { readOnly: true })
  return new Map(rows.map((r) => [r.addon_key, r.enabled]))
}

/** Every add-on with its current state. Needs `usage.read`. */
export async function listAddons(ctx: TenantContext): Promise<AddonRow[]> {
  requirePermission(ctx, 'usage.read')
  const stored = await storedChoices(ctx)
  return ADDONS.map((a) => ({ ...a, ...resolveAddonState(a, ctx.planKey, stored.get(a.key)) }))
}

/** Used by gates (pages, routes, services). No permission check: gating is a property of the organization, not the caller. */
export async function isAddonEnabled(ctx: Pick<TenantContext, 'userId' | 'orgId' | 'planKey'>, key: AddonKey): Promise<boolean> {
  const stored = await storedChoices(ctx)
  return resolveAddonState(ADDON_BY_KEY.get(key)!, ctx.planKey, stored.get(key)).enabled
}

/** The add-ons that are currently off (plan-locked or switched off). */
export async function disabledAddons(ctx: Pick<TenantContext, 'userId' | 'orgId' | 'planKey'>): Promise<Set<AddonKey>> {
  const stored = await storedChoices(ctx)
  return new Set(ADDONS.filter((a) => !resolveAddonState(a, ctx.planKey, stored.get(a.key)).enabled).map((a) => a.key))
}

/** Throws FORBIDDEN (403) when the add-on is off. */
export async function assertAddonEnabled(ctx: Pick<TenantContext, 'userId' | 'orgId' | 'planKey' | 'orgSlug'>, key: AddonKey): Promise<void> {
  if (await isAddonEnabled(ctx, key)) return
  throw new DomainError('FORBIDDEN', addonOffMessage(ADDON_BY_KEY.get(key)!.name), { addon: key, productsUrl: `/app/${ctx.orgSlug}/products` })
}

export async function setAddon(ctx: TenantContext, key: string, enabled: boolean): Promise<AddonRow> {
  requirePermission(ctx, 'org.update')
  assertOrgWritable(ctx)
  if (!isAddonKey(key)) throw new DomainError('NOT_FOUND', 'Unknown add-on.', { field: 'addon' })
  const def = ADDON_BY_KEY.get(key)!
  const plan = resolveAddonState(def, ctx.planKey, undefined)
  if (plan.locked) {
    throw new DomainError('FORBIDDEN', plan.lockedReason!, { addon: key, upgradeUrl: `/app/${ctx.orgSlug}/settings/subscription` })
  }
  await withTx(dbCtx(ctx), async (tx) => {
    const prev = await tx.one<{ enabled: boolean }>(`SELECT enabled FROM org_addons WHERE org_id = app_org_id() AND addon_key = $1`, [key])
    await tx.query(
      `INSERT INTO org_addons (org_id, addon_key, enabled, updated_at) VALUES ($1,$2,$3, now())
       ON CONFLICT (org_id, addon_key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
      [ctx.orgId, key, enabled])
    await append(tx, auditFor(ctx, { action: enabled ? 'addon.enabled' : 'addon.disabled', targetType: 'addon', targetId: key, before: { enabled: prev?.enabled ?? true }, after: { enabled } }))
  })
  return { ...def, ...resolveAddonState(def, ctx.planKey, enabled) }
}
