import type { Metadata } from 'next'
import Link from 'next/link'
import { LinkButton } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { EndCta } from '@/components/marketing/end-cta'
import { PROBES, controlRunAvailable } from '@/modules/isolation'
import { PERMISSION_GROUPS, PERMISSION_LABELS } from '@/modules/rbac/rules'
import { ROLE_TEMPLATES, templateBody, templateRank } from './role-templates'
import { SAMPLES } from './sample-data'
import { Catalog } from './catalog'
import { CATALOG } from './catalog-data'

export const metadata: Metadata = { title: 'Explore', description: 'A catalog of templates, modules and add-ons, a live isolation check, role templates you can copy, downloadable sample data, and an honest list of what this build includes.' }

const Section = ({ id, title, lead, children, band }: { id: string; title: string; lead?: string; children: React.ReactNode; band?: boolean }) => (
  <section id={id} aria-labelledby={`${id}-h`} className={`scroll-mt-16 ${band ? 'border-y border-line bg-surface-2/50' : ''}`}>
    <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
      <div className="mb-10 max-w-2xl">
        <h2 id={`${id}-h`} className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h2>
        {lead && <p className="mt-4 text-lg text-ink-2">{lead}</p>}
      </div>
      {children}
    </div>
  </section>
)

const SHIPS: { title: string; text: string }[] = [
  { title: 'Organizations', text: 'Create, rename, archive, restore, and schedule deletion with a 30-day grace period. A slug change keeps the old address redirecting for 90 days.' },
  { title: 'Members and roles', text: 'Owner, Admin, Member and Viewer, custom roles built from the platform’s permissions, the role ceiling, and the last-owner rule.' },
  { title: 'Invitations', text: 'Single-use links that expire after 7 days, with resend, revoke and accept.' },
  { title: 'Tenant isolation console', text: 'A battery of cross-tenant probes against sandbox or your own organizations, with a control run in development.' },
  { title: 'Plan limits and meters', text: 'Hard limits for boards, members and cards under a row lock, a soft monthly count for API requests, and the over-limit state after a downgrade.' },
  { title: 'Audit log', text: 'Append-only, with a hash chain per organization and CSV export.' },
  { title: 'Sign-in and account', text: 'Email and password, email verification, password reset, authenticator-app two-factor with recovery codes, Google and GitHub sign-in when configured, session list, deactivate and delete.' },
  { title: 'Files', text: 'Private files per organization: upload, download and delete. In this build they are stored in Postgres.' },
  { title: 'Add-ons', text: 'Analytics, audit export, the isolation console, API access and extra file storage, switched on per organization and gated by plan.' },
  { title: 'Request log analytics', text: 'Requests, errors and latency for calls made with API keys, with a request log, over 7, 14, 30 or 90 days.' },
  { title: 'Console modules', text: 'Dashboard, notifications, team inbox and support threads, API keys, and a simulated billing ledger with invoices and payment methods.' },
  { title: 'REST API', text: 'Organization-scoped endpoints under /api/v1, documented in the API reference.' },
  { title: 'Dev inbox', text: 'Without a mail provider, every email is captured at /dev/mail so you can follow links in development.' },
]

const PLANNED: { title: string; text: string }[] = [
  { title: 'Docker Compose profile for self-hosting', text: 'A Dockerfile and docker-compose.yml are in the repository but have not been built or run end to end, so treat them as a starting point.' },
  { title: 'Outbound webhooks', text: 'Events such as member.added are queued internally, but nothing is delivered to your endpoints yet.' },
  { title: 'Object storage uploads (R2)', text: 'Files are stored in Postgres in this build. Uploads to object storage are not implemented.' },
  { title: 'A real billing provider', text: 'A payment-provider integration, tax, proration and dunning. Billing is a simulated ledger today.' },
  { title: 'SAML, SCIM and enterprise single sign-on', text: 'Not included.' },
  { title: 'Passkeys and hardware keys (WebAuthn)', text: 'Not included.' },
  { title: 'Live chat in Help and support', text: 'Support is a ticket form and an inbox. Real live chat is deferred.' },
  { title: 'Organization transfer and merge', text: 'Not available.' },
  { title: 'User-defined permission strings', text: 'Custom roles combine the platform’s permissions only.' },
  { title: 'Data residency and more than one region', text: 'One region and one primary database.' },
  { title: 'Mobile apps', text: 'None.' },
]

const prettyPerm = (p: string) => PERMISSION_LABELS[p as keyof typeof PERMISSION_LABELS]

