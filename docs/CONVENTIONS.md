# Enclave build conventions (read this before writing any page)

Enclave is a modular monolith: Next.js 15 App Router, React 19, Tailwind v4, Postgres with row-level security.
The architecture is in `SYSTEM_ARCH.md` (repo root); the product spec is `PROMPT.txt`. The backend (`src/modules/**`, `src/lib/**`,
`db/migrations/**`) is DONE and tested (89 tests). You are building UI and HTTP surface on top of it. Do not rewrite the backend;
if a function you need is missing, add it next to its module (new exports only) and mention it in your report.

## Hard rules
- **Only edit files in your assigned area.** Shared files (listed below) belong to the lead; if one needs a change, make the smallest additive
  edit and report it. Never delete or rename shared files.
- **Do NOT** run `next build`, `next dev`, `npm install` of new packages without need, `vitest` (integration tests drop and recreate
  the `enclave_test` database; two runs at once corrupt each other), `db:reset`, or anything that restarts the dev server.
  A dev server is already running on http://localhost:3000 (log: `$SCRATCH/dev.log`). It compiles pages on demand.
- Typecheck with `npx tsc --noEmit 2>&1 | grep -E "<your paths>"` (other agents are mid-edit, so ignore errors in files you do not own).
- Verify pages by fetching them: `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/<path>`. For signed-in pages use a real
  session: `curl -H "$(npx tsx scripts/dev-session.ts demo@enclave.dev)" ...` (prints `Cookie: enclave_session=...`; add `-L` to follow redirects).
  Then grep the HTML for expected text and read the dev log for server errors. A 200 with an error digest in the body is a failure.
- Seed data (dev DB `enclave`): everyone's password is `enclave-demo-2026!`. `demo@enclave.dev` owns org `acme` (Team plan, 4 members, a custom role,
  2 pending invites, boards, cards, an API key, threads, an invoice) and `acme-labs` (archived); is a Viewer in `northwind`.
  `ada@` admin, `grace@` member, `linus@` viewer, `maya@` custom role "Support lead" in `acme`. Use different users to test permission gating.
- No new third-party services. Email goes through `enqueue(tx, {topic:'email.send', ...})` in a service; in dev it lands in the dev inbox (`/dev/mail`).
- All DB access goes through `src/modules/*` services. **Never write SQL in a page, route handler or action.** Never pass an org id from the
  request body as a tenant; the org always comes from the URL slug via `requireTenant`.

## Shared files (lead owns)
`src/app/globals.css`, `src/app/layout.tsx`, `src/middleware.ts`, `src/components/ui/*`, `src/components/brand.tsx`,
`src/components/app/*` (AppShell, nav, palette, account shell, reauth prompt), `src/components/marketing/chrome.tsx`,
`src/lib/**`, `src/modules/**` (add exports only), `src/app/actions/{shell,demo,reauth}.ts`, `src/app/(marketing)/page.tsx` (landing).

## Page patterns
Server component page in an org:
```tsx
export default async function Page({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<Record<string,string|undefined>> }) {
  const { orgSlug } = await params
  const { user, ctx } = await requireTenant(orgSlug, 'members.read', 'members')   // 3rd arg = path under /app/[orgSlug]/ used for ?next= redirects
  const data = await listMembers(ctx)                                               // services take ctx; they enforce permission again
  return (<><PageHeader title="Members" description="..." actions={...} /> ... </>)
}
```
`src/app/app/[orgSlug]/layout.tsx` already wraps every org page in `<AppShell>` (sidebar, org switcher, top bar, breadcrumbs, command palette,
notification bell, archived banner). Pages render only their content inside it. Permission failures redirect to `/app/[slug]/forbidden`.
Next 15: `params` and `searchParams` are Promises. Use `export const dynamic = 'force-dynamic'` only if a page reads nothing dynamic itself.

