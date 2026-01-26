import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { listNotifications } from '@/modules/notifications'
import { PageHeader, EmptyState, Surface } from '@/components/ui/surface'
import { Badge } from '@/components/ui/badge'
import { ActionForm, SubmitButton } from '@/components/ui/form'
import { cn, formatDateTime, timeAgo } from '@/lib/utils'
import { markReadAction } from './actions'

// Where each kind of notification leads. Unknown kinds are shown without a link.
const TARGETS: Record<string, { path: string; label: string }> = {
  'usage.threshold_crossed': { path: 'usage', label: 'See usage' },
  'member.added': { path: 'members', label: 'See members' },
  'member.role_changed': { path: 'members', label: 'See members' },
  'plan.over_limit': { path: 'settings/subscription', label: 'See plan' },
}

export default async function NotificationsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'notifications.read', 'notifications')
  const items = await listNotifications(ctx, { limit: 50 })
  const unread = items.filter((n) => !n.readAt).length
  const markOne = markReadAction.bind(null, orgSlug)

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Alerts for this organization that are addressed to you, newest first."
        actions={unread > 0 ? (
          <ActionForm action={markOne} toastOnSuccess>
            <SubmitButton variant="secondary" pendingLabel="Marking…">Mark all as read</SubmitButton>
          </ActionForm>
        ) : undefined}
      />

      <p className="mb-4 text-sm text-ink-2" aria-live="polite">{unread === 0 ? 'You are all caught up.' : `${unread} unread of ${items.length} shown.`}</p>

      {items.length === 0 ? (
        <EmptyState title="No notifications yet" description="You will see alerts here when usage nears a plan limit, when people join, or when a role changes." />
      ) : (
        <Surface>
          <ul className="divide-y divide-line">
            {items.map((n) => {
              const target = TARGETS[n.kind]
              const isNew = !n.readAt
              return (
                <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-4">
                  <div className="min-w-0 flex-1">
                    <p className={cn('flex flex-wrap items-center gap-2 text-sm', isNew ? 'font-semibold text-ink' : 'font-normal text-ink-2')}>
                      {isNew && <Badge tone="accent">New</Badge>}
                      <span>{n.title}</span>
                    </p>
                    {n.body && <p className={cn('mt-0.5 text-sm', isNew ? 'text-ink-2' : 'text-muted')}>{n.body}</p>}
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
                      <time dateTime={n.createdAt.toISOString()} title={formatDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</time>
                      {target && <Link href={`/app/${orgSlug}/${target.path}`} className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">{target.label}</Link>}
                    </p>
                  </div>
                  {isNew && (
                    <ActionForm action={markOne} toastOnSuccess>
                      <input type="hidden" name="id" value={n.id} />
                      <SubmitButton variant="ghost" size="sm" aria-label={`Mark as read: ${n.title}`}>Mark as read</SubmitButton>
                    </ActionForm>
                  )}
                </li>
              )
            })}
          </ul>
        </Surface>
      )}
    </>
  )
}
