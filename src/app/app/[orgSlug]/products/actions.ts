'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { ADDON_BY_KEY, setAddon } from '@/modules/addons'

export async function setAddonAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const key = str(fd, 'addon')
    const enabled = str(fd, 'next') === 'on'
    const row = await setAddon(ctx, key, enabled)
    // Every page that an add-on gates, plus the sidebar (layout), must re-read the setting.
    revalidatePath(`/app/${slug}`, 'layout')
    return { ok: true, message: `${ADDON_BY_KEY.get(row.key)!.name} is ${row.enabled ? 'on' : 'off'}.` }
  })
}
