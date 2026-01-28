# Enclave

A multi-tenancy subsystem for SaaS products: organizations, memberships and roles, invitations, plan limits with usage meters, and a **tenant isolation console** that tests whether one tenant can read another's data. It ships as a Next.js app (marketing site, console, docs) plus a REST API a host product can call.

The spec is in `PROMPT.txt` and the design in `SYSTEM_ARCH.md`. The sample host product is a small kanban tool ("Boards") whose boards, cards, members and API requests are the metered resources.

## Run it

Requires Node 22+ and a local PostgreSQL 16.

```bash
npm install
cp .env.example .env.local        # then set SESSION_PEPPER and ENCRYPTION_KEY: openssl rand -hex 32
npm run db:setup                  # database + the three least-privilege roles
npm run db:migrate
npm run db:seed                   # demo data
npm run dev                       # http://localhost:3000
```

Sign in as `demo@enclave.dev` / `enclave-demo-2026!` (owner of **Acme Inc**). Also `ada@` (admin), `grace@` (member), `linus@` (viewer), `maya@` (custom role). Verification emails and invite links appear at `/dev/mail` until a mail provider is configured. `npm run db:reset` starts over.

Background work (emails, notifications, counter flush, nightly jobs) runs in `npm run worker`. In development the web process also drains the outbox shortly after each request, so the worker is optional locally.

## How isolation works

- Shared database, shared schema, `org_id` on every tenant row.
- The app connects as `enclave_app`, which cannot bypass row-level security. Each transaction starts with `SET LOCAL app.org_id / app.user_id`; policies compare against those, and tables are `FORCE`d.
- A user who is not a member of an org gets the same 404 as for an org that does not exist.
- The **Isolation console** (`/app/<org>/isolation`) runs the probe suite (19 probes today) as one tenant against another inside always-rolled-back transactions, and reports whether row-level security or the service guard denied each. A development-only **control run** turns RLS off on purpose to prove the probes can fail.
- Hard quotas (boards, members, cards) lock the counter row, check, insert and increment in one transaction. API requests are a soft, eventually consistent monthly counter.
- The last owner can never be removed or demoted (service check plus a deferred constraint trigger). The audit log is append-only and hash-chained.

## Layout

```
db/migrations/     schema, RLS policies, invariants, job functions, sandbox tenants
src/modules/       identity, orgs, memberships, invitations, rbac, limits, billing, audit, notifications, inbox,
                   apikeys, analytics, addons, files, boards (demo host), isolation, outbox, jobs
src/lib/           env, db (withTx), tenant resolution, errors (problem+json), rate limit, integrations
src/app/           (marketing) (auth) onboarding app/[orgSlug]/** account/** api/v1/** dev/mail
tests/             unit, integration (real Postgres), api;  e2e/ Playwright
```

## Tests

```bash
npm run typecheck
npm run test:unit
npm run test:int       # needs Postgres; recreates the `enclave_test` database. Do not run two at once.
npm run test:api
npm run test:e2e       # needs a running server and the dev database
```

214 unit, integration and API tests, and 11 browser tests: sign-up and verification, wrong password, password reset, open-redirect guard, plan limit, TOTP login, invitation accepted by a second account, deactivate and explicit reactivation, permanent deletion, the pricing-to-signup-to-onboarding path with forced onboarding, unknown-address redirects, and file upload.

## What is not built, or not verified

Be aware of these before relying on it:

- **Account deletion is immediate and permanent** (password-confirmed; no grace period, by design of the user flow). Organization deletion still has a 30-day grace period.
- **Files are stored in Postgres** (2 MB per file, plan-based totals), behind an `ObjectStore` adapter. S3/R2 is the production path and is not wired.
- **Billing is simulated.** Plan changes write invoices to a ledger; no payment provider, no card data.
- **Not built:** outbound webhook delivery (events are queued but not sent), avatar and logo uploads (R2), SAML/SCIM, hardware keys, live chat, Terraform, Sentry/OpenTelemetry wiring (a small JSON logger exists), `Idempotency-Key` on creates, and the audit-retention window for deleted organizations (their audit rows are purged with them).
- **Not exercised against real services:** Google/GitHub OAuth (no credentials; the callback is written but untested), Resend, Upstash Redis (falls back to an in-process store), HIBP (skipped when offline).
- **Not run:** the Dockerfile and docker-compose.yml, the GitHub workflow, load tests, and an automated accessibility audit (WCAG 2.2 AA is a design target, checked by hand for keyboard, labels and contrast only).
- **Deviations from SYSTEM_ARCH.md:** npm instead of pnpm, plain SQL repositories instead of Drizzle, server actions with `useActionState` instead of react-hook-form, no TanStack Query (SSE plus refresh), nonce CSP makes marketing pages dynamic rather than ISR.
- `npm audit` reports two PostCSS advisories inside Next's bundled copy (build-time only). The fix is Next 16, a breaking upgrade.
- Multi-instance caveat: the in-process KV fallback is per instance. Use Upstash (set the two env vars) for shared rate limits and counters.

## Operations

- `GET /healthz`, `GET /readyz` (DB, KV, queue lag).
- `POST /api/internal/jobs?job=minute|hourly|daily` with `Authorization: Bearer $CRON_SECRET` (see `vercel.json`).
- OpenAPI 3.1: `/api/v1/openapi.json`. API reference: `/docs/api`.
