export type ErrorCode =
  | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION' | 'CONFLICT' | 'RATE_LIMITED'
  | 'LIMIT_EXCEEDED' | 'LAST_OWNER' | 'ROLE_CEILING' | 'ORG_ARCHIVED' | 'SLUG_TAKEN' | 'SLUG_RESERVED'
  | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_USED' | 'EMAIL_MISMATCH' | 'ACCOUNT_LOCKED'
  | 'REAUTH_REQUIRED' | 'VERSION_CONFLICT' | 'SYSTEM_ROLE' | 'PENDING_EXISTS' | 'INVALID_TRANSITION'
  | 'EMAIL_NOT_VERIFIED' | 'OTP_REQUIRED' | 'ACCOUNT_DEACTIVATED' | 'PASSWORD_REQUIRED' | 'INTERNAL'

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION: 422, CONFLICT: 409, RATE_LIMITED: 429,
  LIMIT_EXCEEDED: 402, LAST_OWNER: 409, ROLE_CEILING: 403, ORG_ARCHIVED: 409, SLUG_TAKEN: 409, SLUG_RESERVED: 422,
  TOKEN_INVALID: 400, TOKEN_EXPIRED: 410, TOKEN_USED: 409, EMAIL_MISMATCH: 403, ACCOUNT_LOCKED: 423,
  REAUTH_REQUIRED: 403, VERSION_CONFLICT: 409, SYSTEM_ROLE: 409, PENDING_EXISTS: 409, INVALID_TRANSITION: 409,
  EMAIL_NOT_VERIFIED: 403, OTP_REQUIRED: 401, ACCOUNT_DEACTIVATED: 403, PASSWORD_REQUIRED: 403, INTERNAL: 500,
}

export class DomainError extends Error {
  readonly status: number
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'DomainError'
    this.status = STATUS[code]
  }
}

export const isDomainError = (e: unknown): e is DomainError => e instanceof DomainError

export const limitExceeded = (metric: string, limit: number, used: number, orgSlug?: string) =>
  new DomainError('LIMIT_EXCEEDED', `Your plan allows ${limit} ${metric.replace('_', ' ')}; ${used} in use.`, {
    metric, limit, used, upgradeUrl: orgSlug ? `/app/${orgSlug}/settings/subscription` : undefined,
  })

/** RFC 9457 problem+json body. Unexpected errors expose only the request id. */
export function toProblem(e: unknown, requestId: string) {
  if (isDomainError(e)) {
    return {
      status: e.status,
      body: { type: `https://enclave.example/problems/${e.code.toLowerCase()}`, title: e.message, status: e.status, detail: e.message, code: e.code, requestId, ...e.extra },
    }
  }
  return {
    status: 500,
    body: { type: 'https://enclave.example/problems/internal', title: 'Internal error', status: 500, code: 'INTERNAL', requestId },
  }
}
