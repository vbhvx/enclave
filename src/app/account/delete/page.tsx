import type { Metadata } from 'next'
import Link from 'next/link'
import { Notice, PageHeader, SectionTitle, Surface } from '@/components/ui/surface'
import { requireAuth } from '@/lib/server/session'
import { formatDate } from '@/lib/utils'
import { deletionPlan } from '@/modules/identity/lifecycle'
import { DeactivateButton, DeleteButton, KeepAccountForm } from './controls'

export const metadata: Metadata = { title: 'Deactivate or delete' }
export const dynamic = 'force-dynamic'

export default async function DeletePage() {
  const { user } = await requireAuth({ next: '/account/delete', allowPendingDelete: true })

  if (user.status === 'pending_delete') {
    return (
      <>
        <PageHeader title="Your account is scheduled for deletion" />
        <div className="grid max-w-xl gap-6">
          <Notice tone="deny" title={user.deleteAfter ? `It will be deleted on ${formatDate(user.deleteAfter)}` : 'Deletion is scheduled'}>
            Until then you can change your mind. Organizations that were deleted with you come back too. This is the only page you can use while the deletion is scheduled.
          </Notice>
          <KeepAccountForm />
        </div>
      </>
    )
  }

  const plan = await deletionPlan(user.id)
  return (
    <>
      <PageHeader title="Deactivate or delete" description="Two different things. Deactivating is a pause you can undo; deleting is permanent. Both ask for your password." />
      <div className="grid max-w-2xl gap-10">
        <section>
          <SectionTitle title="Deactivate" />
          <Surface className="grid gap-4 p-5">
            <p className="text-sm text-ink-2">Signs you out everywhere and stops your API keys. Nothing is deleted: your data and memberships stay, and when you log in again you are offered to reactivate.</p>
            <div><DeactivateButton hasPassword={user.hasPassword} /></div>
          </Surface>
        </section>

        <section>
          <SectionTitle title="Delete account" description="Permanent. There is no waiting period and it cannot be undone." />
          <Surface className="grid gap-6 p-5">
            <div className="grid gap-5">
              <PlanGroup title="Deleted together with you" empty="No organization has only you in it."
                note="You are the only member. These are permanently deleted with your account, with their boards, files and API keys." items={plan.willDelete.map((o) => ({ key: o.id, node: o.name }))} />
              <PlanGroup title="Transfer ownership first" empty="You are not the only owner of any organization that has other members." tone="warn"
                note="Other people depend on these. Make someone else an owner, then come back."
                items={plan.blocked.map((o) => ({ key: o.id, node: <span>{o.name}, {o.members} members. <Link className="font-medium text-accent underline underline-offset-2" href={`/app/${o.slug}/members`}>Open members</Link></span> }))} />
              <PlanGroup title="You simply leave" empty="You belong to no other organizations." note="Others keep running without you."
                items={plan.willLeave.map((o) => ({ key: o.id, node: o.name }))} />
            </div>
            {plan.blocked.length > 0 ? (
              <Notice tone="warn" title="Deleting is blocked">Transfer ownership of the organizations above, then return to this page.</Notice>
            ) : (
              <div><DeleteButton hasPassword={user.hasPassword} /></div>
            )}
          </Surface>
        </section>
      </div>
    </>
  )
}

function PlanGroup({ title, note, empty, items, tone }: { title: string; note: string; empty: string; items: { key: string; node: React.ReactNode }[]; tone?: 'warn' }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">{title} <span className="font-normal text-muted">{items.length}</span></h3>
      {items.length === 0 ? <p className="mt-1 text-sm text-muted">{empty}</p> : (
        <>
          <p className="mt-1 text-sm text-ink-2">{note}</p>
          <ul className={`mt-2 grid gap-1 rounded-lg px-4 py-3 text-sm text-ink ${tone === 'warn' ? 'bg-warn-soft' : 'bg-surface-2'}`}>
            {items.map((i) => <li key={i.key}>{i.node}</li>)}
          </ul>
        </>
      )}
    </div>
  )
}
