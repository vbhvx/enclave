import Link from 'next/link'
import { buttonClass } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Checklist, ChecklistItem } from '@/app/_lib/checklist'
import { ResendVerification } from './resend-verification'

function StateIcon({ state }: { state: ChecklistItem['state'] }) {
  const common = { 'aria-hidden': true, viewBox: '0 0 20 20', className: 'mt-0.5 size-5 shrink-0', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
  if (state === 'done') return <svg {...common} className={cn(common.className, 'text-accent')}><circle cx="10" cy="10" r="8" /><path d="m6.5 10.2 2.3 2.3 4.7-5" /></svg>
  if (state === 'skipped') return <svg {...common} className={cn(common.className, 'text-muted')}><circle cx="10" cy="10" r="8" strokeDasharray="3 2.5" /><path d="M7 10h6" /></svg>
  return <svg {...common} className={cn(common.className, 'text-muted')}><circle cx="10" cy="10" r="8" /></svg>
}

const STATE_TEXT = { done: 'Done', todo: 'To do', skipped: 'Skipped' } as const

/** The six launch-checklist items. Used by the onboarding step and the dashboard "Get started" widget. */
export function ChecklistList({ list, devMail }: { list: Checklist; devMail?: boolean }) {
  return (
    <ol className="divide-y divide-line">
      {list.items.map((i) => (
        <li key={i.key} className="flex gap-3 py-3.5 first:pt-0 last:pb-0">
          <StateIcon state={i.state} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <p className={cn('text-sm font-medium', i.state === 'done' ? 'text-ink-2' : 'text-ink')}>{i.title}</p>
              <span className="text-[13px] text-muted">{STATE_TEXT[i.state]}</span>
            </div>
            <p className="mt-0.5 text-sm text-ink-2">{i.description}</p>
            {i.note && <p className="mt-0.5 text-[13px] text-muted">{i.note}</p>}
            {i.state === 'todo' && (i.href || i.action) && (
              <div className="mt-2.5 flex flex-wrap items-start gap-3">
                {i.href && <Link href={i.href} className={buttonClass('secondary', 'sm')}>{i.linkLabel ?? 'Open'}</Link>}
                {i.action === 'resend-verification' && <ResendVerification devMail={devMail} />}
              </div>
            )}
            {i.state === 'done' && i.href && i.key !== 'workspace' && (
              <Link href={i.href} className="mt-1 inline-block text-[13px] text-ink-2 underline underline-offset-2">{i.linkLabel ?? 'Open'}</Link>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}
