import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireTenant } from '@/lib/server/session'
import { isDomainError } from '@/lib/errors'
import { getThread } from '@/modules/inbox'
import { can } from '@/modules/rbac'
import { PageHeader, Notice } from '@/components/ui/surface'
import { StatusBadge } from '@/components/ui/badge'
import { ActionForm, FormMessage, SubmitButton, TextAreaField } from '@/components/ui/form'
import { cn, formatDateTime, timeAgo } from '@/lib/utils'
import { replyAction, setStatusAction } from '../actions'

export default async function ThreadPage({ params }: { params: Promise<{ orgSlug: string; threadId: string }> }) {
  const { orgSlug, threadId } = await params
  const { ctx } = await requireTenant(orgSlug, undefined, `inbox/${threadId}`)
  const { thread, messages } = await getThread(ctx, threadId).catch((e) => { if (isDomainError(e) && e.code === 'NOT_FOUND') notFound(); throw e })

  const writable = ctx.orgStatus === 'active'
  const canPost = can(ctx, thread.kind === 'support' ? 'support.write' : 'inbox.write')
  // Same rule as the service: the person who started it, or someone who may remove members.
  const canClose = writable && (thread.createdBy === ctx.userId || can(ctx, 'members.remove'))
  const closed = thread.status === 'closed'

  return (
    <>
      <nav aria-label="Back" className="mb-3 text-sm">
        <Link href={`/app/${orgSlug}/inbox?kind=${thread.kind}`} className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">Back to {thread.kind === 'support' ? 'support tickets' : 'team threads'}</Link>
      </nav>
      <PageHeader
        title={thread.subject}
        description={<span className="inline-flex flex-wrap items-center gap-2"><StatusBadge status={thread.status} /><span>{thread.kind === 'support' ? 'Support ticket' : 'Team thread'} started by {thread.createdByName ?? 'someone who has left'}</span></span>}
        actions={canClose ? (
          <ActionForm action={setStatusAction.bind(null, orgSlug, threadId, closed ? 'open' : 'closed')} toastOnSuccess>
            <SubmitButton variant="secondary" pendingLabel={closed ? 'Reopening…' : 'Closing…'}>{closed ? 'Reopen thread' : 'Close thread'}</SubmitButton>
          </ActionForm>
        ) : undefined}
      />

      <ol className="mb-8 grid max-w-3xl gap-4" aria-label="Messages">
        {messages.map((m) => m.isSystem ? (
          <li key={m.id} className="rounded-xl border border-dashed border-line-strong bg-surface-2/60 px-4 py-3 text-sm">
            <p className="font-medium text-ink">System message</p>
            <p className="mt-0.5 whitespace-pre-wrap text-ink-2">{m.body}</p>
            <p className="mt-1 text-[13px] text-muted"><time dateTime={m.createdAt.toISOString()} title={formatDateTime(m.createdAt)}>{timeAgo(m.createdAt)}</time></p>
          </li>
        ) : (
          <li key={m.id} className={cn('flex', m.mine && 'justify-end')}>
            <div className={cn('max-w-[min(100%,34rem)] rounded-xl border px-4 py-3 text-sm', m.mine ? 'border-transparent bg-accent-soft' : 'border-line bg-surface')}>
              <p className="font-medium text-ink">{m.authorName ?? 'Someone who has left'}{m.mine && <span className="font-normal text-ink-2"> (you)</span>}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-ink">{m.body}</p>
              <p className="mt-1.5 text-[13px] text-muted"><time dateTime={m.createdAt.toISOString()} title={formatDateTime(m.createdAt)}>{timeAgo(m.createdAt)}</time></p>
            </div>
          </li>
        ))}
      </ol>

      <div className="max-w-3xl">
        {closed ? (
          <Notice title="This thread is closed">{canClose ? 'Reopen it to add a reply.' : 'Replies are turned off. The person who started it, or an admin, can reopen it.'}</Notice>
        ) : !writable ? (
          <Notice tone="warn" title="This organization is read-only">Replies are paused while it is archived.</Notice>
        ) : !canPost ? (
          <Notice title="You can read this thread but not reply">Your role does not include {thread.kind === 'support' ? 'opening support tickets' : 'posting in team threads'}.</Notice>
        ) : (
          <ActionForm action={replyAction.bind(null, orgSlug, threadId)} resetOnSuccess className="grid gap-3">
            <TextAreaField name="body" label="Your reply" maxLength={4000} required rows={4} />
            <FormMessage />
            <div><SubmitButton pendingLabel="Sending…">Send reply</SubmitButton></div>
          </ActionForm>
        )}
      </div>
    </>
  )
}
