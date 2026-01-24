// Pure file rules: name sanitising, type allowlist with magic-byte checks, and size caps. No I/O.
import { DomainError } from '@/lib/errors'
import type { PlanKey } from '@/lib/context'

export const MB = 1024 * 1024
export const FILE_CAP_BYTES = 2 * MB
export const FILE_CAP_PLUS_BYTES = 10 * MB
export const STORAGE_CAP_BYTES: Record<PlanKey, number> = { free: 20 * MB, team: 200 * MB, scale: 2048 * MB }
export const MAX_NAME_LENGTH = 120

export const perFileCap = (plusEnabled: boolean) => (plusEnabled ? FILE_CAP_PLUS_BYTES : FILE_CAP_BYTES)

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < MB) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  if (n < 1024 * MB) return `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB`
  return `${(n / (1024 * MB)).toFixed(1)} GB`
}

/**
 * A safe display and download name: no path parts, no control or direction-override characters, no characters that
 * are awkward in headers or shells, no leading dots, at most 120 characters (the extension survives truncation).
 */
export function sanitizeFileName(raw: string): string {
  let name = String(raw ?? '')
  name = name.split(/[\\/]/).pop() ?? ''
  name = name
    .normalize('NFC')
    // C0/C1 controls, zero-width and bidi control characters
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .trim()
  if (name.length > MAX_NAME_LENGTH) {
    const dot = name.lastIndexOf('.')
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : ''
    name = name.slice(0, MAX_NAME_LENGTH - ext.length) + ext
  }
  return name || 'file'
}

export interface FileType { mime: string; label: string; extensions: string[]; magic: 'png' | 'jpeg' | 'webp' | 'gif' | 'pdf' | 'zip' | null }

export const FILE_TYPES: readonly FileType[] = [
  { mime: 'image/png', label: 'PNG image', extensions: ['png'], magic: 'png' },
  { mime: 'image/jpeg', label: 'JPEG image', extensions: ['jpg', 'jpeg'], magic: 'jpeg' },
  { mime: 'image/webp', label: 'WebP image', extensions: ['webp'], magic: 'webp' },
  { mime: 'image/gif', label: 'GIF image', extensions: ['gif'], magic: 'gif' },
  { mime: 'application/pdf', label: 'PDF', extensions: ['pdf'], magic: 'pdf' },
  { mime: 'text/plain', label: 'Text', extensions: ['txt', 'text', 'log'], magic: null },
  { mime: 'text/csv', label: 'CSV', extensions: ['csv'], magic: null },
  { mime: 'application/json', label: 'JSON', extensions: ['json'], magic: null },
  { mime: 'application/zip', label: 'ZIP archive', extensions: ['zip'], magic: 'zip' },
]
const BY_MIME = new Map(FILE_TYPES.map((t) => [t.mime, t]))
const MIME_ALIASES: Record<string, string> = { 'image/jpg': 'image/jpeg', 'application/x-zip-compressed': 'application/zip' }

export const ALLOWED_TYPES_TEXT = 'PNG, JPEG, WebP, GIF, PDF, text, CSV, JSON or ZIP'

/** `Text/Plain; charset=utf-8` becomes `text/plain`. */
export function normalizeMime(declared: string): string {
  const base = String(declared ?? '').split(';')[0]!.trim().toLowerCase()
  return MIME_ALIASES[base] ?? base
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

/** Which family the leading bytes belong to, or null when they match none of the binary formats we accept. */
export function detectMagic(b: Uint8Array): NonNullable<FileType['magic']> | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8)) return 'webp'
  if (startsWith(b, ascii('GIF87a')) || startsWith(b, ascii('GIF89a'))) return 'gif'
  if (startsWith(b, ascii('%PDF-'))) return 'pdf'
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06])) return 'zip'
  return null
}

/** Text files must be UTF-8 with no NUL bytes (a binary dressed up as text/plain fails here). */
export function looksLikeText(b: Uint8Array): boolean {
  if (b.includes(0)) return false
  try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true } catch { return false }
}

const reject = (message: string) => new DomainError('VALIDATION', message, { field: 'file' })

export interface ValidatedUpload { name: string; mime: string; size: number }

/** Throws a 422 DomainError when the declared type, the name's extension or the leading bytes do not agree with the allowlist. */
export function validateUpload(input: { name: string; mime: string; bytes: Uint8Array }, maxBytes: number): ValidatedUpload {
  const size = input.bytes.length
  if (size === 0) throw reject('That file is empty. Choose a file that has content.')
  if (size > maxBytes) throw reject(`That file is ${formatBytes(size)}. The largest file you can upload is ${formatBytes(maxBytes)}.`)
  const name = sanitizeFileName(input.name)
  const mime = normalizeMime(input.mime)
  const type = BY_MIME.get(mime)
  if (!type) throw reject(`Files of type "${mime || 'unknown'}" are not accepted. Upload ${ALLOWED_TYPES_TEXT}.`)
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (ext && !type.extensions.includes(ext)) throw reject(`The name ends in .${ext}, which does not match a ${type.label}. Rename the file or choose another.`)
  if (type.magic) {
    const found = detectMagic(input.bytes)
    if (found !== type.magic) throw reject(`The contents are not a ${type.label}, even though the type says so. Choose the original file.`)
  } else if (!looksLikeText(input.bytes)) {
    throw reject(`The contents are not readable text, so this cannot be stored as ${type.label}.`)
  }
  return { name, mime: type.mime, size }
}

/** Types we serve under their own Content-Type. Anything else is forced to application/octet-stream. */
const SERVE_AS_IS = new Set(FILE_TYPES.map((t) => t.mime))
export function downloadContentType(storedMime: string): string {
  if (!SERVE_AS_IS.has(storedMime)) return 'application/octet-stream'
  return storedMime.startsWith('text/') ? `${storedMime}; charset=utf-8` : storedMime
}

/** Content-Disposition value: always an attachment, with an ASCII fallback and the RFC 5987 UTF-8 name. */
export function attachmentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%;]/g, '_') || 'file'
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`
}
