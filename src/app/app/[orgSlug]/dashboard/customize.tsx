'use client'
import * as P from '@radix-ui/react-popover'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const KEY = 'enclave.dashboard.hidden'

type Ctx = { hidden: ReadonlySet<string>; toggle: (id: string) => void; showAll: () => void }
const WidgetCtx = createContext<Ctx>({ hidden: new Set(), toggle: () => {}, showAll: () => {} })

function read(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}
function write(ids: string[]) {
  try { window.localStorage.setItem(KEY, JSON.stringify(ids)) } catch { /* storage blocked: the choice lasts for this visit only */ }
}

/** Remembers which widgets the viewer switched off. The server always renders everything; hiding happens after mount. */
export function WidgetsProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState<string[]>([])
  useEffect(() => { setHidden(read()) }, [])
  const toggle = useCallback((id: string) => setHidden((h) => { const n = h.includes(id) ? h.filter((x) => x !== id) : [...h, id]; write(n); return n }), [])
  const showAll = useCallback(() => { setHidden([]); write([]) }, [])
  const value = useMemo(() => ({ hidden: new Set(hidden), toggle, showAll }), [hidden, toggle, showAll])
  return <WidgetCtx.Provider value={value}>{children}</WidgetCtx.Provider>
}

export function Widget({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const { hidden } = useContext(WidgetCtx)
  return <div hidden={hidden.has(id)} className={className}>{children}</div>
}

export function CustomizeWidgets({ available }: { available: { id: string; label: string }[] }) {
  const { hidden, toggle, showAll } = useContext(WidgetCtx)
  if (available.length === 0) return null
  return (
    <P.Root>
      <P.Trigger asChild><Button variant="secondary" size="sm">Customize</Button></P.Trigger>
      <P.Portal>
        <P.Content align="end" sideOffset={6} className={cn('rise z-50 w-72 rounded-xl border border-line bg-surface p-4 shadow-lift')}>
          <p className="text-sm font-semibold text-ink">Show on this dashboard</p>
          <p className="mt-0.5 text-[13px] text-muted">Saved in this browser only.</p>
          <ul className="mt-3 grid gap-2.5">
            {available.map((w) => (
              <li key={w.id} className="flex items-center gap-3">
                <input id={`w-${w.id}`} type="checkbox" className="size-4 accent-[var(--accent)]" checked={!hidden.has(w.id)} onChange={() => toggle(w.id)} />
                <label htmlFor={`w-${w.id}`} className="text-sm text-ink">{w.label}</label>
              </li>
            ))}
          </ul>
          {hidden.size > 0 && <Button variant="ghost" size="sm" className="mt-3 -ml-2" onClick={showAll}>Show everything</Button>}
          <P.Arrow className="fill-[var(--line)]" />
        </P.Content>
      </P.Portal>
    </P.Root>
  )
}
