'use server'
import { redirect } from 'next/navigation'
import { getRequestMeta } from '@/lib/server/session'
import { DomainError } from '@/lib/errors'
import { setOnboardingStep, updatePreferences, updateProfile, type User } from '@/modules/identity'
import { createOrg, ENVIRONMENTS, listOrgsForUser, REGIONS } from '@/modules/orgs'
import type { ActionState } from '@/lib/server/actions'
import { act, field } from '@/app/_lib/act'
import { authForAction } from '@/app/_lib/auth'
import { JOB_ROLES, TECH_STACKS, nextStored, normalizeStep, stepIndex, stepHref, type OnboardingStep } from '@/app/_lib/onboarding'

/** Onboarding actions work without a verified email: verification never blocks these steps. */
const auth = () => authForAction({ allowUnverified: true })

/** Steps cannot be done ahead of time, not even by posting to the action directly. Finished people may still save. */
function assertReached(user: User, step: OnboardingStep) {
  if (user.onboardingDone) return
  if (stepIndex(normalizeStep(user.onboardingStep)) < stepIndex(step)) throw new DomainError('FORBIDDEN', 'Finish the earlier steps first.')
}

/** Moves the furthest-reached step forward after `done`, never backward, then opens the next page. */
async function advance(user: User, done: OnboardingStep, next: OnboardingStep): Promise<never> {
  if (!user.onboardingDone) await setOnboardingStep(user.id, nextStored(user.onboardingStep, done))
  redirect(stepHref(next))
}

export async function saveProfileStepAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(async () => {
    const { user } = await auth()
    assertReached(user, 'profile')
    const company = field(fd, 'company').trim()
    const jobRole = field(fd, 'jobRole')
    if (company.length > 80) throw new DomainError('VALIDATION', 'Organization must be 80 characters or fewer.', { field: 'company' })
    if (jobRole && !(JOB_ROLES as readonly string[]).includes(jobRole)) throw new DomainError('VALIDATION', 'Choose a role from the list.', { field: 'jobRole' })
    await updateProfile(user.id, { displayName: field(fd, 'displayName'), locale: field(fd, 'locale') || undefined, timezone: field(fd, 'timezone') || undefined })
    // updatePreferences merges at the top level, so the whole profile object goes in each time.
    await updatePreferences(user.id, { profile: { ...(company ? { company } : {}), ...(jobRole ? { jobRole } : {}) } })
    return advance(user, 'profile', 'preferences')
  })
}

export async function savePreferencesStepAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(async () => {
    const { user } = await auth()
    assertReached(user, 'preferences')
    const theme = field(fd, 'theme')
    const techStack = field(fd, 'techStack')
    if (techStack && !(TECH_STACKS as readonly string[]).includes(techStack)) throw new DomainError('VALIDATION', 'Choose a tech stack from the list.', { field: 'techStack' })
    await updatePreferences(user.id, {
      techStack: techStack || undefined,
      theme: (['system', 'light', 'dark'] as const).find((t) => t === theme) ?? 'system',
      // Account and security email is always on, so `email` is always true.
      notifications: { email: true, product: fd.has('n_product'), usageAlerts: fd.has('n_usage') },
    })
    return advance(user, 'preferences', 'workspace')
  })
}

export async function createWorkspaceStepAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(async () => {
    const { user } = await auth()
    assertReached(user, 'workspace')
    const region = field(fd, 'region') || REGIONS[0].key
    if (!REGIONS.some((r) => r.key === region)) throw new DomainError('VALIDATION', 'Choose a region from the list.', { field: 'region' })
    const environment = ENVIRONMENTS.find((e) => e.key === field(fd, 'environment'))?.key
    if (!environment) throw new DomainError('VALIDATION', 'Choose an environment from the list.', { field: 'environment' })
    const org = await createOrg(user, { name: field(fd, 'name'), slug: field(fd, 'slug'), environment }, await getRequestMeta())
    // Someone who finished onboarding earlier but has no organization (left or deleted the last one) goes straight to it.
    if (user.onboardingDone) redirect(`/app/${org.slug}/dashboard`)
    return advance(user, 'workspace', 'checklist')
  })
}

/** For people who joined through an invitation and already have an organization. */
export async function continueWorkspaceStepAction(): Promise<void> {
  const { user } = await auth()
  assertReached(user, 'workspace')
  const orgs = (await listOrgsForUser(user.id)).filter((o) => !o.isSandbox && o.status !== 'pending_delete')
  if (orgs.length === 0) redirect(stepHref('workspace'))
  await advance(user, 'workspace', 'checklist')
}

/** Finishing is allowed with unchecked items: the same checklist stays on the dashboard as "Get started". */
export async function finishOnboardingAction(): Promise<void> {
  const { user } = await auth()
  assertReached(user, 'checklist')
  const orgs = (await listOrgsForUser(user.id)).filter((o) => !o.isSandbox && o.status !== 'pending_delete')
  const target = orgs.find((o) => o.id === user.lastOrgId) ?? orgs[0]
  if (!target) redirect(stepHref('workspace'))
  await setOnboardingStep(user.id, 'checklist', true)
  redirect(`/app/${target.slug}/dashboard`)
}
