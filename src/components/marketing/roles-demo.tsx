'use client'
import { useMemo, useState } from 'react'
import { PERMISSION_GROUPS, PERMISSION_LABELS, canAssignRole, type Permission } from '@/modules/rbac/rules'
import { cn } from '@/lib/utils'

interface Role { key: string; name: string; rank: number; permissions: Permission[]; description: string | null }

/** The role list and permissions come from the database; the ceiling check is the same function the server runs. */
export function RolesDemo({ roles }: { roles: Role[] }) {
  const ordered = useMemo(() => [...roles].sort((a, b) => b.rank - a.rank), [roles])
  const [active, setActive] = useState(ordered.find((r) => r.key === 'admin')?.key ?? ordered[0]!.key)
  const [target, setTarget] = useState(ordered[0]!.key)
  const role = ordered.find((r) => r.key === active)!
  const tgt = ordered.find((r) => r.key === target)!
  const allowed = canAssignRole(role.rank, tgt.rank)

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <div>
        <div role="tablist" aria-label="Role" className="mb-4 flex gap-1 rounded-xl bg-surface-2 p-1">
          {ordered.map((r) => (
            <button key={r.key} role="tab" aria-selected={r.key === active} onClick={() => setActive(r.key)}
              className={cn('h-9 flex-1 rounded-lg text-sm transition-colors', r.key === active ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}>{r.name}</button>
          ))}
        </div>
        <p className="mb-4 text-sm text-ink-2">{role.description}</p>
        <div role="tabpanel" className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
          {PERMISSION_GROUPS.map((g) => (
            <div key={g.label}>
              <p className="mb-1.5 text-sm font-semibold text-ink">{g.label}</p>
              <ul className="grid gap-1">
                {g.permissions.map((p) => {
                  const has = role.permissions.includes(p)
                  return (
                    <li key={p} className={cn('flex items-start gap-2 text-[13px]', has ? 'text-ink' : 'text-muted')}>
                      <span aria-hidden className={cn('mt-0.5 grid size-4 shrink-0 place-items-center rounded text-[10px] font-bold', has ? 'bg-accent text-accent-ink' : 'border border-line-strong')}>{has ? '✓' : ''}</span>
                      <span><span className="sr-only">{has ? 'Allowed: ' : 'Not allowed: '}</span>{PERMISSION_LABELS[p]}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>

      <div className="self-start rounded-2xl border border-line bg-surface p-5">
        <p className="text-base font-semibold text-ink">Who can hand out which role</p>
        <p className="mt-1 text-sm text-ink-2">Nobody can assign a role above their own. Try it as {role.name}.</p>
        <label className="mt-4 block text-sm font-medium" htmlFor="target-role">Assign the role</label>
        <select id="target-role" value={target} onChange={(e) => setTarget(e.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm">
          {ordered.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
        </select>
        <p role="status" className={cn('mt-4 rounded-lg px-3 py-3 text-sm', allowed ? 'bg-accent-soft text-ink' : 'bg-deny-soft text-ink')}>
          <span className={cn('font-semibold', allowed ? 'text-accent' : 'text-deny')}>{allowed ? 'Allowed.' : 'Blocked.'}</span>{' '}
          {allowed ? `${role.name} (rank ${role.rank}) can assign ${tgt.name} (rank ${tgt.rank}).` : `${role.name} has rank ${role.rank}; ${tgt.name} is rank ${tgt.rank}. The server answers 403 ROLE_CEILING.`}
        </p>
        <p className="mt-3 text-[13px] text-muted">The last owner can never be removed or demoted, whatever the role.</p>
      </div>
    </div>
  )
}
