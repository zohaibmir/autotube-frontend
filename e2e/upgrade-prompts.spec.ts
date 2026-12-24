import { expect, test } from '@playwright/test'
import { mockApi, mockApp } from './offlineApp'

/** Upgrade prompts and billing-lifecycle notices, fully offline (see offlineApp.ts). */

test.describe('Public plan selection', () => {
  for (const confirm of [false, true]) {
    test(`Creator annual reaches Billing without a charge ${confirm ? 'after confirmation' : 'on immediate signup'}`, async ({ page }) => {
      await page.setViewportSize({ width: confirm ? 320 : 375, height: 812 })
      await mockApi(page, 'free')
      const session = { user: { id: 'test-user', email: 'test@example.invalid' }, access_token: 'offline', refresh_token: 'offline' }
      await page.route('**/api/auth/signup', route => {
        expect(route.request().postDataJSON().purchase).toEqual({ upgrade: 'starter', interval: 'year' })
        return route.fulfill({ json: confirm ? { confirm_email: true } : session })
      })
      await page.route('**/api/auth/login', route => route.fulfill({ json: session }))
      await page.route('**/api/billing/plan', route => route.fulfill({ json: {
        plan: 'free', stripe_configured: true, monthly_plans: ['starter'],
        annual_plans: { starter: { price_usd: 190, monthly_equivalent_usd: 15.83 } },
      } }))
      const checkouts: unknown[] = []
      await page.route('**/api/billing/checkout', route => {
        checkouts.push(route.request().postDataJSON())
        return route.fulfill({ json: { checkout_url: '/app/billing?canceled=1' } })
      })
      await page.goto('/pricing')
      await page.getByRole('button', { name: /Yearly/ }).click()
      await page.getByRole('link', { name: 'Start Creator' }).click()
      await expect(page.getByText('Creator · $190 billed yearly')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Create account and review plan' })).toBeInViewport({ ratio: 1 })
      await page.getByLabel('Email', { exact: true }).fill('test@example.invalid')
      await page.getByLabel('Password', { exact: true }).fill('offline-fixture')
      await page.getByRole('button', { name: 'Create account and review plan' }).click()
      if (confirm) {
        await page.getByRole('link', { name: 'Go to sign in' }).click()
        await expect(page).toHaveURL(/\/login\?upgrade=starter&interval=year$/)
        await page.goto(`${page.url()}#type=signup&access_token=offline-confirmation`)
        await expect(page).toHaveURL(/\/login\?upgrade=starter&interval=year$/)
        await page.getByLabel('Email', { exact: true }).fill('test@example.invalid')
        await page.getByLabel('Password', { exact: true }).fill('offline-fixture')
        await page.getByRole('button', { name: 'Sign in' }).click()
      }
      await expect(page).toHaveURL(/\/app\/billing\?upgrade=starter&interval=year$/)
      const card = page.locator('#plan-starter')
      await expect(card).toContainText('Your selection')
      await expect(card).toContainText('$190 billed yearly')
      await expect(page.getByRole('button', { name: 'Yearly' })).toHaveAttribute('aria-pressed', 'true')
      expect(checkouts).toEqual([])
      await card.getByRole('button', { name: 'Upgrade to Creator' }).click()
      await expect(page).toHaveURL(/canceled=1/)
      expect(checkouts).toEqual([{ plan_id: 'starter', interval: 'year' }])
    })
  }

  test('missing yearly price never silently opens monthly checkout for signed-in customers', async ({ page }) => {
    await mockApp(page, 'free')
    await page.route('**/api/billing/plan', route => route.fulfill({ json: {
      plan: 'free', stripe_configured: true, monthly_plans: ['pro'],
      annual_plans: { starter: { price_usd: 190, monthly_equivalent_usd: 15.83 } },
    } }))
    await page.goto('/signup?upgrade=pro&interval=year')
    const card = page.locator('#plan-pro')
    await expect(card).toContainText('Yearly billing is unavailable')
    await expect(card.getByRole('button', { name: 'Upgrade to Pro' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Monthly', exact: true }).click()
    await expect(card.getByRole('button', { name: 'Upgrade to Pro' })).toBeEnabled()
    await expect(page).toHaveURL(/upgrade=pro&interval=month$/)
    await expect(page.locator('#plan-starter')).toContainText('Monthly billing is unavailable')
    await expect(page.locator('#plan-starter button')).toHaveCount(0)
  })

  test('an expired session preserves only the selected plan and interval on sign-in', async ({ page }) => {
    await mockApi(page, 'free')
    await page.addInitScript(() => {
      if (location.pathname === '/signup') localStorage.setItem('vidora_access_token', 'expired-fixture')
    })
    await page.route('**/api/auth/me', route => route.fulfill({ status: 401, json: {} }))
    await page.goto('/signup?upgrade=pro&interval=month&unrelated=ignored')
    await expect(page).toHaveURL(/\/login\?upgrade=pro&interval=month$/)
    await expect(page.getByText('Review Pro · $49 billed monthly after sign-in.')).toBeVisible()
  })

  test('an existing annual subscriber uses the portal even when the active price is no longer on sale', async ({ page }) => {
    await mockApp(page, 'starter')
    await page.route('**/api/billing/plan', route => route.fulfill({ json: {
      plan: 'starter', billing_interval: 'year', annual_plans: {}, monthly_plans: ['pro'],
    } }))
    await page.route('**/api/billing/portal', route => route.fulfill({ json: { portal_url: '/app/billing?portal=1' } }))
    await page.goto('/signup?upgrade=pro&interval=month')
    await expect(page.locator('#plan-starter')).not.toContainText('$19/mo')
    await expect(page.getByText('Billed yearly').first()).toBeVisible()
    await page.locator('#plan-pro').getByRole('button', { name: 'Manage subscription' }).click()
    await expect(page).toHaveURL(/portal=1$/)
  })

  test('an unlimited account cannot start a purchase from a marketing link', async ({ page }) => {
    await mockApp(page, 'unlimited')
    await page.route('**/api/billing/packages', route => route.fulfill({ json: {
      stripe_configured: true, packages: [{ id: 'topup_100', credits: 100, price_usd: 6.99 }],
    } }))
    await page.goto('/signup?upgrade=starter&interval=year')
    await expect(page.getByRole('heading', { name: 'Unlimited' })).toBeVisible()
    await expect(page.locator('#plan-starter')).toHaveCount(0)
    await expect(page.getByText('Buy credits', { exact: true })).toHaveCount(0)
  })

  test('non-self-service and invalid choices keep the Free signup flow', async ({ page }) => {
    for (const choice of ['agency&interval=year', 'pro&interval=other', 'unlimited&interval=month']) {
      await page.goto(`/signup?upgrade=${choice}`)
      await expect(page.getByRole('button', { name: 'Create free account' })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
    }
  })
})

test.describe('Upgrade prompts', () => {
  test('the plan an upgrade prompt recommends is highlighted on Billing', async ({ page }) => {
    await mockApp(page, 'free')
    await page.goto('/app/billing?upgrade=pro')
    const pro = page.locator('#plan-pro')
    await expect(pro.getByText('Unlocks what you tried')).toBeVisible()
    await expect(page.getByText('Unlocks what you tried')).toHaveCount(1)
  })

  test('a plan block from any API call becomes one banner that deep-links the right plan', async ({ page }) => {
    await mockApp(page, 'free')
    await page.route('**/api/billing/checkout', (route) =>
      route.fulfill({ status: 403, json: { detail: {
        code: 'plan_feature_locked', message: 'Cinematic needs the Studio plan.', upgrade_to: 'studio',
      } } }),
    )
    await page.goto('/app/billing')
    await page.getByRole('button', { name: 'Upgrade to Pro' }).click()
    // On Billing itself the page shows the error inline, never the raw object.
    await expect(page.getByText('Cinematic needs the Studio plan.')).toBeVisible()

    // Leaving Billing reveals the layout banner raised by the same response.
    await page.getByRole('link', { name: /^Dashboard$/ }).first().click()
    const link = page.getByRole('link', { name: 'Upgrade to Studio' })
    await expect(link).toBeVisible()
    await expect(page.getByText('Not included in your plan.')).toBeVisible()
    await link.click()
    await expect(page).toHaveURL(/\/app\/billing\?upgrade=studio$/)
    await expect(page.locator('#plan-studio').getByText('Unlocks what you tried')).toBeVisible()
  })

  test('a second checkout while subscribed opens the portal instead', async ({ page }) => {
    await mockApp(page, 'free')
    await page.route('**/api/billing/checkout', (route) =>
      route.fulfill({ status: 409, json: { detail: {
        code: 'already_subscribed', message: 'You already have a subscription.',
      } } }),
    )
    let portalCalls = 0
    await page.route('**/api/billing/portal', (route) => {
      portalCalls += 1
      return route.fulfill({ json: { portal_url: '/app/billing?portal_opened=1' } })
    })
    await page.goto('/app/billing')
    await page.getByRole('button', { name: 'Upgrade to Pro' }).click()
    await expect(page).toHaveURL(/portal_opened=1/)
    expect(portalCalls).toBe(1)
  })
})

test.describe('Billing lifecycle notices', () => {
  test('a failed payment shows a fix-it button on Billing and in the app', async ({ page }) => {
    await mockApp(page, 'pro', {
      subscription_status: 'past_due', payment_failed_at: '2026-03-01T10:00:00Z',
      plan_credits: 250, credits_remaining: 40,
    })
    let portalCalls = 0
    await page.route('**/api/billing/portal', (route) => {
      portalCalls += 1
      return route.fulfill({ json: { portal_url: '/app/billing?portal_opened=1' } })
    })
    // Anywhere in the app: one banner whose button opens the Stripe portal.
    await page.goto('/app')
    const banner = page.getByRole('alert').filter({ hasText: "Your last payment didn't go through." })
    await expect(banner).toBeVisible()
    await banner.getByRole('button', { name: 'Update payment method' }).click()
    await expect(page).toHaveURL(/portal_opened=1/)
    expect(portalCalls).toBe(1)

    // On Billing the page carries its own notice instead, so the message appears once.
    await page.goto('/app/billing')
    await expect(page.getByText("Your last payment didn't go through.")).toHaveCount(1)
    await page.getByRole('alert').getByRole('button', { name: 'Update payment method' }).click()
    await expect.poll(() => portalCalls).toBe(2)
  })

  test('a scheduled cancellation says when the plan ends and offers to keep it', async ({ page }) => {
    await mockApp(page, 'pro', {
      subscription_status: 'active', subscription_cancel_at: '2026-04-15T00:00:00Z',
      plan_credits: 250, credits_remaining: 120,
    })
    await page.goto('/app/billing')
    await expect(page.getByText(/plan ends on/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Keep my plan' })).toBeVisible()
    await expect(page.getByText("Your last payment didn't go through.")).toHaveCount(0)
  })
})
