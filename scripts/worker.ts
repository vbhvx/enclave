import { config } from 'dotenv'
import { runDailyJobs, runHourlyJobs, runMinuteJobs } from '../src/modules/jobs'
import { closePools } from '../src/lib/db'

config({ path: '.env.local' })
config()

const once = process.argv.includes('--once')
const log = (m: string, d?: unknown) => console.log(`[worker ${new Date().toISOString()}] ${m}`, d ?? '')

async function safe(name: string, fn: () => Promise<unknown>) {
  try { const r = await fn(); log(name, JSON.stringify(r)) } catch (e) { console.error(`[worker] ${name} failed:`, e) }
}

if (once) {
  await safe('minute', runMinuteJobs)
  await safe('hourly', runHourlyJobs)
  await safe('daily', runDailyJobs)
  await closePools()
} else {
  log('worker started (outbox every 5s, flush every 60s, hourly, daily)')
  let lastMinute = 0, lastHour = 0, lastDay = 0
  const { drain } = await import('../src/modules/outbox')
  setInterval(() => { drain(50).catch((e) => console.error('[worker] drain failed', e)) }, 5_000)
  setInterval(async () => {
    const now = Date.now()
    if (now - lastMinute >= 60_000) { lastMinute = now; await safe('minute', runMinuteJobs) }
    if (now - lastHour >= 3_600_000) { lastHour = now; await safe('hourly', runHourlyJobs) }
    if (now - lastDay >= 86_400_000) { lastDay = now; await safe('daily', runDailyJobs) }
  }, 10_000)
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { log(`${sig}, shutting down`); await closePools(); process.exit(0) })
}
