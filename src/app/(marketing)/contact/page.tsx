import type { Metadata } from 'next'
import Link from 'next/link'
import { LinkButton } from '@/components/ui/button'
import { optionalAuth } from '@/lib/server/session'
import { EndCta } from '@/components/marketing/end-cta'
import { ContactForm, CopyAddress, CONTACT_ADDRESS } from './contact-form'

export const metadata: Metadata = { title: 'Contact', description: 'Write to us by email, or use the documentation and in-app support.' }

export default async function Contact() {
  const auth = await optionalAuth()
  return (
    <>
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-14 sm:px-6 sm:pt-20">
      <h1 className="max-w-3xl text-[2.4rem] font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-6xl">Ask a question, or tell us what is broken.</h1>
      <p className="mt-6 max-w-2xl text-lg text-ink-2">Licensing questions go here too. No licence has been chosen yet, so this is the way to ask.</p>

      <div className="mt-12 grid gap-14 lg:grid-cols-[1.25fr_1fr] lg:gap-20">
        <section aria-labelledby="form-h">
          <h2 id="form-h" className="mb-6 text-2xl font-semibold tracking-tight text-ink">Write a message</h2>
          <ContactForm />
        </section>

        <section aria-labelledby="channels-h">
          <h2 id="channels-h" className="mb-6 text-2xl font-semibold tracking-tight text-ink">Other ways to get help</h2>
          <dl className="divide-y divide-line border-y border-line">
            <div className="py-5">
              <dt className="font-semibold text-ink">Email</dt>
              <dd className="mt-1 text-ink-2">
                <a className="font-mono text-[14px] font-medium text-accent underline underline-offset-2" href={`mailto:${CONTACT_ADDRESS}`}>{CONTACT_ADDRESS}</a>
                <span className="mt-1 block">The form opens a message to this address in your email app. This is a reference build, so no reply time is promised.</span>
                <span className="mt-3 block"><CopyAddress /></span>
              </dd>
            </div>
            <div className="py-5">
              <dt className="font-semibold text-ink">Documentation</dt>
              <dd className="mt-1 text-ink-2">Setup, concepts and the API reference are in the <Link className="font-medium text-accent underline underline-offset-2" href="/docs">docs</Link>. Most questions about limits, roles and invitations are answered there, and on the <Link className="font-medium text-accent underline underline-offset-2" href="/pricing#faq">pricing page</Link>.</dd>
            </div>
            <div className="py-5">
              <dt className="font-semibold text-ink">Help and support, when signed in</dt>
              <dd className="mt-1 text-ink-2">
                Signed-in users can open a ticket and read the knowledge base at <span className="font-mono text-[14px]">/support</span>. Tickets are threads in your organization&rsquo;s inbox.
                <span className="mt-3 block">{auth ? <LinkButton href="/support" variant="secondary" size="sm">Open Help and support</LinkButton> : <LinkButton href="/login?next=%2Fsupport" variant="secondary" size="sm">Log in to open support</LinkButton>}</span>
              </dd>
            </div>
            <div className="py-5">
              <dt className="font-semibold text-ink">Lost access to two-factor codes</dt>
              <dd className="mt-1 text-ink-2">Use a recovery code if you saved one. Without one, recovery is a manual, identity-checked process through support, and it is slow on purpose.</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
    <EndCta />
    </>
  )
}
