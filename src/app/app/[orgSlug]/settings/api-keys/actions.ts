'use server'
import { revalidatePath } from 'next/cache'
import { run, str, strs, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { requireRecentAuth } from '@/modules/identity'
import { createApiKey, revokeApiKey } from '@/modules/apikeys'

export async function createApiKeyAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx, session } = await tenantForAction(slug)
    requireRecentAuth(session)
    const name = str(fd, 'name')
    const r = await createApiKey(ctx, { name, scopes: strs(fd, 'scopes') })
    revalidatePath(`/app/${slug}/settings/api-keys`)
    return { ok: true, message: 'API key created.', data: { key: r.key, prefix: r.prefix, name } }
  })
}

export async function revokeApiKeyAction(slug: string, keyId: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await revokeApiKey(ctx, keyId)
    revalidatePath(`/app/${slug}/settings/api-keys`)
    return { ok: true, message: 'API key revoked. It stops working right away.' }
  })
}
