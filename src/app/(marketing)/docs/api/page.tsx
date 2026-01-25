import type { Metadata } from 'next'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { CodeBlock, DocTable, Inline } from '@/components/docs/render'
import { API_ENDPOINTS, API_GROUPS, endpointAnchor, type ApiEndpoint, type JsonSchema } from '@/lib/docs/api-endpoints'
import { slugify } from '@/lib/docs/types'

export const metadata: Metadata = { title: 'API reference', description: 'Every Enclave endpoint under /api/v1: authentication, permissions, parameters, errors and examples.' }

const METHOD_TONE = { GET: 'neutral', POST: 'accent', PUT: 'warn', PATCH: 'warn', DELETE: 'deny' } as const

const typeLabel = (s: JsonSchema): string => {
  if (s.enum) return s.enum.join(' | ')
  if (s.type === 'array') return `${s.items ? typeLabel(s.items) : 'any'}[]`
  const base = s.format ? `${s.type} (${s.format})` : s.type
  return s.nullable ? `${base} or null` : base
}

function flatten(schema: JsonSchema | undefined, prefix = '', depth = 0): { name: string; type: string; required: boolean; description: string }[] {
  if (!schema) return []
  const node = schema.type === 'array' && schema.items ? schema.items : schema
  const props = node.properties
  if (!props) return []
  const arrayPrefix = schema.type === 'array' ? '[]' : ''
  return Object.entries(props).flatMap(([name, p]) => {
    const full = `${prefix}${arrayPrefix && !prefix ? '[].' : ''}${name}`
    const row = { name: full, type: typeLabel(p), required: (node.required ?? []).includes(name), description: p.description ?? '' }
    const inner = p.type === 'object' || (p.type === 'array' && p.items?.type === 'object')
    return inner && depth < 1 ? [row, ...flatten(p, `${full}${p.type === 'array' ? '[]' : ''}.`, depth + 1).map((r) => r)] : [row]
  })
}

const json = (v: unknown) => JSON.stringify(v, null, 2)

function ParamTable({ title, params }: { title: string; params: NonNullable<ApiEndpoint['pathParams']> }) {
  return (
    <>
      <h4 className="mt-5 text-sm font-semibold text-ink">{title}</h4>
      <DocTable head={['Name', 'Type', 'Notes']} rows={params.map((p) => [`\`${p.name}\``, typeLabel(p.schema), `${p.required ? '' : 'Optional. '}${p.description}${p.schema.default !== undefined ? ` Default ${p.schema.default}.` : ''}`])} />
    </>
  )
}

function Endpoint({ x }: { x: ApiEndpoint }) {
  const id = endpointAnchor(x)
  const body = flatten(x.body)
  const data = flatten(x.response)
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 border-t border-line py-8">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={METHOD_TONE[x.method]} className="font-mono">{x.method}</Badge>
        <h3 id={`${id}-h`} className="break-all font-mono text-[15px] font-semibold text-ink">/api/v1{x.path}</h3>
      </div>
      <p className="mt-2 max-w-[44rem] text-ink-2">{x.summary}</p>
      <dl className="mt-4 grid max-w-[44rem] gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-[13px] text-muted">Who can call it</dt>
          <dd className="text-ink">{x.auth === 'none' ? 'Anyone' : x.auth === 'session' ? 'Signed-in session' : 'Session or API key'}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">Permission</dt>
          <dd className="text-ink">{x.permission ? <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">{x.permission}</code> : 'None'}{x.permissionNote && <span className="mt-0.5 block text-[13px] text-ink-2">{x.permissionNote}</span>}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">Success</dt>
          <dd className="tnum text-ink">{x.success}{x.paginated ? ', paginated' : ''}</dd>
        </div>
      </dl>
      {x.note && <p className="mt-4 max-w-[44rem] text-sm text-ink-2"><Inline text={x.note} /></p>}

      {x.pathParams && <ParamTable title="Path parameters" params={x.pathParams} />}
      {x.queryParams && <ParamTable title="Query parameters" params={x.queryParams} />}
      {body.length > 0 && (
        <>
          <h4 className="mt-5 text-sm font-semibold text-ink">Request body</h4>
          <DocTable head={['Field', 'Type', 'Notes']} rows={body.map((f) => [`\`${f.name}\``, f.type, `${f.required ? 'Required. ' : 'Optional. '}${f.description}`])} />
        </>
      )}
      {data.length > 0 && !x.responseExample && (
        <>
          <h4 className="mt-5 text-sm font-semibold text-ink">Response <code className="font-mono text-[0.86em]">data</code></h4>
          <DocTable head={['Field', 'Type', 'Notes']} rows={data.map((f) => [`\`${f.name}\``, f.type, f.description])} />
        </>
      )}
      {x.errors.length > 0 && (
        <>
          <h4 className="mt-5 text-sm font-semibold text-ink">Errors</h4>
          <DocTable head={['Status', 'Code', 'When']} rows={x.errors.map((er) => [String(er.status), `\`${er.code}\``, er.meaning])} />
        </>
      )}
      {(x.requestExample !== undefined || x.responseExample !== undefined) && (
        <div className="mt-2 grid gap-x-6 lg:grid-cols-2">
          {x.requestExample !== undefined && <div className="min-w-0"><CodeBlock title="Example request body (sample data)" lang="json" code={json(x.requestExample)} /></div>}
          {x.responseExample !== undefined && <div className="min-w-0"><CodeBlock title={`Example ${x.success} response (sample data)`} lang="json" code={json(x.responseExample)} /></div>}
        </div>
      )}
    </section>
  )
}

