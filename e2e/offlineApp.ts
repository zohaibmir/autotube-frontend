import { Page } from '@playwright/test'

/**
 * Run the dashboard with no backend and no test account.
 *
 * A seeded session satisfies ProtectedRoute and every API call is answered here. Playwright matches the most
 * recently registered route first, so the catch-all goes first and a spec can override any route after this.
 * Deliberately independent of helpers.ts, which needs real test credentials just to be imported.
 */
export const USAGE = {
  plan: 'free', used: 0, limit: 21, pct: 0,
  credits_remaining: 21, plan_credits: 21, credits_topup: 0, credits_total: 21,
  credits_reset_at: '2026-05-01T00:00:00Z',
  recipe_costs: { short_stock: 3, longform_stock: 20 },
  channels_used: 0, channels_limit: 1,
  subscription_status: null, payment_failed_at: null, subscription_cancel_at: null,
  schedule_trial: 'available',
}

export async function mockApp(page: Page, plan: string, usage: Record<string, unknown> = {}) {
  await page.addInitScript((p) => {
    localStorage.setItem('vidora_access_token', 'e2e-offline-token')
    localStorage.setItem('vidora_refresh_token', 'e2e-offline-refresh')
    localStorage.setItem('vidora_user', JSON.stringify({
      id: '00000000-0000-0000-0000-0000000000e2', email: 'offline@example.com',
      name: 'Offline', plan: p, created_at: '2026-01-01T00:00:00Z',
    }))
  }, plan)
  await mockApi(page, plan, usage)
}

export async function mockApi(page: Page, plan: string, usage: Record<string, unknown> = {}) {
  // Only the API server: a bare '**/api/**' would also swallow Vite's own /src/api/*.ts modules.
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => route.fulfill({ json: {} }))
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { user_id: '00000000-0000-0000-0000-0000000000e2', email: 'offline@example.com', plan, role: 'user', channels: [] } }),
  )
  await page.route('**/api/billing/usage', (route) =>
    route.fulfill({ json: { ...USAGE, plan, ...usage } }),
  )
  await page.route('**/api/billing/packages', (route) =>
    route.fulfill({ json: { stripe_configured: true, packages: [] } }),
  )
  await page.route('**/api/billing/plan', (route) =>
    route.fulfill({ json: { plan, annual_plans: {} } }),
  )
}
