import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { listOrgsForUser } from '@/modules/orgs'
import { PageHeader, EmptyState } from '@/components/ui/surface'
import { Badge, RoleBadge, StatusBadge } from '@/components/ui/badge'
import { LinkButton } from '@/components/ui/button'
import { Table, TBody, THead, Td, Th, Tr } from '@/components/ui/table'

export const dynamic = 'force-dynamic'

export default async function Workspaces({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { user, ctx } = await requireTenant(orgSlug, undefined, 'workspaces')
  const orgs = (await listOrgsForUser(user.id)).filter((o) => !o.isSandbox)
  return (
    <>
      <PageHeader title="Workspaces" description="Every organization you belong to is a separate environment with its own members, roles, plan and data. Switching never mixes them."
        actions={<LinkButton href="/app/new">Create organization</LinkButton>} />
      {orgs.length === 0 ? <EmptyState title="No organizations yet" description="Create one to get a workspace of your own." action={<LinkButton href="/app/new">Create organization</LinkButton>} /> : (
        <Table aria-label="Your organizations">
          <THead><tr><Th>Organization</Th><Th>Your role</Th><Th>Plan</Th><Th>Members</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></THead>
          <TBody>
            {orgs.map((o) => (
              <Tr key={o.id}>
                <Td label="Organization"><span className="font-medium text-ink">{o.name}</span> <span className="font-mono text-xs text-muted">/{o.slug}</span>{o.slug === ctx.orgSlug && <Badge tone="accent" className="ml-2">Current</Badge>}</Td>
                <Td label="Role"><RoleBadge roleKey={o.roleKey} name={o.roleName} /></Td>
                <Td label="Plan" className="capitalize">{o.planKey}</Td>
                <Td label="Members" className="tnum">{o.memberCount}</Td>
                <Td label="Status"><StatusBadge status={o.status} /></Td>
                <Td className="text-right"><Link href={`/app/${o.slug}/dashboard`} className="text-sm font-medium text-accent underline">Open</Link>{' '}<Link href={`/app/${o.slug}/settings/general`} className="ml-3 text-sm text-ink-2 underline">Settings</Link></Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <p className="mt-4 text-sm text-muted">You can own up to 5 organizations. Archived organizations stay listed so you can restore them.</p>
    </>
  )
}
