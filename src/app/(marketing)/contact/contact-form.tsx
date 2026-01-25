'use client'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Field, Input, Select, Textarea } from '@/components/ui/field'

export const CONTACT_ADDRESS = 'hello@enclave.example'

const TOPICS: Record<string, string> = {
  question: 'General question',
  licensing: 'Licensing',
  problem: 'Report a problem',
  docs: 'Documentation feedback',
  security: 'Security report',
}

type Errors = Partial<Record<'name' | 'email' | 'topic' | 'message', string>>

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()

export function ContactForm() {
  const [errors, setErrors] = useState<Errors>({})
  const [opened, setOpened] = useState(false)

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const name = oneLine(String(fd.get('name') ?? ''))
    const email = String(fd.get('email') ?? '').trim()
    const topic = String(fd.get('topic') ?? '')
    const message = String(fd.get('message') ?? '').replace(/\r\n/g, '\n').trim()

    const next: Errors = {}
    if (!name) next.name = 'Enter your name.'
    if (!email) next.email = 'Enter your email address.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = 'Enter an email address like name@company.com.'
    if (!Object.hasOwn(TOPICS, topic)) next.topic = 'Choose what your message is about.'
    if (message.length < 10) next.message = 'Write at least a sentence so we know how to help.'
    else if (message.length > 2000) next.message = 'Keep the message under 2,000 characters.'
    setErrors(next)
    setOpened(false)
    if (Object.keys(next).length) {
      const first = (['name', 'email', 'topic', 'message'] as const).find((k) => next[k])
      ;(e.currentTarget.elements.namedItem(first!) as HTMLElement | null)?.focus()
      return
    }

    const subject = `Enclave: ${TOPICS[topic]}`
    const body = `${message}\n\n--\nName: ${name}\nEmail: ${email}`
    window.location.href = `mailto:${CONTACT_ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`
    setOpened(true)
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field className="content-start" label="Your name" error={errors.name}>
          {(p) => <Input {...p} name="name" autoComplete="name" maxLength={100} required />}
        </Field>
        <Field className="content-start" label="Email address" hint="Where we reply." error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" maxLength={254} required />}
        </Field>
      </div>
      <Field className="content-start" label="What is this about?" error={errors.topic}>
        {(p) => (
          <Select {...p} name="topic" defaultValue="" required>
            <option value="" disabled>Choose a topic</option>
            {Object.entries(TOPICS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        )}
      </Field>
      <Field className="content-start" label="Message" hint="Up to 2,000 characters. Do not include passwords or API keys." error={errors.message}>
        {(p) => <Textarea {...p} name="message" rows={7} maxLength={2000} required />}
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg">Open in email app</Button>
        <p className="text-sm text-ink-2">This opens your email app; nothing is stored by Enclave.</p>
      </div>
      {opened && (
        <div role="status" className="rounded-xl bg-accent-soft px-4 py-3 text-sm text-ink-2">
          <p className="font-semibold text-ink">Your email app should be open with the message ready to send.</p>
          <p className="mt-1">If nothing opened, write to <a className="font-mono text-[13px] font-medium text-accent underline underline-offset-2" href={`mailto:${CONTACT_ADDRESS}`}>{CONTACT_ADDRESS}</a> yourself, or copy the address below.</p>
        </div>
      )}
    </form>
  )
}

export function CopyAddress() {
  return <CopyButton value={CONTACT_ADDRESS} label="Copy address" />
}
