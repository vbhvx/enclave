import { createHash } from 'node:crypto'
import { newId } from '@/lib/ids'
import { withTx } from '@/lib/db'
import { dbCtx, type TenantContext } from '@/lib/context'
import { DomainError } from '@/lib/errors'
import { objectStore } from '@/lib/integrations/object-store'
import { append, auditFor } from '@/modules/audit'
import { isAddonEnabled } from '@/modules/addons'
import { assertOrgWritable, can, requirePermission } from '@/modules/rbac'
import { STORAGE_CAP_BYTES, formatBytes, perFileCap, validateUpload } from './rules'

export * from './rules'

export interface FileRow { id: string; name: string; mime: string; size: number; uploadedBy: string | null; uploadedByName: string | null; createdAt: Date }
export interface StorageSummary { usedBytes: number; capBytes: number; perFileCapBytes: number; fileCount: number }

const META = `SELECT f.id, f.name, f.mime, f.size, f.uploaded_by, f.created_at, u.display_name AS uploader
                FROM org_files f LEFT JOIN users u ON u.id = f.uploaded_by`

const mapRow = (r: any): FileRow => ({ id: r.id, name: r.name, mime: r.mime, size: r.size, uploadedBy: r.uploaded_by, uploadedByName: r.uploader, createdAt: r.created_at })

export async function listFiles(ctx: TenantContext): Promise<FileRow[]> {
  requirePermission(ctx, 'files.read')
  // `content` is never selected here: a listing must not drag every file's bytes through the connection.
  const rows = await withTx(dbCtx(ctx), (tx) => tx.rows(`${META} WHERE f.org_id = app_org_id() ORDER BY f.created_at DESC LIMIT 500`), { readOnly: true })
  return rows.map(mapRow)
}

export async function storageSummary(ctx: TenantContext): Promise<StorageSummary> {
  requirePermission(ctx, 'files.read')
  const [row, plus] = await Promise.all([
    withTx(dbCtx(ctx), (tx) => tx.one<{ used: number; n: number }>(`SELECT coalesce(sum(size), 0)::bigint AS used, count(*)::int AS n FROM org_files WHERE org_id = app_org_id()`), { readOnly: true }),
    isAddonEnabled(ctx, 'file_storage_plus'),
  ])
  return { usedBytes: Number(row?.used ?? 0), capBytes: STORAGE_CAP_BYTES[ctx.planKey], perFileCapBytes: perFileCap(plus), fileCount: row?.n ?? 0 }
}

export async function uploadFile(ctx: TenantContext, input: { name: string; mime: string; bytes: Uint8Array }): Promise<FileRow> {
  requirePermission(ctx, 'files.write')
  assertOrgWritable(ctx)
  if (ctx.via === 'api_key') throw new DomainError('FORBIDDEN', 'Files are uploaded from the console, not with an API key.')
  const maxBytes = perFileCap(await isAddonEnabled(ctx, 'file_storage_plus'))
  const checked = validateUpload(input, maxBytes) // 422 on size, type, name or content mismatch
  const bytes = Buffer.from(input.bytes)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const id = newId('fil')
  const cap = STORAGE_CAP_BYTES[ctx.planKey]
  return withTx(dbCtx(ctx), async (tx) => {
    // One upload at a time per organization, so two concurrent uploads cannot both take the last bytes.
    await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`files:${ctx.orgId}`])
    const used = Number((await tx.one<{ used: number }>(`SELECT coalesce(sum(size), 0)::bigint AS used FROM org_files WHERE org_id = app_org_id()`))!.used)
    if (used + checked.size > cap) {
      throw new DomainError('LIMIT_EXCEEDED', `Your plan stores up to ${formatBytes(cap)} of files; ${formatBytes(used)} used. Delete a file or change plan.`, {
        metric: 'file_storage', limit: cap, used, upgradeUrl: `/app/${ctx.orgSlug}/settings/subscription`,
      })
    }
    await tx.query(
      `INSERT INTO org_files (id, org_id, name, mime, size, sha256, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, ctx.orgId, checked.name, checked.mime, checked.size, sha256, ctx.userId])
    await objectStore().put(tx, { orgId: ctx.orgId, fileId: id }, bytes)
    await append(tx, auditFor(ctx, { action: 'file.uploaded', targetType: 'file', targetId: id, after: { name: checked.name, mime: checked.mime, size: checked.size, sha256 } }))
    return mapRow(await tx.one(`${META} WHERE f.id = $1`, [id]))
  }, { statementTimeoutMs: 30_000 })
}

/** A file in another organization is invisible under row-level security: the answer is NOT_FOUND, never FORBIDDEN. */
export async function getFile(ctx: TenantContext, id: string): Promise<{ file: FileRow; bytes: Buffer }> {
  requirePermission(ctx, 'files.read')
  return withTx(dbCtx(ctx), async (tx) => {
    const r = await tx.one(`${META} WHERE f.id = $1`, [id])
    if (!r) throw new DomainError('NOT_FOUND', 'File not found')
    const bytes = await objectStore().get(tx, { orgId: ctx.orgId, fileId: id })
    if (!bytes) throw new DomainError('NOT_FOUND', 'File not found')
    await append(tx, auditFor(ctx, { action: 'file.downloaded', targetType: 'file', targetId: id, after: { name: r.name } }))
    return { file: mapRow(r), bytes }
  })
}

/** The uploader, or anyone who can change organization settings (`org.update`). */
export async function deleteFile(ctx: TenantContext, id: string): Promise<void> {
  requirePermission(ctx, 'files.read')
  assertOrgWritable(ctx)
  await withTx(dbCtx(ctx), async (tx) => {
    const f = await tx.one<any>(`SELECT id, name, size, uploaded_by FROM org_files WHERE id = $1 FOR UPDATE`, [id])
    if (!f) throw new DomainError('NOT_FOUND', 'File not found')
    if (f.uploaded_by !== ctx.userId && !can(ctx, 'org.update')) {
      throw new DomainError('FORBIDDEN', 'Only the person who uploaded this file, or an owner or admin, can delete it.', { permission: 'org.update' })
    }
    await objectStore().remove(tx, { orgId: ctx.orgId, fileId: id })
    await tx.query(`DELETE FROM org_files WHERE id = $1`, [id])
    await append(tx, auditFor(ctx, { action: 'file.deleted', targetType: 'file', targetId: id, before: { name: f.name, size: f.size } }))
  })
}
