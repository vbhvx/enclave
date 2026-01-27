import { describe, expect, it } from 'vitest'
import { decrypt, encrypt, hashToken, randomToken, safeEqual } from '@/lib/crypto'
import { newId } from '@/lib/ids'
import { sign, unsign } from '@/lib/signed-cookie'
import { redact } from '@/modules/audit'
import { rateLimit } from '@/lib/rate-limit'
import { DomainError, toProblem } from '@/lib/errors'

describe('crypto', () => {
  it('round-trips AES-GCM and rejects tampering', () => {
    const c = encrypt('JBSWY3DPEHPK3PXP')
    expect(c.startsWith('k1.')).toBe(true)
    expect(decrypt(c)).toBe('JBSWY3DPEHPK3PXP')
    const bad = c.slice(0, -2) + (c.endsWith('AA') ? 'BB' : 'AA')
    expect(() => decrypt(bad)).toThrow()
  })
  it('hashes tokens deterministically and compares in constant time', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'))
    expect(hashToken('abc')).not.toBe(hashToken('abd'))
    expect(safeEqual('a', 'a')).toBe(true)
    expect(safeEqual('a', 'ab')).toBe(false)
    expect(randomToken().length).toBeGreaterThanOrEqual(43)
  })
})

describe('ids', () => {
  it('are prefixed and sortable by creation time', async () => {
    const a = newId('org'); await new Promise((r) => setTimeout(r, 3)); const b = newId('org')
    expect(a).toMatch(/^org_[0-9A-HJKMNP-TV-Z]{26}$/)
    expect(a < b).toBe(true)
  })
  it('stay unique and ordered within one millisecond', () => {
    const ids = Array.from({ length: 500 }, () => newId('mem'))
    expect(new Set(ids).size).toBe(500)
    expect([...ids].sort()).toEqual(ids)
  })
})

describe('signed cookies', () => {
  it('verify, expire and reject tampering', () => {
    const v = sign({ a: 1 }, 60)
    expect(unsign<{ a: number }>(v)?.a).toBe(1)
    expect(unsign(v.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a')))).toBeNull()
    expect(unsign(sign({ a: 1 }, -1))).toBeNull()
    expect(unsign(undefined)).toBeNull()
  })
})

describe('audit redaction', () => {
  it('masks sensitive keys at any depth', () => {
    expect(redact({ name: 'x', password: 'p', nested: { api_key: 'k', ok: 1 }, list: [{ token: 't' }] })).toEqual({
      name: 'x', password: '[redacted]', nested: { api_key: '[redacted]', ok: 1 }, list: [{ token: '[redacted]' }],
    })
  })
})

describe('rate limiting', () => {
  it('allows up to the limit then blocks', async () => {
    const id = `t${Math.random()}`
    const results = []
    for (let i = 0; i < 5; i++) results.push((await rateLimit('unit', id, 3, 60)).allowed)
    expect(results).toEqual([true, true, true, false, false])
  })
})

describe('problem+json', () => {
  it('exposes domain errors and hides unexpected ones', () => {
    const d = toProblem(new DomainError('LIMIT_EXCEEDED', 'full', { metric: 'boards', limit: 3, used: 3 }), 'req1')
    expect(d.status).toBe(402)
    expect(d.body).toMatchObject({ code: 'LIMIT_EXCEEDED', metric: 'boards', limit: 3, requestId: 'req1' })
    const u = toProblem(new Error('secret db detail'), 'req2')
    expect(u.status).toBe(500)
    expect(JSON.stringify(u.body)).not.toContain('secret')
  })
})
