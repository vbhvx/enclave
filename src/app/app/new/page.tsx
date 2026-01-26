import type { Metadata } from 'next'
import { AccountShell } from '@/components/app/account-shell'
import { LinkButton } from '@/components/ui/button'
import { Notice, PageHeader } from '@/components/ui/surface'
import { requireAuth } from '@/lib/server/session'
import { listPlans } from '@/modules/billing'
import { listOrgsForUser, MAX_ORGS_PER_USER } from '@/modules/orgs'
import { CreateOrgForm } from '@/app/_components/create-org-form'
import { createOrgAction } from './actions'

export const metadata: Metadata = { title: 'New organization' }
export const dynamic = 'force-dynamic'

export default async function NewOrgPage() {
  const { user } = await requireAuth({ next: '/app/new', allowUnverified: true })
  const [plans, orgs] = await Promise.all([listPlans(), listOrgsForUser(user.id)])
  const free = plans.find((p) => p.key === 'free') ?? plans[0]!
  const owned = orgs.filter((o) => !o.isSandbox && o.roleKey === 'owner').length
  return (
    <AccountShell user={user} backHref="/app">
      <div className="max-w-2xl">
        <PageHeader title="Create an organization" description="A workspace for one team, with its own members, roles, boards and limits. New organizations start on the Free plan." />
        {!user.emailVerified && (
          <div className="mb-6"><Notice tone="warn" title="Confirm your email first" action={<LinkButton href="/verify-email" size="sm">Confirm email</LinkButton>}>You need a verified address before you can create an organization.</Notice></div>
        )}
        {owned >= MAX_ORGS_PER_USER && (
          <div className="mb-6"><Notice tone="warn" title={`You own ${owned} organizations`}>You can own up to {MAX_ORGS_PER_USER}. Archive or delete one before creating another.</Notice></div>
        )}
        <CreateOrgForm action={createOrgAction} submitLabel="Create organization" plan={{ name: free.name, limits: free.limits }} />
      </div>
    </AccountShell>
  )
}
