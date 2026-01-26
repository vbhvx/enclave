import { Suspense } from 'react'
import { requireTenant } from '@/lib/server/session'
import { can } from '@/modules/rbac'
import { PageHeader } from '@/components/ui/surface'
import { CustomizeWidgets, Widget, WidgetsProvider } from './customize'
import { ActivityWidget, GetStartedWidget, InvitationsWidget, KeyNumbersWidget, QuickActionsWidget, UsageWidget, WidgetSkeleton } from './widgets'

const PLAN_NAME = { free: 'Free', team: 'Team', scale: 'Scale' } as const
const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a')

export default async function DashboardPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx, user } = await requireTenant(orgSlug, undefined, 'dashboard')
  const showUsage = can(ctx, 'usage.read')
  const showActivity = can(ctx, 'audit.read')
  const showInvites = can(ctx, 'members.invite')
  const available = [
    ...(showUsage ? [{ id: 'usage', label: 'Usage meters' }] : []),
    ...(showActivity ? [{ id: 'activity', label: 'Recent activity' }] : []),
    ...(showInvites ? [{ id: 'invitations', label: 'Pending invitations' }] : []),
    { id: 'numbers', label: 'Key numbers' },
    { id: 'getstarted', label: 'Get started checklist' },
    { id: 'actions', label: 'Quick actions' },
  ]

  return (
    <WidgetsProvider>
      <PageHeader
        title="Dashboard"
        description={`You are ${article(ctx.role.name)} ${ctx.role.name} in ${ctx.orgName}, on the ${PLAN_NAME[ctx.planKey]} plan.`}
        actions={<CustomizeWidgets available={available} />}
      />
      <Widget id="numbers" className="mb-6">
        <Suspense fallback={<WidgetSkeleton label="key numbers" className="h-24" />}><KeyNumbersWidget ctx={ctx} /></Suspense>
      </Widget>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="grid gap-6 lg:col-span-2">
          <Suspense fallback={<WidgetSkeleton label="the checklist" className="h-64" />}><GetStartedWidget ctx={ctx} user={user} /></Suspense>
          {showUsage ? (
            <Widget id="usage">
              <Suspense fallback={<WidgetSkeleton label="usage" />}><UsageWidget ctx={ctx} /></Suspense>
            </Widget>
          ) : (
            <p className="rounded-xl border border-dashed border-line-strong px-5 py-4 text-sm text-ink-2">Usage figures need the permission &ldquo;See usage and limits&rdquo;. Ask an owner or admin if you need them.</p>
          )}
          {showActivity && (
            <Widget id="activity">
              <Suspense fallback={<WidgetSkeleton label="recent activity" className="h-72" />}><ActivityWidget ctx={ctx} /></Suspense>
            </Widget>
          )}
        </div>
        <div className="grid gap-6">
          <Widget id="actions">
            <Suspense fallback={<WidgetSkeleton label="quick actions" className="h-28" />}><QuickActionsWidget ctx={ctx} /></Suspense>
          </Widget>
          {showInvites && (
            <Widget id="invitations">
              <Suspense fallback={<WidgetSkeleton label="invitations" className="h-40" />}><InvitationsWidget ctx={ctx} /></Suspense>
            </Widget>
          )}
        </div>
      </div>
    </WidgetsProvider>
  )
}
