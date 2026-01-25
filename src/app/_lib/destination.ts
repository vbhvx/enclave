import 'server-only'
import { homeFor, safeNext } from '@/lib/server/session'
import { previewInvitation } from '@/modules/invitations'
import type { User } from '@/modules/identity'
import { readInviteToken } from './invite-cookie'

/**
 * Where to send someone who just proved who they are (login, MFA, email verification):
 * a pending invitation they were looking at, then a validated ?next=, then their usual home.
 */
export async function destinationFor(user: User, next?: string | null): Promise<string> {
  if (user.status === 'pending_delete') return homeFor(user)
  const token = await readInviteToken()
  if (token) {
    const p = await previewInvitation(token).catch(() => null)
    if (p?.state === 'pending') return `/invite/${encodeURIComponent(token)}`
  }
  const n = safeNext(next, '')
  return n || homeFor(user)
}
