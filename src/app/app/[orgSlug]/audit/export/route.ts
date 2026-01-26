import { NextResponse, type NextRequest } from 'next/server'
import { getAuth, getRequestMeta } from '@/lib/server/session'
import { resolveTenantBySlug } from '@/lib/tenant'
import { exportAuditCsv } from '@/modules/audit'
import { addonOffMessage, isAddonEnabled } from '@/modules/addons'
import { parseAuditFilters } from '../filters'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) return new NextResponse('Sign in to export the audit log.', { status: 401 })
  const r = await resolveTenantBySlug(auth.user.id, orgSlug, await getRequestMeta())
  // A non-member and a missing org look the same.
  if (r.kind !== 'ok') return new NextResponse('Not found', { status: 404 })
  if (!r.ctx.permissions.has('audit.read')) return new NextResponse('You need the "Read the audit log" permission to export.', { status: 403 })

  if (!(await isAddonEnabled(r.ctx, 'audit_export'))) return new NextResponse(addonOffMessage('Audit export'), { status: 403 })

  const sp = Object.fromEntries(req.nextUrl.searchParams) as Record<string, string | undefined>
  const csv = await exportAuditCsv(r.ctx, parseAuditFilters(sp).filters)
  const day = new Date().toISOString().slice(0, 10)
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="audit-${r.ctx.orgSlug}-${day}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
