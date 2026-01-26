'use client'
import { ActionForm, FormMessage, SelectField, SubmitButton, TextField, useFormResult, type ActionState } from '@/components/ui/form'
import { CopyButton } from '@/components/ui/copy-button'

const METRICS = [
  { value: 'boards', label: 'Boards' }, { value: 'members', label: 'Members' }, { value: 'cards', label: 'Cards' }, { value: 'api_requests', label: 'API requests' },
]

export function CheckLimit({ action, orgId, baseUrl }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState>; orgId: string; baseUrl: string }) {
  return (
    <ActionForm action={action} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField name="metric" label="Metric" defaultValue="boards">
          {METRICS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </SelectField>
        <TextField name="delta" label="Amount to add" type="number" min={1} step={1} defaultValue={1} inputMode="numeric" hint="How many more you want to create." />
      </div>
      <div><SubmitButton pendingLabel="Checking…">Check limit</SubmitButton></div>
      <FormMessage />
      <Result orgId={orgId} baseUrl={baseUrl} />
    </ActionForm>
  )
}

function Result({ orgId, baseUrl }: { orgId: string; baseUrl: string }) {
  const s = useFormResult()
  const d = s?.ok ? (s.data as { allowed: boolean; limit: number; used: number; metric: string; delta: number } | undefined) : undefined
  const curl = [
    `curl -X POST ${baseUrl}/api/v1/orgs/${orgId}/limits/check \\`,
    `  -H "Authorization: Bearer $ENCLAVE_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"metric":"${d?.metric ?? 'boards'}","delta":${d?.delta ?? 1}}'`,
  ].join('\n')
  return (
    <div className="grid gap-3">
      <div aria-live="polite">
        {d && (
          <div className="rounded-lg border border-line bg-surface-2/60 p-3 text-sm">
            <p className="font-semibold text-ink">{d.allowed ? 'Allowed' : 'Not allowed'}: adding {d.delta} would {d.allowed ? 'stay within' : 'go over'} the limit.</p>
            <pre className="tnum mt-2 overflow-x-auto font-mono text-[13px] text-ink-2">{JSON.stringify({ allowed: d.allowed, limit: d.limit, used: d.used }, null, 2)}</pre>
          </div>
        )}
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-ink">Same check over the API</p>
          <CopyButton value={curl} label="Copy command" />
        </div>
        <pre className="overflow-x-auto rounded-lg border border-line bg-surface-2/60 p-3 font-mono text-[13px] leading-relaxed text-ink-2">{curl}</pre>
        <p className="mt-1.5 text-[13px] text-muted">Use an API key created for this organization. The check does not reserve anything; the create itself is what enforces the limit.</p>
      </div>
    </div>
  )
}
