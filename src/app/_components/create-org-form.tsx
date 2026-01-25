'use client'
import { useState } from 'react'
import { ActionForm, FormMessage, SubmitButton, TextField, type ActionState } from '@/components/ui/form'
import { Table, TBody, Td, Tr } from '@/components/ui/table'
import { slugify } from '@/modules/orgs/rules'
import { formatNumber } from '@/lib/utils'

export interface PlanLimitsView { name: string; limits: { boards: number; members: number; cards: number; api_requests: number } }

/** Name plus an optional address. The address follows the name until you type in it. */
export function CreateOrgForm({ action, defaultName = '', submitLabel, plan, extra }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>
  defaultName?: string
  submitLabel: string
  plan: PlanLimitsView
  extra?: React.ReactNode
}) {
  const [name, setName] = useState(defaultName)
  const [slug, setSlug] = useState('')
  const [touched, setTouched] = useState(false)
  const shown = touched && slug ? slug : slugify(name)
  return (
    <div className="grid gap-8">
      <ActionForm action={action} className="grid gap-4">
        <TextField name="name" label="Workspace name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="organization" />
        <TextField name="slug" label="Address" optional value={touched ? slug : ''} placeholder={shown || 'my-workspace'}
          onChange={(e) => { setTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')) }}
          hint={<span aria-live="polite">Your workspace will live at <span className="font-mono text-ink-2">/app/{shown || 'your-address'}</span>. 3 to 40 lowercase letters, numbers and hyphens. If it is taken we add a number.</span>} />
        <FormMessage />
        <div><SubmitButton pendingLabel="Creating workspace">{submitLabel}</SubmitButton></div>
      </ActionForm>
      <section aria-labelledby="initial-config">
        <h2 id="initial-config" className="mb-1 text-base font-semibold text-ink">Initial configuration</h2>
        <p className="mb-3 text-sm text-ink-2">What your workspace starts with. You can rename it and change the address later in its settings, and upgrade the plan any time.</p>
        <Table>
          <TBody>
            <Tr><Td label="Setting" className="font-medium text-ink sm:w-1/3">Workspace name</Td><Td label="Value">{name.trim() || 'Not set yet'}</Td></Tr>
            <Tr><Td label="Setting" className="font-medium text-ink sm:w-1/3">Address</Td><Td label="Value"><span className="font-mono text-[13px]">/app/{shown || 'your-address'}</span></Td></Tr>
            <Tr><Td label="Setting" className="font-medium text-ink">Plan</Td><Td label="Value">{plan.name}</Td></Tr>
            <Tr><Td label="Setting" className="font-medium text-ink">Boards</Td><Td label="Value" className="tnum">Up to {formatNumber(plan.limits.boards)}</Td></Tr>
            <Tr><Td label="Setting" className="font-medium text-ink">Members</Td><Td label="Value" className="tnum">Up to {formatNumber(plan.limits.members)}, including pending invitations</Td></Tr>
            <Tr><Td label="Setting" className="font-medium text-ink">Cards</Td><Td label="Value" className="tnum">Up to {formatNumber(plan.limits.cards)}</Td></Tr>
            <Tr><Td label="Setting" className="font-medium text-ink">API requests</Td><Td label="Value" className="tnum">{formatNumber(plan.limits.api_requests)} per month, soft limit</Td></Tr>
            <Tr><Td label="Setting" className="font-medium text-ink">Region</Td><Td label="Value">Single region. Data stays in one place.</Td></Tr>
          </TBody>
        </Table>
        {extra}
      </section>
    </div>
  )
}
