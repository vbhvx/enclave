'use server'
import { revalidatePath } from 'next/cache'
import { run, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { changePlan, setCancelAtPeriodEnd } from '@/modules/billing'
import type { PlanKey } from '@/lib/context'

const refresh = (slug: string) => {
  for (const p of ['settings/subscription', 'settings/billing', 'dashboard', 'usage', 'members', 'invitations']) revalidatePath(`/app/${slug}/${p}`)
  revalidatePath(`/app/${slug}`, 'layout')
}

export async function changePlanAction(slug: string, planKey: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const r = await changePlan(ctx, planKey as PlanKey)
    refresh(slug)
    return {
      ok: true,
      message: r.overLimit.length ? `Plan changed. ${r.overLimit.join(', ')} are over the new limits; existing data is kept.` : 'Plan changed.',
    }
  })
}

export async function setCancelAction(slug: string, cancel: boolean, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await setCancelAtPeriodEnd(ctx, cancel)
    refresh(slug)
    return { ok: true, message: cancel ? 'Your plan will end at the close of this period.' : 'Cancellation undone. Your plan will renew.' }
  })
}
