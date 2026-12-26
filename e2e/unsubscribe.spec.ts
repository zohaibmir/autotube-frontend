import { expect, test } from '@playwright/test'

// Offline: the unsubscribe API is mocked; no login and no backend needed.
const API = (url: URL) => url.pathname === '/api/user/notifications/unsubscribe'

test('the signed link unsubscribes in one click, without signing in', async ({ page }) => {
  const calls: string[] = []
  await page.route(API, async (route) => {
    calls.push(`${route.request().method()} ${new URL(route.request().url()).search}`)
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto('/unsubscribe?u=user-1&t=abc123')
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  await expect(page.getByRole('heading', { name: 'Unsubscribe from Plotfinch emails' })).toBeVisible()
  expect(calls).toEqual([])
  await page.getByRole('button', { name: 'Unsubscribe' }).click()
  await expect(page.getByRole('heading', { name: "You're unsubscribed" })).toBeVisible()
  await expect(page.getByText('Billing notices, such as a failed payment, still reach you.', { exact: false })).toBeVisible()
  expect(calls).toEqual(['POST ?u=user-1&t=abc123'])
})

test('a rejected link explains itself and can be retried', async ({ page }) => {
  await page.route(API, (route) => route.fulfill({
    status: 400, json: { detail: 'This unsubscribe link is invalid or incomplete.' },
  }))
  await page.goto('/unsubscribe?u=user-1&t=wrong')
  await page.getByRole('button', { name: 'Unsubscribe' }).click()
  await expect(page.getByRole('alert')).toHaveText('This unsubscribe link is invalid or incomplete.')
  await expect(page.getByRole('button', { name: 'Unsubscribe' })).toBeEnabled()
})

test('an incomplete link points to settings instead of failing', async ({ page }) => {
  await page.goto('/unsubscribe?u=user-1')
  await expect(page.getByRole('heading', { name: 'Link not valid' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open email settings' })).toHaveAttribute('href', '/app/settings')
})
