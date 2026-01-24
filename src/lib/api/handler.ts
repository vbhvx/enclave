/**
 * The one wrapper every route under src/app/api/v1/** goes through.
 *
 * Responsibilities, in order: request id and client IP, same-origin and rate limiting for auth endpoints,
 * authentication (bearer API key or session cookie), CSRF double-submit for cookie mutations, org resolution
 * from the URL, the route's declared permission, API-key metering, strict zod parsing, and the response
 * envelope / RFC 9457 problem+json mapping.
 *
 * It deliberately never imports next/headers: cookies are read from the Request and written as Set-Cookie
 * headers, so route handlers can be called directly in tests with a plain `Request`.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { DomainError, isDomainError, toProblem } from '@/lib/errors'
import { env, isProd } from '@/lib/env'
import { safeEqual } from '@/lib/crypto'
import { rateLimit, type RateResult } from '@/lib/rate-limit'
import { resolveTenantByApiKey, resolveTenantByOrgId } from '@/lib/tenant'
import type { TenantContext } from '@/lib/context'
import { getSessionUser, type SessionInfo, type User } from '@/modules/identity'
import { checkLimit, periodStart, recordApiRequest } from '@/modules/limits'
import { recordRequestLog, routeTemplate } from '@/modules/analytics'
import { requirePermission, type Permission } from '@/modules/rbac'

// ---------------------------------------------------------------------------------------------- constants

/** Same names as src/lib/server/session.ts (which imports next/headers and cannot be used here). */
export const SESSION_COOKIE = () => (isProd() ? '__Host-enclave_session' : 'enclave_session')
export const CSRF_COOKIE = 'enclave_csrf'
export const CSRF_HEADER = 'x-csrf-token'

const MAX_BODY_BYTES = 1_048_576
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// ---------------------------------------------------------------------------------------------- reply helpers

export interface Reply {
  status: number
  data?: unknown
  meta?: Record<string, unknown>
  headers?: Record<string, string>
  /** A prebuilt response (SSE). Security headers are added to it; the envelope is not applied. */
  raw?: Response
}

export const ok = (data: unknown, o: { status?: number; meta?: Record<string, unknown>; headers?: Record<string, string> } = {}): Reply =>
  ({ status: o.status ?? 200, data, meta: o.meta, headers: o.headers })
export const created = (data: unknown, headers?: Record<string, string>): Reply => ok(data, { status: 201, headers })
export const accepted = (data: unknown, headers?: Record<string, string>): Reply => ok(data, { status: 202, headers })
export const noContent = (): Reply => ({ status: 204 })
/** A list. `nextCursor` is null for services without keyset pagination. */
export const page = (rows: unknown[], nextCursor: string | null = null): Reply => ok(rows, { meta: { nextCursor } })
export const raw = (res: Response): Reply => ({ status: res.status, raw: res })

// ---------------------------------------------------------------------------------------------- shared schemas

/** `?limit=` clamps to 1..100 (the services clamp too). */
export const limitParam = z.coerce.number().int().min(1).transform((n) => Math.min(n, 100)).optional()
export const isoDate = z.string().datetime({ offset: true }).transform((s) => new Date(s))

// ---------------------------------------------------------------------------------------------- types

export type AuthMode =
  /** No authentication (signup, login, plans...). */
  | 'none'
  /** Signed-in session, fully authenticated. */
  | 'session'
  /** Session that may still be waiting for its second factor (otp, logout). */
  | 'pending'
  /** `/orgs/{orgId}/...`: session or API key. */
  | 'org'
  /** `/orgs/{orgId}/...`: session only (per-user data such as notifications and the event stream). */
  | 'org-session'

export interface RouteOptions<BS extends z.ZodType | undefined, QS extends z.ZodType | undefined> {
  auth: AuthMode
  /** Checked with requirePermission before the handler runs (the service checks again). */
  permission?: Permission
  /** For API keys only: a raw key scope that is not a role permission (e.g. `usage.write`); sessions use `permission`. */
  keyScope?: string
  body?: BS
  query?: QS
  /** Auth endpoints: 10/min per IP (fail closed) and a same-origin check; session creation is exempt from CSRF. */
  authFlow?: boolean
  /** Force the CSRF double-submit check on or off (default: on for cookie-authenticated mutations, off for authFlow). */
  csrf?: boolean
  /** Require a verified email (default: true for org routes). */
  verified?: boolean
  /** Allow accounts scheduled for deletion (default false). */
  allowPendingDelete?: boolean
  /** Public cacheable response (GET /plans). */
  publicCache?: string
}

