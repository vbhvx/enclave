'use server'
import { revalidatePath } from 'next/cache'
import { run, str, strs, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { createRole, deleteRole, setRolePermissions } from '@/modules/rbac/roles'

const refresh = (slug: string) => {
  for (const p of ['roles', 'members', 'invitations']) revalidatePath(`/app/${slug}/${p}`)
}

export async function createRoleAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await createRole(ctx, { name: str(fd, 'name'), description: str(fd, 'description'), permissions: strs(fd, 'permissions') })
    refresh(slug)
    return { ok: true, message: 'Role created.' }
  })
}

export async function setRolePermissionsAction(slug: string, roleId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await setRolePermissions(ctx, roleId, strs(fd, 'permissions'))
    refresh(slug)
    return { ok: true, message: 'Permissions saved. They apply to everyone with this role right away.' }
  })
}

export async function deleteRoleAction(slug: string, roleId: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await deleteRole(ctx, roleId)
    refresh(slug)
    return { ok: true, message: 'Role deleted.' }
  })
}
