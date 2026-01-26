'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { invite, resendInvitation, revokeInvitation } from '@/modules/invitations'

const refresh = (slug: string) => {
  for (const p of ['invitations', 'members', 'dashboard']) revalidatePath(`/app/${slug}/${p}`)
}

/** Used by the invitations page, the members page and the dashboard. The link in `data` is shown once. */
export async function inviteAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const r = await invite(ctx, { email: str(fd, 'email'), roleId: str(fd, 'roleId') })
    refresh(slug)
    return { ok: true, message: `Invitation sent to ${r.email}.`, data: { link: r.link, email: r.email, role: r.roleName, expiresAt: r.expiresAt.toISOString() } }
  })
}

export async function resendInvitationAction(slug: string, invitationId: string, email: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const r = await resendInvitation(ctx, invitationId)
    refresh(slug)
    return { ok: true, message: 'Invitation sent again.', data: { link: r.link, email, expiresAt: r.expiresAt.toISOString() } }
  })
}

export async function revokeInvitationAction(slug: string, invitationId: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await revokeInvitation(ctx, invitationId)
    refresh(slug)
    return { ok: true, message: 'Invitation revoked. The link no longer works.' }
  })
}
