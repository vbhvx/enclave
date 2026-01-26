'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { run, str, raw, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { createThread } from '@/modules/inbox'

export async function createTicketAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    // A chat request is a ticket whose subject starts with "Chat request:"; live chat itself is not staffed in this build.
    const subject = str(fd, 'subject')
    const { id } = await createThread(ctx, { kind: 'support', subject: str(fd, 'kind') === 'chat' ? `Chat request: ${subject}` : subject, body: raw(fd, 'body') })
    revalidatePath(`/app/${slug}/support`)
    revalidatePath(`/app/${slug}/inbox`)
    // The thread opens with the system note that says how tickets are handled in this deployment.
    redirect(`/app/${slug}/inbox/${id}`)
  })
}
