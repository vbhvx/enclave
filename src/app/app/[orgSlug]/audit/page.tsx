import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { distinctActions, listAudit } from '@/modules/audit'
import { listMembers } from '@/modules/memberships'
import { isAddonEnabled } from '@/modules/addons'
import { PageHeader, Surface, EmptyState } from '@/components/ui/surface'
import { Table, THead, TBody, Tr, Th, Td } from '@/components/ui/table'
import { Input, Select } from '@/components/ui/field'
import { Button, LinkButton } from '@/components/ui/button'
import { formatDateTime, timeAgo } from '@/lib/utils'
import { actionLabel } from './labels'
import { parseAuditFilters, queryString, type AuditQuery } from './filters'
import { verifyChainAction } from './actions'
import { VerifyChain } from './verify-button'

export default async function AuditPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<AuditQuery> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'audit.read', 'audit')
  const { filters, clean } = parseAuditFilters(await searchParams)
  const [{ rows, nextCursor }, actions, canExport, members] = await Promise.all([
    listAudit(ctx, filters), distinctActions(ctx), isAddonEnabled(ctx, 'audit_export'),
    ctx.permissions.has('members.read') ? listMembers(ctx, { limit: 100 }).then((r) => r.rows) : Promise.resolve([]),
  ])
  const { cursor: _c, ...withoutCursor } = clean
  const filtered = Boolean(withoutCursor.q || withoutCursor.action || withoutCursor.actor || withoutCursor.from || withoutCursor.to)

  return (
    <>
      <PageHeader
        title="Activity and audit log"
        description="A searchable history of the important things that happen in this organization."
        actions={canExport ? <LinkButton href={`/app/${orgSlug}/audit/export${queryString(withoutCursor)}`} variant="secondary" download>Export CSV</LinkButton> : undefined}
      />

      <Surface className="mb-4 p-4">
        <p className="text-sm text-ink-2">
          The log is append-only: entries are added and never edited or deleted. Each entry stores a hash of the one before it, so a changed or removed entry breaks the chain after it, and the check below finds it.
        </p>
        <div className="mt-3"><VerifyChain action={verifyChainAction.bind(null, orgSlug)} /></div>
      </Surface>

      <form method="get" className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))_auto] lg:items-end" aria-label="Filter the audit log">
        <Labeled label="Search"><Input type="search" name="q" defaultValue={clean.q} placeholder="Action, target id or person" maxLength={100} /></Labeled>
        <Labeled label="Action">
          <Select name="action" defaultValue={clean.action ?? ''}>
            <option value="">All actions</option>
            {actions.map((a) => <option key={a} value={a}>{actionLabel(a)}{actionLabel(a) !== a ? ` (${a})` : ''}</option>)}
          </Select>
        </Labeled>
        {members.length > 0 && (
          <Labeled label="Person">
            <Select name="actor" defaultValue={clean.actor ?? ''}>
              <option value="">Everyone</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            </Select>
          </Labeled>
        )}
        <Labeled label="From (UTC)"><Input type="date" name="from" defaultValue={clean.from} /></Labeled>
        <Labeled label="To (UTC)"><Input type="date" name="to" defaultValue={clean.to} /></Labeled>
        <div className="flex gap-2">
          <Button type="submit">Apply filters</Button>
          {filtered && <LinkButton href={`/app/${orgSlug}/audit`} variant="ghost">Clear</LinkButton>}
        </div>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={filtered ? 'No entries match these filters' : 'Nothing has been logged yet'}
          description={filtered ? 'Widen the dates or clear a filter.' : 'Entries appear here as people invite members, change roles or create boards.'}
          action={filtered ? <LinkButton href={`/app/${orgSlug}/audit`} variant="secondary" size="sm">Clear filters</LinkButton> : undefined} />
      ) : (
        <Table aria-label="Audit log entries">
          <THead><Tr><Th>Time (UTC)</Th><Th>Person</Th><Th>Action</Th><Th>Target</Th><Th>IP address</Th></Tr></THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td label="Time" className="whitespace-nowrap tnum"><time dateTime={r.createdAt.toISOString()} title={timeAgo(r.createdAt)}>{formatDateTime(r.createdAt)}</time></Td>
                <Td label="Person">{r.actorName ?? <span className="text-muted">{r.actorUserId ? 'Unknown person' : 'System'}</span>}</Td>
                <Td label="Action" className="min-w-0">
                  {r.diff ? (
                    <details className="group">
                      <summary className="cursor-pointer text-ink underline decoration-line-strong decoration-dotted underline-offset-4 hover:decoration-accent">{actionLabel(r.action)}<span className="sr-only">, show changes</span></summary>
                      <div className="mt-2 grid gap-2 text-[13px]">
                        <p className="font-mono text-muted">{r.action}</p>
                        <Diff label="Before" value={r.diff.before} />
                        <Diff label="After" value={r.diff.after} />
                      </div>
                    </details>
                  ) : <><span className="text-ink">{actionLabel(r.action)}</span>{actionLabel(r.action) !== r.action && <span className="block font-mono text-[13px] text-muted">{r.action}</span>}</>}
                </Td>
                <Td label="Target">{r.targetType ? <><span className="text-ink-2">{r.targetType}</span>{r.targetId && <span className="ml-1.5 font-mono text-[13px] text-muted" title={r.targetId}>{r.targetId.length > 14 ? `${r.targetId.slice(0, 14)}…` : r.targetId}</span>}</> : <span className="text-muted">None</span>}</Td>
                <Td label="IP address" className="font-mono text-[13px] text-ink-2">{r.ip ?? '-'}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 text-sm text-ink-2">
        <p>{rows.length} {rows.length === 1 ? 'entry' : 'entries'} shown, newest first.</p>
        <div className="flex gap-2">
          {clean.cursor && <LinkButton href={`/app/${orgSlug}/audit${queryString(withoutCursor)}`} variant="ghost" size="sm">Back to newest</LinkButton>}
          {nextCursor && <Link href={`/app/${orgSlug}/audit${queryString({ ...withoutCursor, cursor: nextCursor })}`} rel="next" className="inline-flex h-8 items-center rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink hover:bg-surface-2">Older entries</Link>}
        </div>
      </div>
    </>
  )
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium text-ink">{label}{children}</label>
}

function Diff({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined) return <div><p className="text-muted">{label}: nothing</p></div>
  return (
    <div>
      <p className="text-muted">{label}</p>
      <pre className="mt-0.5 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface-2 p-2 font-mono text-[12px] text-ink-2">{JSON.stringify(value, null, 2)}</pre>
    </div>
  )
}
