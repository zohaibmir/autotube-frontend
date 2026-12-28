import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './offlineApp'

const token = 'r'.repeat(43)
const invitation = '/app/cinematic#review=' + token
const email = 'offline@example.com'
const session = { access_token: 'fixture-token', refresh_token: 'fixture-refresh', user: {
  id: '00000000-0000-0000-0000-0000000000e2', email, name: 'Reviewer', plan: 'free', role: 'user',
} }

async function reviewApi(page: Page) {
  await mockApi(page, 'free')
  await page.route('**/api/cinematic/reviews/open', route => {
    expect(route.request().postDataJSON()).toEqual({ token })
    return route.fulfill({ json: { title: 'Private film', seconds: 12, permission: 'view', comments: [] } })
  })
  await page.route('**/api/cinematic/reviews/video', route => route.fulfill({ body: 'mock video', contentType: 'video/mp4' }))
}

async function openSignup(page: Page) {
  await page.goto(invitation)
  await expect(page.getByText('Sign in to open your film review invitation.')).toBeVisible()
  await page.getByRole('link', { name: 'Sign up free' }).click()
  await expect(page.getByText('Create a free account to open your film review invitation.')).toBeVisible()
}

async function credentials(page: Page) {
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill('test-password-123')
}

async function expectReview(page: Page) {
  await expect(page).toHaveURL(new RegExp('/app/cinematic#review=' + token + '$'))
  await expect(page.getByRole('heading', { name: 'Private film · Film review' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add comment' })).toHaveCount(0)
}

test('review invitation survives signup and return to sign-in', async ({ page }) => {
  await reviewApi(page)
  await page.route('**/api/auth/login', route => route.fulfill({ json: session }))
  await openSignup(page)
  await page.getByRole('link', { name: 'Sign in', exact: true }).click()
  await credentials(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expectReview(page)
})

test('review invitation opens for a new free account with an immediate session', async ({ page }) => {
  await reviewApi(page)
  await page.route('**/api/auth/signup', route => {
    expect(route.request().postDataJSON()).not.toHaveProperty('review')
    return route.fulfill({ json: { ...session, confirm_email: false } })
  })
  await openSignup(page)
  await credentials(page)
  await page.getByRole('button', { name: 'Create free account' }).click()
  await expectReview(page)
})

test('email confirmation in another tab resumes only the matching account invitation', async ({ page, context }) => {
  await reviewApi(page)
  await page.route('**/api/auth/signup', route => route.fulfill({ json: { confirm_email: true } }))
  await openSignup(page)
  await credentials(page)
  await page.getByRole('button', { name: 'Create free account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  const confirmation = await context.newPage()
  await reviewApi(confirmation)
  await confirmation.route('**/api/auth/verify-email', route => route.fulfill({ json: session }))
  await confirmation.goto('/verify-email#token=confirmation-fixture')
  await expectReview(confirmation)
  await expect.poll(() => confirmation.evaluate(() => localStorage.getItem('vidora_pending_review:offline@example.com'))).toBeNull()
})

test('email-confirmation invitation is not consumed by another account', async ({ page }) => {
  await reviewApi(page)
  await page.route('**/api/auth/signup', route => route.fulfill({ json: { confirm_email: true } }))
  await openSignup(page)
  await credentials(page)
  await page.getByRole('button', { name: 'Create free account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  const other = { user_id: 'other-reviewer', email: 'other@example.com', plan: 'free', role: 'user' }
  await page.route('**/api/auth/me', route => route.fulfill({ json: other }))
  await page.route('**/api/auth/verify-email', route => route.fulfill({ json: { ...session, user: { ...other, id: other.user_id } } }))
  await page.goto('/verify-email#token=other-confirmation')
  await expect(page).toHaveURL(/\/app\/?$/)
  expect(await page.evaluate(() => localStorage.getItem('vidora_pending_review:offline@example.com'))).toBeTruthy()
})

test('review invitation survives an expired session and full-page sign-in redirect', async ({ page }) => {
  await reviewApi(page)
  let signedIn = false
  await page.route('**/api/auth/me', route => signedIn
    ? route.fulfill({ json: { user_id: session.user.id, email, plan: 'free', role: 'user' } })
    : route.fulfill({ status: 401, json: { detail: 'Expired session' } }))
  await page.route('**/api/auth/login', route => {
    signedIn = true
    return route.fulfill({ json: session })
  })
  await page.goto('/login')
  await page.evaluate(() => localStorage.setItem('vidora_access_token', 'expired-fixture-token'))
  await page.goto(invitation)
  await expect(page.getByText('Sign in to open your film review invitation.')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
  await credentials(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expectReview(page)
})

test('review invitation resumes after confirmation followed by ordinary sign-in', async ({ page }) => {
  await reviewApi(page)
  await page.route('**/api/auth/signup', route => route.fulfill({ json: { confirm_email: true } }))
  await page.route('**/api/auth/login', route => route.fulfill({ json: session }))
  await openSignup(page)
  await credentials(page)
  await page.getByRole('button', { name: 'Create free account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await page.goto('/login')
  await credentials(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expectReview(page)
})