export default function Explore() {
  const probeTitles = PROBES.map((p) => p.title)
  return (
    <>
      <section>
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-14 sm:px-6 sm:pt-20">
          <h1 className="max-w-3xl text-[2.4rem] font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-6xl">See how Enclave behaves, then take the pieces with you.</h1>
          <p className="mt-6 max-w-2xl text-lg text-ink-2">Starter boards, role templates, modules and add-ons you can use in the console, plus a live isolation check, sample data, and a plain list of what this build does and does not include.</p>
          <nav aria-label="On this page" className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
            {[['#catalog', 'Catalog'], ['#isolation', 'Isolation check'], ['#role-templates', 'Role templates'], ['#sample-data', 'Sample data'], ['#in-this-build', 'What is in this build']].map(([h, l]) => <a key={h} href={h} className="text-accent underline underline-offset-2">{l}</a>)}
          </nav>
        </div>
      </section>

      {/* Catalog */}
      <Section id="catalog" title="Templates, modules and add-ons." lead="Everything you can use in the console. Filter by type or search by name. Using one needs an account, so each item leads to sign-up.">
        <Catalog items={CATALOG} />
      </Section>

      {/* a. Live demo */}
      <Section id="isolation" band title="Watch one tenant fail to read another." lead="The check runs for real on the home page, against the same database this site uses. Nothing here is a recording.">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-start">
          <div className="grid gap-5 text-ink-2">
            <p>Northwind tries to read, change and plant data in Contoso. Each attempt runs in a transaction that is rolled back, and each result says which layer said no: row-level security in the database, or a guard in the application.</p>
            {controlRunAvailable()
              ? <p>In this environment there is also a switch that turns row-level security off for one run. The probes then succeed, which shows they can detect a leak and that a green result means something.</p>
              : <p>The control run, which turns row-level security off to prove the probes can fail, is available only in development.</p>}
            <p>The same page has live demos of roles, invitations and plan limits.</p>
            <div><LinkButton href="/" size="lg">Open the live check</LinkButton></div>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-5 shadow-lift">
            <p className="text-sm font-medium text-ink">What the check tries ({probeTitles.length} probes)</p>
            <ol className="mt-3 grid gap-x-6 gap-y-1.5 text-sm text-ink-2 sm:grid-cols-2">
              {probeTitles.map((t) => <li key={t} className="flex gap-2"><span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-muted" />{t}</li>)}
            </ol>
          </div>
        </div>
      </Section>

      {/* b. Role templates */}
      <Section id="role-templates" title="Four roles you can create in one request." lead="Each template is a custom role: a name and a list of the platform's permissions. Copy the body and post it to your organization.">
        <div className="max-w-3xl rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">
          <code className="font-mono text-[13px] text-ink">POST /api/v1/orgs/&#123;orgId&#125;/roles</code> needs <code className="font-mono text-[13px] text-ink">roles.manage</code>, and you can only grant permissions you hold yourself. See the <Link href="/docs/api#post-orgs-orgid-roles" className="font-medium text-accent underline underline-offset-2">endpoint reference</Link>.
        </div>
        <ul className="mt-8 divide-y divide-line border-y border-line">
          {ROLE_TEMPLATES.map((t) => {
            const groups = PERMISSION_GROUPS.map((g) => ({ label: g.label, perms: g.permissions.filter((p) => t.permissions.includes(p)) })).filter((g) => g.perms.length)
            return (
              <li key={t.name} className="grid gap-6 py-8 lg:grid-cols-[18rem_1fr] lg:gap-12">
                <div>
                  <h3 className="text-xl font-semibold text-ink">{t.name}</h3>
                  <p className="mt-2 text-ink-2">{t.description}</p>
                  <p className="tnum mt-3 text-sm text-muted">Rank {templateRank(t)} (Viewer 100, Member 200, Admin 300). {t.permissions.length} permissions.</p>
                  <p className="mt-2 text-sm text-ink-2">{t.note}</p>
                  <div className="mt-4"><CopyButton value={templateBody(t)} label="Copy JSON body" size="md" /></div>
                </div>
                <div className="grid content-start gap-5 sm:grid-cols-2">
                  {groups.map((g) => (
                    <div key={g.label}>
                      <p className="text-sm font-semibold text-ink">{g.label}</p>
                      <ul className="mt-1.5 grid gap-1.5">
                        {g.perms.map((p) => (
                          <li key={p} className="text-sm text-ink-2">{prettyPerm(p)}<code className="mt-0.5 block font-mono text-[12px] text-muted">{p}</code></li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </li>
            )
          })}
        </ul>
      </Section>

      {/* c. Sample data */}
      <Section id="sample-data" band title="Sample data to read, or load into a test." lead="Three JSON files, written by hand. Every address is on example.com, every id spells out SAMPLE, and each file says so in a sample field.">
        <ul className="grid max-w-4xl gap-px overflow-hidden rounded-xl border border-line bg-line">
          {(Object.entries(SAMPLES) as [keyof typeof SAMPLES, (typeof SAMPLES)[keyof typeof SAMPLES]][]).map(([name, s]) => (
            <li key={name} className="grid gap-3 bg-surface p-5 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <h3 className="font-semibold text-ink">{s.title}</h3>
                <p className="mt-1 text-sm text-ink-2">{s.description}</p>
                <p className="mt-1 font-mono text-[12px] text-muted">/explore/samples/{name}</p>
              </div>
              <div className="flex gap-2">
                <a href={`/explore/samples/${name}`} className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">View JSON</a>
                <a href={`/explore/samples/${name}`} download={`enclave-sample-${name}.json`} className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-ink hover:opacity-90">Download</a>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 max-w-2xl text-sm text-ink-2">The audit sample&rsquo;s hashes are illustrative. They are computed by the route with SHA-256 and will not verify against a real database chain.</p>
      </Section>

      {/* d. What is in this build */}
      <Section id="in-this-build" title="What is in this build." lead="Taken from the architecture document and the code in this repository. No dates, because there is no roadmap to promise.">
        <div className="grid gap-12 lg:grid-cols-2">
          <div>
            <h3 className="text-xl font-semibold text-ink">Works today</h3>
            <ul className="mt-4 grid gap-4">
              {SHIPS.map((x) => <li key={x.title} className="text-ink-2"><strong className="text-ink">{x.title}.</strong> {x.text}</li>)}
            </ul>
          </div>
          <div>
            <h3 className="text-xl font-semibold text-ink">Planned or not included</h3>
            <ul className="mt-4 grid gap-4">
              {PLANNED.map((x) => <li key={x.title} className="text-ink-2"><strong className="text-ink">{x.title}.</strong> {x.text}</li>)}
            </ul>
          </div>
        </div>
      </Section>

      <EndCta title="Try it with your own organization." />
    </>
  )
}
