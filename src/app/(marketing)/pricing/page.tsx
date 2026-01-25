import type { Metadata } from 'next'
import Link from 'next/link'
import { LinkButton } from '@/components/ui/button'
import { EndCta } from '@/components/marketing/end-cta'
import { listPlans } from '@/modules/billing'
import { formatMoney, formatNumber } from '@/lib/utils'

export const metadata: Metadata = { title: 'Pricing', description: 'Three plans with the same four limits: boards, members, cards and API requests. Billing in this build is simulated.' }
export const dynamic = 'force-dynamic'

const PLAN_BUTTON: Record<string, { label: string; variant: 'primary' | 'secondary' }> = {
  free: { label: 'Start on Free', variant: 'secondary' },
  team: { label: 'Choose Team', variant: 'primary' },
  scale: { label: 'Choose Scale', variant: 'secondary' },
}

const METRICS = [
  { key: 'boards', label: 'Boards', kind: 'Hard' },
  { key: 'members', label: 'Members', kind: 'Hard' },
  { key: 'cards', label: 'Cards', kind: 'Hard' },
  { key: 'api_requests', label: 'API requests per month', kind: 'Soft' },
] as const

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: 'What happens when I reach a limit?',
    a: <>For boards, members and cards, the next create fails with HTTP 402 and the code <code className="font-mono text-[0.9em]">LIMIT_EXCEEDED</code>. The response says which metric, the limit, and how much is used, and links to the subscription page. Admins are notified when a metric reaches 80% and again at 100%. API requests are a soft limit: they are counted and shown on the usage meter, and the count can trail by a little.</>,
  },
  {
    q: 'What happens to my data if I move to a smaller plan?',
    a: <>The change is allowed even when you are above the new limits. Your boards, members and cards are kept. The organization becomes over limit: anything that is over cannot be added to until usage falls under the limit, and admins get a notification listing which metrics are over.</>,
  },
  {
    q: 'How long does an invitation last?',
    a: <>Seven days. The link works once. Resending sends a new link, cancels the old one and starts the seven days again. A pending invitation holds a seat, so it counts toward the member limit until it is accepted, withdrawn or expired.</>,
  },
  {
    q: 'Is billing real?',
    a: <>No. Changing plan writes an invoice to a ledger and updates the subscription. No money moves, no card data is stored, and the payment methods you can add are labels. A real payment provider is on the planned list.</>,
  },
  {
    q: 'Can people sign in with SAML or my identity provider?',
    a: <>Not included. People sign in with email and password, with Google or GitHub when the deployment has them configured, and with an authenticator app as a second factor. SAML and SCIM are not part of this build.</>,
  },
  {
    q: 'What happens when I delete an organization or my account?',
    a: <>Deleting an organization starts a 30-day grace period. During it the organization shows as scheduled for deletion and an Owner can restore it; after the period a nightly job removes the data. Deleting your account needs your password, takes effect at once and cannot be undone: it removes the account and the organizations where you are the only member. If you are the only owner of an organization that still has other members, pass ownership on first. Deactivating instead keeps your data and signs you out everywhere.</>,
  },
]

