import { requireTenant } from '@/lib/server/session'
import { FILE_TYPES, ALLOWED_TYPES_TEXT, formatBytes, listFiles, storageSummary } from '@/modules/files'
import { meterState } from '@/modules/limits'
import { PageHeader, SectionTitle, Surface, EmptyState, Notice } from '@/components/ui/surface'
import { Table, THead, TBody, Tr, Th, Td } from '@/components/ui/table'
import { UsageMeter } from '@/components/ui/meter'
import { Button, buttonClass } from '@/components/ui/button'
import { ConfirmAction } from '@/components/ui/confirm'
import { formatDateTime, timeAgo } from '@/lib/utils'
import { deleteFileAction, uploadFileAction } from './actions'
import { UploadForm } from './upload-form'

const TYPE_LABEL = new Map(FILE_TYPES.map((t) => [t.mime, t.label]))
const ACCEPT = FILE_TYPES.flatMap((t) => t.extensions.map((e) => `.${e}`)).join(',')
const mb = (n: number) => Math.round((n / (1024 * 1024)) * 10) / 10

export default async function FilesPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { user, ctx } = await requireTenant(orgSlug, 'files.read', 'files')
  const [files, storage] = await Promise.all([listFiles(ctx), storageSummary(ctx)])
  const writable = ctx.orgStatus === 'active'
  const canUpload = writable && ctx.permissions.has('files.write')
  const full = storage.usedBytes >= storage.capBytes

  return (
    <>
      <PageHeader title="Files" description="Private files for this organization. Only members with access can see or download them, and other organizations never can." />

      <Surface className="mb-8 p-5">
        <UsageMeter label="Storage used (MB)" used={mb(storage.usedBytes)} limit={mb(storage.capBytes)} state={meterState(storage.usedBytes, storage.capBytes)} kind="hard" />
        <p className="mt-2 text-[13px] text-muted">{storage.fileCount} {storage.fileCount === 1 ? 'file' : 'files'}, {formatBytes(storage.usedBytes)} of {formatBytes(storage.capBytes)}. Largest single file: {formatBytes(storage.perFileCapBytes)}.</p>
      </Surface>

      {!writable && <div className="mb-6"><Notice tone="warn" title="This organization is read-only">Files can be downloaded but not uploaded or deleted until it is restored.</Notice></div>}

      {canUpload ? (
        <Surface className="mb-8 p-5">
          {full && <p className="mb-3 text-sm font-medium text-deny">Storage is full. Delete a file or change plan before uploading.</p>}
          <UploadForm action={uploadFileAction.bind(null, orgSlug)} accept={ACCEPT} hint={`${ALLOWED_TYPES_TEXT}. Up to ${formatBytes(storage.perFileCapBytes)} each.`} />
        </Surface>
      ) : writable && <p className="mb-8 text-sm text-ink-2">Your role ({ctx.role.name}) can download files but not upload them.</p>}

      <SectionTitle title="Your files" />
      {files.length === 0 ? (
        <EmptyState title="No files yet" description={canUpload ? 'Upload a file above. It stays private to this organization.' : 'Files uploaded by your team will appear here.'} />
      ) : (
        <Table aria-label="Files">
          <THead><Tr><Th>Name</Th><Th>Type</Th><Th>Size</Th><Th>Uploaded by</Th><Th>Date</Th><Th><span className="sr-only">Actions</span></Th></Tr></THead>
          <TBody>
            {files.map((f) => {
              const mayDelete = writable && (f.uploadedBy === user.id || ctx.permissions.has('org.update'))
              return (
                <Tr key={f.id}>
                  <Td label="Name" className="max-w-72 break-words font-medium text-ink">{f.name}</Td>
                  <Td label="Type" className="text-ink-2">{TYPE_LABEL.get(f.mime) ?? f.mime}</Td>
                  <Td label="Size" className="tnum text-ink-2">{formatBytes(f.size)}</Td>
                  <Td label="Uploaded by" className="text-ink-2">{f.uploadedByName ?? 'Someone who has left'}</Td>
                  <Td label="Date" className="text-ink-2"><time dateTime={f.createdAt.toISOString()} title={formatDateTime(f.createdAt)}>{timeAgo(f.createdAt)}</time></Td>
                  <Td className="sm:text-right">
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <a href={`/app/${orgSlug}/files/${f.id}/download`} download className={buttonClass('secondary', 'sm')} aria-label={`Download ${f.name}`}>Download</a>
                      {mayDelete && (
                        <ConfirmAction
                          trigger={<Button variant="ghost" size="sm" aria-label={`Delete ${f.name}`}>Delete file</Button>}
                          title={`Delete ${f.name}?`} description="The file is removed for everyone in this organization. It cannot be undone."
                          submitLabel="Delete file" action={deleteFileAction.bind(null, orgSlug)} hidden={{ fileId: f.id }}
                        />
                      )}
                    </div>
                  </Td>
                </Tr>
              )
            })}
          </TBody>
        </Table>
      )}
    </>
  )
}
