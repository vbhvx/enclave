import { ADDON_BY_KEY, resolveAddonState, type AddonKey } from '@/modules/addons/rules'
import type { TenantContext } from '@/lib/context'
import { EmptyState } from '@/components/ui/surface'
import { LinkButton } from '@/components/ui/button'

/** Shown by a page whose add-on is off, instead of its data. */
export function AddonOffNotice({ addon, ctx }: { addon: AddonKey; ctx: Pick<TenantContext, 'orgSlug' | 'planKey' | 'permissions'> }) {
  const def = ADDON_BY_KEY.get(addon)!
  const plan = resolveAddonState(def, ctx.planKey, undefined)
  const canSee = ctx.permissions.has('usage.read')
  const canChange = ctx.permissions.has('org.update')
  return (
    <EmptyState
      title={`Enable ${def.name} in Products`}
      description={plan.locked
        ? `${plan.lockedReason} Change the plan, then turn it on in Products.`
        : canChange ? `${def.name} is turned off for this organization. Turn it on in Products to use this page.`
        : `${def.name} is turned off for this organization. Ask an owner or admin to turn it on in Products.`}
      action={canSee ? (
        <div className="flex flex-wrap gap-2">
          <LinkButton href={`/app/${ctx.orgSlug}/products`}>Open Products</LinkButton>
          {plan.locked && <LinkButton href={`/app/${ctx.orgSlug}/settings/subscription`} variant="secondary">Change plan</LinkButton>}
        </div>
      ) : undefined}
    />
  )
}
