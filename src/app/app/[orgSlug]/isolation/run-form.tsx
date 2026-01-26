'use client'
import { useState } from 'react'
import { ActionForm, Checkbox, FormMessage, SelectField, SubmitButton, type ActionState } from '@/components/ui/form'
import { Rooms } from '@/components/app/rooms'

export interface PeerOption { id: string; name: string; kind: 'sandbox' | 'yours' }

export function RunForm({ action, orgName, peers, controlAvailable }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>
  orgName: string
  peers: PeerOption[]
  controlAvailable: boolean
}) {
  const [peerId, setPeerId] = useState(peers[0]?.id ?? '')
  const peer = peers.find((p) => p.id === peerId)

  return (
    <ActionForm action={action} className="grid gap-6 p-5 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center">
      <div className="grid gap-5">
        <SelectField name="peerId" label="Organization to test against" value={peerId} onChange={(e) => setPeerId(e.target.value)}
          hint="Sandbox tenants are synthetic organizations kept for this check. Your other organizations appear here only if you may run probes in them.">
          {peers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.kind === 'yours' ? ' (your organization)' : ''}</option>)}
        </SelectField>

        <p className="text-sm text-ink-2" aria-live="polite">
          {orgName} will try to read, change and write into <strong className="font-semibold text-ink">{peer?.name ?? 'the other organization'}</strong>&rsquo;s data.
          {' '}Every probe runs in a database transaction that is rolled back, so nothing is changed in either organization.
        </p>

        {controlAvailable && (
          <div className="rounded-lg border border-line bg-surface-2/60 p-3">
            <Checkbox name="control" label="Run as a control run with row-level security bypassed" defaultChecked={false}
              hint="For development only. The probes run with a database role that skips row-level security, so they are expected to fail. Use it to confirm the probes can detect a leak. Nothing is written." />
          </div>
        )}

        <FormMessage />
        <div>
          <SubmitButton pendingLabel="Running probes…">Run isolation probes</SubmitButton>
        </div>
      </div>
      <div className="hidden justify-self-center md:block" aria-hidden>
        <Rooms state="idle" from={orgName} to={peer?.name ?? 'Other'} />
      </div>
    </ActionForm>
  )
}
