import { Surface } from '@/components/ui/surface'

export function HowToRead() {
  return (
    <section aria-labelledby="how-to-read">
      <h2 id="how-to-read" className="mb-3 text-base font-semibold text-ink">How to read this</h2>
      <Surface className="grid gap-6 p-5 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-ink">Row-level security</h3>
          <p className="mt-1 text-sm text-ink-2">
            Postgres adds a filter to every query on a tenant table, based on which organization the connection is acting for.
            A probe reaches for another tenant&rsquo;s rows and should get nothing back, or be rejected when it tries to write.
            This protects the data even if application code forgets a filter.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-ink">Service guard</h3>
          <p className="mt-1 text-sm text-ink-2">
            The application layer resolves the organization from your membership and answers &ldquo;not found&rdquo; for anything outside it.
            A board id or a URL that belongs to someone else looks the same as one that does not exist, so nothing about other tenants leaks.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-ink">What a failure means</h3>
          <p className="mt-1 text-sm text-ink-2">
            A failed probe means a query returned or changed another tenant&rsquo;s data. Treat it as an incident:
            check that every table with an <code className="font-mono text-[13px]">org_id</code> column has row-level security enabled and forced,
            that the policy compares against the acting organization, and that the app connects with a role that cannot bypass it.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-ink">Control runs</h3>
          <p className="mt-1 text-sm text-ink-2">
            A control run turns row-level security off on purpose, so the row-level probes are expected to fail. If they still pass, the probes cannot detect a leak and the result of a normal run means little.
            Control runs are only offered in development.
          </p>
        </div>
      </Surface>
    </section>
  )
}
