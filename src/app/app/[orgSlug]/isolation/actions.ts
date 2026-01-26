'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { isDomainError } from '@/lib/errors'
import { runProbeSuite } from '@/modules/isolation'

export async function runProbesAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const peerId = str(fd, 'peerId')
    if (!peerId) return { ok: false, error: 'Pick the organization to test against.', field: 'peerId' }
    const mode = fd.get('control') === 'on' ? 'control' : 'enforced'
    let runId: string
    try {
      runId = await runProbeSuite(ctx, peerId, mode)
    } catch (e) {
      if (isDomainError(e) && e.code === 'RATE_LIMITED') {
        const wait = Number(e.extra.retryAfter) || 60
        const when = wait >= 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`
        return { ok: false, code: 'RATE_LIMITED', error: `This organization has run the probes too many times in a short while. Try again in about ${when}. Earlier runs are listed below.` }
      }
      throw e
    }
    revalidatePath(`/app/${slug}/isolation`)
    redirect(`/app/${slug}/isolation/runs/${runId}?fresh=1`)
  })
}
