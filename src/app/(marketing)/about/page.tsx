import type { Metadata } from 'next'
import Link from 'next/link'
import { EndCta } from '@/components/marketing/end-cta'

export const metadata: Metadata = { title: 'About', description: 'Why Enclave exists, how it is built, what it does not do, and who it is for.' }

const MODULES: [string, string][] = [
  ['orgs, memberships', 'Workspaces, who belongs to them, and the last-owner rule.'],
  ['rbac', 'Permissions, built-in and custom roles, the role ceiling.'],
  ['invitations', 'Expiring single-use links, resend and revoke.'],
  ['limits, billing', 'Plan limits checked under a row lock, usage meters, and a simulated ledger.'],
  ['isolation', 'The probe battery behind the isolation console.'],
  ['audit', 'An append-only log with a hash chain.'],
  ['identity, apikeys', 'Sign-in, sessions, two-factor codes, and organization API keys.'],
  ['outbox, jobs', 'Email and notifications sent from a database queue, plus nightly purges.'],
]

const PRINCIPLES: [string, string][] = [
  ['Isolation is tested, not assumed.', 'A probe suite tries to cross the tenant boundary, and a control run shows the probes can fail.'],
  ['Server-side checks on every request.', 'Each handler and service checks the permission itself. A hidden button is never the only check.'],
  ['Limits are enforced where data is written.', 'Hard limits are checked under a row lock in the same transaction as the insert.'],
  ['Plain errors with stable codes.', 'Every failure says what happened and what to do next, and carries a code you can branch on.'],
  ['Billing is simulated, and says so.', 'Plan changes write to a ledger. No money moves and no card data is stored.'],
]

const PERSONAS: [string, string][] = [
  ['A SaaS developer', 'The main reader. Wants organizations, memberships, roles and limits without writing them again, with a clear API and a way to test isolation.'],
  ['An organization owner or admin', 'Creates a workspace, invites people, assigns roles, and watches usage against the plan.'],
  ['An organization member', 'Switches between organizations and works within the permissions they were given.'],
  ['A platform operator', 'Whoever deploys Enclave: manages plans, watches cross-tenant health, handles abuse.'],
  ['A security reviewer', 'Needs evidence that tenants are isolated and that actions are recorded.'],
]

