import { requireTenant } from '@/lib/server/session'
import { PERMISSION_LABELS, isPermission } from '@/modules/rbac/rules'
import { LinkButton } from '@/components/ui/button'

export default async function Forbidden({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<{ need?: string }> }) {
  const { orgSlug } = await params
  const { need } = await searchParams
  const { ctx } = await requireTenant(orgSlug, undefined, 'forbidden')
  const label = need && isPermission(need) ? PERMISSION_LABELS[need] : null
  return (
    <div className="max-w-xl py-10">
      <h1 className="text-2xl font-semibold tracking-tight">You do not have access to this page</h1>
      <p className="mt-2 text-ink-2">Your role in {ctx.orgName} is <strong className="text-ink">{ctx.role.name}</strong>.{label ? <> This page needs the permission &ldquo;{label}&rdquo;.</> : null} Ask an owner or admin to change your role if you need it.</p>
      <div className="mt-6 flex gap-2"><LinkButton href={`/app/${orgSlug}/dashboard`}>Back to dashboard</LinkButton></div>
    </div>
  )
}
