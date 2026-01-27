import { describe, expect, it } from 'vitest'
import { call, actorFor, freshIp, newActor, setCookies } from './helpers'
import { makeUser, PASSWORD, uniq, sql } from '../helpers'
import * as signup from '@/app/api/v1/auth/signup/route'
import * as login from '@/app/api/v1/auth/login/route'
import * as logout from '@/app/api/v1/auth/logout/route'
import * as verifyEmail from '@/app/api/v1/auth/verify-email/route'
import * as otp from '@/app/api/v1/auth/otp/verify/route'
import * as forgot from '@/app/api/v1/auth/password/forgot/route'
import * as reset from '@/app/api/v1/auth/password/reset/route'
import * as me from '@/app/api/v1/me/route'
import * as plans from '@/app/api/v1/plans/route'
import { withGlobalTx } from '@/lib/db'

const email = () => `${uniq('api')}@example.test`

describe('problem+json', () => {
  it('401 has the RFC 9457 shape with a request id', async () => {
    const r = await call(me.GET, '/api/v1/me', { headers: { 'x-request-id': 'req-123' } })
    expect(r.status).toBe(401)
    expect(r.headers.get('content-type')).toContain('application/problem+json')
    expect(r.json).toMatchObject({ status: 401, code: 'UNAUTHENTICATED', requestId: 'req-123', type: expect.stringContaining('problems/unauthenticated'), title: expect.any(String), detail: expect.any(String) })
    expect(r.headers.get('x-request-id')).toBe('req-123')
    expect(r.headers.get('cache-control')).toBe('private, no-store')
  })

  it('unexpected errors expose only the request id', async () => {
    // a body that is valid JSON but makes the service blow up is hard to fake; use an unreadable route param instead
    const { problem } = await import('@/lib/api/handler')
    const orig = console.error
    console.error = () => {}
    try {
      const res = problem(new Error('secret db detail'), new Request('http://localhost/x'), 'req-500')
      const body = await res.json()
      expect(res.status).toBe(500)
      expect(body).toEqual({ type: expect.any(String), title: 'Internal error', status: 500, code: 'INTERNAL', requestId: 'req-500' })
    } finally { console.error = orig }
  })
})

describe('signup, login, logout', () => {
  it('signup returns 201, sets an HttpOnly session cookie and a CSRF cookie', async () => {
    const r = await call(signup.POST, '/api/v1/auth/signup', { body: { email: email(), password: PASSWORD, displayName: 'Api User' } })
    expect(r.status).toBe(201)
    expect(r.json.data.emailVerified).toBe(false)
    const cookies = setCookies(r)
    expect(cookies.find((c) => c.startsWith('enclave_session='))).toMatch(/HttpOnly/)
    expect(cookies.find((c) => c.startsWith('enclave_session='))).toMatch(/SameSite=Lax/)
    expect(cookies.some((c) => c.startsWith('enclave_csrf='))).toBe(true)
    expect(r.headers.get('cache-control')).toBe('private, no-store')
  })

  it('signup with an existing email is 409 CONFLICT; a weak password is 422 with the field', async () => {
    const u = await makeUser()
    const dupe = await call(signup.POST, '/api/v1/auth/signup', { body: { email: u.email, password: PASSWORD, displayName: 'X' } })
    expect(dupe.status).toBe(409)
    expect(dupe.json.code).toBe('CONFLICT')
    const weak = await call(signup.POST, '/api/v1/auth/signup', { body: { email: email(), password: 'short', displayName: 'X' } })
    expect(weak.status).toBe(422)
    expect(weak.json).toMatchObject({ code: 'VALIDATION', field: 'password' })
  })

  it('rejects unknown body fields with 422 naming the field', async () => {
    const r = await call(signup.POST, '/api/v1/auth/signup', { body: { email: email(), password: PASSWORD, displayName: 'X', isAdmin: true } })
    expect(r.status).toBe(422)
    expect(r.json).toMatchObject({ code: 'VALIDATION', field: 'isAdmin' })
    expect(r.json.errors[0].message).toContain('isAdmin')
  })

  it('rejects malformed JSON and a missing required field', async () => {
    const bad = await call(login.POST, '/api/v1/auth/login', { rawBody: '{nope' })
    expect(bad.status).toBe(422)
    const missing = await call(login.POST, '/api/v1/auth/login', { body: { email: 'a@b.co' } })
    expect(missing.json).toMatchObject({ status: 422, field: 'password' })
  })

  it('login sets the cookie; wrong password is a generic 401', async () => {
    const u = await makeUser()
    const ok = await call(login.POST, '/api/v1/auth/login', { body: { email: u.email, password: PASSWORD } })
    expect(ok.status).toBe(200)
    expect(ok.json.data).toMatchObject({ outcome: 'ok', userId: u.id })
    expect(setCookies(ok).some((c) => c.startsWith('enclave_session='))).toBe(true)
    const bad = await call(login.POST, '/api/v1/auth/login', { body: { email: u.email, password: 'wrong password here' } })
    expect(bad.status).toBe(401)
    expect(bad.json.code).toBe('UNAUTHENTICATED')
    expect(setCookies(bad)).toEqual([])
  })

  it('auth endpoints refuse a cross-origin browser request', async () => {
    const u = await makeUser()
    const r = await call(login.POST, '/api/v1/auth/login', { body: { email: u.email, password: PASSWORD }, headers: { origin: 'https://evil.example' } })
    expect(r.status).toBe(403)
    expect(r.json.code).toBe('FORBIDDEN')
    const same = await call(login.POST, '/api/v1/auth/login', { body: { email: u.email, password: PASSWORD }, headers: { origin: 'http://localhost:3000' } })
    expect(same.status).toBe(200)
  })

  it('logout needs the session and the CSRF header, then returns 204 and clears the cookie', async () => {
    const a = await newActor()
    expect((await call(logout.POST, '/api/v1/auth/logout')).status).toBe(401)
    const noCsrf = await call(logout.POST, '/api/v1/auth/logout', { method: 'POST', as: a, csrf: false })
    expect(noCsrf.status).toBe(403)
    const ok = await call(logout.POST, '/api/v1/auth/logout', { method: 'POST', as: a })
    expect(ok.status).toBe(204)
    expect(setCookies(ok).find((c) => c.startsWith('enclave_session='))).toMatch(/Max-Age=0/)
    // the session is really gone
    expect((await call(me.GET, '/api/v1/me', { as: a })).status).toBe(401)
  })

  it('GET /me returns the user and their orgs; a pending-MFA session is refused', async () => {
    const a = await newActor()
    const r = await call(me.GET, '/api/v1/me', { as: a })
    expect(r.status).toBe(200)
    expect(r.json.data.user).toMatchObject({ id: a.user.id, email: a.user.email, emailVerified: true })
    expect(r.json.data.user).not.toHaveProperty('passwordHash')
    expect(Array.isArray(r.json.data.orgs)).toBe(true)
    const pending = await actorFor(a.user, { mfaPending: true })
    const denied = await call(me.GET, '/api/v1/me', { as: pending })
    expect(denied.status).toBe(401)
    expect(denied.json.code).toBe('OTP_REQUIRED')
  })
})

