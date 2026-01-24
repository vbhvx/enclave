/**
 * Object storage behind a small adapter so file bytes can move out of Postgres without touching the service.
 *
 * Production path: Cloudflare R2 or Amazon S3 (private bucket, keys of the form `<orgId>/<fileId>`, short-lived
 * signed URLs or a streaming proxy for downloads, a lifecycle rule for deleted objects). That implementation is not
 * built here. This build stores the bytes in `org_files.content`, which keeps uploads inside the same transaction,
 * the same row-level security and the same backup as the rest of the tenant's data, at the cost of database size.
 * Metadata (name, type, size, hash, uploader) always lives in `org_files`; only the bytes are behind this interface.
 */
import type { Tx } from '@/lib/db'

export interface ObjectRef { orgId: string; fileId: string }

export interface ObjectStore {
  readonly kind: 'postgres' | 'r2' | 's3'
  /** Stores bytes for an `org_files` row that already exists. */
  put(tx: Tx, ref: ObjectRef, bytes: Buffer): Promise<void>
  get(tx: Tx, ref: ObjectRef): Promise<Buffer | null>
  /** Removes the bytes. For Postgres the row delete does it, so this is a no-op there. */
  remove(tx: Tx, ref: ObjectRef): Promise<void>
}

export const postgresObjectStore: ObjectStore = {
  kind: 'postgres',
  async put(tx, ref, bytes) {
    await tx.query(`UPDATE org_files SET content = $3 WHERE id = $2 AND org_id = $1`, [ref.orgId, ref.fileId, bytes])
  },
  async get(tx, ref) {
    const r = await tx.one<{ content: Buffer | null }>(`SELECT content FROM org_files WHERE id = $2 AND org_id = $1`, [ref.orgId, ref.fileId])
    return r?.content ?? null
  },
  async remove() { /* the bytes live in the row being deleted */ },
}

export const objectStore = (): ObjectStore => postgresObjectStore
