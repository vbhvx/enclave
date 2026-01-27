'use client'
import { useState } from 'react'
import { PERMISSION_GROUPS, PERMISSION_LABELS, type Permission } from '@/modules/rbac/rules'

export interface MatrixRole { id: string; name: string; isSystem: boolean; permissions: string[] }

const Yes = () => (
  <span className="inline-flex items-center gap-1 text-accent">
    <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
    <span className="sr-only">Allowed</span>
  </span>
)
const No = () => (
  <span className="inline-flex items-center gap-1 text-muted">
    <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 8h8" /></svg>
    <span className="sr-only">Not allowed</span>
  </span>
)

/** Permissions as rows grouped by area, roles as columns. Plain table semantics so screen readers announce role and permission together. */
export function PermissionMatrix({ roles }: { roles: MatrixRole[] }) {
  const [onlyDiffs, setOnlyDiffs] = useState(false)
  const sets = roles.map((r) => new Set(r.permissions))
  const differs = (p: Permission) => sets.some((s) => s.has(p)) && !sets.every((s) => s.has(p))
  const groups = PERMISSION_GROUPS
    .map((g) => ({ ...g, permissions: onlyDiffs ? g.permissions.filter(differs) : g.permissions }))
    .filter((g) => g.permissions.length)
  return (
    <div>
      <label className="mb-3 flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={onlyDiffs} onChange={(e) => setOnlyDiffs(e.target.checked)} />
        Only show permissions where roles differ
      </label>
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
          <caption className="sr-only">Permissions each role holds. A check means allowed, a dash means not allowed.</caption>
          <thead className="border-b border-line bg-surface-2/60 text-[13px] text-muted">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium">Permission</th>
              {roles.map((r) => (
                <th key={r.id} scope="col" className="px-3 py-2.5 text-center font-medium">
                  <span className="block text-ink">{r.name}</span>
                  <span className="block text-xs font-normal">{r.isSystem ? 'Built in' : 'Custom'}</span>
                </th>
              ))}
            </tr>
          </thead>
          {groups.length === 0 && (
            <tbody><tr><td colSpan={roles.length + 1} className="px-4 py-6 text-ink-2">Every permission is the same for all roles.</td></tr></tbody>
          )}
          {groups.map((g) => (
            <tbody key={g.label} className="divide-y divide-line border-t border-line">
              <tr className="bg-surface-2/40">
                <th scope="rowgroup" colSpan={roles.length + 1} className="px-4 py-2 text-[13px] font-semibold text-ink">{g.label}</th>
              </tr>
              {g.permissions.map((p) => (
                <tr key={p}>
                  <th scope="row" className="px-4 py-2.5 font-normal text-ink">{PERMISSION_LABELS[p]}</th>
                  {roles.map((r, i) => <td key={r.id} className="px-3 py-2.5 text-center">{sets[i]!.has(p) ? <Yes /> : <No />}</td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}
