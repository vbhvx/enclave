'use client'
import { useId, useState } from 'react'
import { Checkbox, SelectField } from '@/components/ui/form'
import { TECH_STACKS } from '@/app/_lib/onboarding'
import { cn } from '@/lib/utils'
import { setThemeAction } from '@/app/actions/shell'

type Theme = 'system' | 'light' | 'dark'

/** Radio group. Picking a theme applies it at once, without waiting for the form to be saved. */
export function ThemePicker({ defaultValue }: { defaultValue: Theme }) {
  const [theme, setTheme] = useState<Theme>(defaultValue)
  const name = useId()
  const pick = (t: Theme) => {
    setTheme(t)
    if (t === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', t)
    void setThemeAction(t)
  }
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">Theme</legend>
      <div className="flex flex-wrap gap-2">
        {(['system', 'light', 'dark'] as const).map((t) => (
          <label key={t} className={cn('flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2', theme === t ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-line-strong text-ink-2 hover:bg-surface-2')}>
            <input type="radio" name={`${name}-theme`} value={t} checked={theme === t} onChange={() => pick(t)} className="sr-only" />
            <span className="capitalize">{t === 'system' ? 'Match my device' : t}</span>
          </label>
        ))}
      </div>
      <input type="hidden" name="theme" value={theme} />
    </fieldset>
  )
}

export function NotificationFields({ product, usageAlerts }: { product: boolean; usageAlerts: boolean }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-sm font-medium text-ink">Email me about</legend>
      <Checkbox name="n_account" label="Account and security" hint="Sign-in codes, password changes and other messages about your account. Always on." defaultChecked disabled />
      <Checkbox name="n_product" label="Product updates" hint="News about changes to Enclave." defaultChecked={product} />
      <Checkbox name="n_usage" label="Usage alerts" hint="When one of your organizations nears or reaches a plan limit." defaultChecked={usageAlerts} />
    </fieldset>
  )
}

export function TechStackField({ defaultValue }: { defaultValue?: string }) {
  return (
    <SelectField name="techStack" label="Tech stack of your product" optional defaultValue={defaultValue ?? ''} hint="The stack of the product you will add Enclave to. It only changes what we show you first.">
      <option value="">Not set</option>
      {TECH_STACKS.map((t) => <option key={t} value={t}>{t}</option>)}
    </SelectField>
  )
}
