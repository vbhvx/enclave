import { expect, test } from '@playwright/test'
import { logIn, mailTo, PASSWORD, signUp, uniq } from './helpers'

// Auth endpoints are rate limited per IP by design; give every test its own address.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` })
})

test('sign up, verify by email link, wrong password is generic, then sign in', async ({ page }) => {
  const email = `e2e-${uniq()}@example.test`
  await signUp(page, email)
  await expect(page).toHaveURL(/onboarding\/profile/) // signed in immediately, onboarding next
  await expect(page.getByText(/verify your email/i).first()).toBeVisible() // non-blocking banner
  const m = await mailTo(email, '%Confirm your email%')
  await page.goto(m.link!)
  await expect(page.getByText(/confirmed|verified/i).first()).toBeVisible()

  await page.context().clearCookies()
  await logIn(page, email, 'not the right password!')
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible()
  await logIn(page, email)
  await page.waitForURL(/onboarding|\/app/)
})

test('password reset: link works once, old password stops working', async ({ page }) => {
  const email = `e2e-${uniq()}@example.test`
  await signUp(page, email)
  await page.context().clearCookies()
  await page.goto('/forgot-password')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: /send|reset/i }).click()
  await expect(page.getByText(/if an account exists/i)).toBeVisible()
  const m = await mailTo(email, '%Reset your Enclave password%')
  await page.goto(m.link!)
  const next = 'a brand new passphrase 2026'
  await page.getByLabel(/^new password/i).fill(next)
  await page.getByLabel(/confirm/i).fill(next)
  await page.getByRole('button', { name: /reset|save|set/i }).click()
  await page.waitForURL(/login/)
  // Reusing the same link: the token is checked on submit, and it is already spent.
  await page.goto(m.link!)
  await page.getByLabel(/^new password/i).fill('another passphrase 2027!')
  await page.getByLabel(/confirm/i).fill('another passphrase 2027!')
  await page.getByRole('button', { name: /reset|save|set/i }).click()
  await expect(page.getByText(/already been used|not valid|expired/i).first()).toBeVisible()
  await logIn(page, email, PASSWORD)
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible()
  await logIn(page, email, next)
  await page.waitForURL(/onboarding|verify-email|\/app/)
})

test('open redirects are refused after login', async ({ page }) => {
  await page.goto('/login?next=//evil.example')
  await page.getByLabel('Email').fill('demo@enclave.dev')
  await page.getByLabel('Password').fill('enclave-demo-2026!')
  await page.getByRole('button', { name: /log in/i }).click()
  await page.waitForURL(/localhost:3000\/app/)
  expect(new URL(page.url()).host).toBe('localhost:3000')
})