export default function About() {
  return (
    <>
      <section>
        <div className="mx-auto max-w-6xl px-4 pb-16 pt-14 sm:px-6 sm:pt-20">
          <h1 className="max-w-4xl text-[2.4rem] font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-6xl">Isolation between customers should be something you can test, not something you assume.</h1>
          <p className="mt-6 max-w-2xl text-lg text-ink-2">Enclave is a multi-tenancy subsystem for SaaS products: organizations, memberships, invitations, roles, plan limits, and a console that tries to break the boundary between tenants and reports what happened.</p>
        </div>
      </section>

      <section aria-labelledby="problem" className="border-y border-line bg-surface-2/50">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[1fr_1fr] lg:gap-16">
          <div>
            <h2 id="problem" className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">The problem</h2>
            <p className="mt-5 text-lg text-ink-2">Almost every B2B product rebuilds the same fragile layer: tenants, who belongs to what, invitation emails, role checks scattered through handlers, and quota counters added late.</p>
            <p className="mt-4 text-lg text-ink-2">The usual failure is small. A query is missing <code className="font-mono text-[0.9em] text-ink">WHERE org_id = ?</code>, and one customer can read another&rsquo;s data. Nobody notices until someone does.</p>
          </div>
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">What Enclave does about it</h2>
            <p className="mt-5 text-lg text-ink-2">It puts that layer in one place and checks tenancy twice: in the application, and again in the database with row-level security. Then it makes the property testable. The isolation console runs cross-tenant attempts and shows which layer refused each one.</p>
            <p className="mt-4"><Link href="/docs/concepts/tenancy" className="font-medium text-accent underline underline-offset-2">How tenancy works</Link></p>
          </div>
        </div>
      </section>

      <section aria-labelledby="principles">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <h2 id="principles" className="max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Principles</h2>
          <ul className="mt-8 max-w-3xl divide-y divide-line border-y border-line">
            {PRINCIPLES.map(([t, d]) => (
              <li key={t} className="grid gap-1 py-4 sm:grid-cols-[19rem_1fr] sm:gap-8">
                <strong className="font-semibold text-ink">{t}</strong>
                <span className="text-ink-2">{d}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="built" className="border-t border-line bg-surface-2/50">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <h2 id="built" className="max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-4xl">How it is built</h2>
          <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
            <div className="grid gap-5 text-ink-2">
              <p><strong className="text-ink">A modular monolith.</strong> One Next.js application with the domain split into modules that call each other through small interfaces. No services to deploy, and the modules can be lifted into another Next.js app.</p>
              <p><strong className="text-ink">One database, row-level security.</strong> PostgreSQL holds every tenant in shared tables. The app connects as a role that cannot bypass the policies, and sets the active organization at the start of each transaction.</p>
              <p><strong className="text-ink">Isolation is tested.</strong> The repository has integration tests for isolation, invitations and limits, organizations and members, and identity. They run against a real database.</p>
              <p><strong className="text-ink">Errors and audit are uniform.</strong> Every failure is a problem+json response with a stable code. Every privileged change writes an audit entry in the same transaction.</p>
            </div>
            <dl className="divide-y divide-line border-y border-line">
              {MODULES.map(([name, text]) => (
                <div key={name} className="grid gap-1 py-3.5 sm:grid-cols-[11rem_1fr] sm:gap-6">
                  <dt className="font-mono text-[13px] text-ink">{name}</dt>
                  <dd className="text-sm text-ink-2">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section aria-labelledby="not" className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <h2 id="not" className="max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-4xl">What it is not</h2>
          <ul className="mt-8 grid max-w-3xl gap-4 text-ink-2">
            <li><strong className="text-ink">Not an identity provider for other apps.</strong> It signs in the people who use it. It does not issue tokens for third-party products.</li>
            <li><strong className="text-ink">Not a payment processor.</strong> Billing is a simulated ledger. No money moves and no card data is stored.</li>
            <li><strong className="text-ink">Not a kanban product.</strong> Boards is a thin demo host whose boards, cards, members and API requests give the limits and isolation something to meter and protect.</li>
            <li><strong className="text-ink">Not enterprise single sign-on.</strong> No SAML or SCIM.</li>
            <li><strong className="text-ink">Not multi-region.</strong> One region and one primary database, with no choice of data residency.</li>
            <li><strong className="text-ink">Not audited by a third party.</strong> No formal penetration test has been done.</li>
          </ul>
        </div>
      </section>

      <section aria-labelledby="team" className="border-t border-line bg-surface-2/50">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <h2 id="team" className="max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Team and who it is for</h2>
          <p className="mt-5 max-w-2xl text-lg text-ink-2">Enclave is a reference build, not a company, so there is no team page to show. What the project can say is who it was designed for.</p>
          <div className="mt-8 overflow-hidden rounded-xl border border-line bg-surface">
            <table className="w-full text-left text-sm max-sm:block">
              <thead className="border-b border-line bg-surface-2/60 text-[13px] text-muted max-sm:hidden">
                <tr><th scope="col" className="px-4 py-2.5 font-medium">Reader</th><th scope="col" className="px-4 py-2.5 font-medium">What they need</th></tr>
              </thead>
              <tbody className="divide-y divide-line max-sm:block">
                {PERSONAS.map(([who, need]) => (
                  <tr key={who} className="align-top max-sm:block max-sm:p-4">
                    <th scope="row" className="w-64 px-4 py-3 text-left font-medium text-ink max-sm:block max-sm:p-0">{who}</th>
                    <td className="px-4 py-3 text-ink-2 max-sm:block max-sm:p-0">{need}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <EndCta title="Read how it works, or make a workspace." />
    </>
  )
}
