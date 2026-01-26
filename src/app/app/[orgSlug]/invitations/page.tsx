import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { can } from '@/modules/rbac'
import { canAssignRole } from '@/modules/rbac/rules'
import { INVITE_TTL_DAYS, listInvitations } from '@/modules/invitations'
import { listRoles } from '@/modules/rbac/roles'
import { usageSummary } from '@/modules/limits'
import { EmptyState, Notice, PageHeader } from '@/components/ui/surface'
import { StatusBadge } from '@/components/ui/badge'
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table'
import { InviteDialog } from '@/components/app/invite-dialog'
import { cn, formatDateTime, timeAgo } from '@/lib/utils'
import { inviteAction, resendInvitationAction, revokeInvitationAction } from './actions'
import { ResendInvitation, RevokeInvitation } from './invite-row-actions'

const TABS = [
  { key: 'pending', label: 'Pending' }, { key: 'accepted', label: 'Accepted' }, { key: 'revoked', label: 'Revoked' }, { key: 'expired', label: 'Expired' }, { key: 'all', label: 'All' },
] as const

export default async function InvitationsPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { orgSlug } = await params
  const sp = await searchParams
  const { ctx } = await requireTenant(orgSlug, 'members.invite', 'invitations')
  const status = TABS.some((t) => t.key === sp.status) ? sp.status! : 'pending'

  const [all, roles, usage] = await Promise.all([
    listInvitations(ctx),
    listRoles(ctx),
    can(ctx, 'usage.read') ? usageSummary(ctx).catch(() => null) : Promise.resolve(null),
  ])
  const counts: Record<string, number> = { all: all.length, pending: 0, accepted: 0, revoked: 0, expired: 0 }
  for (const i of all) counts[i.effectiveStatus]!++
  const rows = status === 'all' ? all : all.filter((i) => i.effectiveStatus === status)

  const assignable = roles.filter((r) => canAssignRole(ctx.role.rank, r.rank))
  const members = usage?.meters.find((m) => m.metric === 'members')
  const seats = members ? members.used + usage!.pendingInvites : 0
  const seatsFull = !!members && seats >= members.limit
  const writable = ctx.orgStatus === 'active'
  const base = `/app/${orgSlug}`

  return (
    <>
      <PageHeader
        title="Invitations"
        description={`Each invitation link works for ${INVITE_TTL_DAYS} days. After that it expires and you can resend it for another ${INVITE_TTL_DAYS} days, or revoke it.`}
        actions={writable && assignable.length ? <InviteDialog action={inviteAction.bind(null, orgSlug)} roles={assignable.map((r) => ({ id: r.id, name: r.name }))} defaultRoleId={assignable.find((r) => r.key === 'member')?.id} label="Invite member" /> : undefined}
      />

      {members && (seatsFull || seats >= members.limit - 1) && (
        <div className="mb-5">
          <Notice tone={seatsFull ? 'deny' : 'warn'} title={seatsFull ? 'No seats left' : 'One seat left'}
            action={can(ctx, 'billing.manage') ? <Link href={`${base}/settings/subscription`} className="text-sm font-medium text-ink underline">Change plan</Link> : undefined}>
            {members.used} members and {usage!.pendingInvites} pending invitations use {seats} of {members.limit} seats on the {usage!.plan.name} plan.
            {seatsFull ? ' New invitations are blocked until someone leaves, an invitation is revoked, or the plan changes.' : ''}
            {!can(ctx, 'billing.manage') && ' Ask an owner to change the plan.'}
          </Notice>
        </div>
      )}
      {!writable && <div className="mb-5"><Notice tone="warn" title="Read only">This organization is not active, so invitations cannot be sent or changed.</Notice></div>}

      <nav aria-label="Invitation status" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <Link key={t.key} href={`${base}/invitations?status=${t.key}`} aria-current={t.key === status ? 'page' : undefined}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors', t.key === status ? 'border-accent font-medium text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>
            {t.label} <span className="tnum text-muted">{counts[t.key]}</span>
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState
          title={status === 'pending' ? 'No pending invitations' : status === 'all' ? 'No invitations yet' : `No ${status} invitations`}
          description={status === 'pending' || status === 'all' ? 'Invite a teammate to give them access to this organization.' : 'Nothing here right now.'}
          action={status === 'pending' && writable && assignable.length ? <InviteDialog action={inviteAction.bind(null, orgSlug)} roles={assignable.map((r) => ({ id: r.id, name: r.name }))} defaultRoleId={assignable.find((r) => r.key === 'member')?.id} /> : undefined}
        />
      ) : (
        <Table aria-label="Invitations">
          <THead><tr><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Invited by</Th><Th>Expires</Th><Th>Resent</Th><Th><span className="sr-only">Actions</span></Th></tr></THead>
          <TBody>
            {rows.map((i) => {
              const live = i.status === 'pending'
              return (
                <Tr key={i.id}>
                  <Td label="Email" className="font-medium text-ink">{i.email}</Td>
                  <Td label="Role">{i.roleName}</Td>
                  <Td label="Status"><StatusBadge status={i.effectiveStatus} /></Td>
                  <Td label="Invited by" className="text-ink-2">{i.invitedByName ?? 'Unknown'}</Td>
                  <Td label={i.effectiveStatus === 'expired' ? 'Expired' : 'Expires'} className="text-ink-2">
                    {i.effectiveStatus === 'pending' || i.effectiveStatus === 'expired'
                      ? <time dateTime={i.expiresAt.toISOString()} title={formatDateTime(i.expiresAt)}>{timeAgo(i.expiresAt)}</time>
                      : <span className="text-muted">Not applicable</span>}
                  </Td>
                  <Td label="Resent" className="tnum text-ink-2">{i.resendCount === 0 ? 'Never' : `${i.resendCount} time${i.resendCount === 1 ? '' : 's'}`}</Td>
                  <Td className="sm:text-right">
                    {live && writable ? (
                      <div className="flex flex-wrap gap-1.5 sm:justify-end">
                        <ResendInvitation email={i.email} action={resendInvitationAction.bind(null, orgSlug, i.id, i.email)} />
                        <RevokeInvitation email={i.email} action={revokeInvitationAction.bind(null, orgSlug, i.id)} />
                      </div>
                    ) : <span className="text-[13px] text-muted">{i.effectiveStatus === 'accepted' ? 'Joined' : ''}</span>}
                  </Td>
                </Tr>
              )
            })}
          </TBody>
        </Table>
      )}
      <p className="mt-3 text-[13px] text-muted">Times are shown relative to now. Hover an expiry to see the exact time in UTC.</p>
    </>
  )
}
