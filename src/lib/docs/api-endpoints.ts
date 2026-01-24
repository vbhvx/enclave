// The public API, as data. /docs/api renders this, and an OpenAPI document can be generated from it.
// Follows the endpoint table in SYSTEM_ARCH.md section 7 (methods that share a path are listed separately), plus
// the host demo family `GET/POST /orgs/{orgId}/boards`. All paths are relative to `/api/v1`.

export type JsonType = 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array'

/** A deliberately small subset of JSON Schema, enough to generate OpenAPI parameters and bodies. */
export interface JsonSchema {
  type: JsonType
  description?: string
  format?: 'date-time' | 'email' | 'uri' | 'uuid'
  enum?: readonly string[]
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: readonly string[]
  nullable?: boolean
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  default?: string | number | boolean
  example?: string | number | boolean
  additionalProperties?: boolean
}

export interface ApiParam {
  name: string
  in: 'path' | 'query'
  required: boolean
  description: string
  schema: JsonSchema
}

export interface ApiError { status: number; code: string; meaning: string }

export type ApiAuth =
  | 'none' // public
  | 'session' // signed-in browser session, no organization
  | 'org' // session cookie or API key, scoped to the organization in the path

export interface ApiEndpoint {
  /** Stable operation id, usable as OpenAPI `operationId`. */
  id: string
  group: string
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  /** Path under /api/v1, with `{param}` placeholders. */
  path: string
  summary: string
  /** HTTP status on success. */
  success: number
  auth: ApiAuth
  /** Permission string checked by the handler, or null when no permission applies. */
  permission: string | null
  /** One short note about who can call it, shown next to the permission. */
  permissionNote?: string
  /** True when the response is a keyset-paginated list. */
  paginated?: boolean
  pathParams?: ApiParam[]
  queryParams?: ApiParam[]
  /** Request body, as an object schema. Unknown fields are rejected. */
  body?: JsonSchema
  /** Schema of the `data` member of the success envelope. Omitted for 204 and streams. */
  response?: JsonSchema
  errors: ApiError[]
  requestExample?: unknown
  responseExample?: unknown
  /** Set on the main endpoints that get a worked example on the page. */
  featured?: boolean
  note?: string
}

// ------------------------------------------------------------------ building blocks

const s = (description?: string, extra: Partial<JsonSchema> = {}): JsonSchema => ({ type: 'string', description, ...extra })
const i = (description?: string, extra: Partial<JsonSchema> = {}): JsonSchema => ({ type: 'integer', description, ...extra })
const b = (description?: string): JsonSchema => ({ type: 'boolean', description })
const dt = (description?: string): JsonSchema => ({ type: 'string', format: 'date-time', description })
const arr = (items: JsonSchema, description?: string): JsonSchema => ({ type: 'array', items, description })
const obj = (properties: Record<string, JsonSchema>, required: readonly string[] = [], description?: string): JsonSchema => ({
  type: 'object', properties, required, description, additionalProperties: false,
})

const orgId: ApiParam = { name: 'orgId', in: 'path', required: true, description: 'Organization id, such as org_01J8Z.... Never the slug.', schema: s() }
const idParam = (name: string, description: string): ApiParam => ({ name, in: 'path', required: true, description, schema: s() })
const limitQ: ApiParam = { name: 'limit', in: 'query', required: false, description: 'Page size. Maximum 100.', schema: i(undefined, { default: 50, minimum: 1, maximum: 100 }) }
const cursorQ: ApiParam = { name: 'cursor', in: 'query', required: false, description: 'Opaque cursor from the previous page’s meta.nextCursor.', schema: s() }

const e = (status: number, code: string, meaning: string): ApiError => ({ status, code, meaning })
const E = {
  unauth: e(401, 'UNAUTHENTICATED', 'No valid session or API key.'),
  forbidden: e(403, 'FORBIDDEN', 'The caller does not hold the required permission.'),
  notFound: e(404, 'NOT_FOUND', 'No such resource, or it belongs to an organization the caller is not in.'),
  validation: e(422, 'VALIDATION', 'The body or a parameter failed validation. The field is named in the response.'),
  rate: e(429, 'RATE_LIMITED', 'Too many requests. Wait for Retry-After seconds.'),
  archived: e(409, 'ORG_ARCHIVED', 'The organization is archived and read-only.'),
}

// ------------------------------------------------------------------ resource schemas

const UserS = obj({
  id: s('User id (usr_...).'),
  email: s(undefined, { format: 'email' }),
  displayName: s(),
  emailVerified: b(),
}, ['id', 'email', 'displayName', 'emailVerified'])

const OrgS = obj({
  id: s('Organization id (org_...).'),
  slug: s('Lowercase, 3 to 40 characters.'),
  name: s(),
  status: s(undefined, { enum: ['active', 'archived', 'pending_delete'] }),
  plan: s(undefined, { enum: ['free', 'team', 'scale'] }),
  createdAt: dt(),
}, ['id', 'slug', 'name', 'status', 'plan', 'createdAt'])

