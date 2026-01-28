import { config } from 'dotenv'
import pg from 'pg'
import type { Page } from '@playwright/test'

config({ path: '.env.local', quiet: true } as any)

export const PASSWORD = 'e2e-passphrase-2026!'
export const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Latest captured email to an address (dev inbox table), polling until it arrives. */
export async function mailTo(email: string, subjectLike: string) {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await db.connect()
  try {
    for (let i = 0; i < 40; i++) {
      const r = await db.query(`SELECT subject, link, body_text FROM dev_mail WHERE to_email = $1 AND subject ILIKE $2 ORDER BY created_at DESC LIMIT 1`, [email, subjectLike])
      if (r.rows[0]) return r.rows[0] as { subject: string; link: string | null; body_text: string }
      await new Promise((r) => setTimeout(r, 500))
    }
    throw new Error(`no mail to ${email} matching ${subjectLike}`)
  } finally { await db.end() }
}

/** Signs up and verifies by the emailed link. Onboarding is marked finished directly unless a test is about onboarding itself. */
export async function verifiedUser(page: Page, name = 'E2E Person', opts: { onboarded?: boolean } = {}) {
  const email = `e2e-${uniq()}@example.test`
  await signUp(page, email, name)
  const m = await mailTo(email, '%Confirm your email%')
  await page.goto(m.link!)
  await page.getByText(/confirmed|verified/i).first().waitFor()
  if (opts.onboarded !== false) {
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    await db.query(`UPDATE users SET onboarding_done_at = now(), onboarding_step = 'checklist' WHERE email = $1`, [email])
    await db.end()
  }
  return email
}

export async function signUp(page: Page, email: string, name = 'E2E Person') {
  await page.goto('/signup')
  await page.getByLabel('Name', { exact: false }).first().fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /create account|sign up/i }).click()
  await page.waitForURL(/onboarding|verify-email/) // signed in straight away; onboarding is next
}

export async function logIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: /log in/i }).click()
}
