// Pure add-on rules: the catalogue and the plan-gating decision. No database, fully unit-testable.
import type { PlanKey } from '@/lib/context'

export const ADDON_KEYS = ['analytics', 'audit_export', 'isolation_console', 'file_storage_plus', 'api_access'] as const
export type AddonKey = (typeof ADDON_KEYS)[number]

export interface AddonDef {
  key: AddonKey
  name: string
  description: string
  /** The lowest plan that may turn this add-on on. */
  minPlan: PlanKey
}

export const ADDONS: readonly AddonDef[] = [
  { key: 'analytics', name: 'Analytics', minPlan: 'team',
    description: 'Usage, activity, API errors and latency, and the API request log, for 7 to 90 days.' },
  { key: 'audit_export', name: 'Audit export', minPlan: 'team',
    description: 'Download the audit log as a CSV file.' },
  { key: 'isolation_console', name: 'Isolation console', minPlan: 'free',
    description: 'Run the tenant isolation checks and keep a history of the runs.' },
  { key: 'file_storage_plus', name: 'Extra file storage', minPlan: 'scale',
    description: 'Raises the largest file you can upload from 2 MB to 10 MB.' },
  { key: 'api_access', name: 'API access', minPlan: 'free',
    description: 'Create API keys and let them call the API. Turning it off makes existing keys answer 403.' },
]

export const ADDON_BY_KEY: ReadonlyMap<string, AddonDef> = new Map(ADDONS.map((a) => [a.key, a]))
export const isAddonKey = (v: string): v is AddonKey => ADDON_BY_KEY.has(v)

export const PLAN_RANK: Record<PlanKey, number> = { free: 1, team: 2, scale: 3 }
export const PLAN_NAME: Record<PlanKey, string> = { free: 'Free', team: 'Team', scale: 'Scale' }

export interface AddonState { enabled: boolean; locked: boolean; lockedReason: string | null }

/**
 * An add-on is locked when the plan is below its minimum. A locked add-on is always off. Otherwise it is on
 * unless someone explicitly turned it off (`stored === false`); no stored choice means "default on".
 */
export function resolveAddonState(def: Pick<AddonDef, 'name' | 'minPlan'>, plan: PlanKey, stored: boolean | undefined): AddonState {
  const locked = PLAN_RANK[plan] < PLAN_RANK[def.minPlan]
  return {
    locked,
    lockedReason: locked ? `${def.name} needs the ${PLAN_NAME[def.minPlan]} plan or higher.` : null,
    enabled: !locked && stored !== false,
  }
}

export const addonOffMessage = (name: string) => `${name} is turned off for this organization. An owner or admin can turn it on in Products.`

/** Which sidebar permission an add-on hides when it is off. */
export const ADDON_NAV_PERMISSION: Partial<Record<AddonKey, string>> = {
  analytics: 'analytics.read',
  isolation_console: 'isolation.run',
}
