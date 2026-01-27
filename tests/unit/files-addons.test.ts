import { describe, expect, it } from 'vitest'
import {
  FILE_CAP_BYTES, FILE_CAP_PLUS_BYTES, MB, STORAGE_CAP_BYTES, attachmentDisposition, detectMagic, downloadContentType,
  formatBytes, normalizeMime, perFileCap, sanitizeFileName, validateUpload,
} from '@/modules/files/rules'
import { ADDONS, ADDON_BY_KEY, resolveAddonState } from '@/modules/addons/rules'
import { errorRate, parseRange, parseStatusFilter, routeTemplate, statusBounds } from '@/modules/analytics/rules'

const bytes = (...b: number[]) => Uint8Array.from(b)
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0)
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)
const GIF = Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0)).concat([1, 0, 1, 0]))
const PDF = Uint8Array.from([...'%PDF-1.7\n'].map((c) => c.charCodeAt(0)))
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0)
const WEBP = Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0))))
const text = (s: string) => new TextEncoder().encode(s)

describe('sanitizeFileName', () => {
  it('strips path parts', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd')
    expect(sanitizeFileName('C:\\Users\\me\\report.pdf')).toBe('report.pdf')
    expect(sanitizeFileName('/tmp/a/b.txt')).toBe('b.txt')
  })
  it('removes control, zero-width and direction-override characters', () => {
    expect(sanitizeFileName('re\u0000po\u001frt\u202e.pdf')).toBe('report.pdf')
    expect(sanitizeFileName('a\u200bb\ufeff.txt')).toBe('ab.txt')
  })
  it('neutralises characters that are awkward in headers and shells', () => {
    expect(sanitizeFileName('a"b<c>:d|e?.txt')).toBe('a_b_c__d_e_.txt')
  })
  it('drops leading dots and falls back to a name when nothing is left', () => {
    expect(sanitizeFileName('.hidden')).toBe('hidden')
    expect(sanitizeFileName('....')).toBe('file')
    expect(sanitizeFileName('\u0000\u0001')).toBe('file')
    expect(sanitizeFileName('')).toBe('file')
  })
  it('caps at 120 characters and keeps the extension', () => {
    const n = sanitizeFileName(`${'a'.repeat(300)}.csv`)
    expect(n).toHaveLength(120)
    expect(n.endsWith('.csv')).toBe(true)
    expect(sanitizeFileName('b'.repeat(500))).toHaveLength(120)
  })
})

describe('magic bytes', () => {
  it('detects each binary format', () => {
    expect(detectMagic(PNG)).toBe('png')
    expect(detectMagic(JPEG)).toBe('jpeg')
    expect(detectMagic(GIF)).toBe('gif')
    expect(detectMagic(PDF)).toBe('pdf')
    expect(detectMagic(ZIP)).toBe('zip')
    expect(detectMagic(WEBP)).toBe('webp')
  })
  it('returns null for anything else', () => {
    expect(detectMagic(text('hello'))).toBeNull()
    expect(detectMagic(text('<html><script>'))).toBeNull()
    expect(detectMagic(bytes())).toBeNull()
    expect(detectMagic(Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WAVE'].map((c) => c.charCodeAt(0)))))).toBeNull()
  })
})

describe('validateUpload', () => {
  const cap = FILE_CAP_BYTES
  const ok = (name: string, mime: string, b: Uint8Array) => validateUpload({ name, mime, bytes: b }, cap)
  const rejects = (name: string, mime: string, b: Uint8Array, max = cap) => {
    try { validateUpload({ name, mime, bytes: b }, max) } catch (e: any) { return e }
    throw new Error('expected a rejection')
  }

  it('accepts each allowed type when declared type, name and bytes agree', () => {
    expect(ok('a.png', 'image/png', PNG).mime).toBe('image/png')
    expect(ok('a.JPG', 'image/jpeg', JPEG).mime).toBe('image/jpeg')
    expect(ok('a.webp', 'image/webp', WEBP).mime).toBe('image/webp')
    expect(ok('a.gif', 'image/gif', GIF).mime).toBe('image/gif')
    expect(ok('a.pdf', 'application/pdf', PDF).mime).toBe('application/pdf')
    expect(ok('a.zip', 'application/zip', ZIP).mime).toBe('application/zip')
    expect(ok('a.txt', 'text/plain', text('hello')).mime).toBe('text/plain')
    expect(ok('a.csv', 'text/csv', text('a,b\n1,2')).mime).toBe('text/csv')
    expect(ok('a.json', 'application/json', text('{"a":1}')).mime).toBe('application/json')
  })
  it('normalises parameters and common aliases in the declared type', () => {
    expect(normalizeMime('Text/Plain; charset=UTF-8')).toBe('text/plain')
    expect(ok('a.zip', 'application/x-zip-compressed', ZIP).mime).toBe('application/zip')
    expect(ok('a.jpeg', 'image/jpg', JPEG).mime).toBe('image/jpeg')
  })
  it('rejects types outside the allowlist with a 422', () => {
    for (const mime of ['text/html', 'image/svg+xml', 'application/x-msdownload', 'application/octet-stream', '']) {
      const e = rejects('a.bin', mime, text('x'))
      expect(e.code).toBe('VALIDATION')
      expect(e.status).toBe(422)
    }
  })
  it('rejects content that does not match the declared type', () => {
    expect(rejects('a.png', 'image/png', JPEG).code).toBe('VALIDATION')
    expect(rejects('a.pdf', 'application/pdf', text('<html>not a pdf</html>')).code).toBe('VALIDATION')
    expect(rejects('a.zip', 'application/zip', PNG).code).toBe('VALIDATION')
    expect(rejects('a.txt', 'text/plain', bytes(0x48, 0, 0x49)).code).toBe('VALIDATION') // NUL bytes: binary dressed as text
    expect(rejects('a.txt', 'text/plain', bytes(0xff, 0xfe, 0xfd)).code).toBe('VALIDATION') // not UTF-8
  })
  it('rejects a name whose extension does not belong to the type', () => {
    expect(rejects('payload.html', 'text/plain', text('<script>')).code).toBe('VALIDATION')
    expect(rejects('photo.exe', 'image/png', PNG).code).toBe('VALIDATION')
  })
  it('rejects empty and oversized files, reporting the cap', () => {
    expect(rejects('a.txt', 'text/plain', bytes()).message).toMatch(/empty/i)
    const big = new Uint8Array(cap + 1); big.set(PNG)
    expect(rejects('a.png', 'image/png', big).message).toMatch(/2\.0 MB/)
    const plus = new Uint8Array(cap + 1); plus.set(PNG)
    expect(validateUpload({ name: 'a.png', mime: 'image/png', bytes: plus }, FILE_CAP_PLUS_BYTES).size).toBe(cap + 1)
  })
  it('returns the sanitised name', () => {
    expect(ok('../x/y.txt', 'text/plain', text('hi')).name).toBe('y.txt')
  })
})

describe('caps and download headers', () => {
  it('uses 2 MB per file, or 10 MB with the extra storage add-on', () => {
    expect(perFileCap(false)).toBe(2 * MB)
    expect(perFileCap(true)).toBe(10 * MB)
  })
  it('caps total storage by plan at 20 MB, 200 MB and 2 GB', () => {
    expect(STORAGE_CAP_BYTES).toEqual({ free: 20 * MB, team: 200 * MB, scale: 2048 * MB })
  })
  it('forces unknown types to octet-stream and keeps the allowlist as is', () => {
    expect(downloadContentType('text/html')).toBe('application/octet-stream')
    expect(downloadContentType('image/svg+xml')).toBe('application/octet-stream')
    expect(downloadContentType('image/png')).toBe('image/png')
    expect(downloadContentType('text/csv')).toBe('text/csv; charset=utf-8')
  })
  it('always builds an attachment disposition with a safe fallback name', () => {
    const d = attachmentDisposition('résumé "final".pdf')
    expect(d.startsWith('attachment;')).toBe(true)
    expect(d).toContain(`filename*=UTF-8''r%C3%A9sum%C3%A9%20%22final%22.pdf`)
    expect(d).not.toMatch(/filename="[^"]*"[^;]*"/)
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(20 * MB)).toBe('20 MB')
  })
})

