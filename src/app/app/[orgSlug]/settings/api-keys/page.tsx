import { requireTenant } from '@/lib/server/session'
import { env } from '@/lib/env'
import { hasRecentAuth } from '@/modules/identity'
import { listApiKeys, API_SCOPES } from '@/modules/apikeys'
import { isAddonEnabled } from '@/modules/addons'
import { PERMISSION_LABELS, type Permission } from '@/modules/rbac/rules'
import { StatusBadge } from '@/components/ui/badge'
import { CopyButton } from '@/components/ui/copy-button'
import { EmptyState, Notice, PageHeader, SectionTitle } from '@/components/ui/surface'
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table'
import { ReauthPrompt } from '@/components/app/reauth-prompt'
import { formatDate, formatDateTime, timeAgo } from '@/lib/utils'
import { createApiKeyAction, revokeApiKeyAction } from './actions'
import { CreateKeyDialog, RevokeKeyButton } from './key-dialogs'

export default async function ApiKeysPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { ctx, user, session } = await requireTenant(orgSlug, 'apikeys.manage', 'settings/api-keys')
  const [keys, apiOn] = await Promise.all([listApiKeys(ctx), isAddonEnabled(ctx, 'api_access')])
  const writable = ctx.orgStatus === 'active'
  const canCreate = writable && apiOn
  const recent = hasRecentAuth(session)
  const scopes = API_SCOPES.map((s) => ({ value: s, label: PERMISSION_LABELS[s as Permission], allowed: ctx.permissions.has(s) }))
  const curl = `curl -H "Authorization: Bearer YOUR_API_KEY" ${env().APP_URL}/api/v1/orgs/${ctx.orgId}/usage`

  return (
    <>
      <PageHeader title="API keys" description="Keys let your own code call Enclave for this organization. Each key has scopes, and it can be revoked at any time."
        actions={canCreate && recent ? <CreateKeyDialog action={createApiKeyAction.bind(null, orgSlug)} scopes={scopes} /> : undefined} />

      {!apiOn && (
        <div className="mb-8">
          <Notice tone="warn" title="API access is turned off" action={<a href={`/app/${orgSlug}/products`} className="text-sm font-medium underline">Open Products</a>}>
            Existing keys answer 403 and new keys cannot be created. Turn API access back on in Products.
          </Notice>
        </div>
      )}
      {canCreate && !recent && (
        <div className="mb-8"><ReauthPrompt hasPassword={user.hasPassword} reason="Creating an API key needs a recent confirmation. Confirm it is you to create keys for the next 10 minutes." /></div>
      )}

      {keys.length === 0 ? (
        <EmptyState title="No API keys yet" description="Create a key to call the API from a script or server." />
      ) : (
        <Table aria-label="API keys">
          <THead><tr><Th>Name</Th><Th>Key</Th><Th>Scopes</Th><Th>Created by</Th><Th>Created</Th><Th>Last used</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></THead>
          <TBody>
            {keys.map((k) => (
              <Tr key={k.id}>
                <Td label="Name" className="font-medium text-ink">{k.name}</Td>
                <Td label="Key"><code className="font-mono text-[13px] text-ink-2">enc_live_{k.prefix}_…</code></Td>
                <Td label="Scopes" className="max-w-56 text-[13px] text-ink-2">{k.scopes.join(', ')}</Td>
                <Td label="Created by" className="text-ink-2">{k.createdByName ?? 'Unknown'}</Td>
                <Td label="Created" className="text-ink-2">{formatDate(k.createdAt)}</Td>
                <Td label="Last used" className="text-ink-2">{k.lastUsedAt ? <time dateTime={k.lastUsedAt.toISOString()} title={formatDateTime(k.lastUsedAt)}>{timeAgo(k.lastUsedAt)}</time> : 'Never'}</Td>
                <Td label="Status">{k.revokedAt ? <span title={`Revoked ${formatDateTime(k.revokedAt)}`}><StatusBadge status="revoked" /></span> : <StatusBadge status="active" />}</Td>
                <Td className="sm:text-right">{!k.revokedAt && writable ? <RevokeKeyButton action={revokeApiKeyAction.bind(null, orgSlug, k.id)} name={k.name} /> : null}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}

      <section className="mt-10 max-w-3xl">
        <SectionTitle title="Using a key" description="Send the key in the Authorization header as a bearer token. The organization id goes in the path; the key decides which organization it belongs to." />
        <div className="rounded-xl border border-line bg-surface-2/60 p-4">
          <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-[13px] text-ink" aria-label="Example request">{curl}</pre>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <CopyButton value={curl} label="Copy example" />
            <span className="text-[13px] text-muted">Replace YOUR_API_KEY with a key you created. This call needs the &ldquo;usage.read&rdquo; scope.</span>
          </div>
        </div>
      </section>
    </>
  )
}