const MemberS = obj({
  id: s('Membership id (mem_...).'),
  userId: s(),
  name: s(),
  email: s(undefined, { format: 'email' }),
  role: obj({ id: s(), key: s(), name: s() }, ['id', 'key', 'name']),
  status: s(undefined, { enum: ['active', 'suspended'] }),
  joinedAt: dt(),
}, ['id', 'userId', 'name', 'email', 'role', 'status', 'joinedAt'])

const InvitationS = obj({
  id: s('Invitation id (inv_...).'),
  email: s(undefined, { format: 'email' }),
  role: obj({ id: s(), name: s() }, ['id', 'name']),
  status: s(undefined, { enum: ['pending', 'accepted', 'revoked', 'expired'] }),
  expiresAt: dt('Seven days after it was sent or last resent.'),
  resendCount: i(),
}, ['id', 'email', 'role', 'status', 'expiresAt', 'resendCount'])

const RoleS = obj({
  id: s('Role id (rol_... for custom roles).'),
  key: s(),
  name: s(),
  description: s(undefined, { nullable: true }),
  isSystem: b('True for Owner, Admin, Member and Viewer. They cannot be edited.'),
  rank: i('Used for the role ceiling: you cannot assign a role ranked above your own.'),
  permissions: arr(s(), 'Permission strings, for example members.invite.'),
}, ['id', 'key', 'name', 'isSystem', 'rank', 'permissions'])

const LimitsS = obj({ boards: i(), members: i(), cards: i(), api_requests: i() }, ['boards', 'members', 'cards', 'api_requests'])
const PlanS = obj({
  key: s(undefined, { enum: ['free', 'team', 'scale'] }),
  name: s(),
  priceCents: i('Monthly price in cents. Billing is simulated; no money moves.'),
  limits: LimitsS,
}, ['key', 'name', 'priceCents', 'limits'])

const MeterS = obj({
  metric: s(undefined, { enum: ['boards', 'members', 'cards', 'api_requests'] }),
  used: i(),
  limit: i(),
  kind: s('hard: checked under a row lock. soft: counted, eventually consistent.', { enum: ['hard', 'soft'] }),
}, ['metric', 'used', 'limit', 'kind'])

const UsageS = obj({
  plan: s(undefined, { enum: ['free', 'team', 'scale'] }),
  periodStart: s('First day of the current UTC month, YYYY-MM-DD.'),
  overLimit: b('True after a downgrade left usage above a hard limit. Creates are blocked until usage falls.'),
  meters: arr(MeterS),
}, ['plan', 'periodStart', 'overLimit', 'meters'])

const SubscriptionS = obj({
  plan: s(undefined, { enum: ['free', 'team', 'scale'] }),
  status: s(),
  periodEnd: dt(),
  overLimit: arr(s(), 'Metrics above the new plan’s limits after a downgrade. Empty when nothing is over.'),
}, ['plan', 'status', 'periodEnd', 'overLimit'])

const ApiKeyS = obj({
  id: s('Key id (key_...).'),
  name: s(),
  prefix: s('The visible part of the key, safe to show.'),
  scopes: arr(s()),
  createdAt: dt(),
  lastUsedAt: { ...dt(), nullable: true },
  revokedAt: { ...dt(), nullable: true },
}, ['id', 'name', 'prefix', 'scopes', 'createdAt'])

const AuditS = obj({
  id: s('Audit entry id (aud_...).'),
  action: s('For example member.role_changed.'),
  actor: obj({ id: s(undefined, { nullable: true }), name: s(undefined, { nullable: true }) }),
  targetType: s(undefined, { nullable: true }),
  targetId: s(undefined, { nullable: true }),
  diff: { type: 'object', description: 'before and after values, with secrets removed.', nullable: true },
  requestId: s(undefined, { nullable: true }),
  createdAt: dt(),
}, ['id', 'action', 'createdAt'])

const RunS = obj({
  id: s('Run id (run_...).'),
  status: s(undefined, { enum: ['running', 'completed', 'failed'] }),
  againstOrgId: s('The organization the probes tried to reach.'),
  total: i(),
  passed: i(),
  results: arr(obj({
    key: s(), title: s(), expected: s(), actual: s(),
    passed: b(), source: s('Which layer denied the request.', { enum: ['rls', 'api_guard'] }),
  })),
}, ['id', 'status', 'total', 'passed'])

const BoardS = obj({
  id: s('Board id (brd_...).'),
  title: s(),
  cardCount: i(),
  createdAt: dt(),
}, ['id', 'title', 'cardCount', 'createdAt'])

const ok = obj({ ok: b() }, ['ok'])

// ------------------------------------------------------------------ the table

