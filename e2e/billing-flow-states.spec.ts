import { expect, test } from '@playwright/test'
import { mockApp, USAGE } from './offlineApp'

test.describe('Billing workflow states', () => {
  test.beforeEach(async ({ page }) => {
    await mockApp(page, 'free')
  })

  test('failed checkout is visible and retryable without losing the plan list', async ({ page }) => {
    await page.route('**/api/billing/checkout', (route) =>
      route.fulfill({ status: 503, json: { detail: 'Checkout is temporarily unavailable.' } }),
    )
    await page.goto('/app/billing')
    await page.getByRole('button', { name: 'Upgrade to Pro' }).click()
    await expect(page.getByText('Checkout is temporarily unavailable.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Upgrade to Pro' })).toBeVisible()
    await expect(page.getByText('Pro', { exact: true })).toBeVisible()
  })

  test('Stripe returns never claim a top-up was credited based on the URL', async ({ page }) => {
    await page.goto('/app/billing?canceled=1')
    await expect(page.getByText('Checkout was canceled - your plan has not changed.')).toBeVisible()
    await page.goto('/app/billing?topup=1&credits=300')
    await expect(page.getByText(/Purchased credits appear after payment confirmation/)).toBeVisible()
    await expect(page.getByText(/300 credits added/)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Free' })).toBeVisible()
    await expect(page.getByText('300 purchased')).toHaveCount(0)
    await page.route('**/api/billing/usage', route => route.fulfill({ json: {
      ...USAGE, credits_topup: 300, credits_total: 321,
    } }))
    await page.getByRole('button', { name: 'Refresh balance' }).click()
    await expect(page.getByText('300 purchased')).toBeVisible()
  })
})
