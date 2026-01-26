'use client'
import { useId } from 'react'
import { ActionForm, FormMessage, SubmitButton, useFormResult, type ActionState } from '@/components/ui/form'

function FileInput({ accept, hint }: { accept: string; hint: string }) {
  const id = useId()
  const s = useFormResult()
  const error = s && !s.ok && s.field === 'file' ? s.error : null
  return (
    <div className="grid min-w-0 flex-1 basis-72 gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">File</label>
      <input id={id} type="file" name="file" required accept={accept} aria-describedby={`${id}-h${error ? ` ${id}-e` : ''}`} aria-invalid={error ? true : undefined}
        className="block h-10 w-full rounded-lg border border-line-strong bg-surface text-sm text-ink-2 file:mr-3 file:h-full file:cursor-pointer file:border-0 file:border-r file:border-line-strong file:bg-surface-2 file:px-3 file:text-sm file:font-medium file:text-ink aria-[invalid=true]:border-deny" />
      <p id={`${id}-h`} className="text-[13px] text-muted">{hint}</p>
      {error && <p id={`${id}-e`} role="alert" className="text-[13px] font-medium text-deny">{error}</p>}
    </div>
  )
}

export function UploadForm({ action, accept, hint }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState>; accept: string; hint: string }) {
  return (
    <ActionForm action={action} resetOnSuccess toastOnSuccess className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <FileInput accept={accept} hint={hint} />
        <SubmitButton pendingLabel="Uploading…">Upload file</SubmitButton>
      </div>
      <FormMessage />
    </ActionForm>
  )
}
