// Lists elements wider than the viewport. Usage: node scripts/qa/overflow.mjs <path> [email] [width]
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
const [path, email, width = '390'] = process.argv.slice(2)
const base = process.env.BASE_URL ?? 'http://localhost:3000'
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: Number(width), height: 800 } })
if (email) {
  const line = execFileSync('npx', ['tsx', 'scripts/dev-session.ts', email], { encoding: 'utf8' }).split('\n').find((l) => l.startsWith('Cookie:'))
  await ctx.addCookies([{ name: 'enclave_session', value: line.replace('Cookie: enclave_session=', '').trim(), url: base }])
}
const page = await ctx.newPage()
await page.goto(base + path, { waitUntil: 'networkidle' })
const bad = await page.evaluate(() => {
  const w = window.innerWidth
  return [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > w + 1 && r.width > 0 }).slice(0, 12)
    .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)} right=${Math.round(e.getBoundingClientRect().right)} w=${Math.round(e.getBoundingClientRect().width)}`)
})
console.log(bad.length ? bad.join('\n') : 'no overflow')
await browser.close()
