'use client'
import { ActionForm, FormMessage, SubmitButton } from '@/components/ui/form'
import { ProfileFields } from '@/app/_components/profile-fields'
import { NotificationFields, TechStackField, ThemePicker } from '@/app/_components/preferences-fields'
import { updatePreferencesAction, updateProfileAction } from './actions'

export function ProfileForm(p: { displayName: string; timezone: string; locale: string; company?: string; jobRole?: string }) {
  const { company, jobRole, ...rest } = p
  return (
    <ActionForm action={updateProfileAction} className="grid max-w-md gap-4">
      <ProfileFields {...rest} work={{ company, jobRole }} />
      <FormMessage />
      <div><SubmitButton pendingLabel="Saving">Save profile</SubmitButton></div>
    </ActionForm>
  )
}

export function PreferencesForm({ theme, techStack, notifications }: { theme: 'system' | 'light' | 'dark'; techStack?: string; notifications: { product: boolean; usageAlerts: boolean } }) {
  return (
    <ActionForm action={updatePreferencesAction} className="grid max-w-md gap-6">
      <ThemePicker defaultValue={theme} />
      <TechStackField defaultValue={techStack} />
      <NotificationFields {...notifications} />
      <FormMessage />
      <div><SubmitButton pendingLabel="Saving">Save preferences</SubmitButton></div>
    </ActionForm>
  )
}
