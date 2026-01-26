'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { run, str, raw, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { createThread, postMessage, setThreadStatus } from '@/modules/inbox'

export async function createThreadAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const { id } = await createThread(ctx, { kind: 'team', subject: str(fd, 'subject'), body: raw(fd, 'body') })
    revalidatePath(`/app/${slug}/inbox`)
    redirect(`/app/${slug}/inbox/${id}`)
  })
}

export async function replyAction(slug: string, threadId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await postMessage(ctx, threadId, raw(fd, 'body'))
    revalidatePath(`/app/${slug}/inbox`)
    revalidatePath(`/app/${slug}/inbox/${threadId}`)
    return { ok: true, message: 'Reply sent.' }
  })
}

export async function setStatusAction(slug: string, threadId: string, status: 'open' | 'closed', _: ActionState): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await setThreadStatus(ctx, threadId, status)
    revalidatePath(`/app/${slug}/inbox`)
    revalidatePath(`/app/${slug}/inbox/${threadId}`)
    return { ok: true, message: status === 'closed' ? 'Thread closed.' : 'Thread reopened.' }
  })
}
