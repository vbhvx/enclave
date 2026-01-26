import { requireTenant } from '@/lib/server/session'
import { can } from '@/modules/rbac'
import { SLUG_CHANGE_COOLDOWN_DAYS, getOrgDetails, slugCooldownRemainingMs } from '@/modules/orgs'
import { CopyButton } from '@/components/ui/copy-button'
import { StatusBadge } from '@/components/ui/badge'
import { Notice, PageHeader, SectionTitle, Surface, DescriptionList } from '@/components/ui/surface'
import { formatDate } from '@/lib/utils'
import { archiveOrgAction, changeSlugAction, renameOrgAction, restoreOrgAction, scheduleDeletionAction } from './actions'
import { AddressForm, DangerZone, RenameForm } from './general-forms'

export default async function GeneralSettings({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx, user } = await requireTenant(orgSlug, 'org.update', 'settings/general')
  const org = await getOrgDetails(ctx)
  const writable = org.status === 'active'
  const wait = slugCooldownRemainingMs(org.slugChangedAt)
  const nextChange = wait > 0 && org.slugChangedAt ? new Date(org.slugChangedAt.getTime() + SLUG_CHANGE_COOLDOWN_DAYS * 86_400_000).toISOString() : null
  const canArchive = can(ctx, 'org.archive')
  const canDelete = can(ctx, 'org.delete')

  return (
    <>
      <PageHeader title="General" description="Name, address and the life of this organization." />
      {!writable && <div className="mb-6"><Notice tone={org.status === 'archived' ? 'warn' : 'deny'} title={org.status === 'archived' ? 'Archived' : 'Scheduled for deletion'}>Name and address cannot be changed until the organization is restored.</Notice></div>}

      <div className="grid max-w-3xl gap-10">
        <section>
          <SectionTitle title="Details" />
          <Surface className="p-5">
            <DescriptionList items={[
              { label: 'Status', value: <StatusBadge status={org.status} /> },
              { label: 'Created', value: formatDate(org.createdAt) },
              { label: 'Address', value: <span className="font-mono text-[13px]">/app/{org.slug}</span> },
              {
                label: 'Organization id',
                value: (
                  <span className="flex flex-wrap items-center gap-2">
                    <code className="break-all font-mono text-[13px]">{org.id}</code>
                    <CopyButton value={org.id} label="Copy id" />
                  </span>
                ),
              },
            ]} />
            <p className="mt-4 text-[13px] text-muted">API requests use the organization id in the path, for example /api/v1/orgs/{'{id}'}/usage. The address can change; the id never does.</p>
          </Surface>
        </section>

        <section>
          <SectionTitle title="Name" description="Shown in the sidebar, in emails and on invitations." />
          <RenameForm action={renameOrgAction.bind(null, orgSlug)} name={org.name} disabled={!writable} />
        </section>

        <section>
          <SectionTitle title="Address" description={`The address can be changed once every ${SLUG_CHANGE_COOLDOWN_DAYS} days. The old address keeps redirecting to the new one for 90 days, then it is free for others to take.`} />
          <AddressForm action={changeSlugAction.bind(null, orgSlug)} slug={org.slug} nextChange={nextChange} disabled={!writable} />
        </section>

        {(canArchive || canDelete || org.status === 'pending_delete') && (
          <section>
            <SectionTitle title="Danger zone" />
            <DangerZone status={org.status} slug={org.slug} canArchive={canArchive} canDelete={canDelete} deleteAfter={org.deleteAfter?.toISOString() ?? null}
              archive={archiveOrgAction.bind(null, orgSlug)} restore={restoreOrgAction.bind(null, orgSlug)} remove={scheduleDeletionAction.bind(null, orgSlug)} hasPassword={user.hasPassword} />
          </section>
        )}
      </div>
    </>
  )
}
