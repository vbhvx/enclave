import { expect, test } from '@playwright/test'
import * as OTPAuth from 'otpauth'
import { logIn, mailTo, PASSWORD, signUp, uniq, verifiedUser } from './helpers'

// Auth endpoints are rate limited per IP by design; give every test its own address.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` })
})

test('free plan: the fourth board is refused with the limit and an upgrade path', async ({ page }) => {
  await verifiedUser(page)
  await page.goto('/app/new')
  await page.getByLabel(/name/i).first().fill(`Limits ${uniq()}`)
  await page.getByRole('button', { name: /create/i }).first().click()
  await page.waitForURL(/\/app\/[^/]+\/dashboard/)
  const slug = new URL(page.url()).pathname.split('/')[2]
  await page.goto(`/app/${slug}/boards`)
  for (let i = 1; i <= 3; i++) {
    await page.getByPlaceholder('Board title').fill(`Board ${i}`)
    await page.getByRole('button', { name: 'Create board' }).click()
    await expect(page.getByText(`Board ${i}`).first()).toBeVisible()
  }
  await page.getByPlaceholder('Board title').fill('Board 4')
  await page.getByRole('button', { name: 'Create board' }).click()
  await expect(page.getByText(/plan allows 3|limit/i).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /upgrade/i }).first()).toBeVisible()
})

test('two-factor: enrol TOTP, log out, sign in needs the code, wrong code refused', async ({ page }) => {
  const email = await verifiedUser(page)
  await page.goto('/account/security')
  await page.getByRole('button', { name: /set up|enable|authenticator/i }).first().click()
  const secret = (await page.locator('code, .font-mono').filter({ hasText: /^[A-Z2-7]{16,}$/ }).first().innerText()).trim()
  const totp = (stepOffset = 0) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30 }).generate({ timestamp: Date.now() + stepOffset * 30_000 })
  await page.getByLabel(/code/i).first().fill(totp())
  await page.getByRole('button', { name: /confirm|verify|turn on|enable/i }).first().click()
  await expect(page.getByText(/recovery codes/i).first()).toBeVisible()

  await page.context().clearCookies()
  await logIn(page, email)
  await page.waitForURL(/verify-otp/)
  await page.getByLabel(/code/i).first().fill('000000')
  await page.getByRole('button', { name: /verify|continue|confirm/i }).first().click()
  await expect(page.getByText(/not valid|incorrect|try again/i).first()).toBeVisible()
  await page.getByLabel(/code/i).first().fill(totp(1)) // the step used at enrolment cannot be replayed
  await page.getByRole('button', { name: /verify|continue|confirm/i }).first().click()
  await page.waitForURL(/onboarding|\/app/)
})
