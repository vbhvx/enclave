'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { createBoard, createCard } from '@/modules/boards'
import { createRole } from '@/modules/rbac/roles'
import { BOARD_TEMPLATES, ROLE_TEMPLATES } from './templates'

export async function useBoardTemplate(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const t = BOARD_TEMPLATES.find((x) => x.key === str(fd, 'template'))
    if (!t) return { ok: false, error: 'Unknown template.' }
    // Counts against the same hard limits as anything else; the first refused create stops the rest.
    const { id } = await createBoard(ctx, t.title)
    for (const c of t.cards) await createCard(ctx, id, c)
    revalidatePath(`/app/${slug}/boards`)
    return { ok: true, message: `Created "${t.title}" with ${t.cards.length} cards.` }
  })
}

export async function useRoleTemplate(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const t = ROLE_TEMPLATES.find((x) => x.key === str(fd, 'template'))
    if (!t) return { ok: false, error: 'Unknown template.' }
    await createRole(ctx, { name: t.name, description: t.description, permissions: [...t.permissions] })
    revalidatePath(`/app/${slug}/roles`)
    return { ok: true, message: `Created the "${t.name}" role.` }
  })
}