Server actions (co-locate as `actions.ts` with `'use server'`), always wrapped in `run()`:
```ts
'use server'
export async function inviteAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)          // re-resolves membership + permissions on EVERY action
    await invite(ctx, { email: str(fd, 'email'), roleId: str(fd, 'roleId') })
    revalidatePath(`/app/${slug}/invitations`)
    return { ok: true, message: 'Invitation sent.' }
  })
}
```
Bind the slug in the client: `action={inviteAction.bind(null, orgSlug)}`. `run()` turns `DomainError`s into `{ok:false,error,field,code}`;
set `field` by throwing errors whose `extra.field` equals the input `name` (services already do). `redirect()` inside `run` is fine.
Forms: `<ActionForm action=... toastOnSuccess onSuccess=...>` with `<TextField name label>`, `<SelectField>`, `<TextAreaField>`, `<Checkbox>`,
`<FormMessage />`, `<SubmitButton>` from `@/components/ui/form`. Destructive: `ConfirmDestructive` (type the slug) and `ConfirmAction` from `@/components/ui/confirm`.
Sensitive actions (create API key, delete account, change security settings) need recent auth: read `session` from `requireTenant`/`requireAuth`,
`hasRecentAuth(session)` from `@/modules/identity`; if false render `<ReauthPrompt hasPassword={user.hasPassword} reason="..." />` instead of the form,
and ALSO call `requireRecentAuth(session)` inside the action.

UI kit (`src/components/ui`): Button/LinkButton/buttonClass, Input/Textarea/Select/Field, Badge/RoleBadge/StatusBadge, UsageMeter, Surface/PageHeader/SectionTitle/
EmptyState/Notice/DescriptionList, Table/THead/TBody/Tr/Th/Td (stacks on phones; give each Td a `label`), Dialog/DialogTrigger/DialogContent/DialogClose,
Menu/MenuTrigger/MenuContent/MenuItem/MenuSeparator, TabNav (link tabs for settings), useToast, CopyButton, forms listed above.
Formatters in `@/lib/utils`: `cn timeAgo formatDate formatDateTime formatNumber formatMoney initials`.
Permission list/labels: `@/modules/rbac/rules` (`PERMISSION_GROUPS`, `PERMISSION_LABELS`, `can(ctx,perm)` in `@/modules/rbac`).

## Design rules (from the taste-skill the spec requires; apply them, do not run its scripts)
- Plain B2 English, familiar verbs, buttons are 2 to 4 words and name the action and object ("Send invitation", not "Submit"). Errors say what to do next.
  Never invent claims, timings, numbers, commands or features; label samples as samples. No slogans, no setup questions.
- Avoid: uppercase mono labels, eyebrow text, 01/02 numbering, card trios, glow, gradients, badges as decoration, decorative rules, accent italics,
  routine arrows, giant repeated names, purple/neon. One-colour icons only (inline SVG, `stroke="currentColor"`). No emoji.
- Use space and scale. Left-aligned. Colour only from tokens in `globals.css` (`bg-surface`, `text-ink`, `text-ink-2`, `text-muted`, `border-line`, `bg-accent`,
  `text-deny`, `bg-warn-soft`...). Never hard-code hex. Both light and dark must work. Cards are `rounded-xl border border-line bg-surface`; do not nest cards.
- Mono font only for ids, keys, tokens, code. Numbers in tables/meters use `tnum`.
- State is never colour alone: text label + pattern/shape (see UsageMeter). Async results announce via toast (aria-live). Every control has a visible label or aria-label.
  Keyboard complete, focus visible, dialogs use the shared Dialog (focus trap/return). Reduced motion respected. Works at 320 px (tables stack).
- Empty states say what to do next. Loading: use Suspense + a quiet skeleton block (`bg-surface-2 animate-pulse rounded-xl h-24`) for slow widgets.

## Reporting
Finish with a SHORT report: files created, routes handled, anything you could not finish or verify, any shared file you touched, any backend export you added.
