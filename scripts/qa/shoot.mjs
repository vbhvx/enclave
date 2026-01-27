// Screenshot helper for visual review. Usage: node scripts/qa/shoot.mjs <outDir> <path>[:<user>] ...
// Example: node scripts/qa/shoot.mjs /tmp/shots / /pricing /app/acme/dashboard:demo@enclave.dev
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const [out, ...targets] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const base = process.env.BASE_URL ?? 'http://localhost:3000'
const sessions = new Map()
const cookieFor = (email) => {
  if (!sessions.has(email)) {
    const line = execFileSync('npx', ['tsx', 'scripts/dev-session.ts', email], { encoding: 'utf8' }).split('\n').find((l) => l.startsWith('Cookie:'))
    sessions.set(email, line.replace('Cookie: enclave_session=', '').trim())
  }
  return sessions.get(email)
}

const browser = await chromium.launch()
for (const t of targets) {
  const [path, email, scheme] = t.split(/:(?=[^/]*@|dark|light)/)
  for (const vp of [{ n: 'desktop', w: 1360, h: 900 }, { n: 'mobile', w: 390, h: 844 }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, colorScheme: scheme === 'dark' ? 'dark' : 'light' })
    if (email && email.includes('@')) await ctx.addCookies([{ name: 'enclave_session', value: cookieFor(email), url: base }])
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    const res = await page.goto(base + path, { waitUntil: 'networkidle' }).catch((e) => ({ status: () => `ERR ${e.message}` }))
    const name = `${path.replace(/[^a-z0-9]+/gi, '_') || 'home'}_${vp.n}${scheme ? '_' + scheme : ''}.png`
    await page.screenshot({ path: `${out}/${name}`, fullPage: true })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    console.log(`${res.status?.()} ${path} ${vp.n}${overflow ? ' HORIZONTAL-OVERFLOW' : ''}${errors.length ? ' console-errors: ' + errors.slice(0, 2).join(' | ') : ''} -> ${name}`)
    await ctx.close()
  }
}
await browser.close()
