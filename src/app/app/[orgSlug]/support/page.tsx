import Link from 'next/link'
import { requireTenant } from '@/lib/server/session'
import { listThreads } from '@/modules/inbox'
import { can } from '@/modules/rbac'
import { PageHeader, SectionTitle, Surface, Notice, EmptyState } from '@/components/ui/surface'
import { StatusBadge } from '@/components/ui/badge'
import { ActionForm, FormMessage, SubmitButton, SelectField, TextAreaField, TextField } from '@/components/ui/form'
import { Input } from '@/components/ui/field'
import { Button, LinkButton } from '@/components/ui/button'
import { timeAgo } from '@/lib/utils'
import { createTicketAction } from './actions'

const ARTICLES = [
  { href: '/docs/getting-started', title: 'Getting started', body: 'Create an organization, invite a teammate and see your first usage numbers.' },
  { href: '/docs/concepts/tenancy', title: 'How tenancy works', body: 'What an organization is, how the active one is chosen, and why other tenants stay out of sight.' },
  { href: '/docs/concepts/roles-and-permissions', title: 'Roles and permissions', body: 'What owners, admins, members and viewers can do, and how custom roles fit in.' },
  { href: '/docs/concepts/invitations', title: 'Invitations', body: 'How invite links work, when they expire, and how to resend or revoke one.' },
  { href: '/docs/concepts/limits-and-usage', title: 'Limits and usage', body: 'Which limits are hard and which are soft, and what happens when you reach one.' },
  { href: '/docs/guides/errors', title: 'Errors and what to do', body: 'Every error code the app and the API return, with the next step for each.' },
  { href: '/docs/guides/files', title: 'Files', body: 'Which file types you can upload, the size and storage limits for each plan, and how downloads are served.' },
  { href: '/docs/guides/analytics-and-products', title: 'Add-ons (Products)', body: 'Turn analytics, audit export, the isolation console, extra file storage and API access on or off, and what each switch changes.' },
  { href: '/docs/guides/api-keys', title: 'API keys', body: 'Create a key, choose its scopes, call the API with it and revoke it. The secret is shown once.' },
  { href: '/app/__ORG__/dashboard', title: 'Onboarding checklist', body: 'The Get started checklist on your dashboard: set up the workspace, verify your email, create boards, create an API key and run the first isolation check.' },
]

export default async function SupportPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { orgSlug } = await params
  const q = ((await searchParams).q ?? '').trim().slice(0, 80)
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const articles = ARTICLES.filter((a) => words.every((w) => `${a.title} ${a.body}`.toLowerCase().includes(w)))
  const { ctx } = await requireTenant(orgSlug, undefined, 'support')
  const tickets = (await listThreads(ctx, 'support')).filter((t) => t.status === 'open')
  const canOpen = can(ctx, 'support.write') && ctx.orgStatus === 'active'

  return (
    <>
      <PageHeader title="Help and support" description="Read the guides first, then open a ticket if you are still stuck." />

      <div className="mb-8">
        <Notice tone="warn" title="This is a demo deployment with no staffed support queue">
          Tickets are saved and you can follow them in your inbox, but no person monitors them here. In a hosted setup, support replies would appear in the same thread.
        </Notice>
      </div>

      <section className="mb-10">
        <SectionTitle title="Knowledge base" description="Start with the page closest to your question." />
        <form method="get" role="search" aria-label="Search help articles" className="mb-4 flex flex-wrap items-end gap-3">
          <div className="grid min-w-0 flex-1 basis-72 gap-1.5">
            <label htmlFor="help-q" className="text-sm font-medium text-ink">Search articles</label>
            <Input id="help-q" type="search" name="q" defaultValue={q} maxLength={80} placeholder="For example: invitation, file, API key" autoComplete="off" />
          </div>
          <Button type="submit" variant="secondary">Search</Button>
          {q && <LinkButton href={`/app/${orgSlug}/support`} variant="ghost">Clear search</LinkButton>}
        </form>
        {q && <p className="mb-3 text-sm text-ink-2" role="status">{articles.length} {articles.length === 1 ? 'article' : 'articles'} for “{q}”.</p>}
        {articles.length === 0 ? (
          <EmptyState title={`No article matches “${q}”`} description="Try a single word, or open a ticket below and describe what you need." />
        ) : <Surface>
          <ul className="divide-y divide-line">
            {articles.map((a) => (
              <li key={a.href}>
                <Link href={a.href.replace('__ORG__', orgSlug)} className="grid gap-0.5 px-4 py-3.5 hover:bg-surface-2/60">
                  <span className="font-medium text-ink underline decoration-line-strong underline-offset-4">{a.title}</span>
                  <span className="text-sm text-ink-2">{a.body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Surface>}
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        <section>
          <SectionTitle title="Contact support" description="Open a ticket, or ask for a chat. Both are saved as a ticket you can follow in your inbox." />
          <Surface className="p-5">
            {canOpen ? (
              <ActionForm action={createTicketAction.bind(null, orgSlug)} className="grid gap-4">
                <SelectField name="kind" label="What do you need" hint="Live chat is not staffed in this build, so a chat request is saved as a ticket with “Chat request:” at the start of its subject.">
                  <option value="ticket">Open a ticket</option>
                  <option value="chat">Request a chat</option>
                </SelectField>
                <TextField name="subject" label="Subject" maxLength={120} required autoComplete="off" />
                <TextAreaField name="body" label="What happened" maxLength={4000} required rows={6} hint="Do not include passwords or API keys." />
                <FormMessage />
                <div><SubmitButton pendingLabel="Sending…">Send request</SubmitButton></div>
              </ActionForm>
            ) : (
              <p className="text-sm text-ink-2">{ctx.orgStatus !== 'active' ? 'This organization is archived, so new tickets are paused.' : 'Your role cannot open support tickets. Ask an owner or an admin to open one for you.'}</p>
            )}
          </Surface>
        </section>

        <div className="grid content-start gap-10">
          <section>
            <SectionTitle title="Your open tickets" />
            {tickets.length === 0 ? (
              <p className="text-sm text-ink-2">You have no open tickets. Closed ones are under <Link href={`/app/${orgSlug}/inbox?kind=support`} className="underline decoration-line-strong underline-offset-4 hover:text-ink">Inbox, Support</Link>.</p>
            ) : (
              <Surface>
                <ul className="divide-y divide-line">
                  {tickets.map((t) => (
                    <li key={t.id}>
                      <Link href={`/app/${orgSlug}/inbox/${t.id}`} className="grid gap-1 px-4 py-3 hover:bg-surface-2/60">
                        <span className="flex flex-wrap items-center gap-2"><span className="font-medium text-ink">{t.subject}</span><StatusBadge status={t.status} /></span>
                        <span className="text-[13px] text-muted">{t.messageCount} {t.messageCount === 1 ? 'message' : 'messages'} · updated {timeAgo(t.updatedAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Surface>
            )}
          </section>

          <section>
            <SectionTitle title="Live chat" />
            <p className="text-sm text-ink-2">Live chat is not staffed in this build. “Request a chat” saves a ticket, and nobody joins a chat. Support works through tickets and the <Link href={`/app/${orgSlug}/inbox`} className="underline decoration-line-strong underline-offset-4 hover:text-ink">inbox</Link>, where every reply stays in one thread.</p>
          </section>
        </div>
      </div>
    </>
  )
}
