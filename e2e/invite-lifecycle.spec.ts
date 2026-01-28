import { expect, test } from '@playwright/test'
import { logIn, PASSWORD, verifiedUser } from './helpers'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` })
})

test('invitation: owner invites by email, a different account is refused, the invited account joins with the role', async ({ browser }) => {
  const guestCtx = await browser.newContext()
  const guest = await guestCtx.newPage()
  const guestEmail = await verifiedUser(guest, 'Invited Guest')

  const ownerCtx = await browser.newContext()
  const owner = await ownerCtx.newPage()
  await logIn(owner, 'demo@enclave.dev', 'enclave-demo-2026!')
  await owner.waitForURL(/\/app\//)
  await owner.goto('/app/acme/invitations')
  await owner.getByRole('button', { name: /invite/i }).first().click()
  await owner.getByLabel(/email/i).fill(guestEmail)
  await owner.getByRole('button', { name: /send invitation|invite/i }).last().click()
  const link = await owner.getByLabel('Invitation link').inputValue()
  expect(link).toContain('/invite/')
  const path = new URL(link.trim()).pathname

  // someone else's account cannot use the link
  const strangerCtx = await browser.newContext()
  const stranger = await strangerCtx.newPage()
  await verifiedUser(stranger, 'Stranger')
  await stranger.goto(path)
  await expect(stranger.getByText(/was sent to|invited address|switch account/i).first()).toBeVisible()

  await guest.goto(path)
  await guest.getByRole('button', { name: /accept invitation/i }).click()
  await guest.waitForURL(/\/app\/acme\/dashboard/)
  await expect(guest.getByText(/Acme Inc/).first()).toBeVisible()

  // the link is single use
  await guest.goto(path)
  await expect(guest.getByText(/already been used|already used|accepted/i).first()).toBeVisible()

  // the owner now sees the new member
  await owner.goto('/app/acme/members')
  await expect(owner.getByText('Invited Guest').first()).toBeVisible()
  await Promise.all([guestCtx.close(), ownerCtx.close(), strangerCtx.close()])
})

test('deactivate with the password; logging in offers "Reactivate and log in" and never reactivates silently', async ({ page }) => {
  const email = await verifiedUser(page, 'Leaving Soon')
  await page.goto('/account/delete')
  await page.getByRole('button', { name: /^deactivate account$/i }).click()
  await page.getByLabel(/confirm with your password/i).fill('not my password!')
  await page.getByRole('button', { name: /deactivate account/i }).last().click()
  await expect(page.getByText(/password is incorrect/i)).toBeVisible()
  await page.getByLabel(/confirm with your password/i).fill(PASSWORD)
  await page.getByRole('button', { name: /deactivate account/i }).last().click()
  await page.waitForURL(/login/)
  await page.goto('/account/profile')
  await page.waitForURL(/login/) // sessions were revoked
  await logIn(page, email)
  await expect(page.getByRole('button', { name: /reactivate and log in/i })).toBeVisible()
  await page.getByRole('button', { name: /reactivate and log in/i }).click()
  await page.waitForURL(/onboarding|\/app/)
})

test('delete: password-confirmed, permanent, and the address cannot log in again', async ({ page }) => {
  const email = await verifiedUser(page, 'Delete Me')
  await page.goto('/account/delete')
  await page.getByRole('button', { name: /delete my account/i }).click()
  await page.getByLabel(/confirm with your password/i).fill(PASSWORD)
  await page.getByRole('button', { name: /delete permanently/i }).click()
  await page.waitForURL(/login/)
  await logIn(page, email)
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible()
})
