/**
 * O2 first-value onboarding: identity setup → preview topic without YouTube, and one identity editor.
 */
import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

const identityChannel = {
  slug: 'wild', name: 'WildFacts', is_default: true, auth_status: 'missing', channel_id: null,
  niche: 'Nordic wildlife', audience: 'Beginner birdwatchers', language: 'english', category_id: '27',
  tone: 'Calm', preview_voice_id: '', default_format: 'short',
}

test.describe('First-value onboarding', () => {
  test('a new user saves identity and reaches a preview topic without connecting YouTube', async ({ page }) => {
    let saved: { url: string; body: Record<string, unknown> } | null = null
    const youtubeCalls: string[] = []
    await page.route('**/api/channels**', (route) => {
      const url = route.request().url()
      if (/\/api\/channels\/(add|[^/]+\/reset-auth)|oauth/.test(url)) youtubeCalls.push(url)
      return route.fulfill({ json: { ok: true, channels: [] } })
    })
    await page.route('**/api/channel-profiles/**', async (route) => {
      if (route.request().method() === 'POST') {
        saved = { url: route.request().url(), body: route.request().postDataJSON() }
      }
      await route.fulfill({ json: { ok: true, profile: {} } })
    })

    await gotoAuthed(page, '/app/create/setup')
    await page.getByLabel('Channel name').fill('WildFacts')
    await page.getByLabel('Niche').fill('Nordic wildlife')
    await page.getByLabel('Audience').fill('Beginner birdwatchers')
    await page.getByLabel('Narration tone').fill('Calm')
    await page.getByLabel('Default format').selectOption('short')
    await page.getByRole('button', { name: 'Save and choose a preview topic' }).click()

    await expect(page).toHaveURL(/\/app\/create\/ideas\?preview=1&channel=preview-/)
    expect(saved).not.toBeNull()
    expect(saved!.url).toMatch(/\/api\/channel-profiles\/preview-[0-9a-f-]+$/)
    expect(saved!.body).toMatchObject({
      channel_name: 'WildFacts', niche: 'Nordic wildlife', audience: 'Beginner birdwatchers',
      language: 'english', category_id: '27', tone: 'Calm', default_format: 'short',
    })
    expect(youtubeCalls).toEqual([])
  })

  test('editing identity from a channel returns to that channel instead of starting a preview', async ({ page }) => {
    let saved: Record<string, unknown> | null = null
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [identityChannel] } }),
    )
    await page.route('**/api/channel-profiles/**', async (route) => {
      if (route.request().method() === 'POST') saved = route.request().postDataJSON()
      await route.fulfill({ json: { ok: true, profile: identityChannel } })
    })

    await gotoAuthed(page, '/app/create/setup?channel=wild&return=channel')
    await expect(page.getByLabel('Niche')).toHaveValue('Nordic wildlife')
    await page.getByLabel('Audience').fill('Families on weekend walks')
    await page.getByRole('button', { name: 'Save channel identity' }).click()

    await expect(page).toHaveURL(/\/app\/channels\/wild\/content-generation$/)
    expect(saved).toMatchObject({ audience: 'Families on weekend walks', tone: 'Calm', default_format: 'short' })
  })

  test('dashboard tracks progress to the first preview without asking for YouTube', async ({ page }) => {
    // Free: YouTube comes only after the preview is finished (free-onboarding.spec.ts covers those steps).
    await page.route('**/api/billing/usage', (route) =>
      route.fulfill({ json: {
        plan: 'free', used: 3, limit: 21, pct: 14, credits_remaining: 18, plan_credits: 21, credits_total: 18,
        recipe_costs: { short_stock: 3, longform_stock: 20 }, schedule_trial: 'available',
      } }),
    )
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [identityChannel] } }),
    )
    await page.route('**/api/user/api-keys**', (route) =>
      route.fulfill({ json: { readiness: { anthropic: { usable: true, state: 'platform', funding: 'platform' } } } }),
    )
    await page.route('**/api/pipeline/dashboard**', (route) =>
      route.fulfill({ json: {
        total: 1, done: 0, failed: 0, running: 1, uploaded: 0, recent: [],
        preview: { job_id: 'preview-job-1', status: 'running' },
      } }),
    )

    await gotoAuthed(page, '/app')
    const checklist = page.locator('.app-surface', { has: page.getByRole('heading', { name: 'Get started' }) })
    await expect(checklist.getByText('2/5')).toBeVisible()
    await expect(checklist.getByText('Finish your first video')).toBeVisible()
    await expect(checklist.locator('[data-step="preview"]').getByRole('link', { name: 'Go' }))
      .toHaveAttribute('href', '/app/jobs/preview-job-1')
    await expect(page.getByText('Reconnect a YouTube channel')).toHaveCount(0)
  })
})
