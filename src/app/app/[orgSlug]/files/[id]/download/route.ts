import { NextResponse, type NextRequest } from 'next/server'
import { getAuth, getRequestMeta } from '@/lib/server/session'
import { resolveTenantBySlug } from '@/lib/tenant'
import { isDomainError } from '@/lib/errors'
import { attachmentDisposition, downloadContentType, getFile } from '@/modules/files'

export const dynamic = 'force-dynamic'

const plain = (message: string, status: number) =>
  new NextResponse(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })

export async function GET(_req: NextRequest, { params }: { params: Promise<{ orgSlug: string; id: string }> }) {
  const { orgSlug, id } = await params
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) return plain('Sign in to download files.', 401)
  const r = await resolveTenantBySlug(auth.user.id, orgSlug, await getRequestMeta())
  // A non-member and a missing org look the same.
  if (r.kind !== 'ok') return plain('Not found', 404)
  if (!r.ctx.permissions.has('files.read')) return plain('You need the "See and download files" permission.', 403)
  try {
    const { file, bytes } = await getFile(r.ctx, id)
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        // Never trust the stored type for rendering: only known-safe types keep their own type, and everything is an attachment.
        'Content-Type': downloadContentType(file.mime),
        'Content-Disposition': attachmentDisposition(file.name),
        'Content-Length': String(bytes.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    })
  } catch (e) {
    if (isDomainError(e) && e.code === 'NOT_FOUND') return plain('Not found', 404)
    throw e
  }
}
