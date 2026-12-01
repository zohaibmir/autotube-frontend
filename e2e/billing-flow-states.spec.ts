import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

test.describe('Billing workflow states', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({ json: { plan: 'free', channels: [] } }),
    )
    await page.route('**/api/billing/usage', (route) =>
      route.fulfill({ json: {
        plan: 'free', used: 10, limit: 100, pct: 10,
        credits_remaining: 90, plan_credits: 100, credits_topup: 0,
        channels_used: 0, channels_limit: 1,
      } }),
    )
    await page.route('**/api/billing/packages', (route) =>
      route.fulfill({ json: { stripe_configured: true, packages: [] } }),
    )
    await page.route('**/api/billing/plan', (route) =>
      route.fulfill({ json: { plan: 'free', annual_plans: {} } }),
    )
  })

  test('failed checkout is visible and retryable without losing the plan list', async ({ page }) => {
    await page.route('**/api/billing/checkout', (route) =>
      route.fulfill({ status: 503, json: { detail: 'Checkout is temporarily unavailable.' } }),
    )
    await gotoAuthed(page, '/app/billing')
    await page.getByRole('button', { name: 'Upgrade to Pro' }).click()
    await expect(page.getByText('Checkout is temporarily unavailable.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Upgrade to Pro' })).toBeVisible()
    await expect(page.getByText('Pro', { exact: true })).toBeVisible()
  })

  test('Stripe cancel and top-up returns explain what happened', async ({ page }) => {
    await gotoAuthed(page, '/app/billing?canceled=1')
    await expect(page.getByText('Checkout was canceled - your plan has not changed.')).toBeVisible()
    await page.goto('/app/billing?topup=1&credits=300')
    await expect(page.getByText(/Top-up complete - 300 credits added/)).toBeVisible()
  })
})
