import { randomUUID } from 'node:crypto'
import { env } from '@/lib/env'
import { safeEqual } from '@/lib/crypto'
import { DomainError } from '@/lib/errors'
import { problem } from '@/lib/api/handler'
import { runDailyJobs, runHourlyJobs, runMinuteJobs } from '@/modules/jobs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

const JOBS = { minute: runMinuteJobs, hourly: runHourlyJobs, daily: runDailyJobs } as const

/** Cron entry point (`?job=minute|hourly|daily`), authenticated with `Authorization: Bearer $CRON_SECRET`. */
async function run(req: Request): Promise<Response> {
  const requestId = req.headers.get('x-request-id') ?? randomUUID()
  try {
    const secret = env().CRON_SECRET
    if (!secret) return Response.json({ error: 'Jobs endpoint is not configured.', requestId }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    const given = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
    if (!given || !safeEqual(given, secret)) throw new DomainError('UNAUTHENTICATED', 'Invalid credentials.')
    const job = new URL(req.url).searchParams.get('job') ?? ''
    if (!(job in JOBS)) throw new DomainError('VALIDATION', 'Pass ?job=minute, hourly or daily.', { field: 'job' })
    const started = Date.now()
    const reports = await JOBS[job as keyof typeof JOBS]()
    return Response.json({ data: { job, ms: Date.now() - started, reports } }, { headers: { 'Cache-Control': 'no-store', 'X-Request-Id': requestId } })
  } catch (e) {
    return problem(e, req, requestId)
  }
}

export const GET = run
export const POST = run