type Infer<S> = S extends z.ZodType ? z.output<S> : undefined

export interface HandlerCtx<B, Q> {
  req: Request
  requestId: string
  ip?: string
  userAgent?: string
  params: Record<string, string>
  body: B
  query: Q
  /** Present for session-authenticated routes (undefined for API keys and public routes). */
  user: User
  session: SessionInfo
  sessionToken: string
  /** Present on org routes. */
  ctx: TenantContext
  via: 'session' | 'api_key' | 'none'
  cookies: { set(name: string, value: string, o?: CookieOptions): void; delete(name: string): void }
}

export interface CookieOptions { httpOnly?: boolean; secure?: boolean; sameSite?: 'lax' | 'strict'; path?: string; maxAge?: number }

type RouteContext = { params: Promise<any> }
interface ApiLogState { orgId?: string; apiKeyId?: string; params?: Record<string, string> }
// Next validates route exports as (req, ctx) with a required second argument.
export type RouteHandler = (req: Request, route: RouteContext) => Promise<Response>

// ---------------------------------------------------------------------------------------------- low-level helpers

export function readCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {}
  const header = req.headers.get('cookie')
  if (!header) return out
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const name = part.slice(0, i).trim()
    if (!name || name in out) continue
    try { out[name] = decodeURIComponent(part.slice(i + 1).trim()) } catch { out[name] = part.slice(i + 1).trim() }
  }
  return out
}

function serializeCookie(name: string, value: string, o: CookieOptions): string {
  let s = `${name}=${encodeURIComponent(value)}; Path=${o.path ?? '/'}`
  if (o.maxAge !== undefined) s += `; Max-Age=${Math.floor(o.maxAge)}`
  if (o.httpOnly) s += '; HttpOnly'
  if (o.secure) s += '; Secure'
  s += `; SameSite=${o.sameSite === 'strict' ? 'Strict' : 'Lax'}`
  return s
}

export const sessionCookieOptions = (): CookieOptions => ({ httpOnly: true, secure: isProd(), sameSite: 'lax', path: '/', maxAge: 30 * 86_400 })

export function clientIp(req: Request): string | undefined {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return fwd || req.headers.get('x-real-ip') || undefined
}

const forbidden = (message: string) => new DomainError('FORBIDDEN', message)

/**
 * Cookie-based requests must come from our own origin. Browsers send `Origin` on every unsafe request (and on
 * cross-origin reads); when it is absent we fall back to Fetch Metadata. Non-browser clients send neither.
 */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin')
  if (origin) {
    let host = ''
    try { host = new URL(origin).host } catch { /* falls through to the rejection below */ }
    const allowed = new Set<string>()
    allowed.add(new URL(req.url).host)
    const h = req.headers.get('host'); if (h) allowed.add(h)
    const xf = req.headers.get('x-forwarded-host'); if (xf) allowed.add(xf)
    try { allowed.add(new URL(env().APP_URL).host) } catch { /* APP_URL is validated by env() */ }
    if (!host || !allowed.has(host)) throw forbidden('Cross-origin requests are not allowed.')
    return
  }
  const site = req.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') throw forbidden('Cross-origin requests are not allowed.')
}

function assertCsrf(req: Request, cookies: Record<string, string>) {
  const cookie = cookies[CSRF_COOKIE]
  const header = req.headers.get(CSRF_HEADER)
  if (!cookie || !header || !safeEqual(cookie, header)) {
    throw forbidden('CSRF token missing or invalid. Send the enclave_csrf cookie value in the X-CSRF-Token header.')
  }
}

