import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { PageHeader, SectionTitle, EmptyState } from '@/components/ui/surface'
import { ActionForm, FormMessage, SubmitButton } from '@/components/ui/form'
import { Input } from '@/components/ui/field'
import { PERMISSION_LABELS } from '@/modules/rbac/rules'
import { ADDONS, PLAN_NAME, resolveAddonState } from '@/modules/addons/rules'
import { Button, LinkButton } from '@/components/ui/button'
import { useBoardTemplate, useRoleTemplate } from './actions'
import { UPDATES } from './templates'
import { matchBoardTemplates, matchModules, matchRoleTemplates, matches } from './catalogue'

export const dynamic = 'force-dynamic'

const linkClass = 'font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent'

export default async function Explore({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { orgSlug } = await params
  const q = ((await searchParams).q ?? '').trim().slice(0, 80)
  const { ctx } = await requireTenant(orgSlug, undefined, 'explore')
  const boards = matchBoardTemplates(q)
  const roles = matchRoleTemplates(q)
  const modules = matchModules(q)
  const addons = ADDONS.filter((a) => matches(q, a.name, a.description, 'add-on product', PLAN_NAME[a.minPlan]))
  const total = boards.length + roles.length + modules.length + addons.length
  const canBoards = ctx.permissions.has('boards.create') && ctx.permissions.has('cards.create') && ctx.orgStatus === 'active'
  const canRoles = ctx.permissions.has('roles.manage') && ctx.orgStatus === 'active'
  return (
    <>
      <PageHeader title="Explore" description="Starting points you can add to this organization, the modules it is built from, and the add-ons you can turn on." />

      <form method="get" role="search" aria-label="Search Explore" className="mb-8 flex flex-wrap items-end gap-3">
        <div className="grid min-w-0 flex-1 basis-72 gap-1.5">
          <label htmlFor="explore-q" className="text-sm font-medium text-ink">Search templates, modules and add-ons</label>
          <Input id="explore-q" type="search" name="q" defaultValue={q} maxLength={80} placeholder="For example: audit, files, hiring" autoComplete="off" />
        </div>
        <Button type="submit">Search</Button>
        {q && <LinkButton href={`/app/${orgSlug}/explore`} variant="ghost">Clear search</LinkButton>}
      </form>
      {q && <p className="mb-6 text-sm text-ink-2" role="status">{total} {total === 1 ? 'result' : 'results'} for “{q}”.</p>}

      {q && total === 0 && (
        <div className="mb-12"><EmptyState title={`Nothing matches “${q}”`} description="Try a shorter word, such as “board”, “role”, “audit” or “files”, or clear the search to see everything." action={<LinkButton href={`/app/${orgSlug}/explore`} variant="secondary" size="sm">Clear search</LinkButton>} /></div>
      )}

      {boards.length > 0 && <section className="mb-12">
        <SectionTitle title="Starter boards" description="Creates a real board with a few cards. It counts toward your plan limits." />
        <ul className="grid gap-3 md:grid-cols-3">
          {boards.map((t) => (
            <li key={t.key} className="rounded-xl border border-line bg-surface p-4">
              <p className="font-semibold text-ink">{t.title}</p>
              <p className="mt-1 text-sm text-ink-2">{t.description}</p>
              <p className="mt-2 text-[13px] text-muted">Cards: {t.cards.join(', ')}</p>
              {canBoards ? (
                <ActionForm action={useBoardTemplate.bind(null, orgSlug)} className="mt-4 grid gap-2" toastOnSuccess>
                  <input type="hidden" name="template" value={t.key} />
                  <FormMessage />
                  <SubmitButton size="sm" variant="secondary">Add {t.title.toLowerCase()} board</SubmitButton>
                </ActionForm>
              ) : <p className="mt-4 text-[13px] text-muted">Needs permission to create boards and cards.</p>}
            </li>
          ))}
        </ul>
      </section>}

      {roles.length > 0 && <section className="mb-12">
        <SectionTitle title="Role templates" description="Custom roles you can add in one step. Edit them later on the Roles page." />
        <ul className="grid gap-3 md:grid-cols-3">
          {roles.map((t) => (
            <li key={t.key} className="rounded-xl border border-line bg-surface p-4">
              <p className="font-semibold text-ink">{t.name}</p>
              <p className="mt-1 text-sm text-ink-2">{t.description}</p>
              <ul className="mt-2 grid gap-0.5 text-[13px] text-muted">{t.permissions.map((p) => <li key={p}>{PERMISSION_LABELS[p]}</li>)}</ul>
              {canRoles ? (
                <ActionForm action={useRoleTemplate.bind(null, orgSlug)} className="mt-4 grid gap-2" toastOnSuccess>
                  <input type="hidden" name="template" value={t.key} />
                  <FormMessage />
                  <SubmitButton size="sm" variant="secondary">Add {t.name} role</SubmitButton>
                </ActionForm>
              ) : <p className="mt-4 text-[13px] text-muted">Needs permission to manage roles.</p>}
            </li>
          ))}
        </ul>
      </section>}

      {modules.length > 0 && (
        <section className="mb-12">
          <SectionTitle title="Modules" description="The parts of Enclave. Each has a page in the console and a page in the documentation." />
          <ul className="grid gap-3 md:grid-cols-2">
            {modules.map((m) => {
              const allowed = !m.permission || ctx.permissions.has(m.permission)
              return (
                <li key={m.key} className="rounded-xl border border-line bg-surface p-4">
                  <p className="font-semibold text-ink">{m.name}</p>
                  <p className="mt-1 text-sm text-ink-2">{m.description}</p>
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <Link href={m.docs} className={linkClass}>Read the docs for {m.name}</Link>
                    {m.page && allowed && <Link href={`/app/${orgSlug}/${m.page}`} className={linkClass}>Open {m.name} in the console</Link>}
                    {m.page && !allowed && <span className="text-[13px] text-muted">Your role cannot open this page.</span>}
                  </p>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {addons.length > 0 && (
        <section className="mb-12">
          <SectionTitle title="Add-ons" description="Switch these on or off per organization in Products." />
          <ul className="grid gap-3 md:grid-cols-2">
            {addons.map((a) => {
              const st = resolveAddonState(a, ctx.planKey, undefined)
              return (
                <li key={a.key} className="rounded-xl border border-line bg-surface p-4">
                  <p className="font-semibold text-ink">{a.name}</p>
                  <p className="mt-1 text-sm text-ink-2">{a.description}</p>
                  <p className="mt-2 text-[13px] text-muted">{st.locked ? st.lockedReason : `Included in your ${PLAN_NAME[ctx.planKey]} plan.`}</p>
                  {ctx.permissions.has('usage.read') && <p className="mt-3 text-sm"><Link href={`/app/${orgSlug}/products`} className={linkClass}>Manage {a.name} in Products</Link></p>}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {!q && <section className="grid gap-8 lg:grid-cols-[1fr_1fr]">
        <div>
          <SectionTitle title="Platform updates" />
          <ol className="grid gap-4">{UPDATES.map((u) => <li key={u.title} className="border-l-2 border-line pl-4"><p className="font-medium text-ink">{u.title}</p><p className="text-sm text-ink-2">{u.body}</p></li>)}</ol>
        </div>
        <div>
          <SectionTitle title="Sample data and docs" />
          <p className="text-sm text-ink-2">Download sample JSON, read the concepts, or run the isolation check against a sandbox tenant.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <LinkButton href="/explore" variant="secondary" size="sm">Sample datasets</LinkButton>
            <LinkButton href="/docs" variant="secondary" size="sm">Documentation</LinkButton>
            {ctx.permissions.has('isolation.run') && <LinkButton href={`/app/${orgSlug}/isolation`} variant="secondary" size="sm">Isolation console</LinkButton>}
          </div>
        </div>
      </section>}
    </>
  )
}
