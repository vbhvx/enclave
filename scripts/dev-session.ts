// Prints a Cookie header for a signed-in session, so curl (or a browser devtools) can fetch authenticated pages.
// Usage: npx tsx scripts/dev-session.ts [email]   ->   curl -H "$(npx tsx scripts/dev-session.ts)" localhost:3000/app
import { config } from 'dotenv'
config({ path: '.env.local', quiet: true } as any)
const { withGlobalTx, closePools } = await import('../src/lib/db')
const { createSession } = await import('../src/modules/identity')
const email = (process.argv[2] ?? 'demo@enclave.dev').toLowerCase()
const out = await withGlobalTx(async (tx) => {
  const u = await tx.one<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])
  if (!u) throw new Error(`no such user ${email}; run npm run db:seed`)
  return createSession(tx, u.id, { ip: '127.0.0.1', userAgent: 'dev-session' })
})
console.log(`Cookie: enclave_session=${out.token}`)
await closePools()
