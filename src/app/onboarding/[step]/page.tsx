import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Notice, Surface } from '@/components/ui/surface'
import { getRequestMeta, requireAuth } from '@/lib/server/session'
import { resolveTenantBySlug } from '@/lib/tenant'
import { formatNumber } from '@/lib/utils'
import { listPlans } from '@/modules/billing'
import { ENVIRONMENTS, listOrgsForUser, REGIONS } from '@/modules/orgs'
import { ChecklistList } from '@/app/_components/checklist-list'
import { RecheckVerification, ResendVerification } from '@/app/_components/resend-verification'
import { devMailAvailable, loadChecklist } from '@/app/_lib/checklist'
import { isStep, ONBOARDING_STEPS, stepHref, stepIndex } from '@/app/_lib/onboarding'
import { continueWorkspaceStepAction, finishOnboardingAction } from './actions'
import { PreferencesStepForm, ProfileStepForm, WorkspaceStepForm } from './forms'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Set up your account' }

function Heading({ title, back, children }: { title: string; back?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-7">
      {back && <Link href={back} className="mb-3 inline-block text-sm text-ink-2 underline underline-offset-2 hover:text-ink">Back to the previous step</Link>}
      <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
      {children && <p className="mt-2 max-w-xl text-sm text-ink-2">{children}</p>}
    </div>
  )
}

export default async function OnboardingStepPage({ params }: { params: Promise<{ step: string }> }) {
  const { step } = await params
  if (step === 'tutorial') redirect(stepHref('checklist'))
  if (!isStep(step)) notFound()
  const { user } = await requireAuth({ next: stepHref(step), allowUnfinishedOnboarding: true, allowUnverified: true })
  const back = user.onboardingDone || step === 'profile' ? undefined : stepHref(ONBOARDING_STEPS[stepIndex(step) - 1]!.key)

  if (step === 'profile') {
    const p = user.preferences.profile
    return (
      <>
        <Heading title="Tell us about you">Your name shows next to what you do in an organization, such as invitations you send.</Heading>
        <ProfileStepForm displayName={user.displayName} timezone={user.timezone} locale={user.locale} detect={user.timezone === 'UTC'} company={p?.company} jobRole={p?.jobRole} />
      </>
    )
  }

  if (step === 'preferences') {
    const n = user.preferences.notifications
    return (
      <>
        <Heading title="Choose your preferences" back={back}>You can change any of this later under Account, Profile.</Heading>
        <PreferencesStepForm techStack={user.preferences.techStack} theme={user.preferences.theme ?? 'system'} notifications={{ product: n?.product ?? false, usageAlerts: n?.usageAlerts ?? true }} />
      </>
    )
  }

  const orgs = (await listOrgsForUser(user.id)).filter((o) => !o.isSandbox && o.status !== 'pending_delete')

  if (step === 'workspace') {
    const plans = await listPlans()
    const free = plans.find((p) => p.key === 'free') ?? plans[0]!
    const first = user.displayName.trim().split(/\s+/)[0] || 'My'
    const existing = orgs[0]
    const devMail = devMailAvailable()
    const l = free.limits
    return (
      <>
        <Heading title="Set up your workspace" back={back}>A workspace is an organization: its own members, roles, boards and plan limits. Nobody outside it can see its data.</Heading>
        {existing && (
          <div className="mb-8">
            <Notice tone="accent" title={`You already belong to ${orgs.length === 1 ? existing.name : `${orgs.length} organizations`}`}
              action={<form action={continueWorkspaceStepAction}><Button type="submit" size="sm">Continue without a new workspace</Button></form>}>
              If you joined through an invitation you do not need a workspace of your own. You can still create one below.
            </Notice>
          </div>
        )}
        {!user.emailVerified && (
          <div className="mb-6">
            <Notice tone="warn" title="Verify your email to create a workspace">
              <p>We sent a link to <span className="font-medium text-ink">{user.email}</span>. Open it, then come back and continue. Enclave only lets people with a verified address create an organization.</p>
              <div className="mt-3 grid gap-3 sm:flex sm:flex-wrap sm:items-start sm:gap-x-6">
                <ResendVerification devMail={devMail} />
                <RecheckVerification path={stepHref('workspace')} />
              </div>
            </Notice>
          </div>
        )}
        <WorkspaceStepForm defaultName={`${first} workspace`} disabled={!user.emailVerified}
          regions={REGIONS.map((r) => ({ ...r }))} environments={ENVIRONMENTS.map((e) => ({ ...e }))} defaultEnvironment="development"
          planSummary={`New workspaces start on the ${free.name} plan: up to ${formatNumber(l.boards)} boards, ${formatNumber(l.members)} members (pending invitations count) and ${formatNumber(l.cards)} cards, and ${formatNumber(l.api_requests)} API requests a month as a soft limit. You can upgrade later.`} />
      </>
    )
  }

  // checklist: real state of the real organization, read fresh on every load
  const target = orgs.find((o) => o.id === user.lastOrgId) ?? orgs[0]
  if (!target) redirect(stepHref('workspace'))
  const r = await resolveTenantBySlug(user.id, target.slug, await getRequestMeta())
  const list = await loadChecklist(user, r.kind === 'ok' ? r.ctx : null)

  return (
    <>
      <Heading title="Your launch checklist" back={back}>Six things that get you running in {target.name}. They check themselves off as you do them. You can finish now: the same list stays on your dashboard.</Heading>
      <Surface className="p-5">
        <p className="mb-4 text-sm text-ink-2" aria-live="polite">{list.done} of {list.total} done</p>
        <ChecklistList list={list} devMail={devMailAvailable()} />
      </Surface>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <form action={finishOnboardingAction}><Button type="submit">Finish onboarding</Button></form>
        <p className="text-sm text-muted">Opens your dashboard.</p>
      </div>
    </>
  )
}
