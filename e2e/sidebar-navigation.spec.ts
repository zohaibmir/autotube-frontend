import { test, expect } from '@playwright/test'

const account = {
  id: 'sidebar-fixture',
  user_id: 'sidebar-fixture',
  email: 'tester@example.invalid',
  role: 'user',
  plan: 'studio',
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript((user) => {
    localStorage.setItem('vidora_access_token', 'fixture-token')
    localStorage.setItem('vidora_refresh_token', 'fixture-refresh')
    localStorage.setItem('vidora_user', JSON.stringify(user))
  }, account)
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/auth/me') return route.fulfill({ json: account })
      if (path === '/api/pipeline/dashboard')
        return route.fulfill({ json: { total: 3, running: 2, done: 1, recent: [] } })
      if (path === '/api/queue/pending')
        return route.fulfill({ json: { items: [{ id: 1 }, { id: 2 }, { id: 3 }] } })
      if (path === '/api/channels') return route.fulfill({ json: { channels: [] } })
      if (path === '/api/calendar/events') return route.fulfill({ json: { events: [] } })
      if (path === '/api/billing/usage')
        return route.fulfill({ json: { plan: 'studio', used: 0, limit: 500, pct: 0 } })
      return route.fulfill({ json: { ok: true } })
    },
  )
})

test('workflow groups, badges and collapsed preferences work on desktop', async ({ page }) => {
  await page.goto('/app/calendar')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await expect(nav.getByRole('link', { name: 'New Video' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Queue' })).toContainText('3')
  await expect(nav.getByRole('link', { name: 'Jobs' })).toContainText('2')
  await expect(nav.getByRole('link', { name: 'Content Library' })).toHaveAttribute('href', '/app/studio')
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0)
  const growth = nav.getByRole('button', { name: 'Growth' })
  await growth.click()
  await expect(growth).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('link', { name: 'Analytics' })).toBeHidden()
  await page.reload()
  await expect(growth).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(nav.getByRole('link', { name: 'Analytics' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await expect(growth).toHaveAttribute('aria-expanded', 'false')
})

test('mobile opens full labeled navigation and closes after navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/app/calendar')
  await page.getByRole('button', { name: 'Open navigation' }).click()
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await expect(nav.getByRole('link', { name: 'Shorts Studio' })).toBeVisible()
  await nav.getByRole('link', { name: 'Content Library' }).click()
  await expect(page).toHaveURL(/\/app\/studio$/)
  await expect(page.getByRole('button', { name: 'Open navigation' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
})

test('admin link is in the account footer for authorized users', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ...account, role: 'admin' } }))
  await page.goto('/app/calendar')
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveAttribute('href', '/app/admin')
  await expect(
    page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Admin' }),
  ).toHaveCount(0)
})
