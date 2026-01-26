'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { changeRole, leaveOrg, removeMember, setMemberStatus } from '@/modules/memberships'

const refresh = (slug: string) => {
  for (const p of ['members', 'invitations', 'dashboard', 'roles']) revalidatePath(`/app/${slug}/${p}`)
}

export async function changeRoleAction(slug: string, membershipId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const ev = str(fd, 'expectedVersion')
    const r = await changeRole(ctx, membershipId, str(fd, 'roleId'), ev && Number.isInteger(Number(ev)) ? Number(ev) : undefined)
    refresh(slug)
    return { ok: true, message: r.changed ? 'Role changed.' : 'That is already their role.' }
  })
}

export async function setMemberStatusAction(slug: string, membershipId: string, status: 'active' | 'suspended', _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await setMemberStatus(ctx, membershipId, status === 'suspended' ? 'suspended' : 'active')
    refresh(slug)
    return { ok: true, message: status === 'suspended' ? 'Member suspended.' : 'Member reinstated.' }
  })
}

export async function removeMemberAction(slug: string, membershipId: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await removeMember(ctx, membershipId)
    refresh(slug)
    return { ok: true, message: 'Member removed.' }
  })
}

export async function leaveOrgAction(slug: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await leaveOrg(ctx)
    redirect('/app')
  })
}
