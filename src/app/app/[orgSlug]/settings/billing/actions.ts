'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { addPaymentMethod, removePaymentMethod } from '@/modules/billing'

export async function addPaymentMethodAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await addPaymentMethod(ctx, str(fd, 'label'))
    revalidatePath(`/app/${slug}/settings/billing`)
    return { ok: true, message: 'Payment method label added.' }
  })
}

export async function removePaymentMethodAction(slug: string, id: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await removePaymentMethod(ctx, id)
    revalidatePath(`/app/${slug}/settings/billing`)
    return { ok: true, message: 'Payment method removed.' }
  })
}
