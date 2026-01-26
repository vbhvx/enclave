'use server'
import { run, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { requirePermission } from '@/modules/rbac'
import { verifyChain } from '@/modules/audit'

export async function verifyChainAction(slug: string, _: ActionState): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    requirePermission(ctx, 'audit.read')
    const r = await verifyChain(ctx)
    const n = `${r.checked} ${r.checked === 1 ? 'entry' : 'entries'}`
    if (r.ok) return { ok: true, message: `Checked ${n}: chain intact.`, data: { checked: r.checked } }
    return { ok: false, code: 'CHAIN_BROKEN', error: `Checked ${n}: the chain does not match${r.firstBad ? ` at entry ${r.firstBad}` : ''}. That entry or one before it was changed after it was written.`, data: { checked: r.checked, firstBad: r.firstBad } }
  })
}
