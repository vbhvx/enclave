import { getAuth, tenantForAction } from '@/lib/server/session'
import { listInvoices } from '@/modules/billing'
import { formatDate, formatMoney } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })

/** Plain-text invoice. The org comes from the URL slug and is re-checked against the signed-in member's permissions. */
export async function GET(_req: Request, { params }: { params: Promise<{ orgSlug: string; id: string }> }) {
  const { orgSlug, id } = await params
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) return new Response('Sign in to download invoices.', { status: 401, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
  const { ctx } = await tenantForAction(orgSlug)
  if (!ctx.permissions.has('billing.manage')) return notFound()
  const invoice = (await listInvoices(ctx)).find((i) => i.id === id)
  if (!invoice) return notFound()

  const body = [
    'ENCLAVE INVOICE (simulated)',
    '===========================',
    '',
    `Invoice number : ${invoice.number}`,
    `Issued         : ${formatDate(invoice.createdAt)}`,
    `Status         : ${invoice.status}`,
    '',
    `Billed to      : ${ctx.orgName}`,
    `Organization id: ${ctx.orgId}`,
    '',
    `Plan           : ${invoice.planName}`,
    `Period         : ${formatDate(invoice.periodStart)} to ${formatDate(invoice.periodEnd)}`,
    `Amount         : ${formatMoney(invoice.amountCents)} (USD)`,
    '',
    'This is a simulated ledger entry. No card was charged and no payment was taken.',
    '',
  ].join('\n')
  const filename = `${invoice.number.replace(/[^A-Za-z0-9._-]/g, '_')}.txt`
  return new Response(body, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
    },
  })
}
