'use server'
import { confirmCredential } from '@/modules/identity'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { archiveOrg, changeSlug, renameOrg, restoreOrg, scheduleOrgDeletion } from '@/modules/orgs'

/** The shell (sidebar, banner, breadcrumbs) shows org name and status, so refresh the whole org layout. */
const refresh = (slug: string) => revalidatePath(`/app/${slug}`, 'layout')

export async function renameOrgAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await renameOrg(ctx, str(fd, 'name'))
    refresh(slug)
    return { ok: true, message: 'Organization renamed.' }
  })
}

export async function changeSlugAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const next = str(fd, 'slug').toLowerCase()
    await changeSlug(ctx, next)
    refresh(slug)
    // The old address keeps redirecting for 90 days, but this page should move to the new one now.
    redirect(`/app/${next}/settings/general`)
  })
}

export async function archiveOrgAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await tenantForAction(slug)
    await confirmCredential(user, str(fd, 'password'), 'confirm-destructive')
    await archiveOrg(ctx, str(fd, 'confirm'))
    refresh(slug)
    return { ok: true, message: 'Organization archived. It is now read only.' }
  })
}

export async function restoreOrgAction(slug: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await restoreOrg(ctx)
    refresh(slug)
    return { ok: true, message: 'Organization restored.' }
  })
}

export async function scheduleDeletionAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, user } = await tenantForAction(slug)
    await confirmCredential(user, str(fd, 'password'), 'confirm-destructive')
    await scheduleOrgDeletion(ctx, str(fd, 'confirm'))
    refresh(slug)
    return { ok: true, message: 'Deletion scheduled. You can restore the organization during the 30 days.' }
  })
}