describe('add-on plan gating', () => {
  const def = (k: string) => ADDON_BY_KEY.get(k)!

  it('has the five catalogue entries with the stated minimum plans', () => {
    expect(ADDONS.map((a) => [a.key, a.minPlan])).toEqual([
      ['analytics', 'team'], ['audit_export', 'team'], ['isolation_console', 'free'], ['file_storage_plus', 'scale'], ['api_access', 'free'],
    ])
  })
  it('is on by default when the plan allows it, off when someone switched it off', () => {
    expect(resolveAddonState(def('api_access'), 'free', undefined)).toEqual({ enabled: true, locked: false, lockedReason: null })
    expect(resolveAddonState(def('api_access'), 'free', false).enabled).toBe(false)
    expect(resolveAddonState(def('analytics'), 'team', undefined).enabled).toBe(true)
    expect(resolveAddonState(def('analytics'), 'scale', true).enabled).toBe(true)
  })
  it('locks and disables an add-on when the plan is too low, whatever was stored', () => {
    const s = resolveAddonState(def('analytics'), 'free', true)
    expect(s.locked).toBe(true)
    expect(s.enabled).toBe(false)
    expect(s.lockedReason).toBe('Analytics needs the Team plan or higher.')
    expect(resolveAddonState(def('file_storage_plus'), 'team', undefined).locked).toBe(true)
    expect(resolveAddonState(def('file_storage_plus'), 'scale', undefined).enabled).toBe(true)
  })
})

describe('analytics helpers', () => {
  it('stores a route template, never ids or query strings', () => {
    expect(routeTemplate('/api/v1/orgs/org_01ABC/boards', { orgId: 'org_01ABC' })).toBe('/orgs/{orgId}/boards')
    expect(routeTemplate('/api/v1/orgs/org_01ABC/boards/brd_9/cards/crd_3', { orgId: 'org_01ABC', boardId: 'brd_9', cardId: 'crd_3' }))
      .toBe('/orgs/{orgId}/boards/{boardId}/cards/{cardId}')
    expect(routeTemplate('/api/v1/plans', {})).toBe('/plans')
    expect(routeTemplate('/api/v1/orgs/org%2F1/usage', { orgId: 'org/1' })).toBe('/orgs/{orgId}/usage')
  })
  it('parses ranges and status filters defensively', () => {
    expect(parseRange('7')).toBe(7)
    expect(parseRange('90')).toBe(90)
    expect(parseRange('15')).toBe(30)
    expect(parseRange(undefined)).toBe(30)
    expect(parseStatusFilter('client')).toBe('client')
    expect(parseStatusFilter('drop table')).toBe('all')
    expect(statusBounds('errors')).toEqual([400, 600])
    expect(statusBounds('all')).toBeNull()
  })
  it('computes the error rate with one decimal', () => {
    expect(errorRate(0, 0)).toBeNull()
    expect(errorRate(1, 3)).toBe(33.3)
    expect(errorRate(0, 10)).toBe(0)
  })
})