/** Zod issues -> one 422 whose `field` names the first offender (unknown fields included) and `errors` lists all. */
export function zodToDomain(err: z.ZodError, what: 'body' | 'query'): DomainError {
  const errors: { field: string; message: string }[] = []
  for (const i of err.issues as any[]) {
    if (i.code === 'unrecognized_keys') {
      for (const k of i.keys as string[]) errors.push({ field: [...i.path, k].join('.'), message: `Unknown field "${[...i.path, k].join('.')}".` })
      continue
    }
    const field = (i.path as PropertyKey[]).map(String).join('.')
    const msg = /received undefined/.test(i.message) ? 'This field is required.' : i.message
    errors.push({ field: field || what, message: msg })
  }
  const first = errors[0] ?? { field: what, message: 'Invalid request.' }
  return new DomainError('VALIDATION', first.field === what ? first.message : `${first.field}: ${first.message}`, { field: first.field, errors })
}

/** 429 with code LIMIT_EXCEEDED for the soft monthly api_requests quota (the domain mapping would say 402). */
class ApiQuotaError extends DomainError {
  constructor(limit: number, used: number, orgSlug: string) {
    super('LIMIT_EXCEEDED', `Your plan allows ${limit} API requests per month; ${used} used.`, {
      metric: 'api_requests', limit, used, upgradeUrl: `/app/${orgSlug}/settings/subscription`,
    })
    Object.defineProperty(this, 'status', { value: 429 })
  }
}

// ---------------------------------------------------------------------------------------------- response building

interface Finish {
  requestId: string
  authenticated: boolean
  cookieOps: string[]
  rl: RateResult | null
  extraHeaders: Headers
  publicCache?: string
  authFlow?: boolean
}

function decorate(h: Headers, f: Finish) {
  h.set('X-Request-Id', f.requestId)
  h.set('X-Content-Type-Options', 'nosniff')
  if (!h.has('Cache-Control')) h.set('Cache-Control', f.publicCache && !f.authenticated ? f.publicCache : 'private, no-store')
  if (f.rl) {
    h.set('RateLimit-Limit', String(f.rl.limit))
    h.set('RateLimit-Remaining', String(f.rl.remaining))
    h.set('RateLimit-Reset', String(f.rl.resetSeconds))
  }
  f.extraHeaders.forEach((v, k) => h.set(k, v))
  for (const c of f.cookieOps) h.append('Set-Cookie', c)
}

function jsonResponse(status: number, body: unknown, f: Finish, contentType = 'application/json; charset=utf-8'): Response {
  const h = new Headers({ 'Content-Type': contentType })
  decorate(h, f)
  return new Response(status === 204 || status === 304 ? null : JSON.stringify(body), { status, headers: h })
}

function problemResponse(e: unknown, f: Finish, req: Request): Response {
  const { status, body } = toProblem(e, f.requestId)
  if (status >= 500) console.error('[api] unhandled error', { requestId: f.requestId, method: req.method, path: new URL(req.url).pathname }, e)
  const retry = isDomainError(e) && typeof e.extra.retryAfter === 'number' ? Math.max(1, Math.ceil(e.extra.retryAfter)) : undefined
  if (retry !== undefined) f.extraHeaders.set('Retry-After', String(retry))
  if (status === 429 && f.rl) f.rl = { ...f.rl, remaining: 0 }
  if (status === 401 && !f.authFlow) f.extraHeaders.set('WWW-Authenticate', 'Bearer realm="enclave"')
  return jsonResponse(status, body, { ...f, authenticated: true }, 'application/problem+json; charset=utf-8')
}

/** For routes outside handle() (healthz, jobs, webhooks): same problem+json shape. */
export function problem(e: unknown, req: Request, requestId = req.headers.get('x-request-id') ?? randomUUID()): Response {
  return problemResponse(e, { requestId, authenticated: true, cookieOps: [], rl: null, extraHeaders: new Headers() }, req)
}

// ---------------------------------------------------------------------------------------------- the wrapper

