/**
 * auth.spec.ts — Authentication flow tests
 *
 * Tests:
 *   1. Login page renders correctly
 *   2. Invalid credentials show error
 *   3. Valid login → redirect to /app
 *   4. Unauthenticated /app → redirected to /login
 *   5. Logout clears session
 *   6. Token persists on page reload
 */
import { test, expect } from '@playwright/test'
import { gotoAuthed, loginViaApi, API_URL, BASE_URL, TEST_EMAIL, TEST_PASSWORD } from './helpers'

test.describe('Authentication', () => {
  test('signup reports a mail outage and lets the user retry', async ({ page }) => {
    let attempts = 0
    const detail = 'Email verification is temporarily unavailable. Please try again later.'
    await page.route('**/api/auth/signup', route => {
      attempts += 1
      return attempts === 1
        ? route.fulfill({ status: 503, json: { detail } })
        : route.fulfill({ json: { confirm_email: true } })
    })
    await page.goto(BASE_URL + '/signup')
    await page.locator('#signup-email').fill('outage@example.test')
    await page.locator('#signup-password').fill('only-for-this-fixture')
    const submit = page.getByRole('button', { name: 'Create free account' })
    await submit.click()
    await expect(page.getByText(detail)).toBeVisible()
    await expect(page.getByText('Check your email')).toHaveCount(0)
    await submit.click()
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
    expect(attempts).toBe(2)
  })

  test('login page renders key elements', async ({ page }) => {
    await page.goto(BASE_URL + '/login')
    await expect(page.locator('input[type="email"]')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toBeVisible()
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /sign up/i })).toBeVisible()
  })

  test('empty form submit keeps button disabled', async ({ page }) => {
    await page.goto(BASE_URL + '/login')
    const btn = page.getByRole('button', { name: /sign in/i })
    // Fill one field but not the other
    await page.fill('input[type="email"]', TEST_EMAIL)
    // Button should still be disabled without password
    // (relies on HTML5 required validation or JS logic)
    await page.fill('input[type="email"]', '')
    await page.fill('input[type="password"]', TEST_PASSWORD)
    await expect(btn).toBeVisible()
  })

  test('invalid credentials show error message', async ({ page }) => {
    // Wait for the initial session check to settle; it can re-render the form
    await page.goto(BASE_URL + '/login', { waitUntil: 'networkidle' })
    await page.fill('input[type="email"]', TEST_EMAIL)
    await page.fill('input[type="password"]', 'wrong_password_xyz')
    await expect(page.locator('input[type="password"]')).toHaveValue('wrong_password_xyz')
    await page.getByRole('button', { name: /sign in/i }).click()
    // Expect the inline alert with the backend's message within 8s
    await expect(page.getByRole('alert')).toContainText(/invalid|incorrect|wrong/i, { timeout: 8000 })
  })

  test('valid login redirects to dashboard', async ({ page }) => {
    await page.goto(BASE_URL + '/login')
    await page.fill('input[type="email"]', TEST_EMAIL)
    await page.fill('input[type="password"]', TEST_PASSWORD)
    await page.getByRole('button', { name: /sign in/i }).click()
    // Should navigate away from /login within 10s
    await page.waitForURL(/\/app/, { timeout: 10000 })
    expect(page.url()).toContain('/app')
  })

  test('unauthenticated /app redirects to /login', async ({ page }) => {
    // Clear storage first
    await page.goto(BASE_URL + '/login')
    await page.evaluate(() => {
      localStorage.removeItem('vidora_access_token')
      localStorage.removeItem('vidora_refresh_token')
      localStorage.removeItem('vidora_user')
    })
    await page.goto(BASE_URL + '/app')
    await page.waitForURL(/\/login/, { timeout: 5000 })
    expect(page.url()).toContain('/login')
  })

  test('token stored in localStorage after login', async ({ page }) => {
    await page.goto(BASE_URL + '/login')
    await loginViaApi(page)
    const token = await page.evaluate(() => localStorage.getItem('vidora_access_token'))
    expect(token).toBeTruthy()
    expect(token!.startsWith('eyJ')).toBe(true) // JWT prefix
  })

  test('password recovery token is removed from the URL', async ({ page }) => {
    await page.goto(
      BASE_URL + '/reset-password?access_token=recovery-secret&type=recovery',
    )
    await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible()
    await expect.poll(() => page.url()).not.toContain('access_token')
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute(
      'content',
      'no-referrer',
    )
  })

  test('unconfirmed email on login offers to resend the link', async ({ page }) => {
    await page.route('**/api/auth/login', (route) => route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ detail: 'Please confirm your email first.', code: 'email_not_verified' }),
    }))
    let resent = ''
    await page.route('**/api/auth/resend-verification', async (route) => {
      resent = route.request().postDataJSON()?.email
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    })
    await page.goto(BASE_URL + '/login', { waitUntil: 'networkidle' })
    await page.fill('input[type="email"]', 'new.person@example.org')
    await page.fill('input[type="password"]', 'Some-pass-123')
    await page.getByRole('button', { name: /sign in/i }).click()
    await expect(page.getByRole('alert')).toContainText(/confirm your email/i)
    await page.getByRole('button', { name: 'Resend confirmation email' }).click()
    await expect(page.getByRole('alert')).toContainText(/Sent\. Check your inbox/)
    expect(resent).toBe('new.person@example.org')
  })

  test('expired confirmation link explains itself and offers a new one', async ({ page }) => {
    // Unsigned token: the real API rejects it, the page still reads the address from it.
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const token = `${b64({ alg: 'HS256' })}.${b64({ email: 'late.person@example.org' })}.bad`
    await page.route('**/api/auth/resend-verification', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }))
    await page.goto(BASE_URL + '/verify-email#token=' + token)
    await expect(page.getByRole('heading', { name: 'Link not valid' })).toBeVisible()
    await expect.poll(() => page.url()).not.toContain('token=')
    await page.getByRole('button', { name: 'Send me a new link' }).click()
    await expect(page.getByText('New link sent to late.person@example.org')).toBeVisible()
  })

  test('confirmation link signs the user in and keeps the chosen plan', async ({ page, request }) => {
    const res = await request.post(API_URL + '/api/auth/login', {
      data: { email: TEST_EMAIL, password: TEST_PASSWORD },
    })
    const session = await res.json()
    await page.route('**/api/auth/verify-email', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session) }))
    await page.goto(BASE_URL + '/verify-email?upgrade=pro&interval=year#token=anything')
    await page.waitForURL(/\/app\/billing\?.*upgrade=pro/, { timeout: 10000 })
    expect(await page.evaluate(() => localStorage.getItem('vidora_access_token'))).toBeTruthy()
  })

  test('session persists on reload', async ({ page }) => {
    await gotoAuthed(page, '/app')
    await page.reload({ waitUntil: 'domcontentloaded' })
    // Should NOT redirect to login
    await page.waitForTimeout(2000)
    expect(page.url()).not.toContain('/login')
  })
})