export default async function Pricing() {
  const plans = await listPlans()
  return (
    <>
      <section>
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-14 sm:px-6 sm:pt-20">
          <h1 className="max-w-3xl text-[2.4rem] font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-6xl">Three plans. The limits are the whole difference.</h1>
          <p className="mt-6 max-w-2xl text-lg text-ink-2">All plans have the same core features. What changes is how many boards, members, cards and API requests an organization can use, and which add-ons you can switch on. The numbers below are read from the plans table the checks use.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <LinkButton href="/signup" size="lg">Create a workspace</LinkButton>
            <p className="text-sm text-muted">New organizations start on Free. You can change plan at any time.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="quotas" className="border-y border-line bg-surface-2/50">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <h2 id="quotas" className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Quotas by plan</h2>
          <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Plan quotas</caption>
              <thead className="border-b border-line">
                <tr>
                  <th scope="col" className="px-5 py-4 font-medium text-muted">Included</th>
                  <th scope="col" className="px-5 py-4 font-medium text-muted">Limit type</th>
                  {plans.map((p) => (
                    <th key={p.id} scope="col" className="px-5 py-4 align-bottom">
                      <span className="block text-lg font-semibold text-ink">{p.name}</span>
                      <span className="tnum block font-normal text-ink-2">{formatMoney(p.priceCents)}{p.priceCents ? ' per month' : ''}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line tnum">
                {METRICS.map((m) => (
                  <tr key={m.key}>
                    <th scope="row" className="px-5 py-3.5 font-medium text-ink">{m.label}</th>
                    <td className="px-5 py-3.5 text-ink-2">{m.kind}</td>
                    {plans.map((p) => <td key={p.id} className="px-5 py-3.5 text-base text-ink">{formatNumber(p.limits[m.key])}</td>)}
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="px-5 py-4 font-medium text-ink">Pick a plan</th>
                  <td className="px-5 py-4" />
                  {plans.map((p) => {
                    const b = PLAN_BUTTON[p.key] ?? { label: `Choose ${p.name}`, variant: 'secondary' as const }
                    return <td key={p.id} className="px-5 py-4"><LinkButton href={`/signup?plan=${p.key}`} variant={b.variant}>{b.label}</LinkButton></td>
                  })}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-3xl text-sm text-ink-2">Every plan also allows up to 25 active API keys per organization. A person can belong to any number of organizations and can create up to 5 of their own.</p>
          <p className="mt-3 max-w-3xl text-sm text-ink-2"><strong className="text-ink">Add-ons.</strong> Analytics and audit export need Team or Scale. Extra file storage needs Scale. The isolation console and API access are on every plan, Free included. The <Link href="/explore#catalog" className="font-medium text-accent underline underline-offset-2">catalog on the Explore page</Link> lists each one.</p>
        </div>
      </section>

      <section aria-labelledby="limits-explained">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2">
          <div>
            <h2 id="limits-explained" className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Hard and soft limits</h2>
            <p className="mt-4 text-ink-2"><strong className="text-ink">Boards, members and cards are hard.</strong> A create locks the counter, compares it with the plan, inserts and counts, all in one transaction. Two people cannot both take the last slot. When the plan is full the create is refused with a clear message.</p>
            <p className="mt-4 text-ink-2"><strong className="text-ink">API requests are soft.</strong> They are counted per calendar month (UTC) in a fast counter and written to the database in batches. The meter is accurate to within a short delay, which is the price of not slowing every request to count it.</p>
          </div>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">If you move to a smaller plan</h2>
            <ol className="mt-4 grid gap-4 text-ink-2">
              <li><strong className="text-ink">It is allowed.</strong> Even if you are using more than the new plan includes.</li>
              <li><strong className="text-ink">Nothing is deleted.</strong> Existing boards, members and cards stay, and the organization is marked over limit.</li>
              <li><strong className="text-ink">Creates are blocked.</strong> Anything that is over its limit cannot grow until usage falls back under it, either by removing items or by moving up again.</li>
              <li><strong className="text-ink">Admins are told.</strong> A notification lists which metrics are over.</li>
            </ol>
          </div>
        </div>
      </section>

      <section id="ways-to-use" aria-labelledby="ways-h" className="border-y border-line bg-surface-2/50">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <h2 id="ways-h" className="max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Ways to use Enclave</h2>
          <dl className="mt-10 divide-y divide-line border-y border-line">
            {[
              ['Hosted demo', 'Sign up and use the console, API and isolation check as they are deployed here. Billing is simulated, so no money moves and nothing can be charged.'],
              ['Embed the modules', 'Enclave is a modular monolith. The organization, membership, role, invitation, limits and audit modules are plain TypeScript in src/modules, and each service takes a tenant context and checks permissions itself. Copy them into a Next.js app that has the same database setup.'],
              ['Self-host', 'Run the whole app yourself with the commands in the quick start. The repository also contains a Dockerfile and a docker-compose.yml for Postgres, Redis, a worker and mail capture. They have not been run end to end yet, so treat them as a starting point.'],
            ].map(([t, d]) => (
              <div key={t} className="grid gap-2 py-6 lg:grid-cols-[16rem_1fr] lg:gap-12">
                <dt className="text-lg font-semibold text-ink">{t}</dt>
                <dd className="max-w-2xl text-ink-2">{d}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 flex flex-wrap gap-3">
            <LinkButton href="/docs/getting-started" variant="secondary">Read the quick start</LinkButton>
            <LinkButton href="/docs/guides/host-integration" variant="ghost">Host integration</LinkButton>
          </div>

          <h3 className="mt-14 text-xl font-semibold text-ink">Licensing</h3>
          <p className="mt-3 max-w-2xl text-ink-2">No licence has been chosen for Enclave yet, and this repository has no licence file. Until one is published, do not assume you may reuse, redistribute or sell the code. If you want to use it, ask on the <Link href="/contact" className="font-medium text-accent underline underline-offset-2">contact page</Link>. The prices above are the only prices; there are no other tiers.</p>
        </div>
      </section>

      <section id="faq" aria-labelledby="faq-h">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <h2 id="faq-h" className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Questions</h2>
          <div className="mt-8 max-w-3xl divide-y divide-line border-y border-line">
            {FAQ.map((f) => (
              <details key={f.q} className="group py-1">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <svg aria-hidden viewBox="0 0 24 24" className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
                </summary>
                <p className="pb-4 pr-8 text-ink-2">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-6 text-sm text-ink-2">Not answered here? Ask on the <Link href="/contact" className="font-medium text-accent underline underline-offset-2">contact page</Link> or read the <Link href="/docs/concepts/limits-and-usage" className="font-medium text-accent underline underline-offset-2">limits documentation</Link>.</p>
        </div>
      </section>

      <EndCta title="Start on Free and watch the meters." text="Sign-up takes an email and a password. No card, and billing is simulated." />
    </>
  )
}
