'use server'
import { enforceRateLimit } from '@/lib/rate-limit'
import { isDomainError } from '@/lib/errors'
import { getRequestMeta } from '@/lib/server/session'
import { runDemoProbes, type DemoResult } from '@/modules/isolation'

export type DemoResponse =
  | { ok: true; mode: 'enforced' | 'control'; peerName: string; results: DemoResult[] }
  | { ok: false; error: string }

/** Public: runs the real probe battery against two system sandbox tenants. Rate limited per IP. */
export async function runIsolationDemo(mode: 'enforced' | 'control'): Promise<DemoResponse> {
  try {
    const { ip } = await getRequestMeta()
    await enforceRateLimit('demo', ip ?? 'unknown', 6, 60)
    return { ok: true, ...(await runDemoProbes(mode)) }
  } catch (e) {
    if (isDomainError(e)) return { ok: false, error: e.code === 'RATE_LIMITED' ? 'That was a lot of runs in a short time. Wait a few seconds and try again.' : e.message }
    console.error('[demo]', e)
    return { ok: false, error: 'The check could not run right now.' }
  }
}