export const API_ENDPOINTS: ApiEndpoint[] = [
  // ---- Authentication
  {
    id: 'authSignup', group: 'Authentication', method: 'POST', path: '/auth/signup', success: 201, auth: 'none', permission: null,
    summary: 'Create an account and sign in. A verification email is queued; verification does not block anything except creating an organization, API keys and emailed codes.',
    body: obj({ email: s(undefined, { format: 'email' }), password: s('At least 12 characters, and not found in known data breaches.', { minLength: 12 }), displayName: s('Optional. Defaults to the part of the email before the @.', { maxLength: 80 }) }, ['email', 'password']),
    response: obj({ userId: s(), emailVerified: b() }, ['userId', 'emailVerified']),
    errors: [e(409, 'CONFLICT', 'An account with that email already exists.'), E.validation],
    requestExample: { email: 'ada@example.com', password: 'a-long-passphrase-123' },
    responseExample: { data: { userId: 'usr_01J8Z4K3M2', emailVerified: false } },
    featured: true,
  },
  {
    id: 'authLogin', group: 'Authentication', method: 'POST', path: '/auth/login', success: 200, auth: 'none', permission: null,
    summary: 'Sign in with email and password. Sets the session cookie. If a second factor is on, the session is half-open until /auth/otp/verify succeeds.',
    body: obj({ email: s(undefined, { format: 'email' }), password: s(), reactivate: b('Send true to turn a deactivated account back on. Without it a deactivated account is refused with ACCOUNT_DEACTIVATED, after the password was checked.') }, ['email', 'password']),
    response: obj({ outcome: s(undefined, { enum: ['ok', 'mfa_required'] }), userId: s() }, ['outcome', 'userId']),
    errors: [E.unauth, e(403, 'ACCOUNT_DEACTIVATED', 'The password was right but the account is deactivated. Retry with reactivate: true.'), e(423, 'ACCOUNT_LOCKED', 'Too many failed attempts. Retry after the time in the response.'), E.rate],
    requestExample: { email: 'ada@example.com', password: 'a-long-passphrase-123' },
    responseExample: { data: { outcome: 'ok', userId: 'usr_01J8Z4K3M2' } },
    note: 'Limited to 10 requests per minute per IP.',
  },
  {
    id: 'authLogout', group: 'Authentication', method: 'POST', path: '/auth/logout', success: 204, auth: 'session', permission: null,
    summary: 'End the current session and clear the cookie.',
    errors: [E.unauth],
  },
  {
    id: 'authVerifyEmail', group: 'Authentication', method: 'POST', path: '/auth/verify-email', success: 200, auth: 'none', permission: null,
    summary: 'Confirm an email address with the token from the verification link.',
    body: obj({ token: s('The token from the email link.') }, ['token']),
    response: ok,
    errors: [e(400, 'TOKEN_INVALID', 'The token is not valid.'), e(410, 'TOKEN_EXPIRED', 'The token has expired. Request a new one.')],
  },
  {
    id: 'authOtpVerify', group: 'Authentication', method: 'POST', path: '/auth/otp/verify', success: 200, auth: 'session', permission: null,
    permissionNote: 'A session that has passed the password step.',
    summary: 'Submit a one-time code from an authenticator app, an email, or a recovery code.',
    body: obj({ code: s('Six digits, or a recovery code.') }, ['code']),
    response: ok,
    errors: [E.unauth, E.rate],
  },
  {
    id: 'authPasswordForgot', group: 'Authentication', method: 'POST', path: '/auth/password/forgot', success: 202, auth: 'none', permission: null,
    summary: 'Ask for a password reset email. Always answers 202, whether or not the address has an account.',
    body: obj({ email: s(undefined, { format: 'email' }) }, ['email']),
    response: ok,
    errors: [E.rate],
  },
  {
    id: 'authPasswordReset', group: 'Authentication', method: 'POST', path: '/auth/password/reset', success: 200, auth: 'none', permission: null,
    summary: 'Set a new password with a reset token. Signs out every other session.',
    body: obj({ token: s(), password: s(undefined, { minLength: 12 }) }, ['token', 'password']),
    response: ok,
    errors: [e(400, 'TOKEN_INVALID', 'The token is not valid.'), e(410, 'TOKEN_EXPIRED', 'The token expired (30 minutes).')],
  },

  // ---- Account and organizations
  {
    id: 'getMe', group: 'Account', method: 'GET', path: '/me', success: 200, auth: 'session', permission: null,
    summary: 'The signed-in user.',
    response: UserS,
    errors: [E.unauth],
  },
  {
    id: 'listOrgs', group: 'Organizations', method: 'GET', path: '/orgs', success: 200, auth: 'session', permission: null,
    permissionNote: 'Returns only organizations the caller belongs to.',
    summary: 'List the organizations the caller belongs to.',
    response: arr(OrgS),
    errors: [E.unauth],
  },
  {
    id: 'createOrg', group: 'Organizations', method: 'POST', path: '/orgs', success: 201, auth: 'session', permission: null,
    permissionNote: 'Any signed-in user with a verified email. The caller becomes Owner.',
    summary: 'Create an organization on the Free plan.',
    body: obj({ name: s(undefined, { minLength: 1, maxLength: 60 }), slug: s('Optional. Lowercase, 3 to 40 characters. Derived from the name when omitted.') }, ['name']),
    response: OrgS,
    errors: [e(402, 'LIMIT_EXCEEDED', 'The caller already owns 5 organizations, the maximum.'), E.validation, e(409, 'SLUG_TAKEN', 'That slug is in use.')],
    requestExample: { name: 'Acme Inc', slug: 'acme' },
    responseExample: { data: { id: 'org_01J8Z4K9Q0', slug: 'acme', name: 'Acme Inc', status: 'active', plan: 'free', createdAt: '2026-01-15T09:30:00.000Z' } },
    featured: true,
  },
  {
    id: 'getOrg', group: 'Organizations', method: 'GET', path: '/orgs/{orgId}', success: 200, auth: 'org', permission: null,
    permissionNote: 'Any member. A non-member gets 404, the same as for an organization that does not exist.',
    summary: 'Read one organization.',
    pathParams: [orgId],
    response: OrgS,
    errors: [E.notFound],
  },
  {
    id: 'updateOrg', group: 'Organizations', method: 'PATCH', path: '/orgs/{orgId}', success: 200, auth: 'org', permission: 'org.update',
    summary: 'Rename the organization, or change its slug. Slug changes are rate limited and the old slug redirects for 90 days.',
    pathParams: [orgId],
    body: obj({ name: s(undefined, { minLength: 1, maxLength: 60 }), slug: s() }),
    response: OrgS,
    errors: [E.forbidden, e(409, 'SLUG_TAKEN', 'That slug is in use.'), E.validation, E.archived],
  },
  {
    id: 'archiveOrg', group: 'Organizations', method: 'POST', path: '/orgs/{orgId}/archive', success: 200, auth: 'org', permission: 'org.archive',
    summary: 'Archive the organization. It becomes read-only and its meters freeze.',
    pathParams: [orgId],
    body: obj({ confirmSlug: s('The organization’s slug, typed back as confirmation.') }, ['confirmSlug']),
    response: OrgS,
    errors: [E.forbidden, e(409, 'CONFLICT', 'Already archived.')],
  },
  {
    id: 'restoreOrg', group: 'Organizations', method: 'POST', path: '/orgs/{orgId}/restore', success: 200, auth: 'org', permission: 'org.archive',
    summary: 'Restore an archived organization.',
    pathParams: [orgId],
    response: OrgS,
    errors: [E.forbidden, e(409, 'CONFLICT', 'The organization is not archived.')],
  },

  // ---- Members
  {
    id: 'listMembers', group: 'Members', method: 'GET', path: '/orgs/{orgId}/members', success: 200, auth: 'org', permission: 'members.read',
    summary: 'List members, oldest first.', paginated: true,
    pathParams: [orgId],
    queryParams: [
      limitQ, cursorQ,
      { name: 'role', in: 'query', required: false, description: 'Filter by role key, for example admin.', schema: s() },
      { name: 'status', in: 'query', required: false, description: 'Filter by membership status.', schema: s(undefined, { enum: ['active', 'suspended'] }) },
    ],
    response: arr(MemberS),
    errors: [E.forbidden],
    responseExample: { data: [{ id: 'mem_01J8Z4M2A1', userId: 'usr_01J8Z4K3M2', name: 'Ada Example', email: 'ada@example.com', role: { id: 'role_sys_admin', key: 'admin', name: 'Admin' }, status: 'active', joinedAt: '2026-01-15T09:30:00.000Z' }], meta: { nextCursor: null } },
    featured: true,
  },
  {
    id: 'updateMember', group: 'Members', method: 'PATCH', path: '/orgs/{orgId}/members/{memberId}', success: 200, auth: 'org', permission: 'members.role_change',
    summary: 'Change a member’s role. You cannot assign or change a role ranked above your own.',
    pathParams: [orgId, idParam('memberId', 'Membership id (mem_...).')],
    body: obj({ roleId: s(), expectedVersion: i('Optional. Fails with VERSION_CONFLICT if the member changed since you read it.') }, ['roleId']),
    response: MemberS,
    errors: [E.forbidden, e(409, 'LAST_OWNER', 'An organization needs at least one owner.'), e(403, 'ROLE_CEILING', 'The role is ranked above the caller’s own.')],
  },
  {
    id: 'removeMember', group: 'Members', method: 'DELETE', path: '/orgs/{orgId}/members/{memberId}', success: 204, auth: 'org', permission: 'members.remove',
    summary: 'Remove a member. Their API keys are revoked.',
    pathParams: [orgId, idParam('memberId', 'Membership id (mem_...).')],
    errors: [E.forbidden, e(409, 'LAST_OWNER', 'The last owner cannot be removed.')],
  },

  // ---- Invitations
  {
    id: 'listInvitations', group: 'Invitations', method: 'GET', path: '/orgs/{orgId}/invitations', success: 200, auth: 'org', permission: 'members.invite',
    summary: 'List invitations, newest first.', paginated: true,
    pathParams: [orgId],
    queryParams: [limitQ, cursorQ, { name: 'status', in: 'query', required: false, description: 'Filter by status.', schema: s(undefined, { enum: ['pending', 'accepted', 'revoked', 'expired'] }) }],
    response: arr(InvitationS),
    errors: [E.forbidden],
  },
  {
    id: 'createInvitation', group: 'Invitations', method: 'POST', path: '/orgs/{orgId}/invitations', success: 201, auth: 'org', permission: 'members.invite',
    summary: 'Invite someone by email. The link is valid for 7 days and counts against the member limit while pending.',
    pathParams: [orgId],
    body: obj({ email: s(undefined, { format: 'email' }), roleId: s('Any role ranked at or below the caller’s own.') }, ['email', 'roleId']),
    response: InvitationS,
    errors: [e(402, 'LIMIT_EXCEEDED', 'Members plus pending invitations would exceed the plan.'), e(409, 'PENDING_EXISTS', 'A pending invitation for that email already exists. Resend it.'), e(403, 'ROLE_CEILING', 'The role is ranked above the caller’s own.'), E.validation],
    requestExample: { email: 'grace@example.com', roleId: 'role_sys_member' },
    responseExample: { data: { id: 'inv_01J8Z5A7B3', email: 'grace@example.com', role: { id: 'role_sys_member', name: 'Member' }, status: 'pending', expiresAt: '2026-01-22T09:30:00.000Z', resendCount: 0 } },
    featured: true,
  },
  {
    id: 'resendInvitation', group: 'Invitations', method: 'POST', path: '/orgs/{orgId}/invitations/{id}/resend', success: 200, auth: 'org', permission: 'members.invite',
    summary: 'Send the invitation again. The old link stops working and the 7 days start over.',
    pathParams: [orgId, idParam('id', 'Invitation id (inv_...).')],
    response: InvitationS,
    errors: [e(409, 'INVALID_TRANSITION', 'The invitation is not pending.'), E.rate],
  },
  {
    id: 'revokeInvitation', group: 'Invitations', method: 'DELETE', path: '/orgs/{orgId}/invitations/{id}', success: 204, auth: 'org', permission: 'members.invite',
    summary: 'Withdraw a pending invitation.',
    pathParams: [orgId, idParam('id', 'Invitation id (inv_...).')],
    errors: [e(404, 'NOT_FOUND', 'No pending invitation with that id.')],
  },
  {
    id: 'acceptInvitation', group: 'Invitations', method: 'POST', path: '/invitations/accept', success: 200, auth: 'session', permission: null,
    permissionNote: 'The signed-in user must hold the invited email address.',
    summary: 'Accept an invitation with the token from the link.',
    body: obj({ token: s('The token from the invitation link.') }, ['token']),
    response: obj({ org: OrgS, role: obj({ key: s(), name: s() }) }, ['org']),
    errors: [e(410, 'TOKEN_EXPIRED', 'The invitation expired.'), e(409, 'TOKEN_USED', 'The invitation was already used.'), e(403, 'EMAIL_MISMATCH', 'Signed in with a different email than the one invited.')],
  },

  // ---- Roles
  {
    id: 'listRoles', group: 'Roles', method: 'GET', path: '/orgs/{orgId}/roles', success: 200, auth: 'org', permission: 'members.read',
    summary: 'List the four built-in roles and the organization’s custom roles.',
    pathParams: [orgId],
    response: arr(RoleS),
    errors: [E.forbidden],
  },
  {
    id: 'createRole', group: 'Roles', method: 'POST', path: '/orgs/{orgId}/roles', success: 201, auth: 'org', permission: 'roles.manage',
    summary: 'Create a custom role from a set of permissions. You can only grant permissions you hold.',
    pathParams: [orgId],
    body: obj({ name: s(undefined, { minLength: 1, maxLength: 60 }), description: s(), permissions: arr(s(), 'Permission strings from the platform list.') }, ['name', 'permissions']),
    response: RoleS,
    errors: [E.forbidden, e(409, 'CONFLICT', 'A role with that name exists.'), e(403, 'ROLE_CEILING', 'You tried to grant a permission you do not hold.'), E.validation],
    requestExample: { name: 'Support lead', description: 'Handles customer questions.', permissions: ['members.read', 'boards.read', 'cards.read', 'cards.edit_any', 'inbox.write', 'support.write'] },
    featured: true,
  },
  {
    id: 'setRolePermissions', group: 'Roles', method: 'PUT', path: '/orgs/{orgId}/roles/{roleId}/permissions', success: 200, auth: 'org', permission: 'roles.manage',
    summary: 'Replace the permission set of a custom role.',
    pathParams: [orgId, idParam('roleId', 'Role id (rol_...).')],
    body: obj({ permissions: arr(s()) }, ['permissions']),
    response: RoleS,
    errors: [E.forbidden, e(409, 'SYSTEM_ROLE', 'Built-in roles cannot be edited.'), e(403, 'ROLE_CEILING', 'You tried to add a permission you do not hold.')],
  },

  // ---- Usage and limits
  {
    id: 'getUsage', group: 'Usage and limits', method: 'GET', path: '/orgs/{orgId}/usage', success: 200, auth: 'org', permission: 'usage.read',
    summary: 'Current usage against the plan, for every metric.',
    pathParams: [orgId],
    response: UsageS,
    errors: [E.forbidden],
    responseExample: { data: { plan: 'team', periodStart: '2026-01-01', overLimit: false, meters: [{ metric: 'boards', used: 12, limit: 50, kind: 'hard' }, { metric: 'members', used: 4, limit: 25, kind: 'hard' }, { metric: 'cards', used: 340, limit: 5000, kind: 'hard' }, { metric: 'api_requests', used: 8120, limit: 100000, kind: 'soft' }] } },
    featured: true,
  },
  {
    id: 'recordUsageEvents', group: 'Usage and limits', method: 'POST', path: '/orgs/{orgId}/usage/events', success: 202, auth: 'org', permission: 'usage.read',
    permissionNote: 'API keys carry this scope. No separate write scope exists.',
    summary: 'Record metered usage for the soft api_requests counter. Safe to retry with the same idempotency key.',
    pathParams: [orgId],
    body: obj({ metric: s(undefined, { enum: ['api_requests'] }), quantity: i(undefined, { minimum: 1 }), idempotencyKey: s('Repeating a key does not count twice.') }, ['metric', 'quantity']),
    response: obj({ accepted: b() }, ['accepted']),
    errors: [E.rate, E.validation],
  },
  {
    id: 'checkLimit', group: 'Usage and limits', method: 'POST', path: '/orgs/{orgId}/limits/check', success: 200, auth: 'org', permission: 'usage.read',
    summary: 'Ask whether one more item of a metric fits the plan. Call it before you create the item in your own product.',
    pathParams: [orgId],
    body: obj({ metric: s(undefined, { enum: ['boards', 'members', 'cards', 'api_requests'] }), delta: i('How many you plan to add. Defaults to 1.', { minimum: 1, default: 1 }) }, ['metric']),
    response: obj({ metric: s(), allowed: b(), limit: i(), used: i() }, ['metric', 'allowed', 'limit', 'used']),
    errors: [E.forbidden],
    requestExample: { metric: 'boards' },
    responseExample: { data: { metric: 'boards', allowed: false, limit: 3, used: 3 } },
    note: 'A check is advice. The hard limit is enforced again, under a row lock, when the item is actually created.',
    featured: true,
  },

  // ---- Plans and subscription
  {
    id: 'listPlans', group: 'Plans and billing', method: 'GET', path: '/plans', success: 200, auth: 'none', permission: null,
    summary: 'The plans and their limits. Public, no authentication.',
    response: arr(PlanS),
    errors: [],
    responseExample: { data: [{ key: 'free', name: 'Free', priceCents: 0, limits: { boards: 3, members: 5, cards: 100, api_requests: 1000 } }], meta: { nextCursor: null } },
  },
  {
    id: 'putSubscription', group: 'Plans and billing', method: 'PUT', path: '/orgs/{orgId}/subscription', success: 200, auth: 'org', permission: 'billing.manage',
    summary: 'Move the organization to another plan. Billing is simulated: an invoice is written to a ledger and no money moves.',
    pathParams: [orgId],
    body: obj({ plan: s(undefined, { enum: ['free', 'team', 'scale'] }) }, ['plan']),
    response: SubscriptionS,
    errors: [E.forbidden, e(409, 'INVALID_TRANSITION', 'Already on that plan.')],
    note: 'Downgrading below current usage is allowed. The response lists the metrics now over the limit; data is kept and creates are blocked until usage falls.',
  },

  // ---- API keys
  {
    id: 'listApiKeys', group: 'API keys', method: 'GET', path: '/orgs/{orgId}/api-keys', success: 200, auth: 'org', permission: 'apikeys.manage',
    summary: 'List keys. Only the prefix is shown; secrets are never returned again.',
    pathParams: [orgId],
    response: arr(ApiKeyS),
    errors: [E.forbidden],
  },
  {
    id: 'createApiKey', group: 'API keys', method: 'POST', path: '/orgs/{orgId}/api-keys', success: 201, auth: 'org', permission: 'apikeys.manage',
    permissionNote: 'Needs a signed-in session, not another API key, and a recent sign-in.',
    summary: 'Create a key. The full secret is returned once.',
    pathParams: [orgId],
    body: obj({
      name: s(undefined, { minLength: 1, maxLength: 60 }),
      scopes: arr(s(undefined, { enum: ['usage.read', 'members.read', 'boards.read', 'boards.create', 'cards.read', 'cards.create', 'audit.read'] }), 'At least one. You can only choose scopes you hold.'),
    }, ['name', 'scopes']),
    response: obj({ id: s(), key: s('Shown once: enc_live_<prefix>_<secret>.'), prefix: s() }, ['id', 'key', 'prefix']),
    errors: [E.forbidden, e(403, 'REAUTH_REQUIRED', 'Sign in again to create a key.'), e(402, 'LIMIT_EXCEEDED', 'The organization holds 25 active keys.'), E.validation],
    requestExample: { name: 'Billing sync', scopes: ['usage.read', 'boards.read'] },
    responseExample: { data: { id: 'key_01J8Z6C2D4', key: 'enc_live_k3x9a2bq_EXAMPLEONLY-not-a-real-secret', prefix: 'k3x9a2bq' } },
    featured: true,
  },
  {
    id: 'revokeApiKey', group: 'API keys', method: 'DELETE', path: '/orgs/{orgId}/api-keys/{id}', success: 204, auth: 'org', permission: 'apikeys.manage',
    summary: 'Revoke a key. It stops working immediately.',
    pathParams: [orgId, idParam('id', 'Key id (key_...).')],
    errors: [E.forbidden, e(404, 'NOT_FOUND', 'No active key with that id.')],
  },

  // ---- Audit
  {
    id: 'listAudit', group: 'Audit and isolation', method: 'GET', path: '/orgs/{orgId}/audit', success: 200, auth: 'org', permission: 'audit.read',
    summary: 'The organization’s audit log, newest first.', paginated: true,
    pathParams: [orgId],
    queryParams: [
      limitQ, cursorQ,
      { name: 'action', in: 'query', required: false, description: 'Exact action name, for example plan.changed.', schema: s() },
      { name: 'from', in: 'query', required: false, description: 'Earliest time, inclusive.', schema: dt() },
      { name: 'to', in: 'query', required: false, description: 'Latest time, exclusive.', schema: dt() },
    ],
    response: arr(AuditS),
    errors: [E.forbidden],
  },

  // ---- Isolation
  {
    id: 'startIsolationRun', group: 'Audit and isolation', method: 'POST', path: '/orgs/{orgId}/isolation/runs', success: 202, auth: 'org', permission: 'isolation.run',
    summary: 'Start the cross-tenant probe battery against another organization. Probes never change data. Limited to 10 runs per 10 minutes.',
    pathParams: [orgId],
    body: obj({ againstOrgId: s('A sandbox organization, or one of your own where you may run probes.') }, ['againstOrgId']),
    response: obj({ runId: s() }, ['runId']),
    errors: [E.forbidden, E.rate, E.validation],
  },
  {
    id: 'getIsolationRun', group: 'Audit and isolation', method: 'GET', path: '/orgs/{orgId}/isolation/runs/{runId}', success: 200, auth: 'org', permission: 'isolation.run',
    summary: 'The result of one run, probe by probe.',
    pathParams: [orgId, idParam('runId', 'Run id (run_...).')],
    response: RunS,
    errors: [E.notFound],
  },

  // ---- Stream and health
  {
    id: 'orgEvents', group: 'Streams and health', method: 'GET', path: '/orgs/{orgId}/events', success: 200, auth: 'org', permission: null,
    permissionNote: 'Any member of the organization.',
    summary: 'A server-sent events stream of notifications and usage changes for the organization.',
    pathParams: [orgId],
    errors: [E.unauth],
    note: 'Content-Type is text/event-stream. There is no JSON envelope.',
  },
  {
    id: 'healthz', group: 'Streams and health', method: 'GET', path: '/healthz', success: 200, auth: 'none', permission: null,
    summary: 'Liveness: the process is running.',
    errors: [],
  },
  {
    id: 'readyz', group: 'Streams and health', method: 'GET', path: '/readyz', success: 200, auth: 'none', permission: null,
    summary: 'Readiness: the database answers.',
    errors: [e(503, 'INTERNAL', 'A dependency is not ready.')],
  },

  // ---- Host demo (Boards)
  {
    id: 'listBoards', group: 'Boards (demo host)', method: 'GET', path: '/orgs/{orgId}/boards', success: 200, auth: 'org', permission: 'boards.read',
    summary: 'List boards. Boards is the fictional product that Enclave meters and isolates in this build.', paginated: true,
    pathParams: [orgId],
    queryParams: [limitQ, cursorQ],
    response: arr(BoardS),
    errors: [E.forbidden],
    responseExample: { data: [{ id: 'brd_01J8Z7E5F6', title: 'Launch plan', cardCount: 14, createdAt: '2026-01-16T10:00:00.000Z' }], meta: { nextCursor: null } },
  },
  {
    id: 'createBoard', group: 'Boards (demo host)', method: 'POST', path: '/orgs/{orgId}/boards', success: 201, auth: 'org', permission: 'boards.create',
    summary: 'Create a board. The boards limit is checked and the counter incremented in one transaction.',
    pathParams: [orgId],
    body: obj({ title: s(undefined, { minLength: 1, maxLength: 80 }) }, ['title']),
    response: BoardS,
    errors: [
      e(402, 'LIMIT_EXCEEDED', 'The plan’s board limit is reached. The body carries metric, limit, used and upgradeUrl.'),
      E.forbidden, E.validation, E.archived,
    ],
    requestExample: { title: 'Launch plan' },
    responseExample: { data: { id: 'brd_01J8Z7E5F6', title: 'Launch plan', cardCount: 0, createdAt: '2026-01-16T10:00:00.000Z' } },
    featured: true,
  },
  {
    id: 'getBoard', group: 'Boards (demo host)', method: 'GET', path: '/orgs/{orgId}/boards/{boardId}', success: 200, auth: 'org', permission: 'boards.read',
    summary: 'Get one board with its cards. A board id from another organization answers 404, never 403.',
    pathParams: [orgId, { name: 'boardId', in: 'path', required: true, description: 'Board id, such as brd_01J8Z...', schema: s() }],
    response: obj({ board: BoardS, cards: arr(obj({ id: s(), title: s(), column: s(undefined, { enum: ['todo', 'doing', 'done'] }) })) }),
    errors: [E.forbidden, e(404, 'NOT_FOUND', 'No such board in this organization.')],
  },
  {
    id: 'deleteBoard', group: 'Boards (demo host)', method: 'DELETE', path: '/orgs/{orgId}/boards/{boardId}', success: 204, auth: 'org', permission: 'boards.delete',
    summary: 'Delete a board and its cards. Both counters go down in the same transaction.',
    pathParams: [orgId, { name: 'boardId', in: 'path', required: true, description: 'Board id.', schema: s() }],
    errors: [E.forbidden, E.archived, e(404, 'NOT_FOUND', 'No such board in this organization.')],
  },
  {
    id: 'createCard', group: 'Boards (demo host)', method: 'POST', path: '/orgs/{orgId}/boards/{boardId}/cards', success: 201, auth: 'org', permission: 'cards.create',
    summary: 'Add a card to a board. The cards limit is checked under lock.',
    pathParams: [orgId, { name: 'boardId', in: 'path', required: true, description: 'Board id.', schema: s() }],
    body: obj({ title: s(undefined, { minLength: 1, maxLength: 140 }) }, ['title']),
    errors: [e(402, 'LIMIT_EXCEEDED', 'The plan’s card limit is reached.'), E.forbidden, E.validation, E.archived],
    requestExample: { title: 'Write release notes' },
  },
  {
    id: 'moveCard', group: 'Boards (demo host)', method: 'PATCH', path: '/orgs/{orgId}/boards/{boardId}/cards/{cardId}', success: 200, auth: 'org', permission: null,
    permissionNote: 'cards.edit_any, or cards.edit_own on a card you created.',
    summary: 'Move a card to another column.',
    pathParams: [orgId, { name: 'boardId', in: 'path', required: true, description: 'Board id.', schema: s() }, { name: 'cardId', in: 'path', required: true, description: 'Card id.', schema: s() }],
    body: obj({ column: s(undefined, { enum: ['todo', 'doing', 'done'] }) }, ['column']),
    errors: [E.forbidden, E.validation, E.archived],
    requestExample: { column: 'doing' },
  },
  {
    id: 'deleteCard', group: 'Boards (demo host)', method: 'DELETE', path: '/orgs/{orgId}/boards/{boardId}/cards/{cardId}', success: 204, auth: 'org', permission: 'cards.delete',
    summary: 'Delete a card. Without cards.edit_any you can delete only cards you created.',
    pathParams: [orgId, { name: 'boardId', in: 'path', required: true, description: 'Board id.', schema: s() }, { name: 'cardId', in: 'path', required: true, description: 'Card id.', schema: s() }],
    errors: [E.forbidden, E.archived],
  },
  {
    id: 'getRolePermissions', group: 'Roles', method: 'GET', path: '/orgs/{orgId}/roles/{roleId}/permissions', success: 200, auth: 'org', permission: 'members.read',
    summary: 'List the permissions held by one role.',
    pathParams: [orgId, { name: 'roleId', in: 'path', required: true, description: 'Role id.', schema: s() }],
    errors: [E.forbidden, e(404, 'NOT_FOUND', 'No such role in this organization.')],
  },
  {
    id: 'deleteRole', group: 'Roles', method: 'DELETE', path: '/orgs/{orgId}/roles/{roleId}', success: 204, auth: 'org', permission: 'roles.manage',
    summary: 'Delete a custom role that nobody holds.',
    pathParams: [orgId, { name: 'roleId', in: 'path', required: true, description: 'Role id.', schema: s() }],
    errors: [E.forbidden, e(409, 'SYSTEM_ROLE', 'Built-in roles cannot be deleted.'), e(409, 'CONFLICT', 'The role is still assigned to a member or a pending invitation.')],
  },
  {
    id: 'getSubscription', group: 'Plans and usage', method: 'GET', path: '/orgs/{orgId}/subscription', success: 200, auth: 'org', permission: 'billing.manage',
    summary: 'Read the current subscription: plan, period and whether it ends at period end. Billing is simulated.',
    pathParams: [orgId],
    response: SubscriptionS,
    errors: [E.forbidden],
  },
  {
    id: 'listNotifications', group: 'Notifications', method: 'GET', path: '/orgs/{orgId}/notifications', success: 200, auth: 'session', permission: 'notifications.read',
    permissionNote: 'Session only: notifications belong to the signed-in person, so API keys cannot read them.',
    summary: 'The caller’s own notifications in this organization, newest first.',
    pathParams: [orgId],
    queryParams: [{ name: 'unread', in: 'query', required: false, description: 'Only unread notifications.', schema: s(undefined, { enum: ['true', 'false'] }) }, limitQ],
    errors: [E.forbidden],
  },
  {
    id: 'markNotificationsRead', group: 'Notifications', method: 'POST', path: '/orgs/{orgId}/notifications/read', success: 200, auth: 'session', permission: 'notifications.read',
    summary: 'Mark one notification, or all of yours, as read.',
    pathParams: [orgId],
    body: obj({ id: s('Omit to mark everything read.') }),
    errors: [E.forbidden],
  },
  {
    id: 'sendOtp', group: 'Authentication', method: 'POST', path: '/auth/otp/send', success: 202, auth: 'session', permission: null,
    permissionNote: 'A signed-in session that is waiting for its second factor.',
    summary: 'Email a one-time code as a second factor. Limited to 5 per 10 minutes.',
    errors: [e(401, 'UNAUTHENTICATED', 'No session.'), e(429, 'RATE_LIMITED', 'Too many codes requested.')],
  },
]

export const API_GROUPS: string[] = [...new Set(API_ENDPOINTS.map((x) => x.group))]

export const endpointAnchor = (x: Pick<ApiEndpoint, 'method' | 'path'>) =>
  `${x.method.toLowerCase()}-${x.path.replace(/[{}]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()}`

