import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireTenant } from '@/lib/server/session'
import { isDomainError } from '@/lib/errors'
import { getBoard, type CardRow } from '@/modules/boards'
import { usageSummary } from '@/modules/limits'
import { can } from '@/modules/rbac'
import { PageHeader, Surface, Notice } from '@/components/ui/surface'
import { Button, buttonClass } from '@/components/ui/button'
import { ActionForm, FormMessage, SubmitButton, TextField } from '@/components/ui/form'
import { ConfirmAction } from '@/components/ui/confirm'
import { timeAgo } from '@/lib/utils'
import { createCardAction, deleteCardAction, moveCardAction } from '../actions'
import { LimitMessage } from '../limit-message'
import { MeterChips } from '../meter-chips'

const COLUMNS = [
  { key: 'todo', label: 'To do' },
  { key: 'doing', label: 'Doing' },
  { key: 'done', label: 'Done' },
] as const

export default async function BoardPage({ params }: { params: Promise<{ orgSlug: string; boardId: string }> }) {
  const { orgSlug, boardId } = await params
  const { user, ctx } = await requireTenant(orgSlug, 'boards.read', `boards/${boardId}`)
  // A board in another organization is invisible here: the same 404 as a board that does not exist.
  const [{ board, cards }, usage] = await Promise.all([
    getBoard(ctx, boardId).catch((e) => { if (isDomainError(e) && e.code === 'NOT_FOUND') notFound(); throw e }),
    usageSummary(ctx),
  ])
  const writable = ctx.orgStatus === 'active'
  const canAdd = writable && can(ctx, 'cards.create')
  const canUpgrade = can(ctx, 'billing.manage')
  const meters = usage.meters.filter((m) => m.metric === 'cards')

  // Same rule as the service: edit any card, or your own card with cards.edit_own.
  const mayEdit = (c: CardRow) => writable && (can(ctx, 'cards.edit_any') || (can(ctx, 'cards.edit_own') && c.createdBy === user.id))
  const mayDelete = (c: CardRow) => can(ctx, 'cards.delete') && mayEdit(c)
  const whyLocked = (c: CardRow) =>
    !writable ? 'This organization is read-only.'
    : !can(ctx, 'cards.edit_own') && !can(ctx, 'cards.edit_any') ? `Your role (${ctx.role.name}) can view cards but not change them.`
    : `Only ${c.createdByName ?? 'its author'} or someone who can edit any card can change this card.`

  return (
    <>
      <nav aria-label="Back" className="mb-3 text-sm"><Link href={`/app/${orgSlug}/boards`} className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">Back to boards</Link></nav>
      <PageHeader title={board.title} description={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}. Created by ${board.createdByName ?? 'someone who has left'}.`}
        actions={<a href={`/app/${orgSlug}/boards/${boardId}/export`} download className={buttonClass('secondary')}>Download export</a>} />
      <MeterChips meters={meters} orgSlug={orgSlug} canSeeUsage={can(ctx, 'usage.read')} />

      {!writable && <div className="mb-6"><Notice tone="warn" title="This organization is read-only">Cards cannot be added, moved or deleted until it is restored.</Notice></div>}

      {canAdd && (
        <Surface className="mb-8 p-5">
          <ActionForm action={createCardAction.bind(null, orgSlug, boardId)} resetOnSuccess toastOnSuccess className="grid gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <TextField name="title" label="New card" placeholder="Card title" maxLength={140} required autoComplete="off" className="min-w-0 flex-1 basis-60" hint="New cards start in To do." />
              <SubmitButton pendingLabel="Adding…">Add card</SubmitButton>
            </div>
            <LimitMessage canUpgrade={canUpgrade} />
          </ActionForm>
        </Surface>
      )}
      {!canAdd && writable && <p className="mb-8 text-sm text-ink-2">Your role ({ctx.role.name}) can view cards but not add them.</p>}

      <div className="grid gap-6 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const inCol = cards.filter((c) => c.column === col.key)
          return (
            <section key={col.key} aria-labelledby={`col-${col.key}`}>
              <h2 id={`col-${col.key}`} className="mb-3 flex items-baseline justify-between text-sm font-semibold text-ink">
                {col.label}<span className="tnum font-normal text-muted">{inCol.length}</span>
              </h2>
              {inCol.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-sm text-ink-2">No cards in {col.label}.</p>
              ) : (
                <ul className="grid gap-3">
                  {inCol.map((c) => {
                    const edit = mayEdit(c)
                    return (
                      <li key={c.id} className="rounded-xl border border-line bg-surface p-3.5">
                        <p className="break-words text-sm font-medium text-ink">{c.title}</p>
                        <p className="mt-0.5 text-[13px] text-muted">{c.createdByName ?? 'Someone who has left'} · {timeAgo(c.createdAt)}</p>
                        {edit ? (
                          <div className="mt-3 grid gap-2">
                            <div className="flex flex-wrap gap-2">
                              {COLUMNS.filter((x) => x.key !== col.key).map((x) => (
                                <ActionForm key={x.key} action={moveCardAction.bind(null, orgSlug)} toastOnSuccess>
                                  <input type="hidden" name="cardId" value={c.id} />
                                  <input type="hidden" name="column" value={x.key} />
                                  <SubmitButton variant="secondary" size="sm" aria-label={`Move ${c.title} to ${x.label}`}>Move to {x.label}</SubmitButton>
                                  <FormMessage className="mt-1.5" />
                                </ActionForm>
                              ))}
                              {mayDelete(c) && (
                                <ConfirmAction
                                  trigger={<Button variant="ghost" size="sm" aria-label={`Delete card ${c.title}`}>Delete card</Button>}
                                  title="Delete this card?" description={`"${c.title}" will be removed from ${board.title}.`}
                                  submitLabel="Delete card" action={deleteCardAction.bind(null, orgSlug)} hidden={{ cardId: c.id }}
                                />
                              )}
                            </div>
                          </div>
                        ) : (
                          <p className="mt-2 text-[13px] text-ink-2">{whyLocked(c)}</p>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}
