import Link from 'next/link'
import type { ReactNode } from 'react'
import type { TenantContext } from '@/lib/context'
import { can } from '@/modules/rbac'
import { canAssignRole } from '@/modules/rbac/rules'
import { listRoles } from '@/modules/rbac/roles'
import { usageSummary } from '@/modules/limits'
import { listBoards } from '@/modules/boards'
import { listRuns } from '@/modules/isolation'
import { listThreads } from '@/modules/inbox'
import { unreadCount } from '@/modules/notifications'
import type { User } from '@/modules/identity'
import { listAudit } from '@/modules/audit'
import { listInvitations } from '@/modules/invitations'
import { Notice, SectionTitle, Surface } from '@/components/ui/surface'
import { UsageMeter } from '@/components/ui/meter'
import { buttonClass } from '@/components/ui/button'
import { InviteDialog } from '@/components/app/invite-dialog'
import { ChecklistList } from '@/app/_components/checklist-list'
import { devMailAvailable, loadChecklist } from '@/app/_lib/checklist'
import { Widget } from './customize'
import { formatDateTime, formatNumber, timeAgo } from '@/lib/utils'
import { inviteAction } from '../invitations/actions'

export function WidgetSkeleton({ label, className }: { label: string; className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 ${className ?? 'h-40'}`} role="status"><span className="sr-only">Loading {label}</span></div>
}

function WidgetError({ title }: { title: string }) {
  return <Notice tone="deny" title={`${title} could not load`}>Refresh the page to try again. The rest of the dashboard still works.</Notice>
}

// Each widget catches its own failure so one slow or broken query never takes the page down.
async function guard<T>(fn: () => Promise<T>): Promise<{ ok: true; v: T } | { ok: false }> {
  try { return { ok: true, v: await fn() } } catch (e) { console.error('[dashboard widget]', e); return { ok: false } }
}

export async function UsageWidget({ ctx }: { ctx: TenantContext }) {
  const r = await guard(() => usageSummary(ctx))
  if (!r.ok) return <WidgetError title="Usage" />
  const u = r.v
  return (
    <Surface className="p-5">
      <SectionTitle
        title="Usage on the plan"
        description={`${u.plan.name} plan. Boards, members and cards are hard limits; API requests are counted this month.`}
        actions={<Link href={`/app/${ctx.orgSlug}/usage`} className="text-sm font-medium text-ink underline underline-offset-2">Full usage</Link>}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        {u.meters.map((m) => <UsageMeter key={m.metric} label={m.label} used={m.used} limit={m.limit} state={m.state} kind={m.kind} compact />)}
      </div>
      {u.overLimit && <p className="mt-4 text-sm text-deny">Something is over its limit. Existing data stays, and new items are blocked until usage drops or the plan changes.</p>}
    </Surface>
  )
}

const ACTION_TEXT: Record<string, string> = {
  'org.created': 'created the organization', 'org.renamed': 'renamed the organization', 'org.slug_changed': 'changed the address', 'org.archived': 'archived the organization',
  'org.restored': 'restored the organization', 'org.deletion_scheduled': 'scheduled the organization for deletion',
  'member.added': 'joined', 'member.removed': 'removed a member', 'member.left': 'left the organization', 'member.role_changed': 'changed a member’s role',
  'member.suspended': 'suspended a member', 'member.reinstated': 'reinstated a member',
  'invitation.created': 'sent an invitation', 'invitation.resent': 'resent an invitation', 'invitation.revoked': 'revoked an invitation', 'invitation.accepted': 'accepted an invitation',
  'role.created': 'created a role', 'role.permissions_changed': 'changed role permissions', 'role.deleted': 'deleted a role',
  'plan.changed': 'changed the plan', 'subscription.cancel_scheduled': 'scheduled the subscription to end', 'subscription.cancel_undone': 'kept the subscription',
  'apikey.created': 'created an API key', 'apikey.revoked': 'revoked an API key',
  'billing.payment_method_added': 'added a payment method', 'billing.payment_method_removed': 'removed a payment method',
}
const sentence = (action: string) => ACTION_TEXT[action] ?? action.replace(/[._]/g, ' ')

export async function ActivityWidget({ ctx }: { ctx: TenantContext }) {
  const r = await guard(() => listAudit(ctx, { limit: 8 }))
  if (!r.ok) return <WidgetError title="Recent activity" />
  return (
    <Surface className="p-5">
      <SectionTitle title="Recent activity" actions={<Link href={`/app/${ctx.orgSlug}/audit`} className="text-sm font-medium text-ink underline underline-offset-2">Open audit log</Link>} />
      {r.v.rows.length === 0 ? (
        <p className="text-sm text-ink-2">Nothing has happened yet. Invite someone or create a board and it will show up here.</p>
      ) : (
        <ul className="divide-y divide-line">
          {r.v.rows.map((a) => (
            <li key={a.id} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
              <span className="min-w-0 text-ink-2"><span className="font-medium text-ink">{a.actorName ?? 'System'}</span> {sentence(a.action)}</span>
              <time className="shrink-0 text-[13px] text-muted" dateTime={a.createdAt.toISOString()} title={formatDateTime(a.createdAt)}>{timeAgo(a.createdAt)}</time>
            </li>
          ))}
        </ul>
      )}
    </Surface>
  )
}

export async function InvitationsWidget({ ctx }: { ctx: TenantContext }) {
  const r = await guard(() => listInvitations(ctx))
  if (!r.ok) return <WidgetError title="Pending invitations" />
  const pending = r.v.filter((i) => i.effectiveStatus === 'pending')
  return (
    <Surface className="p-5">
      <SectionTitle title="Pending invitations" />
      <p className="tnum text-3xl font-semibold text-ink">{formatNumber(pending.length)}</p>
      {pending.length === 0 ? (
        <p className="mt-1 text-sm text-ink-2">Nobody is waiting to join.</p>
      ) : (
        <ul className="mt-3 grid gap-1.5 text-sm">
          {pending.slice(0, 3).map((i) => (
            <li key={i.id} className="flex justify-between gap-3"><span className="min-w-0 truncate text-ink">{i.email}</span><span className="shrink-0 text-[13px] text-muted" title={formatDateTime(i.expiresAt)}>expires {timeAgo(i.expiresAt)}</span></li>
          ))}
        </ul>
      )}
      <Link href={`/app/${ctx.orgSlug}/invitations`} className="mt-4 inline-block text-sm font-medium text-ink underline underline-offset-2">Manage invitations</Link>
    </Surface>
  )
}

export async function QuickActionsWidget({ ctx }: { ctx: TenantContext }) {
  const slug = ctx.orgSlug
  const writable = ctx.orgStatus === 'active'
  const roles = can(ctx, 'members.invite') && writable ? (await guard(() => listRoles(ctx))) : null
  const assignable = roles?.ok ? roles.v.filter((r) => canAssignRole(ctx.role.rank, r.rank)) : []
  const links: { label: string; href: string; show: boolean }[] = [
    { label: 'New board', href: `/app/${slug}/boards`, show: can(ctx, 'boards.create') && writable },
    { label: 'Browse templates', href: `/app/${slug}/explore`, show: true },
    { label: 'Create API key', href: `/app/${slug}/settings/api-keys`, show: can(ctx, 'apikeys.manage') && writable },
    { label: 'Get help', href: `/app/${slug}/support`, show: true },
    { label: 'Run isolation check', href: `/app/${slug}/isolation`, show: can(ctx, 'isolation.run') },
    { label: 'Change plan', href: `/app/${slug}/settings/subscription`, show: can(ctx, 'billing.manage') },
  ]
  const shown = links.filter((l) => l.show)
  const canInvite = assignable.length > 0
  const body: ReactNode = (
    <div className="flex flex-wrap gap-2">
      {shown.map((l) => <Link key={l.label} href={l.href} className={buttonClass('secondary')}>{l.label}</Link>)}
      {canInvite && <InviteDialog action={inviteAction.bind(null, slug)} roles={assignable.map((r) => ({ id: r.id, name: r.name }))} defaultRoleId={assignable.find((r) => r.key === 'member')?.id} label="Invite someone" variant="secondary" />}
    </div>
  )
  return (
    <Surface className="p-5">
      <SectionTitle title="Quick actions" />
      {body}
    </Surface>
  )
}


interface Stat { key: string; label: string; value: string; href: string }

/** Key numbers. A number the person's role cannot see is left out, and one that fails to load is left out too. */
export async function KeyNumbersWidget({ ctx }: { ctx: TenantContext }) {
  const base = `/app/${ctx.orgSlug}`
  const [boards, usage, runs, unread, threads] = await Promise.all([
    can(ctx, 'boards.read') ? guard(() => listBoards(ctx)) : null,
    can(ctx, 'usage.read') ? guard(() => usageSummary(ctx)) : null,
    can(ctx, 'isolation.run') ? guard(() => listRuns(ctx, 50)) : null,
    can(ctx, 'notifications.read') ? guard(() => unreadCount(ctx)) : null,
    guard(() => listThreads(ctx)),
  ])
  const stats: Stat[] = []
  if (boards?.ok) stats.push({ key: 'boards', label: 'Boards', value: formatNumber(boards.v.length), href: `${base}/boards` })
  if (usage?.ok) stats.push({ key: 'api', label: 'API requests this month', value: formatNumber(usage.v.meters.find((m) => m.metric === 'api_requests')?.used ?? 0), href: `${base}/usage` })
  if (runs?.ok) stats.push({ key: 'runs', label: 'Isolation runs', value: runs.v.length >= 50 ? '50+' : formatNumber(runs.v.length), href: `${base}/isolation` })
  if (unread?.ok) stats.push({ key: 'unread', label: 'Unread notifications', value: formatNumber(unread.v), href: `${base}/notifications` })
  if (threads.ok) stats.push({ key: 'threads', label: 'Open conversations', value: formatNumber(threads.v.filter((t) => t.status === 'open').length), href: `${base}/inbox` })
  if (stats.length === 0) return null
  return (
    <ul aria-label="Key numbers" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {stats.map((s) => (
        <li key={s.key} className="min-w-0">
          <Link href={s.href} className="block h-full rounded-xl border border-line bg-surface p-4 transition-colors hover:bg-surface-2">
            <span className="tnum block text-2xl font-semibold text-ink">{s.value}</span>
            <span className="mt-0.5 block text-[13px] text-ink-2">{s.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** The launch checklist, as a widget. Not shown once every applicable item is done. */
export async function GetStartedWidget({ ctx, user }: { ctx: TenantContext; user: User }) {
  const r = await guard(() => loadChecklist(user, ctx))
  if (!r.ok) return <WidgetError title="The checklist" />
  if (r.v.allDone) return null
  return (
    <Widget id="getstarted">
      <Surface className="p-5">
        <SectionTitle title="Get started" description={`${r.v.done} of ${r.v.total} done. Each item checks itself off. Hide this list under Customize.`} />
        <ChecklistList list={r.v} devMail={devMailAvailable()} />
      </Surface>
    </Widget>
  )
}
