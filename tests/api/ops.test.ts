import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  process.env.CRON_SECRET = 'cron-secret-for-tests-0123456789'
  process.env.RESEND_WEBHOOK_SECRET = 'whsec_' + Buffer.from('webhook-secret-for-tests-0123456789').toString('base64')
})

import { createHmac } from 'node:crypto'
import { signSvix, verifySvix } from '@/lib/api/svix'
import * as healthz from '@/app/healthz/route'
import * as readyz from '@/app/readyz/route'
import * as jobs from '@/app/api/internal/jobs/route'
import * as resend from '@/app/api/webhooks/resend/route'
import { sql } from '../helpers'

const SECRET = process.env.RESEND_WEBHOOK_SECRET!
const CRON = process.env.CRON_SECRET!

describe('health', () => {
  it('/healthz is a cheap 200', async () => {
    const r = healthz.GET()
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ status: 'ok' })
    expect(r.headers.get('cache-control')).toBe('no-store')
  })

  it('/readyz checks the database, key-value store and queue, and lists failures with 503', async () => {
    const ok = await readyz.GET()
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ status: 'ok' })
    // a job that has been due for over 10 minutes means the worker is not draining
    await sql(`INSERT INTO outbox (id, topic, org_id, payload, available_at) VALUES ('obx_stale_test', 'event', NULL, '{"name":"x","orgId":"o","data":{}}', now() - interval '30 minutes')`)
    try {
      const bad = await readyz.GET()
      expect(bad.status).toBe(503)
      expect(await bad.json()).toEqual({ status: 'unavailable', failing: ['queue'] })
    } finally { await sql(`DELETE FROM outbox WHERE id = 'obx_stale_test'`) }
  })
})

describe('/api/internal/jobs', () => {
  const req = (init: { auth?: string; method?: string; q?: string } = {}) =>
    new Request(`http://localhost:3000/api/internal/jobs${init.q ?? '?job=hourly'}`, { method: init.method ?? 'GET', headers: init.auth ? { authorization: init.auth } : {} })

  it('rejects missing and wrong secrets with 401', async () => {
    expect((await jobs.GET(req())).status).toBe(401)
    expect((await jobs.GET(req({ auth: 'Bearer wrong' }))).status).toBe(401)
    const r = await jobs.POST(req({ auth: `Bearer ${CRON}x`, method: 'POST' }))
    expect(r.status).toBe(401)
    expect((await r.json()).code).toBe('UNAUTHENTICATED')
  })

  it('runs the requested job group for GET and POST', async () => {
    const h = await jobs.GET(req({ auth: `Bearer ${CRON}` }))
    expect(h.status).toBe(200)
    expect((await h.json()).data).toMatchObject({ job: 'hourly', reports: [{ job: 'invitations.expire' }] })
    const m = await jobs.POST(req({ auth: `Bearer ${CRON}`, method: 'POST', q: '?job=minute' }))
    expect((await m.json()).data.reports.map((x: any) => x.job)).toEqual(['outbox.drain', 'usage.flush_api_counters'])
  })

  it('validates ?job=', async () => {
    const r = await jobs.GET(req({ auth: `Bearer ${CRON}`, q: '?job=weekly' }))
    expect(r.status).toBe(422)
    expect((await jobs.GET(req({ auth: `Bearer ${CRON}`, q: '' }))).status).toBe(422)
  })
})

describe('/api/webhooks/resend', () => {
  const body = JSON.stringify({ type: 'email.bounced', data: { to: ['Someone@Example.org'], email_id: 'e1' } })
  const post = (b: string, h: Record<string, string>) => resend.POST(new Request('http://localhost:3000/api/webhooks/resend', { method: 'POST', body: b, headers: h }))
  const signed = (b: string, o: { id?: string; ts?: number } = {}) => {
    const id = o.id ?? 'msg_1'; const ts = String(o.ts ?? Math.floor(Date.now() / 1000))
    return { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': signSvix(SECRET, id, ts, b) }
  }

  it('signature matches the documented formula (v1,base64(hmac_sha256(id.timestamp.body)))', () => {
    const key = Buffer.from(SECRET.slice(6), 'base64')
    const expected = 'v1,' + createHmac('sha256', key).update('id.123.body').digest('base64')
    expect(signSvix(SECRET, 'id', '123', 'body')).toBe(expected)
    expect(verifySvix(SECRET, { id: 'id', timestamp: '123', signature: `v1,bogus ${expected}` }, 'body', 123_000)).toBe(true)
    expect(verifySvix(SECRET, { id: 'id', timestamp: '123', signature: expected }, 'body', (123 + 301) * 1000)).toBe(false)
  })

  it('accepts a valid signature and logs only the recipient domain', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await post(body, signed(body))
      expect(r.status).toBe(200)
      expect(warn).toHaveBeenCalledTimes(1)
      const line = String(warn.mock.calls[0]![0])
      expect(line).toContain('email.bounced')
      expect(line).toContain('example.org')
      expect(line.toLowerCase()).not.toContain('someone')
    } finally { warn.mockRestore() }
  })

  it('rejects a bad, missing, tampered or stale signature with 401', async () => {
    expect((await post(body, {})).status).toBe(401)
    expect((await post(body, { ...signed(body), 'svix-signature': 'v1,AAAA' })).status).toBe(401)
    expect((await post(body + ' ', signed(body))).status).toBe(401)
    expect((await post(body, signed(body, { ts: Math.floor(Date.now() / 1000) - 3600 }))).status).toBe(401)
  })

  it('ignores other event types with 200 and no log line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const b = JSON.stringify({ type: 'email.delivered', data: { to: ['a@b.co'] } })
      expect((await post(b, signed(b))).status).toBe(200)
      expect(warn).not.toHaveBeenCalled()
    } finally { warn.mockRestore() }
  })
})
