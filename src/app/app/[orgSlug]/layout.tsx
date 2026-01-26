import { AppShell } from '@/components/app/shell'
import { requireTenant } from '@/lib/server/session'
import { ADDON_NAV_PERMISSION, disabledAddons } from '@/modules/addons'

// The shell persists across navigation inside an org; pages re-check their own permission.
export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { user, ctx } = await requireTenant(orgSlug)
  // The shell lists a page only when the member holds its permission. An add-on that is off hides its page the same way,
  // by withholding that one permission from the copy of the context the shell sees. Pages and services check the real ctx.
  const off = [...(await disabledAddons(ctx))].map((k) => ADDON_NAV_PERMISSION[k]).filter((p): p is string => Boolean(p))
  const shellCtx = off.length ? { ...ctx, permissions: new Set([...ctx.permissions].filter((p) => !off.includes(p))) } : ctx
  return <AppShell ctx={shellCtx} user={user}>{children}</AppShell>
}