export default function ApiReference() {
  return (
    <div className="max-w-4xl">
      <h1 className="text-4xl font-semibold tracking-tight text-ink">API reference</h1>
      <p className="mt-3 max-w-[44rem] text-lg text-ink-2">Everything lives under <code className="font-mono text-[0.9em]">/api/v1</code>. Requests and responses are JSON. Organization resources sit under <code className="font-mono text-[0.9em]">/api/v1/orgs/{'{orgId}'}</code>.</p>

      <div className="mt-8 text-[15.5px] leading-7 text-ink-2">
        <h2 id="conventions" className="scroll-mt-24 text-2xl font-semibold tracking-tight text-ink">Conventions</h2>
        <p className="mt-4 max-w-[44rem]">Ids are opaque, prefixed strings such as <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">org_01J8Z4K9Q0</code>. Timestamps are ISO 8601 in UTC. Unknown fields in a request body are rejected. A successful response wraps its payload:</p>
        <CodeBlock lang="json" code={json({ data: [{ id: 'mem_01J8Z4M2A1', name: 'Ada Example' }], meta: { nextCursor: 'eyJ0IjoiMjAyNi0wMS0xNSJ9' } })} title="Envelope (sample data). meta.nextCursor is null on the last page." />

        <h2 id="authentication" className="mt-12 scroll-mt-24 text-2xl font-semibold tracking-tight text-ink">Authentication</h2>
        <ul className="mt-4 max-w-[44rem] list-disc space-y-2 pl-5 marker:text-muted">
          <li><strong className="text-ink">Session cookie.</strong> What the console uses. Requests that change data must also send <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">X-CSRF-Token</code> with the value of the <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">enclave_csrf</code> cookie.</li>
          <li><strong className="text-ink">API key.</strong> <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">Authorization: Bearer enc_live_&lt;prefix&gt;_&lt;secret&gt;</code>. A key is tied to one organization and a list of scopes, and needs no CSRF header. See <Link className="font-medium text-accent underline underline-offset-2" href="/docs/guides/api-keys">API keys</Link>.</li>
        </ul>
        <p className="mt-4 max-w-[44rem]">Every endpoint below names the permission its handler checks. For a key, the permission must be one of its scopes.</p>

        <h2 id="pagination" className="mt-12 scroll-mt-24 text-2xl font-semibold tracking-tight text-ink">Pagination</h2>
        <p className="mt-4 max-w-[44rem]">List endpoints marked paginated use keyset cursors: <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">?limit=50&amp;cursor=...</code>. The default page is 50 and the maximum is 100. Pass <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">meta.nextCursor</code> as <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">cursor</code> to get the next page, and stop when it is null. Treat cursors as opaque.</p>

        <h2 id="errors" className="mt-12 scroll-mt-24 text-2xl font-semibold tracking-tight text-ink">Errors</h2>
        <p className="mt-4 max-w-[44rem]">Errors are <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">application/problem+json</code> (RFC 9457). Branch on <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">code</code>. The full list is in <Link className="font-medium text-accent underline underline-offset-2" href="/docs/guides/errors">Errors</Link>.</p>
        <CodeBlock lang="json" title="A plan limit (402)" code={json({ type: 'https://enclave.example/problems/limit_exceeded', title: 'Your plan allows 3 boards; 3 in use.', status: 402, detail: 'Your plan allows 3 boards; 3 in use.', code: 'LIMIT_EXCEEDED', requestId: '6d3c8b0e-1f6a-4c57-9a5e-0b3f1c2d4e5f', metric: 'boards', limit: 3, used: 3, upgradeUrl: '/app/acme/settings/subscription' })} />

        <h2 id="rate-limits" className="mt-12 scroll-mt-24 text-2xl font-semibold tracking-tight text-ink">Rate limits</h2>
        <p className="mt-4 max-w-[44rem]">Throttling is separate from the plan quota: 10 requests a minute per IP on auth endpoints, 600 a minute per API key, 120 a minute per session for mutations. Responses carry <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">RateLimit-Limit</code>, <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">RateLimit-Remaining</code> and <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">RateLimit-Reset</code>. A 429 adds <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em]">Retry-After</code>.</p>

        <h2 id="endpoints" className="mt-12 scroll-mt-24 text-2xl font-semibold tracking-tight text-ink">Endpoints</h2>
        <p className="mt-4 max-w-[44rem]">{API_ENDPOINTS.length} operations in {API_GROUPS.length} groups. Examples use sample values only.</p>
        <nav aria-label="Endpoint groups" className="mt-4 flex max-w-[44rem] flex-wrap gap-x-5 gap-y-2 text-sm">
          {API_GROUPS.map((g) => <a key={g} href={`#${slugify(g)}`} className="font-medium text-accent underline underline-offset-2">{g}</a>)}
        </nav>

        {API_GROUPS.map((g) => (
          <div key={g} className="mt-12">
            <h3 id={slugify(g)} className="scroll-mt-24 text-xl font-semibold text-ink">{g}</h3>
            <div className="mt-3">{API_ENDPOINTS.filter((x) => x.group === g).map((x) => <Endpoint key={x.id} x={x} />)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
