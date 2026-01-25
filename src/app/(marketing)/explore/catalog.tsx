'use client'
import Link from 'next/link'
import { useId, useMemo, useState } from 'react'
import { buttonClass } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { cn } from '@/lib/utils'
import { GROUP_LABEL, type CatalogGroup, type CatalogItem } from './catalog-data'

type Filter = 'all' | CatalogGroup
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'templates', label: 'Templates' },
  { key: 'modules', label: 'Modules' },
  { key: 'add-ons', label: 'Add-ons' },
]
const GROUPS: CatalogGroup[] = ['templates', 'modules', 'add-ons']

const planText = (p: NonNullable<CatalogItem['plan']>) => (p === 'Free' ? 'Included on every plan, Free too.' : `Needs the ${p} plan${p === 'Team' ? ' or higher' : ''}.`)

export function Catalog({ items }: { items: CatalogItem[] }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const searchId = useId()
  const needle = q.trim().toLowerCase()

  const shown = useMemo(
    () => items.filter((i) => (filter === 'all' || i.group === filter) && (!needle || `${i.name} ${i.kind} ${i.description}`.toLowerCase().includes(needle))),
    [items, filter, needle],
  )

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn('h-10 rounded-full border px-4 text-sm font-medium transition-colors', filter === f.key ? 'border-accent bg-accent text-accent-ink' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink')}
            >{f.label}</button>
          ))}
        </div>
        <div className="grid w-full gap-1.5 sm:w-80">
          <label htmlFor={searchId} className="text-sm font-medium text-ink">Search the catalog</label>
          <Input id={searchId} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Try audit, support or storage" autoComplete="off" />
        </div>
      </div>
      <p aria-live="polite" className="mt-4 text-sm text-ink-2">{shown.length} {shown.length === 1 ? 'item' : 'items'} shown.</p>

      {shown.length === 0 ? (
        <p className="mt-8 max-w-xl rounded-xl border border-line bg-surface-2/60 p-5 text-ink-2">Nothing matches that search. Clear it, or choose All, to see every template, module and add-on.</p>
      ) : (
        <div className="mt-8 grid gap-12">
          {GROUPS.map((g) => {
            const list = shown.filter((i) => i.group === g)
            if (!list.length) return null
            return (
              <section key={g} aria-labelledby={`cat-${g}`}>
                <h3 id={`cat-${g}`} className="text-xl font-semibold text-ink">{GROUP_LABEL[g]}</h3>
                <ul className="mt-3 divide-y divide-line border-y border-line">
                  {list.map((i) => (
                    <li key={i.id} className="grid gap-4 py-5 md:grid-cols-[1fr_auto] md:items-center md:gap-10">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-baseline gap-x-3">
                          <span className="text-base font-semibold text-ink">{i.name}</span>
                          <span className="text-[13px] text-muted">{i.kind}</span>
                        </p>
                        <p className="mt-1 max-w-2xl text-ink-2">{i.description}</p>
                        {i.plan && <p className="mt-1 text-sm text-ink-2"><span className="font-medium text-ink">Plan:</span> {planText(i.plan)}</p>}
                        {(i.docs || i.more) && (
                          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                            {i.docs && <Link href={i.docs.href} className="font-medium text-accent underline underline-offset-2">Docs: {i.docs.label}</Link>}
                            {i.more && <a href={i.more.href} className="font-medium text-accent underline underline-offset-2">{i.more.label}</a>}
                          </p>
                        )}
                      </div>
                      <div>
                        <Link href="/signup" className={buttonClass('secondary', 'md')}>Use in the console<span className="sr-only"> ({i.name})</span></Link>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
