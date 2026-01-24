import { z } from 'zod'
import { created, handle, page } from '@/lib/api/handler'
import { invite, listInvitations } from '@/modules/invitations'

const query = z.object({ status: z.enum(['pending', 'accepted', 'revoked', 'expired']).optional() }).strict()
const body = z.object({ email: z.string().max(254), roleId: z.string().min(1).max(80) }).strict()

export const GET = handle({ auth: 'org', permission: 'members.invite', query }, async (c) => page(await listInvitations(c.ctx, c.query.status)))

/** 201 with the one-time link; 402 member limit, 409 pending invitation exists, 403 role ceiling. */
export const POST = handle({ auth: 'org', permission: 'members.invite', body }, async (c) => created(await invite(c.ctx, c.body)))
