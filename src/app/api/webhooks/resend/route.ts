import { randomUUID } from 'node:crypto'
import { env } from '@/lib/env'
import { DomainError } from '@/lib/errors'
import { problem } from '@/lib/api/handler'
import { verifySvix } from '@/lib/api/svix'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BODY = 256 * 1024

/**
 * Inbound Resend delivery webhooks. The Svix-style signature (`svix-id`, `svix-timestamp`, `svix-signature`) is verified over
 * the raw body with a 5-minute tolerance. Bounces and complaints are logged by recipient domain only.
 */
export async function POST(req: Request): Promise<Response> {
  const requestId = req.headers.get('x-request-id') ?? randomUUID()
  try {
    const secret = env().RESEND_WEBHOOK_SECRET
    if (!secret) return Response.json({ error: 'Webhook is not configured.', requestId }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new DomainError('VALIDATION', 'Payload too large.')
    const body = await req.text()
    if (body.length > MAX_BODY) throw new DomainError('VALIDATION', 'Payload too large.')
    const valid = verifySvix(secret, { id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), signature: req.headers.get('svix-signature') }, body)
    if (!valid) throw new DomainError('UNAUTHENTICATED', 'Invalid signature.')
    let event: any
    try { event = JSON.parse(body) } catch { throw new DomainError('VALIDATION', 'Body is not valid JSON.') }
    if (event?.type === 'email.bounced' || event?.type === 'email.complained') {
      const to: unknown[] = Array.isArray(event?.data?.to) ? event.data.to : typeof event?.data?.to === 'string' ? [event.data.to] : []
      const domains = [...new Set(to.map((a) => String(a).split('@').pop()?.toLowerCase()).filter((d): d is string => !!d && !d.includes(' ')))]
      console.warn(`[resend-webhook] ${event.type} requestId=${requestId} domains=${domains.join(',') || 'unknown'}`)
    }
    return Response.json({ received: true }, { headers: { 'Cache-Control': 'no-store', 'X-Request-Id': requestId } })
  } catch (e) {
    return problem(e, req, requestId)
  }
}