describe('verification, otp and password reset', () => {
  it('verify-email maps token errors to 400', async () => {
    const r = await call(verifyEmail.POST, '/api/v1/auth/verify-email', { body: { token: 'not-a-real-token' } })
    expect(r.status).toBe(400)
    expect(r.json.code).toBe('TOKEN_INVALID')
  })

  it('verify-email works with a token from the dev inbox', async () => {
    const e = email()
    const s = await call(signup.POST, '/api/v1/auth/signup', { body: { email: e, password: PASSWORD, displayName: 'V' } })
    expect(s.status).toBe(201)
    const { drainAll } = await import('../helpers')
    await drainAll()
    const mail = (await sql(`SELECT link FROM dev_mail WHERE to_email = $1 ORDER BY created_at DESC LIMIT 1`, [e]))[0]
    const token = new URL(mail.link).searchParams.get('token')!
    const r = await call(verifyEmail.POST, '/api/v1/auth/verify-email', { body: { token } })
    expect(r.status).toBe(200)
    const again = await call(verifyEmail.POST, '/api/v1/auth/verify-email', { body: { token } })
    expect(again.status).toBe(409)
  })

  it('otp/verify rejects a wrong code with 401 for a pending session', async () => {
    const u = await makeUser()
    await withGlobalTx((tx) => tx.query(`UPDATE users SET email_otp_enabled = true WHERE id = $1`, [u.id]))
    const pending = await actorFor(u, { mfaPending: true })
    const r = await call(otp.POST, '/api/v1/auth/otp/verify', { as: pending, body: { method: 'email', code: '000000' } })
    expect(r.status).toBe(401)
    const bad = await call(otp.POST, '/api/v1/auth/otp/verify', { as: pending, body: { method: 'sms', code: '1' } })
    expect(bad.status).toBe(422)
  })

  it('password/forgot is always 202, for unknown and known addresses', async () => {
    const u = await makeUser()
    const known = await call(forgot.POST, '/api/v1/auth/password/forgot', { body: { email: u.email } })
    const unknown = await call(forgot.POST, '/api/v1/auth/password/forgot', { body: { email: email() } })
    expect(known.status).toBe(202)
    expect(unknown.status).toBe(202)
    expect(unknown.json).toEqual(known.json)
  })

  it('password/reset rejects an unknown token with 400', async () => {
    const r = await call(reset.POST, '/api/v1/auth/password/reset', { body: { token: 'nope', password: PASSWORD } })
    expect(r.status).toBe(400)
  })
})

describe('rate limiting', () => {
  it('limits auth endpoints to 10/min per IP with RateLimit headers and Retry-After', async () => {
    const ip = freshIp()
    let last
    for (let i = 0; i < 10; i++) last = await call(forgot.POST, '/api/v1/auth/password/forgot', { body: { email: email() }, ip })
    expect(last!.status).toBe(202)
    expect(last!.headers.get('ratelimit-limit')).toBe('10')
    expect(Number(last!.headers.get('ratelimit-remaining'))).toBeLessThan(2)
    const blocked = await call(forgot.POST, '/api/v1/auth/password/forgot', { body: { email: email() }, ip })
    expect(blocked.status).toBe(429)
    expect(blocked.json.code).toBe('RATE_LIMITED')
    expect(blocked.headers.get('retry-after')).toMatch(/^\d+$/)
    expect(blocked.headers.get('ratelimit-remaining')).toBe('0')
    expect(blocked.headers.get('ratelimit-reset')).toMatch(/^\d+$/)
  })
})

describe('plans', () => {
  it('GET /plans is public, cacheable and uses the envelope', async () => {
    const r = await call(plans.GET, '/api/v1/plans')
    expect(r.status).toBe(200)
    expect(r.json.data.map((p: any) => p.key)).toEqual(['free', 'team', 'scale'])
    expect(r.json.meta).toEqual({ nextCursor: null })
    expect(r.headers.get('cache-control')).toContain('public')
  })
})
