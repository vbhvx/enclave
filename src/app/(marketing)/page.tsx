import { LinkButton } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { IsolationDemo } from '@/components/marketing/isolation-demo'
import { RolesDemo } from '@/components/marketing/roles-demo'
import { InviteDemo } from '@/components/marketing/invite-demo'
import { LimitsDemo } from '@/components/marketing/limits-demo'
import { PROBES, controlRunAvailable } from '@/modules/isolation'
import { listSystemRoles } from '@/modules/rbac/roles'
import { listPlans } from '@/modules/billing'
import { formatMoney, formatNumber } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const Section = ({ id, title, lead, children, tone }: { id?: string; title: string; lead?: string; children: React.ReactNode; tone?: 'band' }) => (
  <section id={id} className={tone === 'band' ? 'border-y border-line bg-surface-2/50' : ''}>
    <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
      <div className="mb-10 max-w-2xl">
        <h2 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h2>
        {lead && <p className="mt-4 text-lg text-ink-2">{lead}</p>}
      </div>
      {children}
    </div>
  </section>
)

export default async function Landing() {
  const [roles, plans] = await Promise.all([listSystemRoles(), listPlans()])
  const titles = PROBES.map((p) => p.title)

  return (
    <>
      {/* 1. Offer, next step, and the proof in one view */}
      <section>
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[1fr_1.05fr] lg:gap-10 lg:pb-28">
          <div>
            <h1 className="text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.035em] text-ink sm:text-6xl lg:text-[4.4rem]">Multi-tenancy for SaaS, with proof that tenants stay apart.</h1>
            <p className="mt-6 max-w-lg text-lg text-ink-2">Organizations, roles, invitations and plan limits for your product, and an isolation check you can run whenever you doubt it.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <LinkButton href="/signup" size="lg">Create a workspace</LinkButton>
              <LinkButton href="/docs" size="lg" variant="secondary">Read the docs</LinkButton>
            </div>
            <p className="mt-4 text-sm text-muted">Free plan, no card. Billing in this build is simulated.</p>
          </div>
          <IsolationDemo titles={titles} controlAvailable={controlRunAvailable()} />
        </div>
      </section>

      {/* 2. The failure it prevents */}
      <Section tone="band" title="One forgotten filter shows customer B&rsquo;s boards to customer A." lead="Most SaaS products check tenancy in every query by hand. Enclave also checks it in the database, so a missed filter returns nothing.">
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-semibold text-deny">Without it: the handler forgot the filter</p>
            <pre className="overflow-x-auto rounded-xl bg-ink p-5 font-mono text-[13px] leading-relaxed text-bg" tabIndex={0}>{`// GET /boards/:id
const board = await db.query(
  'SELECT * FROM boards WHERE id = $1',
  [req.params.id]            // no org_id
)
// Any signed-in customer who guesses an id
// gets someone else's board back.`}</pre>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold text-accent">With Enclave: the database applies it</p>
            <pre className="overflow-x-auto rounded-xl bg-ink p-5 font-mono text-[13px] leading-relaxed text-bg" tabIndex={0}>{`CREATE POLICY tenant_isolation ON demo_boards
  USING      (org_id = app_org_id())
  WITH CHECK (org_id = app_org_id());

-- The same unfiltered query now returns 0 rows
-- for a board that belongs to another org.`}</pre>
          </div>
        </div>
        <p className="mt-6 max-w-2xl text-ink-2">The app connects as a role that cannot bypass these policies, and sets the active organization at the start of each transaction. The check at the top of this page runs against that setup.</p>
      </Section>

      {/* 3. Organizations */}
      <Section title="Workspaces people can create, rename, archive and switch between." lead="One person can belong to many organizations. Each request is evaluated in exactly one of them, taken from the URL.">
        <div className="grid items-start gap-10 lg:grid-cols-[1fr_1.1fr]">
          <div className="grid gap-6 text-ink-2">
            <p><strong className="text-ink">Addresses are paths, not subdomains.</strong> <span className="font-mono text-[13px]">/app/acme/dashboard</span>. One cookie origin, no wildcard certificates. A renamed address keeps redirecting for 90 days.</p>
            <p><strong className="text-ink">Archiving is reversible.</strong> An archived organization is read-only, its meters freeze, and invitations cannot be accepted until it is restored. Deleting takes a typed confirmation and a 30-day grace period.</p>
            <p><strong className="text-ink">Outsiders learn nothing.</strong> A URL for an organization you do not belong to answers 404, exactly like one that does not exist.</p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-3 shadow-lift">
            <p className="px-3 pb-2 pt-1 text-sm text-muted">Your organizations</p>
            {[
              { name: 'Acme Inc', slug: 'acme', role: 'Owner', plan: 'Team', note: null },
              { name: 'Acme Labs', slug: 'acme-labs', role: 'Admin', plan: 'Free', note: 'Archived' },
              { name: 'Side project', slug: 'side-project', role: 'Viewer', plan: 'Free', note: null },
            ].map((o) => (
              <div key={o.slug} className="flex items-center justify-between gap-3 rounded-xl px-3 py-3 hover:bg-surface-2">
                <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{o.name}</p><p className="text-[13px] text-muted">/{o.slug} · {o.role}</p></div>
                <div className="flex gap-1.5">{o.note && <Badge>{o.note}</Badge>}<Badge tone={o.plan === 'Team' ? 'accent' : 'neutral'}>{o.plan}</Badge></div>
              </div>
            ))}
            <p className="px-3 pb-1 pt-2 text-[13px] text-muted">Sample data</p>
          </div>
        </div>
      </Section>

      {/* 4. Roles */}
      <Section tone="band" title="Roles are data, and every request is checked on the server." lead="Four built-in roles and custom ones per organization. Permissions are stored, not hard-coded in handlers.">
        <RolesDemo roles={roles} />
      </Section>

      {/* 5. Invitations */}
      <Section title="Invitations that expire, and can be taken back." lead="A token is single-use, valid for seven days, and rotated when you resend it.">
        <InviteDemo />
      </Section>

      {/* 6. Limits */}
      <Section tone="band" title="Limits are enforced where the data is written." lead="Boards, members and cards are hard limits checked under a row lock. API requests are a soft limit, counted per month.">
        <LimitsDemo plans={plans.map((p) => ({ key: p.key, name: p.name, boards: p.limits.boards, priceCents: p.priceCents }))} />
      </Section>

      {/* 7. For developers */}
      <Section title="Ask Enclave before you create something." lead="Your product can check a limit or a permission over HTTP with an organization API key, and gets a stable error code back.">
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Request</p>
            <pre className="overflow-x-auto rounded-xl bg-ink p-5 font-mono text-[13px] leading-relaxed text-bg" tabIndex={0}>{`curl -X POST "$ENCLAVE_URL/api/v1/orgs/$ORG_ID/limits/check" \\
  -H "Authorization: Bearer $ENCLAVE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "metric": "boards" }'`}</pre>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Response when the plan is full</p>
            <pre className="overflow-x-auto rounded-xl bg-ink p-5 font-mono text-[13px] leading-relaxed text-bg" tabIndex={0}>{`{
  "data": { "metric": "boards", "allowed": false,
            "limit": 3, "used": 3 }
}`}</pre>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <LinkButton href="/docs/api" variant="secondary">API reference</LinkButton>
          <p className="text-sm text-ink-2">Keys are shown once, stored as hashes, carry only the scopes you pick, and are revoked when their creator leaves.</p>
        </div>
      </Section>

      {/* 8. Plans */}
      <Section tone="band" title="Three plans, with limits you can see." lead="The numbers below are read from the same table the checks use.">
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="border-b border-line text-muted"><tr><th scope="col" className="px-5 py-3 font-medium">Included</th>{plans.map((p) => <th key={p.id} scope="col" className="px-5 py-3 font-semibold text-ink">{p.name}<span className="ml-2 font-normal text-muted">{formatMoney(p.priceCents)}{p.priceCents ? ' / month' : ''}</span></th>)}</tr></thead>
            <tbody className="divide-y divide-line tnum">
              {([['boards', 'Boards'], ['members', 'Members'], ['cards', 'Cards'], ['api_requests', 'API requests per month']] as const).map(([k, label]) => (
                <tr key={k}><th scope="row" className="px-5 py-3 font-medium text-ink-2">{label}</th>{plans.map((p) => <td key={p.id} className="px-5 py-3 text-ink">{formatNumber(p.limits[k])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-ink-2">Downgrading below your current usage is allowed. Your data stays, and new creates are blocked until usage falls under the limit. <a className="font-medium text-accent underline" href="/pricing">Full pricing</a></p>
      </Section>

      {/* 9. Boundaries */}
      <Section title="What Enclave does not do." lead="So you can decide before you build on it.">
        <ul className="grid max-w-3xl gap-4 text-ink-2">
          <li><strong className="text-ink">It is not an identity provider for other apps.</strong> It signs in the people who use it, with passwords, Google, GitHub and two-factor codes.</li>
          <li><strong className="text-ink">Billing is simulated.</strong> Plan changes create invoices in a ledger. No money moves and no card data is stored.</li>
          <li><strong className="text-ink">No SAML or SCIM yet.</strong> Enterprise single sign-on is a future item, along with outbound webhook delivery and hardware keys.</li>
          <li><strong className="text-ink">One region, one primary database.</strong> There is no choice of data residency.</li>
        </ul>
      </Section>

      {/* 10. Next step */}
      <section className="border-t border-line bg-accent text-accent-ink">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-4 py-16 sm:px-6">
          <div className="max-w-xl">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Make a workspace, then run the check against it.</h2>
            <p className="mt-3 text-[color-mix(in_srgb,var(--accent-ink)_80%,transparent)]">Sign-up takes an email and a password. Your first organization starts on the free plan.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <LinkButton href="/signup" size="lg" variant="secondary">Create a workspace</LinkButton>
            <LinkButton href="/explore" size="lg" variant="ghost" className="text-accent-ink hover:bg-white/10 hover:text-accent-ink">Explore examples</LinkButton>
          </div>
        </div>
      </section>
    </>
  )
}
