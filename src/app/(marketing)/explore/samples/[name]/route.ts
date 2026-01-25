import { NextResponse } from 'next/server'
import { SAMPLES, isSampleName } from '../../sample-data'

export const dynamic = 'force-static'
export const dynamicParams = false
export const generateStaticParams = () => Object.keys(SAMPLES).map((name) => ({ name }))

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  if (!isSampleName(name)) {
    return NextResponse.json({ error: 'No sample with that name.', available: Object.keys(SAMPLES) }, { status: 404 })
  }
  return new NextResponse(JSON.stringify(SAMPLES[name].body, null, 2) + '\n', {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `inline; filename="enclave-sample-${name}.json"`,
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
