import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { can } from '@/modules/rbac'
import { listRoles } from '@/modules/rbac/roles'
import { PERMISSIONS } from '@/modules/rbac/rules'
import { RoleBadge } from '@/components/ui/badge'
import { Notice, PageHeader, SectionTitle } from '@/components/ui/surface'
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table'
import { PermissionMatrix } from '@/components/app/permission-matrix'
import { createRoleAction, deleteRoleAction, setRolePermissionsAction } from './actions'
import { CreateRoleDialog, DeleteRoleButton, EditRoleDialog } from './role-dialogs'

export default async function RolesPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'members.read', 'roles')
  const roles = await listRoles(ctx)
  const manage = can(ctx, 'roles.manage') && ctx.orgStatus === 'active'
  const actorPerms = [...ctx.permissions]

  return (
    <>
      <PageHeader
        title="Roles"
        description="A role is a named set of permissions. Built-in roles cover most teams; add a custom role when you need something in between."
        actions={manage ? <CreateRoleDialog action={createRoleAction.bind(null, orgSlug)} actorPermissions={actorPerms} /> : undefined}
      />
      {!can(ctx, 'roles.manage') && <div className="mb-5"><Notice>You can view roles here. Creating and editing custom roles needs the permission &ldquo;Create and edit custom roles&rdquo;.</Notice></div>}

      <Table aria-label="Roles">
        <THead><tr><Th>Role</Th><Th>What it is for</Th><Th>Members</Th><Th>Permissions</Th>{manage && <Th><span className="sr-only">Actions</span></Th>}</tr></THead>
        <TBody>
          {roles.map((r) => (
            <Tr key={r.id}>
              <Td label="Role">
                <div className="flex flex-wrap items-center gap-2">
                  <RoleBadge roleKey={r.isSystem ? r.key : 'custom'} name={r.name} />
                  <span className="text-[13px] text-muted">{r.isSystem ? 'Built in, read only' : 'Custom'}</span>
                </div>
              </Td>
              <Td label="Purpose" className="max-w-sm text-ink-2">{r.description ?? <span className="text-muted">No description</span>}</Td>
              <Td label="Members" className="tnum">
                {r.memberCount > 0 ? <Link href={`/app/${orgSlug}/members?role=${encodeURIComponent(r.key)}`} className="underline underline-offset-2 hover:text-ink">{r.memberCount}</Link> : 0}
              </Td>
              <Td label="Permissions" className="tnum text-ink-2">{r.permissions.length} of {PERMISSIONS.length}</Td>
              {manage && (
                <Td className="sm:text-right">
                  {r.isSystem ? <span className="text-[13px] text-muted">Cannot be edited</span> : (
                    <div className="flex flex-wrap gap-1.5 sm:justify-end">
                      <EditRoleDialog action={setRolePermissionsAction.bind(null, orgSlug, r.id)} roleName={r.name} current={r.permissions} actorPermissions={actorPerms} />
                      <DeleteRoleButton action={deleteRoleAction.bind(null, orgSlug, r.id)} roleName={r.name} memberCount={r.memberCount} />
                    </div>
                  )}
                </Td>
              )}
            </Tr>
          ))}
        </TBody>
      </Table>
      <p className="mt-3 max-w-2xl text-[13px] text-muted">
        Built-in roles are the same in every organization and cannot be changed. A custom role can never hold a permission its creator lacks,
        and a custom role always ranks below Admin.
      </p>

      <section className="mt-10">
        <SectionTitle title="What each role can do" description="Read across a row to compare roles for one permission." />
        <PermissionMatrix roles={roles.map((r) => ({ id: r.id, name: r.name, isSystem: r.isSystem, permissions: r.permissions }))} />
      </section>
    </>
  )
}
