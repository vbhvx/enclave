import { requireTenant } from '@/lib/server/session'
import { listInvoices, listPaymentMethods } from '@/modules/billing'
import { Badge, StatusBadge } from '@/components/ui/badge'
import { EmptyState, Notice, PageHeader, SectionTitle } from '@/components/ui/surface'
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table'
import { buttonClass } from '@/components/ui/button'
import { formatDate, formatMoney } from '@/lib/utils'
import { addPaymentMethodAction, removePaymentMethodAction } from './actions'
import { AddPaymentMethod, RemovePaymentMethod } from './payment-methods'

export default async function BillingPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx } = await requireTenant(orgSlug, 'billing.manage', 'settings/billing')
  const [methods, invoices] = await Promise.all([listPaymentMethods(ctx), listInvoices(ctx)])
  const writable = ctx.orgStatus === 'active'

  return (
    <>
      <PageHeader title="Billing" description="Payment methods and invoices for this organization." />
      <div className="mb-8 max-w-3xl">
        <Notice title="This is a simulated ledger">No card number is stored and no money moves. A payment method here is only a label, such as &ldquo;Team card&rdquo;, and invoices are records of plan changes.</Notice>
      </div>

      <section className="mb-10 max-w-3xl">
        <SectionTitle title="Payment methods" />
        {methods.length === 0 ? (
          <p className="mb-4 text-sm text-ink-2">No payment method yet. Add a label to see how this section works.</p>
        ) : (
          <ul className="mb-5 divide-y divide-line rounded-xl border border-line bg-surface">
            {methods.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink"><span className="truncate">{m.label}</span>{m.isDefault && <Badge tone="accent">Default</Badge>}</span>
                {writable && <RemovePaymentMethod action={removePaymentMethodAction.bind(null, orgSlug, m.id)} label={m.label} />}
              </li>
            ))}
          </ul>
        )}
        <AddPaymentMethod action={addPaymentMethodAction.bind(null, orgSlug)} disabled={!writable} />
      </section>

      <section>
        <SectionTitle title="Invoices" description="One is recorded each time a paid plan starts or renews. Download gives you a plain text copy." />
        {invoices.length === 0 ? (
          <EmptyState title="No invoices yet" description="The Free plan has none. Paid plan changes and renewals appear here." />
        ) : (
          <Table aria-label="Invoices">
            <THead><tr><Th>Number</Th><Th>Plan</Th><Th>Amount</Th><Th>Period</Th><Th>Status</Th><Th><span className="sr-only">Download</span></Th></tr></THead>
            <TBody>
              {invoices.map((i) => (
                <Tr key={i.id}>
                  <Td label="Number" className="font-mono text-[13px] text-ink">{i.number}</Td>
                  <Td label="Plan">{i.planName}</Td>
                  <Td label="Amount" className="tnum">{formatMoney(i.amountCents)}</Td>
                  <Td label="Period" className="text-ink-2">{formatDate(i.periodStart)} to {formatDate(i.periodEnd)}</Td>
                  <Td label="Status"><StatusBadge status={i.status} /></Td>
                  <Td className="sm:text-right">
                    <a href={`/app/${orgSlug}/settings/billing/invoice/${i.id}`} download className={buttonClass('secondary', 'sm')} aria-label={`Download invoice ${i.number}`}>Download</a>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </section>
    </>
  )
}
