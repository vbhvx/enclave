import 'server-only'
import type { TenantContext } from '@/lib/context'
import { env } from '@/lib/env'
import { can } from '@/modules/rbac'
import { listBoards } from '@/modules/boards'
import { listApiKeys } from '@/modules/apikeys'
import { listRuns } from '@/modules/isolation'
import { BOARD_TEMPLATES } from '@/app/app/[orgSlug]/explore/templates'

export type ChecklistKey = 'workspace' | 'email' | 'board' | 'template' | 'apikey' | 'isolation'

export interface ChecklistItem {
  key: ChecklistKey
  title: string
  /** One sentence on what to do. */
  description: string
  /** `skipped` means the person's role cannot do it, so it does not hold up "all done". */
  state: 'done' | 'todo' | 'skipped'
  href?: string
  linkLabel?: string
  /** An inline action instead of (or next to) the link. */
  action?: 'resend-verification'
  /** Extra plain-words status, such as why an item is skipped. */
  note?: string
}

export interface Checklist {
  items: ChecklistItem[]
  /** Items that apply to this person. */
  total: number
  done: number
  allDone: boolean
}

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try { return await fn() } catch (e) { console.error('[checklist]', e); return null }
}

/**
 * The six launch-checklist items with their done-state read from the database now.
 * One loader for the onboarding step and the dashboard widget. `ctx` is null while the person has no organization yet.
 */
export async function loadChecklist(user: { emailVerified: boolean }, ctx: TenantContext | null): Promise<Checklist> {
  const base = ctx ? `/app/${ctx.orgSlug}` : null
  const canBoards = !ctx || can(ctx, 'boards.read')
  const canKeys = !ctx || can(ctx, 'apikeys.manage')
  const canIso = !ctx || can(ctx, 'isolation.run')

  const [boards, keys, runs] = await Promise.all([
    ctx && canBoards ? safe(() => listBoards(ctx)) : null,
    ctx && canKeys ? safe(() => listApiKeys(ctx)) : null,
    ctx && canIso ? safe(() => listRuns(ctx, 1)) : null,
  ])
  const templateTitles = new Set(BOARD_TEMPLATES.map((t) => t.title.toLowerCase()))

  // done wins; otherwise a role that cannot do it skips the item; a failed read stays "todo" so nothing is hidden by mistake.
  const pick = (allowed: boolean, why: string, loaded: boolean, isDone: boolean, extraNote?: string): Pick<ChecklistItem, 'state' | 'note'> => {
    if (!allowed) return { state: 'skipped', note: why }
    if (loaded && isDone) return { state: 'done' }
    return { state: 'todo', note: extraNote }
  }
  const canCreateBoards = !ctx || can(ctx, 'boards.create')
  const hasTemplate = !!boards?.some((b) => templateTitles.has(b.title.trim().toLowerCase()))
  const items: ChecklistItem[] = [
    {
      key: 'workspace', title: 'Set up your workspace', description: 'An organization holds your members, boards and plan.',
      state: ctx ? 'done' : 'todo', href: ctx ? undefined : '/onboarding/workspace', linkLabel: ctx ? undefined : 'Set up workspace',
    },
    {
      key: 'email', title: 'Verify your email', description: 'Needed to create an organization or an API key.',
      state: user.emailVerified ? 'done' : 'todo', action: user.emailVerified ? undefined : 'resend-verification',
    },
    {
      key: 'board', title: 'Create your first board', description: 'Boards are the sample product that Enclave meters and isolates.',
      ...pick(canBoards && (canCreateBoards || (boards?.length ?? 0) > 0), 'Your role cannot create boards.', boards !== null, (boards?.length ?? 0) > 0),
      href: base ? `${base}/boards` : undefined, linkLabel: 'Open boards',
    },
    {
      key: 'template', title: 'Create a starter board from a template', description: 'Pick a ready-made board in Explore.',
      ...pick(canBoards && (canCreateBoards || hasTemplate), 'Your role cannot create boards.', boards !== null, hasTemplate),
      href: base ? `${base}/explore` : undefined, linkLabel: 'Browse templates',
    },
    {
      key: 'apikey', title: 'Create an API key', description: 'Lets your own code call Enclave for this organization.',
      ...pick(canKeys, 'Your role cannot manage API keys.', keys !== null, (keys?.length ?? 0) > 0, user.emailVerified ? undefined : 'Verify your email first.'),
      href: base ? `${base}/settings/api-keys` : undefined, linkLabel: 'Open API keys',
    },
    {
      key: 'isolation', title: 'Run your first isolation check', description: 'Shows that one organization cannot read another one’s data.',
      ...pick(canIso, 'Your role cannot run isolation checks.', runs !== null, (runs?.length ?? 0) > 0),
      href: base ? `${base}/isolation` : undefined, linkLabel: 'Open isolation console',
    },
  ]
  const applicable = items.filter((i) => i.state !== 'skipped')
  const done = applicable.filter((i) => i.state === 'done').length
  return { items, total: applicable.length, done, allDone: done === applicable.length }
}

/** True when sent mail lands in the dev inbox at /dev/mail (same rule as that page). */
export const devMailAvailable = () => env().NODE_ENV !== 'production' && !env().RESEND_API_KEY
