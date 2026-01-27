import { withGlobalTx } from '@/lib/db'
import { createSession, type User } from '@/modules/identity'
import { createApiKey } from '@/modules/apikeys'
import type { TenantContext } from '@/lib/context'
import { makeUser, uniq } from '../helpers'

export type Route = (req: Request, route: { params: Promise<any> }) => Promise<Response>

export interface Actor { user: User; cookie: string; csrf: string }

let ipCounter = 0
/** A fresh client IP per call so per-IP auth rate limits never leak between tests. */
export const freshIp = () => `10.${(Date.now() >> 8) % 250}.${(ipCounter >> 8) % 250}.${(ipCounter++ % 250) + 1}`

/** A real session row (what the login route would create) plus the cookies a browser would send. */
export async function actorFor(user: User, opts: { mfaPending?: boolean } = {}): Promise<Actor> {
  const s = await withGlobalTx((tx) => createSession(tx, user.id, { ip: '127.0.0.1' }, opts))
  const csrf = uniq('csrf')
  return { user, cookie: `enclave_session=${s.token}; enclave_csrf=${csrf}`, csrf }
}

export async function newActor(opts: { verified?: boolean } = {}): Promise<Actor> {
  return actorFor(await makeUser({ verified: opts.verified }))
}

export interface CallOpts {
  method?: string
  body?: unknown
  /** Raw string body (for malformed JSON). */
  rawBody?: string
  as?: Actor
  /** Send the X-CSRF-Token header (default true for cookie-authenticated unsafe requests). */
  csrf?: boolean | string
  bearer?: string
  params?: Record<string, string>
  headers?: Record<string, string>
  ip?: string
  query?: Record<string, string | number | undefined>
}

export interface Result<T = any> { status: number; json: T; headers: Headers; res: Response; text: string }

export async function call(handler: Route, path: string, o: CallOpts = {}): Promise<Result> {
  const method = (o.method ?? (o.body !== undefined || o.rawBody !== undefined ? 'POST' : 'GET')).toUpperCase()
  const url = new URL(`http://localhost:3000${path}`)
  for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v))
  const headers = new Headers({ 'x-forwarded-for': o.ip ?? freshIp(), ...o.headers })
  if (o.as) headers.set('cookie', o.as.cookie)
  if (o.bearer) headers.set('authorization', `Bearer ${o.bearer}`)
  const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(method)
  if (o.as && unsafe && o.csrf !== false) headers.set('x-csrf-token', typeof o.csrf === 'string' ? o.csrf : o.as.csrf)
  let body: string | undefined
  if (o.rawBody !== undefined) body = o.rawBody
  else if (o.body !== undefined) body = JSON.stringify(o.body)
  if (body !== undefined) headers.set('content-type', 'application/json')
  const res = await handler(new Request(url, { method, headers, body }), { params: Promise.resolve(o.params ?? {}) })
  const text = await res.text()
  let json: any = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, json, headers: res.headers, res, text }
}

/** Creates an API key through the service (what the console does) and returns the one-time secret. */
export async function makeKey(ctx: TenantContext, scopes: string[], name = 'test key') {
  return (await createApiKey(ctx, { name, scopes })).key
}

export const setCookies = (r: Result) => r.res.headers.getSetCookie()
