import { requireTenant } from '@/lib/server/session'
import { listAddons } from '@/modules/addons'
import { PageHeader, Notice } from '@/components/ui/surface'
import { LinkButton } from '@/components/ui/button'
import { setAddonAction } from './actions'
import { AddonSwitch } from './addon-switch'

export default async function ProductsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'usage.read', 'products')
  const addons = await listAddons(ctx)
  const canChange = ctx.permissions.has('org.update') && ctx.orgStatus === 'active'
  const canChangePlan = ctx.permissions.has('billing.manage')

  return (
    <>
      <PageHeader title="Products" description={`Add-ons for ${ctx.orgName}. Turn a product off to hide its pages and stop its features. Your data stays where it is.`} />

      {!canChange && (
        <div className="mb-6">
          <Notice tone="warn" title={ctx.orgStatus === 'active' ? 'You can see these settings but not change them' : 'This organization is read-only'}>
            {ctx.orgStatus === 'active' ? 'Ask an owner or admin to turn add-ons on or off.' : 'Restore the organization to change add-ons.'}
          </Notice>
        </div>
      )}

      <ul className="grid gap-4 md:grid-cols-2">
        {addons.map((a) => (
          <li key={a.key} className="grid content-between gap-5 rounded-xl border border-line bg-surface p-5">
            <div>
              <h2 className="text-base font-semibold text-ink">{a.name}</h2>
              <p className="mt-1 text-sm text-ink-2">{a.description}</p>
            </div>
            {a.locked ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-2">{a.lockedReason}</p>
                {canChangePlan
                  ? <LinkButton href={`/app/${orgSlug}/settings/subscription`} variant="secondary" size="sm">Change plan</LinkButton>
                  : <p className="text-[13px] text-muted">An owner can change the plan.</p>}
              </div>
            ) : (
              <AddonSwitch action={setAddonAction.bind(null, orgSlug)} addon={a.key} name={`${a.name} for ${ctx.orgName}`} enabled={a.enabled} disabled={!canChange} />
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
