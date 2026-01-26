'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { DomainError } from '@/lib/errors'
import { createBoard, createCard, deleteBoard, deleteCard, moveCard } from '@/modules/boards'

// Board and card counts feed the meters in the shell and on the dashboard, so refresh the whole org layout.
const refresh = (slug: string) => revalidatePath(`/app/${slug}`, 'layout')

export async function createBoardAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await createBoard(ctx, str(fd, 'title'))
    refresh(slug)
    return { ok: true, message: 'Board created.' }
  })
}

export async function deleteBoardAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await deleteBoard(ctx, str(fd, 'boardId'))
    refresh(slug)
    return { ok: true, message: 'Board deleted.' }
  })
}

export async function createCardAction(slug: string, boardId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await createCard(ctx, boardId, str(fd, 'title'))
    refresh(slug)
    return { ok: true, message: 'Card added to To do.' }
  })
}

export async function moveCardAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const column = str(fd, 'column')
    if (column !== 'todo' && column !== 'doing' && column !== 'done') throw new DomainError('VALIDATION', 'Pick To do, Doing or Done.')
    await moveCard(ctx, str(fd, 'cardId'), column)
    refresh(slug)
    return { ok: true, message: 'Card moved.' }
  })
}

export async function deleteCardAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await deleteCard(ctx, str(fd, 'cardId'))
    refresh(slug)
    return { ok: true, message: 'Card deleted.' }
  })
}
