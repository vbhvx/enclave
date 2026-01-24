import type { TenantContext } from '@/lib/context'
import { can } from '@/modules/rbac'
import { listNotifications, listSince } from '@/modules/notifications'
import { usageStamp } from '@/modules/limits'
import { membershipStamp } from '@/modules/memberships'

/** Mutable so tests can speed the stream up; production uses the defaults from SYSTEM_ARCH section 12. */
export const SSE_TIMING = { pollMs: 3_000, heartbeatMs: 25_000, maxMs: 270_000 }

const REPLAY_LIMIT = 100
const ID_RE = /^ntf_[0-9A-Z]{26}$/

export const parseLastEventId = (v: string | null | undefined) => (v && ID_RE.test(v) ? v : null)

/**
 * Server-sent events for one org and one user. Delivery is best effort: every notification carries its id so a
 * reconnecting EventSource replays from Last-Event-ID; usage and membership changes are id-less hints that tell the
 * client to refetch. The stream closes itself after SSE_TIMING.maxMs so clients reconnect through fresh auth.
 */
export function eventStream(ctx: TenantContext, opts: { lastEventId: string | null; signal?: AbortSignal }): Response {
  const enc = new TextEncoder()
  let closed = false
  const timers: { poll?: ReturnType<typeof setInterval>; hb?: ReturnType<typeof setInterval>; ttl?: ReturnType<typeof setTimeout> } = {}
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined

  const cleanup = () => {
    closed = true
    clearInterval(timers.poll); clearInterval(timers.hb); clearTimeout(timers.ttl)
    opts.signal?.removeEventListener('abort', close)
  }
  const close = () => {
    if (closed) return
    cleanup()
    try { controllerRef?.close() } catch { /* already closed */ }
  }
  const send = (chunk: string) => {
    if (closed) return
    try { controllerRef?.enqueue(enc.encode(chunk)) } catch { close() }
  }
  const notification = (n: { id: string; title: string; kind: string }) =>
    send(`id: ${n.id}\nevent: notification\ndata: ${JSON.stringify({ id: n.id, title: n.title, kind: n.kind })}\n\n`)

  const canUsage = can(ctx, 'usage.read')
  const canMembers = can(ctx, 'members.read')

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controllerRef = controller
      if (opts.signal?.aborted) return close()
      opts.signal?.addEventListener('abort', close)
      send(`retry: ${SSE_TIMING.pollMs}\n: connected\n\n`)

      let cursor: string | null = opts.lastEventId
      try {
        if (cursor) {
          const replay = await listSince(ctx, cursor)
          for (const n of replay) notification(n)
          if (replay.length) cursor = replay[replay.length - 1]!.id
          // A full page means the client may have missed more than we can replay: tell it to refetch, then skip ahead.
          if (replay.length === REPLAY_LIMIT) {
            let more = await listSince(ctx, cursor)
            if (more.length) {
              send('event: refetch\ndata: {}\n\n')
              for (let i = 0; i < 20 && more.length; i++) {
                cursor = more[more.length - 1]!.id
                if (more.length < REPLAY_LIMIT) break
                more = await listSince(ctx, cursor)
              }
            }
          }
        } else {
          cursor = (await listNotifications(ctx, { limit: 1 }))[0]?.id ?? null
        }
      } catch (e) {
        console.error('[sse] initial replay failed', { requestId: ctx.requestId }, e)
      }

      let usage = canUsage ? await usageStamp(ctx).catch(() => null) : null
      let members = canMembers ? await membershipStamp(ctx).catch(() => null) : null
      let busy = false
      const tick = async () => {
        if (busy || closed) return
        busy = true
        try {
          for (const n of await listSince(ctx, cursor)) { notification(n); cursor = n.id }
          if (canUsage) {
            const s = await usageStamp(ctx)
            if (usage !== null && s !== usage) send('event: usage.updated\ndata: {}\n\n')
            usage = s
          }
          if (canMembers) {
            const s = await membershipStamp(ctx)
            if (members !== null && s !== members) send('event: member.changed\ndata: {}\n\n')
            members = s
          }
        } catch (e) {
          console.error('[sse] poll failed', { requestId: ctx.requestId }, e)
        } finally { busy = false }
      }
      if (closed) return
      timers.poll = setInterval(tick, SSE_TIMING.pollMs)
      timers.hb = setInterval(() => send(': heartbeat\n\n'), SSE_TIMING.heartbeatMs)
      timers.ttl = setTimeout(close, SSE_TIMING.maxMs)
    },
    cancel() { cleanup() },
  })

  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' },
  })
}
