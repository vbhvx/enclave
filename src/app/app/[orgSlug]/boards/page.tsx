import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { listBoards } from '@/modules/boards'
import { usageSummary } from '@/modules/limits'
import { can } from '@/modules/rbac'
import { PageHeader, SectionTitle, Surface, EmptyState, Notice } from '@/components/ui/surface'
import { Button, buttonClass } from '@/components/ui/button'
import { ActionForm, SubmitButton, TextField } from '@/components/ui/form'
import { ConfirmAction } from '@/components/ui/confirm'
import { formatDate, timeAgo } from '@/lib/utils'
import { createBoardAction, deleteBoardAction } from './actions'
import { LimitMessage } from './limit-message'
import { MeterChips } from './meter-chips'

export default async function BoardsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'boards.read', 'boards')
  const [boards, usage] = await Promise.all([listBoards(ctx), usageSummary(ctx)])
  const writable = ctx.orgStatus === 'active'
  const canCreate = writable && can(ctx, 'boards.create')
  const canDelete = writable && can(ctx, 'boards.delete')
  const canUpgrade = can(ctx, 'billing.manage')
  const meters = usage.meters.filter((m) => m.metric === 'boards' || m.metric === 'cards')

  return (
    <>
      <PageHeader title="Boards" description="The sample product that runs on Enclave. Every board and card belongs to one organization and counts against its plan." />
      <MeterChips meters={meters} orgSlug={orgSlug} canSeeUsage={can(ctx, 'usage.read')} />

      {!writable && <div className="mb-6"><Notice tone="warn" title="This organization is read-only">Boards can be viewed but not created, changed or deleted until it is restored.</Notice></div>}

      {canCreate ? (
        <Surface className="mb-8 p-5">
          <ActionForm action={createBoardAction.bind(null, orgSlug)} resetOnSuccess toastOnSuccess className="grid gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <TextField name="title" label="New board" placeholder="Board title" maxLength={80} required autoComplete="off" className="min-w-0 flex-1 basis-60" />
              <SubmitButton pendingLabel="Creating…">Create board</SubmitButton>
            </div>
            <LimitMessage canUpgrade={canUpgrade} />
          </ActionForm>
        </Surface>
      ) : writable && <p className="mb-8 text-sm text-ink-2">Your role ({ctx.role.name}) can view boards but not create them.</p>}

      <SectionTitle title="Your boards" />
      {boards.length === 0 ? (
        <EmptyState title="No boards yet" description={canCreate ? 'Create a board above. Each one adds to the boards meter, so you can watch the plan limit work.' : 'Boards created by your team will appear here.'} />
      ) : (
        <Surface>
          <ul className="divide-y divide-line">
            {boards.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0">
                  <Link href={`/app/${orgSlug}/boards/${b.id}`} className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">{b.title}</Link>
                  <p className="tnum mt-0.5 text-[13px] text-muted">
                    {b.cardCount} {b.cardCount === 1 ? 'card' : 'cards'} · created by {b.createdByName ?? 'someone who has left'} · <time dateTime={b.createdAt.toISOString()} title={formatDate(b.createdAt)}>{timeAgo(b.createdAt)}</time>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                <a href={`/app/${orgSlug}/boards/${b.id}/export`} download className={buttonClass('ghost', 'sm')} aria-label={`Download export of ${b.title}`}>Download export</a>
                {canDelete && (
                  <ConfirmAction
                    trigger={<Button variant="ghost" size="sm" aria-label={`Delete board ${b.title}`}>Delete board</Button>}
                    title={`Delete ${b.title}?`}
                    description={`This removes the board and its ${b.cardCount} ${b.cardCount === 1 ? 'card' : 'cards'}. It cannot be undone.`}
                    submitLabel="Delete board"
                    action={deleteBoardAction.bind(null, orgSlug)}
                    hidden={{ boardId: b.id }}
                  />
                )}
                </div>
              </li>
            ))}
          </ul>
        </Surface>
      )}
    </>
  )
}
