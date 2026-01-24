import type { DbContext } from './db'

export type OrgStatus = 'active' | 'archived' | 'pending_delete'
export type PlanKey = 'free' | 'team' | 'scale'

/** Built once per request and passed explicitly. Repositories only run inside a transaction opened from one. */
export interface TenantContext {
  requestId: string
  userId: string
  orgId: string
  orgSlug: string
  orgName: string
  orgStatus: OrgStatus
  planKey: PlanKey
  membershipId: string
  role: { id: string; key: string; name: string; rank: number }
  permissions: ReadonlySet<string>
  via: 'session' | 'api_key'
  apiKeyId?: string
  /** Raw scopes of the API key (includes API-only scopes such as `usage.write` that are not permissions). */
  apiKeyScopes?: ReadonlySet<string>
  ip?: string
}

export const dbCtx = (c: Pick<TenantContext, 'userId' | 'orgId'>): DbContext => ({ userId: c.userId, orgId: c.orgId })
