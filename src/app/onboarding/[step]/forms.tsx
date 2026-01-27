'use client'
import { useState } from 'react'
import { ActionForm, FormMessage, SelectField, SubmitButton, TextField } from '@/components/ui/form'
import { ProfileFields } from '@/app/_components/profile-fields'
import { NotificationFields, TechStackField, ThemePicker } from '@/app/_components/preferences-fields'
import { slugify } from '@/modules/orgs/rules'
import { createWorkspaceStepAction, savePreferencesStepAction, saveProfileStepAction } from './actions'

export function ProfileStepForm({ displayName, timezone, locale, detect, company, jobRole }: {
  displayName: string; timezone: string; locale: string; detect: boolean; company?: string; jobRole?: string
}) {
  return (
    <ActionForm action={saveProfileStepAction} className="grid gap-5">
      <ProfileFields displayName={displayName} timezone={timezone} locale={locale} detect={detect} work={{ company, jobRole }} />
      <FormMessage />
      <div><SubmitButton pendingLabel="Saving">Save and continue</SubmitButton></div>
    </ActionForm>
  )
}

export function PreferencesStepForm({ techStack, theme, notifications }: {
  techStack?: string; theme: 'system' | 'light' | 'dark'; notifications: { product: boolean; usageAlerts: boolean }
}) {
  return (
    <ActionForm action={savePreferencesStepAction} className="grid gap-7">
      <TechStackField defaultValue={techStack} />
      <ThemePicker defaultValue={theme} />
      <NotificationFields {...notifications} />
      <FormMessage />
      <div><SubmitButton pendingLabel="Saving">Save and continue</SubmitButton></div>
    </ActionForm>
  )
}

/** Workspace name, address (live preview), region and environment. The address follows the name until you type in it. */
export function WorkspaceStepForm({ defaultName, disabled, regions, environments, defaultEnvironment, planSummary }: {
  defaultName: string
  /** True while the email is not verified: the controls stay visible but cannot be used. */
  disabled: boolean
  regions: { key: string; label: string }[]
  environments: { key: string; label: string }[]
  defaultEnvironment: string
  planSummary: string
}) {
  const [name, setName] = useState(defaultName)
  const [slug, setSlug] = useState('')
  const [touched, setTouched] = useState(false)
  const shown = touched && slug ? slug : slugify(name)
  return (
    <ActionForm action={createWorkspaceStepAction} className="grid gap-4">
      <fieldset disabled={disabled} className="grid gap-4 disabled:opacity-60">
        <legend className="sr-only">Workspace settings</legend>
        <TextField name="name" label="Workspace name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="off" />
        <TextField name="slug" label="Address" optional value={touched ? slug : ''} placeholder={shown || 'my-workspace'}
          onChange={(e) => { setTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')) }}
          hint={<span aria-live="polite">Your workspace will live at <span className="font-mono text-ink-2">/app/{shown || 'your-address'}</span>. 3 to 40 lowercase letters, numbers and hyphens. If it is taken we add a number.</span>} />
        <SelectField name="region" label="Region" defaultValue={regions[0]?.key}
          hint="Enclave runs in one region today, so there is only one option.">
          {regions.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </SelectField>
        <SelectField name="environment" label="Environment" defaultValue={defaultEnvironment}
          hint="What this workspace is for. You can pick Development now and make another workspace for Production later.">
          {environments.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
        </SelectField>
        <p className="text-sm text-ink-2">{planSummary}</p>
      </fieldset>
      <FormMessage />
      <div><SubmitButton disabled={disabled} pendingLabel="Creating workspace">Create workspace</SubmitButton></div>
    </ActionForm>
  )
}
