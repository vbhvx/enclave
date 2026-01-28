import { expect, test } from '@playwright/test'
import { logIn, mailTo, PASSWORD, uniq, verifiedUser } from './helpers'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` })
})

test('pricing plan -> signup banner -> forced onboarding -> workspace on that plan -> dashboard', async ({ page }) => {
  await page.goto('/pricing')
  await page.getByRole('link', { name: /choose team/i }).first().click()
  await page.waitForURL(/signup\?plan=team/)
  await expect(page.getByText(/you chose the team plan/i)).toBeVisible()

  const email = `e2e-${uniq()}@example.test`
  await page.getByLabel(/work email/i).fill(email)
  await page.getByLabel(/^password/i).fill(PASSWORD) // name left empty: it is optional
  await page.getByRole('button', { name: /create account/i }).click()
  await page.waitForURL(/onboarding\/profile/)
  await expect(page.getByText(/verify your email/i).first()).toBeVisible() // banner, not a wall

  // onboarding is forced: every other page sends you back, and later steps are closed
  await page.goto('/app')
  await page.waitForURL(/onboarding\/profile/)
  await page.goto('/onboarding/checklist')
  await page.waitForURL(/onboarding\/profile/)
  await page.goto('/account/security')
  await page.waitForURL(/onboarding\/profile/)

  await page.getByRole('button', { name: /continue|save|next/i }).first().click()
  await page.waitForURL(/onboarding\/preferences/)
  await page.getByRole('button', { name: /continue|save|next/i }).first().click()
  await page.waitForURL(/onboarding\/workspace/)

  // an unverified address cannot create the workspace until it is verified
  await expect(page.getByText(/verify your email/i).first()).toBeVisible()
  const m = await mailTo(email, '%Confirm your email%')
  const verify = await page.context().newPage()
  await verify.goto(m.link!)
  await verify.getByText(/confirmed|verified/i).first().waitFor()
  await verify.close()
  await page.reload()
  await page.getByLabel(/workspace name|^name/i).first().fill(`Plan ${uniq()}`)
  await page.getByRole('button', { name: /create|continue/i }).first().click()
  await page.waitForURL(/onboarding\/checklist/)
  await page.getByRole('button', { name: /finish onboarding/i }).click()
  await page.waitForURL(/\/app\/[^/]+\/dashboard/)
  await expect(page.getByText(/get started/i).first()).toBeVisible()

  const slug = new URL(page.url()).pathname.split('/')[2]
  await page.goto(`/app/${slug}/settings/subscription`)
  await expect(page.getByText(/current plan/i).first()).toBeVisible()
  await expect(page.locator('body')).toContainText(/Team/)
  await page.goto('/login') // signed-in people are sent to the dashboard
  await page.waitForURL(/\/app\/[^/]+\/dashboard/)
})

test('unknown addresses redirect, but an organization you do not belong to stays a 404', async ({ page }) => {
  await page.goto('/no-such-page')
  await page.waitForURL(/login/)
  await page.goto('/app/acme/dashboard')
  await page.waitForURL(/login\?next=/) // back to the page afterwards
  await logIn(page, 'grace@enclave.dev', 'enclave-demo-2026!')
  await page.waitForURL(/\/app\/acme\/dashboard/)
  await page.goto('/no-such-page')
  await page.waitForURL(/\/app\/[^/]+\/dashboard/)
  const res = await page.goto('/app/northwind/dashboard') // grace is not a member there
  expect(res?.status()).toBe(404)
})

test('files: upload, appears in the list, wrong type refused, delete', async ({ page }) => {
  await logIn(page, 'demo@enclave.dev', 'enclave-demo-2026!')
  await page.waitForURL(/\/app\//)
  await page.goto('/app/acme/files')
  const name = `notes-${uniq()}.txt`
  await page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('hello from e2e') })
  await page.getByRole('button', { name: /upload/i }).click()
  await expect(page.getByRole('cell', { name, exact: true })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({ name: 'evil.html', mimeType: 'text/html', buffer: Buffer.from('<script>alert(1)</script>') })
  await page.getByRole('button', { name: /upload/i }).click()
  await expect(page.getByText(/not allowed|not supported|type/i).first()).toBeVisible()
  const row = page.getByRole('row', { name: new RegExp(name) })
  await row.getByRole('button', { name: /delete/i }).click()
  await page.getByRole('button', { name: /^delete/i }).last().click()
  await expect(page.getByRole('cell', { name, exact: true })).toHaveCount(0)
})
void verifiedUser
