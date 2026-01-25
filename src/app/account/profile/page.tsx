import type { Metadata } from 'next'
import Link from 'next/link'
import { Badge, RoleBadge, StatusBadge } from '@/components/ui/badge'
import { DescriptionList, EmptyState, PageHeader, SectionTitle, Surface } from '@/components/ui/surface'
import { requireAuth } from '@/lib/server/session'
import { formatDateTime } from '@/lib/utils'
import { listUserActivity } from '@/modules/audit'
import { listOrgsForUser } from '@/modules/orgs'
import { listConnectedAccounts } from '@/modules/identity/oauth'
import { ResendVerification } from '@/app/_components/resend-verification'
import { devMailAvailable } from '@/app/_lib/checklist'
import { PreferencesForm, ProfileForm } from './forms'

export const metadata: Metadata = { title: 'Profile' }

/** Readable labels for account-level audit actions. Anything unlisted falls back to a spaced-out version of the key. */
const LABELS: Record<string, string> = {
  'account.created': 'Account created', 'account.email_verified': 'Email address confirmed', 'account.deactivated': 'Account deactivated', 'account.reactivated': 'Account reactivated',
  'account.deletion_requested': 'Account deletion scheduled', 'account.deletion_cancelled': 'Account deletion cancelled',
  'auth.login': 'Signed in', 'auth.logout': 'Signed out', 'auth.login_failed': 'Failed sign-in attempt', 'auth.password_ok_mfa_pending': 'Password accepted, waiting for a code',
  'auth.password_changed': 'Password changed', 'auth.password_reset': 'Password reset', 'auth.password_reset_requested': 'Password reset requested',
  'mfa.totp_enabled': 'Authenticator app turned on', 'mfa.totp_disabled': 'Authenticator app turned off', 'mfa.recovery_codes_regenerated': 'Recovery codes replaced',
  'mfa.recovery_code_used': 'Recovery code used', 'mfa.email_otp_enabled': 'Email codes turned on', 'mfa.email_otp_disabled': 'Email codes turned off',
  'session.revoked': 'Device signed out', 'session.revoked_all_others': 'Other devices signed out', 'profile.updated': 'Profile updated',
  'oauth.linked': 'Provider connected', 'oauth.unlinked': 'Provider disconnected', 'apikey.created': 'API key created', 'apikey.revoked': 'API key revoked',
}
const label = (a: string) => LABELS[a] ?? (a.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase()))

const PROVIDER_NAMES = { google: 'Google', github: 'GitHub' } as const

export default async function ProfilePage() {
  const { user } = await requireAuth({ next: '/account/profile', allowUnverified: true })
  const [activity, orgs, linked] = await Promise.all([listUserActivity(user.id, 30), listOrgsForUser(user.id), listConnectedAccounts(user.id)])
  const workspaces = orgs.filter((o) => !o.isSandbox)
  const n = user.preferences.notifications
  const p = user.preferences.profile
  return (
    <>
      <PageHeader title="Profile" description="Your personal information, preferences, workspaces and account activity." />
      <div className="grid gap-10">
        <section>
          <SectionTitle title="Personal information" description="Your name, work details, language and time zone." />
          <Surface className="grid gap-6 p-5">
            <DescriptionList items={[
              { label: 'Email address', value: <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-all">{user.email}</span>{user.emailVerified ? <Badge tone="accent">Verified</Badge> : <Badge tone="warn">Not verified</Badge>}</span> },
              { label: 'Member since', value: formatDateTime(user.createdAt) },
            ]} />
            {!user.emailVerified && (
              <div className="grid gap-2">
                <p className="text-sm text-ink-2">Verify your email to create an organization or an API key. The link is in the email we sent you.</p>
                <ResendVerification devMail={devMailAvailable()} />
              </div>
            )}
            <ProfileForm displayName={user.displayName} timezone={user.timezone} locale={user.locale} company={p?.company} jobRole={p?.jobRole} />
          </Surface>
        </section>
        <section>
          <SectionTitle title="Account settings" description="Theme, tech stack and which emails you get." />
          <Surface className="p-5"><PreferencesForm theme={user.preferences.theme ?? 'system'} techStack={user.preferences.techStack} notifications={{ product: n?.product ?? false, usageAlerts: n?.usageAlerts ?? true }} /></Surface>
        </section>
        <section>
          <SectionTitle title="Your workspaces" actions={<Link href="/app/new" className="text-sm font-medium text-ink underline underline-offset-2">Create an organization</Link>} />
          {workspaces.length === 0 ? <EmptyState title="No workspaces yet" description="Create an organization, or accept an invitation to join one." /> : (
            <Surface>
              <ul className="divide-y divide-line">
                {workspaces.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <Link href={`/app/${o.slug}/dashboard`} className="font-medium text-ink underline-offset-2 hover:underline">{o.name}</Link>
                      <p className="text-[13px] text-muted"><span className="font-mono">/app/{o.slug}</span>, {o.memberCount} {o.memberCount === 1 ? 'member' : 'members'}, {o.planKey} plan</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2"><RoleBadge roleKey={o.roleKey} name={o.roleName} />{o.status !== 'active' && <StatusBadge status={o.status} />}</div>
                  </li>
                ))}
              </ul>
            </Surface>
          )}
        </section>
        <section>
          <SectionTitle title="Connected accounts" actions={<Link href="/account/connected" className="text-sm font-medium text-ink underline underline-offset-2">Manage connected accounts</Link>} />
          <p className="text-sm text-ink-2">{linked.length === 0 ? 'No sign-in providers are connected. You sign in with your email and password.' : `Connected: ${linked.map((l) => PROVIDER_NAMES[l.provider as keyof typeof PROVIDER_NAMES] ?? l.provider).join(', ')}.`}</p>
        </section>
        <section>
          <SectionTitle title="Activity history" description="Sign-ins and changes to your account, newest first." />
          {activity.length === 0 ? <EmptyState title="Nothing yet" description="Sign-ins and security changes will be listed here." /> : (
            <Surface>
              <ul className="divide-y divide-line">
                {activity.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-3 text-sm">
                    <span className="text-ink">{label(a.action)}</span>
                    <span className="tnum text-[13px] text-muted"><time dateTime={new Date(a.createdAt).toISOString()}>{formatDateTime(a.createdAt)}</time>{a.ip ? `, from ${a.ip}` : ''}</span>
                  </li>
                ))}
              </ul>
            </Surface>
          )}
        </section>
      </div>
    </>
  )
}
