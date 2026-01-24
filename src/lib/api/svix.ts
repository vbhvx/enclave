import { createHmac } from 'node:crypto'
import { safeEqual } from '@/lib/crypto'

const TOLERANCE_SECONDS = 300

/** Svix signing keys are `whsec_<base64>`; a plain string secret is used as-is. */
const keyFor = (secret: string) => (secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8'))

export const signSvix = (secret: string, id: string, timestamp: string, body: string) =>
  `v1,${createHmac('sha256', keyFor(secret)).update(`${id}.${timestamp}.${body}`).digest('base64')}`

/** True when one of the space-separated `v1,<sig>` values matches and the timestamp is within 5 minutes. */
export function verifySvix(secret: string, h: { id: string | null; timestamp: string | null; signature: string | null }, body: string, now = Date.now()): boolean {
  if (!h.id || !h.timestamp || !h.signature) return false
  const ts = Number(h.timestamp)
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > TOLERANCE_SECONDS) return false
  const expected = signSvix(secret, h.id, h.timestamp, body)
  let match = false
  for (const candidate of h.signature.split(' ')) if (safeEqual(candidate.trim(), expected)) match = true
  return match
}
