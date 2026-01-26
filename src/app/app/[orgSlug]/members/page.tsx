import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { can } from '@/modules/rbac'
import { canAssignRole, canManageMember } from '@/modules/rbac/rules'
import { listRoles } from '@/modules/rbac/roles'
import { listMembers } from '@/modules/memberships'
import { usageSummary } from '@/modules/limits'
import { Button, buttonClass } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { RoleBadge, StatusBadge } from '@/components/ui/badge'
import { EmptyState, Notice, PageHeader, SectionTitle } from '@/components/ui/surface'
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table'
import { InviteDialog } from '@/components/app/invite-dialog'
import { formatDate, initials } from '@/lib/utils'
import { inviteAction } from '../invitations/actions'
import { changeRoleAction, leaveOrgAction, removeMemberAction, setMemberStatusAction } from './actions'
import { ChangeRoleDialog, LeaveOrganization, RemoveMember, SuspendMember } from './member-actions'

type SP = Record<string, string | undefined>

export default async function MembersPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<SP> }) {
  const { orgSlug } = await params
  const sp = await searchParams
  const { ctx } = await requireTenant(orgSlug, 'members.read', 'members')
  const q = sp.q?.trim() || undefined
  const role = sp.role || undefined
  const status = sp.status === 'active' || sp.status === 'suspended' ? sp.status : undefined
  const rawCursor = sp.cursor || undefined
  const cursor = rawCursor && /^[^|]+\|[A-Za-z0-9_-]+$/.test(rawCursor) && !Number.isNaN(Date.parse(rawCursor.split('|')[0]!)) ? rawCursor : undefined
  const badCursor = !!rawCursor && !cursor

  const [list, roles, usage] = await Promise.all([
    badCursor ? Promise.resolve(null) : listMembers(ctx, { q, role, status, cursor, limit: 25 }).catch(() => null),
    listRoles(ctx),
    can(ctx, 'usage.read') ? usageSummary(ctx).catch(() => null) : Promise.resolve(null),
  ])
  if (!list) {
    // A malformed cursor in the URL is the only realistic failure here; start over rather than show an error page.
    return <EmptyState title="That page of members is not available" description="The link may be out of date." action={<Link href={`/app/${orgSlug}/members`} className={buttonClass('secondary')}>Back to all members</Link>} />
  }

  const writable = ctx.orgStatus === 'active'
  const canRole = can(ctx, 'members.role_change') && writable
  const canRemove = can(ctx, 'members.remove') && writable
  const showActions = canRole || canRemove
  const assignable = roles.filter((r) => canAssignRole(ctx.role.rank, r.rank))
  const members = usage?.meters.find((m) => m.metric === 'members')
  const full = !!members && members.used >= members.limit
  const base = `/app/${orgSlug}/members`
  const qs = (extra: Record<string, string | undefined>) => {
    const u = new URLSearchParams()
    const all = { q, role, status, ...extra }
    for (const [k, v] of Object.entries(all)) if (v) u.set(k, v)
    const s = u.toString()
    return s ? `${base}?${s}` : base
  }
  const filtered = !!(q || role || status)
  const ownerRole = roles.find((r) => r.id === 'role_sys_owner')
  const lastOwner = ctx.role.id === 'role_sys_owner' && (ownerRole?.memberCount ?? 0) <= 1

  return (
    <>
      <PageHeader
        title="Members"
        description={members
          ? <>{members.used} of {members.limit} members on the {usage!.plan.name} plan.{full && (can(ctx, 'billing.manage') ? <> <Link className="font-medium text-ink underline" href={`/app/${orgSlug}/settings/subscription`}>Upgrade to add more</Link>.</> : ' Ask an owner to upgrade the plan to add more.')}</>
          : 'Everyone with access to this organization.'}
        actions={can(ctx, 'members.invite') && writable && assignable.length
          ? <InviteDialog action={inviteAction.bind(null, orgSlug)} roles={assignable.map((r) => ({ id: r.id, name: r.name }))} defaultRoleId={assignable.find((r) => r.key === 'member')?.id} />
          : undefined}
      />
      {full && <div className="mb-5"><Notice tone="warn" title="All seats are used">New members cannot join until someone leaves or the plan changes.</Notice></div>}

      <form method="get" action={base} className="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Filter members">
        <div className="grid gap-1.5">
          <label htmlFor="q" className="text-sm font-medium text-ink">Search</label>
          <Input id="q" name="q" type="search" defaultValue={q} placeholder="Name or email" className="w-56" />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="role" className="text-sm font-medium text-ink">Role</label>
          <Select id="role" name="role" defaultValue={role ?? ''} className="w-44">
            <option value="">All roles</option>
            {roles.map((r) => <option key={r.id} value={r.key}>{r.name}</option>)}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="status" className="text-sm font-medium text-ink">Status</label>
          <Select id="status" name="status" defaultValue={status ?? ''} className="w-40">
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </Select>
        </div>
        <Button type="submit" variant="secondary">Apply filters</Button>
        {filtered && <Link href={base} className="inline-flex h-10 items-center text-sm text-ink-2 underline hover:text-ink">Clear filters</Link>}
      </form>

      {list.rows.length === 0 ? (
        <EmptyState
          title={filtered ? 'No members match those filters' : 'No members yet'}
          description={filtered ? 'Try a different name, role or status.' : 'Invite someone to get started.'}
          action={filtered ? <Link href={base} className={buttonClass('secondary')}>Clear filters</Link> : undefined} />
      ) : (
        <Table aria-label="Members">
          <THead>
            <tr><Th>Member</Th><Th>Role</Th><Th>Status</Th><Th>Joined</Th>{showActions && <Th><span className="sr-only">Actions</span></Th>}</tr>
          </THead>
          <TBody>
            {list.rows.map((m) => {
              const manage = canManageMember(ctx.role.rank, m.roleRank)
              return (
                <Tr key={m.id}>
                  <Td label="Member">
                    <div className="flex items-center gap-3">
                      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-[13px] font-semibold text-ink-2 ring-1 ring-inset ring-line">{initials(m.name)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink">{m.name}{m.isYou && <span className="ml-2 text-[13px] font-normal text-muted">You</span>}</span>
                        <span className="block truncate text-[13px] text-ink-2">{m.email}</span>
                      </span>
                    </div>
                  </Td>
                  <Td label="Role"><RoleBadge roleKey={m.roleKey} name={m.roleName} /></Td>
                  <Td label="Status"><StatusBadge status={m.status} /></Td>
                  <Td label="Joined" className="text-ink-2"><time dateTime={m.joinedAt.toISOString()}>{formatDate(m.joinedAt)}</time></Td>
                  {showActions && (
                    <Td className="sm:text-right">
                      {m.isYou ? (
                        <span className="text-[13px] text-muted">Use Leave organization below</span>
                      ) : !manage ? (
                        <span className="text-[13px] text-muted">Ranked above you</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5 sm:justify-end">
                          {canRole && assignable.length > 0 && (
                            <ChangeRoleDialog action={changeRoleAction.bind(null, orgSlug, m.id)} member={{ name: m.name, roleId: m.roleId, version: m.version }} roles={assignable.map((r) => ({ id: r.id, name: r.name }))} />
                          )}
                          {canRemove && m.roleKey !== 'owner' && (
                            <SuspendMember action={setMemberStatusAction.bind(null, orgSlug, m.id, m.status === 'suspended' ? 'active' : 'suspended')} name={m.name} suspended={m.status === 'suspended'} />
                          )}
                          {canRemove && <RemoveMember action={removeMemberAction.bind(null, orgSlug, m.id)} name={m.name} />}
                        </div>
                      )}
                    </Td>
                  )}
                </Tr>
              )
            })}
          </TBody>
        </Table>
      )}

      {(cursor || list.nextCursor) && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3 text-sm">
          {cursor ? <Link href={qs({})} className={buttonClass('secondary', 'sm')}>Back to first page</Link> : <span />}
          {list.nextCursor ? <Link href={qs({ cursor: list.nextCursor })} rel="next" className={buttonClass('secondary', 'sm')}>Next page</Link> : <span className="text-muted">End of list</span>}
        </nav>
      )}

      <section className="mt-10 max-w-2xl">
        <SectionTitle title="Your membership" />
        {!writable ? (
          <p className="text-sm text-ink-2">This organization is not active, so you cannot leave it right now.</p>
        ) : lastOwner ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" disabled aria-describedby="leave-why">Leave organization</Button>
            <p id="leave-why" className="text-sm text-ink-2">You are the only owner. Make someone else an owner first, then you can leave.</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <LeaveOrganization action={leaveOrgAction.bind(null, orgSlug)} orgName={ctx.orgName} />
            <p className="text-sm text-ink-2">Your role in {ctx.orgName} is {ctx.role.name}.</p>
          </div>
        )}
      </section>
    </>
  )
}
