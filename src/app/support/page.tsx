import { redirect } from 'next/navigation'
import { requireAuth } from '@/lib/server/session'
import { listOrgsForUser } from '@/modules/orgs'

export const dynamic = 'force-dynamic'

/** Help lives inside an organization (tickets belong to one). Send people to the one they used last. */
export default async function SupportIndex() {
  const { user } = await requireAuth({ next: '/support' })
  const orgs = (await listOrgsForUser(user.id)).filter((o) => !o.isSandbox && o.status !== 'pending_delete')
  const org = orgs.find((o) => o.id === user.lastOrgId) ?? orgs[0]
  redirect(org ? `/app/${org.slug}/support` : '/docs')
}
