<!-- senior-loop -->
# Enclave
A multi-tenancy subsystem for SaaS products: organizations, memberships and roles, invitations, plan limits with usage meters, and a tenant isolation console that tests whether one tenant can read another's data.

## Stack
Next.js, React, PostgreSQL (`pg`), Tailwind CSS, TypeScript, Zod, Vitest, Playwright

## Run locally
```bash
npm install
cp -n .env.example .env.local   # then fill it in
npm run db:setup
npm run db:migrate
npm run db:seed
npm run dev
```

## Check your work
```bash
npm test
npm run typecheck
# focused: test:unit, test:int, test:e2e, test:api
```
`test:int` recreates the `enclave_test` database. Never run two at once. `test:e2e` needs a running server and the dev database.

## Layout
- `db/`
- `docker/`
- `e2e/`
- `scripts/`
- `src/`: app, components, lib, modules
- `tests/`: api, integration, unit

## Rules
- Before writing code, explain your plan in plain English and wait for my OK.
- Make small changes: one slice a user can do end to end, readable in about two minutes.
- Never delete or rewrite files I did not mention.
- No new libraries, and no changes to stored data shapes, without asking.
- If the same bug survives two fixes, stop and tell me what you learned so I can restart clean.
- Money and quantities are stored as integer minor units (`price_cents`, `amount_cents`). Keep each column's type and never do this math in floating point.
- `npm run db:reset` wipes the database. Ask first.
- In your summary, point me to every changed line that touches money, deletes or reshapes data, controls access, or sends data outside the app.

## Done means
Tests and typecheck pass where the project has them, and I have opened the page and seen it work.
