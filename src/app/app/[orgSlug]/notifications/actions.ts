'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { requirePermission } from '@/modules/rbac'
import { markRead } from '@/modules/notifications'

export async function markReadAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    requirePermission(ctx, 'notifications.read')
    const id = str(fd, 'id')
    await markRead(ctx, id || undefined)
    // The bell in the top bar reads the unread count from the layout.
    revalidatePath(`/app/${slug}`, 'layout')
    return { ok: true, message: id ? 'Marked as read.' : 'All notifications marked as read.' }
  })
}