export function handle<BS extends z.ZodType | undefined = undefined, QS extends z.ZodType | undefined = undefined>(
  opts: RouteOptions<BS, QS>,
  fn: (c: HandlerCtx<Infer<BS>, Infer<QS>>) => Promise<Reply>,
): RouteHandler {
  return async (req, route) => {
    // API-key requests on org routes are written to the request log once the response exists. The write is fire
    // and forget: it can never delay or fail the request, and only the route template, method, status and time are kept.
    const started = performance.now()
    const logState: ApiLogState = {}
    const res = await handleRequest(req, route, logState)
    if (logState.orgId) {
      void recordRequestLog({
        orgId: logState.orgId, apiKeyId: logState.apiKeyId ?? null, method: req.method.toUpperCase(),
        route: routeTemplate(new URL(req.url).pathname, logState.params ?? {}), status: res.status, durationMs: performance.now() - started,
      }).catch(() => {})
    }
    return res
  }

  async function handleRequest(req: Request, route: RouteContext, logState: ApiLogState): Promise<Response> {
    const requestId = req.headers.get('x-request-id') || randomUUID()
    const f: Finish = { requestId, authenticated: false, cookieOps: [], rl: null, extraHeaders: new Headers(), publicCache: opts.publicCache, authFlow: opts.authFlow }
    const ip = clientIp(req)
    const userAgent = req.headers.get('user-agent') ?? undefined
    const meta = { requestId, ip }
    const method = req.method.toUpperCase()
    const unsafe = !SAFE_METHODS.has(method)
    const cookies = readCookies(req)

    /** Counts a request against a window; records the numbers for the RateLimit-* headers. */
    const limit = async (scope: string, id: string, max: number, windowSec: number, o: { failOpen?: boolean } = {}) => {
      const r = await rateLimit(scope, id, max, windowSec, o)
      f.rl = r
      if (!r.allowed) throw new DomainError('RATE_LIMITED', 'Too many requests. Try again shortly.', { retryAfter: r.resetSeconds })
    }

    try {
      const params: Record<string, string> = {}
      for (const [k, v] of Object.entries((await route?.params) ?? {})) if (typeof v === 'string') params[k] = v
      logState.params = params

      // 1. Auth endpoints: origin check, then 10/min per IP, failing closed when the store is down.
      if (opts.authFlow) {
        assertSameOrigin(req)
        await limit('api-auth', ip ?? 'unknown', 10, 60, { failOpen: false })
      }

      // 2. Authentication.
      let user: User | undefined
      let session: SessionInfo | undefined
      let sessionToken = ''
      let tenant: TenantContext | undefined
      let via: 'session' | 'api_key' | 'none' = 'none'
      const isOrg = opts.auth === 'org' || opts.auth === 'org-session'

      if (opts.auth !== 'none') {
        const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
        if (bearer) {
          if (opts.auth !== 'org') throw new DomainError('UNAUTHENTICATED', 'This endpoint requires a signed-in session; API keys are not accepted.')
          tenant = await resolveTenantByApiKey(bearer, meta)
          via = 'api_key'
          f.authenticated = true
          if (isOrg) { logState.orgId = tenant.orgId; logState.apiKeyId = tenant.apiKeyId }
          await limit('api-key', tenant.apiKeyId!, 600, 60) // 600/min per key
          // Metering: the soft monthly quota (eventually consistent). Counted after the throttle so rejected requests are free.
          await recordApiRequest(tenant.orgId)
          const q = await checkLimit(tenant, 'api_requests', 0)
          if (!q.allowed) {
            f.extraHeaders.set('Retry-After', String(Math.max(1, Math.ceil((Date.parse(nextPeriod()) - Date.now()) / 1000))))
            throw new ApiQuotaError(q.limit, q.used, tenant.orgSlug)
          }
        } else {
          // Cookie-authenticated: must be same-origin.
          if (cookies[SESSION_COOKIE()] || unsafe) assertSameOrigin(req)
          sessionToken = cookies[SESSION_COOKIE()] ?? ''
          const auth = await getSessionUser(sessionToken || undefined)
          if (!auth) throw new DomainError('UNAUTHENTICATED', 'Sign in to continue.')
          user = auth.user
          session = auth.session
          via = 'session'
          f.authenticated = true
          if (session.mfaPending && opts.auth !== 'pending') throw new DomainError('OTP_REQUIRED', 'Enter your verification code to finish signing in.')
          if (user.status === 'pending_delete' && !opts.allowPendingDelete) throw new DomainError('FORBIDDEN', 'This account is scheduled for deletion. Cancel the deletion to continue.')
          const needVerified = opts.verified ?? isOrg
          if (needVerified && !user.emailVerified) throw new DomainError('EMAIL_NOT_VERIFIED', 'Verify your email address to continue.')
          if (unsafe && (opts.csrf ?? !opts.authFlow)) assertCsrf(req, cookies)
          if (unsafe && !opts.authFlow) await limit('api-session', session.id, 120, 60) // 120/min per session for mutations
        }
      }

      // 3. Org from the URL (never from the body). Non-members and missing orgs are the same 404.
      if (isOrg) {
        const orgId = params.orgId
        if (!orgId) throw new DomainError('NOT_FOUND', 'Organization not found')
        if (via === 'session') {
          const r = await resolveTenantByOrgId(user!.id, orgId, meta)
          if (r.kind !== 'ok') throw new DomainError('NOT_FOUND', 'Organization not found')
          tenant = r.ctx
        } else if (tenant!.orgId !== orgId) {
          throw new DomainError('NOT_FOUND', 'Organization not found')
        }
        // 4. Permission, declared per route.
        if (via === 'api_key' && opts.keyScope) {
          if (!tenant!.apiKeyScopes?.has(opts.keyScope)) throw new DomainError('FORBIDDEN', `This API key needs the ${opts.keyScope} scope.`, { permission: opts.keyScope })
        } else if (opts.permission) requirePermission(tenant!, opts.permission)
      }

      // 5. Strict input parsing.
      let body: unknown
      if (opts.body) {
        const len = Number(req.headers.get('content-length') ?? 0)
        if (len > MAX_BODY_BYTES) throw new DomainError('VALIDATION', 'Request body is too large.')
        const text = await req.text()
        if (text.length > MAX_BODY_BYTES) throw new DomainError('VALIDATION', 'Request body is too large.')
        let json: unknown = {}
        if (text.trim()) {
          if (!/\bjson\b/i.test(req.headers.get('content-type') ?? '')) throw new DomainError('VALIDATION', 'Send the body as JSON with Content-Type: application/json.')
          try { json = JSON.parse(text) } catch { throw new DomainError('VALIDATION', 'Request body is not valid JSON.') }
        }
        const parsed = opts.body.safeParse(json)
        if (!parsed.success) throw zodToDomain(parsed.error, 'body')
        body = parsed.data
      }
      let query: unknown
      if (opts.query) {
        const parsed = opts.query.safeParse(Object.fromEntries(new URL(req.url).searchParams))
        if (!parsed.success) throw zodToDomain(parsed.error, 'query')
        query = parsed.data
      }

      // 6. The route itself.
      const cookieOps = f.cookieOps
      const reply = await fn({
        req, requestId, ip, userAgent, params, body: body as Infer<BS>, query: query as Infer<QS>,
        user: user as User, session: session as SessionInfo, sessionToken, ctx: tenant as TenantContext, via,
        cookies: {
          set: (name, value, o = {}) => { cookieOps.push(serializeCookie(name, value, o)); f.authenticated = true },
          delete: (name) => { cookieOps.push(serializeCookie(name, '', { path: '/', maxAge: 0, httpOnly: name !== CSRF_COOKIE, secure: isProd() })); f.authenticated = true },
        },
      })

      // Browsers need a CSRF token cookie for later mutations; mint one unless the edge middleware (which marks its
      // requests with x-nonce) is already setting it on this response.
      if (via !== 'api_key' && !cookies[CSRF_COOKIE] && !req.headers.has('x-nonce') && (opts.auth !== 'none' || opts.authFlow)) {
        f.cookieOps.push(serializeCookie(CSRF_COOKIE, randomBytes(16).toString('hex'), { sameSite: 'lax', secure: isProd(), path: '/' }))
      }
      if (reply.headers) for (const [k, v] of Object.entries(reply.headers)) f.extraHeaders.set(k, v)
      if (reply.raw) {
        const h = new Headers(reply.raw.headers)
        decorate(h, f)
        return new Response(reply.raw.body, { status: reply.raw.status, headers: h })
      }
      if (reply.status === 204) return jsonResponse(204, null, f)
      return jsonResponse(reply.status, { data: reply.data ?? null, ...(reply.meta ? { meta: reply.meta } : {}) }, f)
    } catch (e) {
      return problemResponse(e instanceof z.ZodError ? zodToDomain(e, 'body') : e, f, req)
    }
  }
}

function nextPeriod(): string {
  const d = new Date(`${periodStart()}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + 1)
  return d.toISOString()
}
