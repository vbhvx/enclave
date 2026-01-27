import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { config } from 'dotenv'
import pg from 'pg'

config({ path: '.env.local' })
config()

const url = process.env.MIGRATOR_DATABASE_URL
if (!url) throw new Error('MIGRATOR_DATABASE_URL is not set')

const dir = join(process.cwd(), 'db', 'migrations')
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()

const client = new pg.Client({ connectionString: url })
await client.connect()
try {
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
  )
  const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name))
  for (const f of files) {
    if (done.has(f)) continue
    process.stdout.write(`applying ${f} ... `)
    await client.query('BEGIN')
    try {
      await client.query(readFileSync(join(dir, f), 'utf8'))
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f])
      await client.query('COMMIT')
      console.log('ok')
    } catch (e) {
      await client.query('ROLLBACK')
      console.log('FAILED')
      throw e
    }
  }
  console.log('migrations up to date')
} finally {
  await client.end()
}
