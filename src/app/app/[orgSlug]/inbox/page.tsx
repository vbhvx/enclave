import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { listThreads } from '@/modules/inbox'
import { can } from '@/modules/rbac'
import { PageHeader, EmptyState, Surface } from '@/components/ui/surface'
import { TabNav } from '@/components/ui/tabs'
import { StatusBadge } from '@/components/ui/badge'
import { LinkButton } from '@/components/ui/button'
import { timeAgo } from '@/lib/utils'
import { createThreadAction } from './actions'
import { NewThread } from './new-thread'

export default async function InboxPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<{ kind?: string }> }) {
  const { orgSlug } = await params
  const { kind: k } = await searchParams
  const kind = k === 'support' ? 'support' : 'team'
  const { ctx } = await requireTenant(orgSlug, undefined, 'inbox')
  const threads = await listThreads(ctx, kind)
  const writable = ctx.orgStatus === 'active'

  return (
    <>
      <PageHeader
        title="Inbox"
        description="Team threads for talking things through, and the support tickets you have opened."
        actions={kind === 'team' && can(ctx, 'inbox.write') && writable ? <NewThread action={createThreadAction.bind(null, orgSlug)} /> : undefined}
      />
      <TabNav current={kind} items={[
        { key: 'team', label: 'Team', href: `/app/${orgSlug}/inbox?kind=team` },
        { key: 'support', label: 'Support', href: `/app/${orgSlug}/inbox?kind=support` },
      ]} />

      {threads.length === 0 ? (
        kind === 'team' ? (
          <EmptyState title="No team threads yet" description={can(ctx, 'inbox.write') ? 'Start a thread to share an update or ask the team a question.' : 'Threads started by your team will appear here. Your role can read but not post.'} />
        ) : (
          <EmptyState title="No support tickets" description="Tickets you open from the support page are listed here, with their replies."
            action={<LinkButton href={`/app/${orgSlug}/support`} variant="secondary" size="sm">Open a ticket</LinkButton>} />
        )
      ) : (
        <Surface>
          <ul className="divide-y divide-line">
            {threads.map((t) => (
              <li key={t.id}>
                <Link href={`/app/${orgSlug}/inbox/${t.id}`} className="grid gap-1 px-4 py-4 hover:bg-surface-2/60">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{t.subject}</span>
                    <StatusBadge status={t.status} />
                  </span>
                  {t.lastSnippet && <span className="line-clamp-1 text-sm text-ink-2">{t.lastSnippet}</span>}
                  <span className="text-[13px] text-muted">
                    Started by {t.createdByName ?? 'someone who has left'} · {t.messageCount} {t.messageCount === 1 ? 'message' : 'messages'} · updated <time dateTime={t.updatedAt.toISOString()}>{timeAgo(t.updatedAt)}</time>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Surface>
      )}
    </>
  )
}
