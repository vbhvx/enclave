'use client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { ActionForm, FormMessage, SubmitButton, TextAreaField, TextField, type ActionState } from '@/components/ui/form'

export function NewThread({ action }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState> }) {
  return (
    <Dialog>
      <DialogTrigger asChild><Button>New thread</Button></DialogTrigger>
      <DialogContent title="Start a thread" description="Everyone in this organization who can read the inbox sees team threads.">
        <ActionForm action={action} className="grid gap-4">
          <TextField name="subject" label="Subject" maxLength={140} required autoComplete="off" />
          <TextAreaField name="body" label="First message" maxLength={4000} required rows={5} />
          <FormMessage />
          <div className="flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
            <SubmitButton pendingLabel="Starting…">Start thread</SubmitButton>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  )
}
