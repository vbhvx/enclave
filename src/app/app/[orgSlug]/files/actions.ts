'use server'
import { revalidatePath } from 'next/cache'
import { run, str, type ActionState } from '@/lib/server/actions'
import { tenantForAction } from '@/lib/server/session'
import { deleteFile, uploadFile } from '@/modules/files'

export async function uploadFileAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    const f = fd.get('file')
    if (!(f instanceof File) || (f.size === 0 && !f.name)) return { ok: false, error: 'Choose a file to upload.', field: 'file' }
    const saved = await uploadFile(ctx, { name: f.name, mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })
    revalidatePath(`/app/${slug}/files`)
    return { ok: true, message: `Uploaded ${saved.name}.` }
  })
}

export async function deleteFileAction(slug: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const { ctx } = await tenantForAction(slug)
    await deleteFile(ctx, str(fd, 'fileId'))
    revalidatePath(`/app/${slug}/files`)
    return { ok: true, message: 'File deleted.' }
  })
}
