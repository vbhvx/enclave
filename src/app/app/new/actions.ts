'use server'
import { redirect } from 'next/navigation'
import { getRequestMeta } from '@/lib/server/session'
import { createOrg } from '@/modules/orgs'
import type { ActionState } from '@/lib/server/actions'
import { act, field } from '@/app/_lib/act'
import { authForAction } from '@/app/_lib/auth'

export async function createOrgAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(async () => {
    const { user } = await authForAction({ allowUnverified: true })
    const org = await createOrg(user, { name: field(fd, 'name'), slug: field(fd, 'slug') }, await getRequestMeta())
    redirect(`/app/${org.slug}/dashboard`)
  })
}
