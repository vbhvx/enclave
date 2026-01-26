import { NextResponse, type NextRequest } from 'next/server'
import { getAuth, getRequestMeta } from '@/lib/server/session'
import { resolveTenantBySlug } from '@/lib/tenant'
import { isDomainError } from '@/lib/errors'
import { exportBoard } from '@/modules/boards'
import { slugify } from '@/modules/orgs/rules'

export const dynamic = 'force-dynamic'

const plain = (message: string, status: number) =>
  new NextResponse(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })

export async function GET(_req: NextRequest, { params }: { params: Promise<{ orgSlug: string; boardId: string }> }) {
  const { orgSlug, boardId } = await params
  const auth = await getAuth()
  if (!auth || auth.session.mfaPending) return plain('Sign in to download this export.', 401)
  const r = await resolveTenantBySlug(auth.user.id, orgSlug, await getRequestMeta())
  if (r.kind !== 'ok') return plain('Not found', 404)
  if (!r.ctx.permissions.has('boards.read')) return plain('You need the "View boards" permission to export a board.', 403)
  try {
    const data = await exportBoard(r.ctx, boardId)
    const name = slugify(data.board.title).slice(0, 40) || 'board'
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="board-${name}.json"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    if (isDomainError(e) && e.code === 'NOT_FOUND') return plain('Not found', 404)
    throw e
  }
}
