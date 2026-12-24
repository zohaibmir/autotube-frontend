/**
 * settings.spec.ts — Settings page tests
 *
 * Tests:
 *   1. Settings page loads with tabs
 *   2. API Keys tab shows service cards
 *   3. Notifications tab shows toggles
 *   4. Account tab shows profile info
 *   5. Voices tab shows voice list
 */
import { test, expect } from '@playwright/test'
import { gotoAuthed, TEST_EMAIL } from './helpers'

test.describe('Settings page', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/user/api-keys*', (route) =>
      route.fulfill({
        json: {
          keys: {
            anthropic: false,
            elevenlabs: false,
            pexels: false,
            openai: false,
          },
        },
      }),
    )
    await gotoAuthed(page, '/app/settings')
    await page.waitForTimeout(2500)
  })

  test('settings page loads and shows tabs', async ({ page }) => {
    await expect(page).toHaveURL(/\/app\/settings/)
    // Should have tab navigation
    const tabs = page.getByRole('tab')
    await expect(tabs.first()).toBeVisible()
    expect(await tabs.count()).toBeGreaterThan(1)
  })

  test('API Keys tab shows service cards', async ({ page }) => {
    await page.getByRole('tab', { name: 'API Keys', exact: true }).click()
    // Should show Anthropic at minimum
    await expect(page.locator('text=/anthropic/i').first()).toBeVisible({ timeout: 15_000 })
  })

  test('Notifications tab shows toggles', async ({ page }) => {
    await page.getByRole('tab', { name: 'Notifications', exact: true }).click()
    // The tab renders a "Loading…" placeholder until the notification-prefs
    // query resolves. Asserting on the toggles without waiting for that made
    // this test flaky under parallel load (it passed in isolation and failed in
    // the full run), so wait for the loading state to clear first.
    await expect(page.getByText('Loading…')).toBeHidden({ timeout: 15_000 })
    const toggles = page.locator('[role="switch"], input[type="checkbox"]')
    await expect(toggles.first()).toBeAttached({ timeout: 10_000 })
  })

  test('Account tab shows profile email', async ({ page }) => {
    await page.getByRole('tab', { name: 'Account', exact: true }).click()
    await expect(page.getByText(TEST_EMAIL).first()).toBeVisible({ timeout: 10_000 })
  })

  test('Voices tab shows voice entries', async ({ page }) => {
    const voicesTab = page.getByRole('tab', { name: 'Voices', exact: true })
    await voicesTab.click()
    await expect(voicesTab).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('text=/edge tts|neural|voice/i').first()).toBeVisible({ timeout: 8000 })
  })

  test('switching voice provider does not save an edited global voice', async ({ page }) => {
    await page.route('**/api/voices/list', (route) => route.fulfill({
      json: {
        ok: true, groups: [], elevenlabs_configured: false,
        elevenlabs_voice_id: 'saved-voice', elevenlabs_stability: 0.48,
        elevenlabs_similarity: 0.82, elevenlabs_style: 0.35, tts_provider: 'elevenlabs',
      },
    }))
    let payload: unknown
    await page.route('**/api/voices/elevenlabs/settings', (route) => {
      payload = route.request().postDataJSON()
      return route.fulfill({ json: { ok: true, saved: 1 } })
    })
    await page.getByRole('tab', { name: 'Voices', exact: true }).click()
    await page.getByPlaceholder('e.g. JBFqnCBsd6RMkjVDRZzb').fill('unsaved-voice')
    await page.getByRole('button', { name: /Edge TTS Free/ }).click()
    await expect.poll(() => payload).toEqual({ tts_provider: 'edge' })
  })

  test('channel provider is saved separately and can inherit the account default', async ({ page }) => {
    await page.route('**/api/channels', route => route.fulfill({
      json: { ok: true, channels: [{ slug: 'test-channel', name: 'Test Channel' }] },
    }))
    await page.route('**/api/voices/list', route => route.fulfill({
      json: { ok: true, groups: [], tts_provider: 'edge', elevenlabs_configured: false },
    }))
    let provider: string | null = null
    const saved: unknown[] = []
    await page.route('**/api/channel-profiles/test-channel', route => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON()
        saved.push(body)
        provider = body.tts_provider
      }
      return route.fulfill({ json: { ok: true, profile: { tts_provider: provider } } })
    })
    await page.getByRole('tab', { name: 'Voices', exact: true }).click()
    const select = page.getByLabel('Channel voice provider')
    await expect(select).toBeEnabled()
    await select.selectOption('elevenlabs')
    await expect.poll(() => saved).toEqual([{ tts_provider: 'elevenlabs' }])
    await expect(select).toHaveValue('elevenlabs')
    await select.selectOption('')
    await expect.poll(() => saved).toEqual([{ tts_provider: 'elevenlabs' }, { tts_provider: null }])
  })

  test('every settings tab opens without crashing', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    const labels = await page.getByRole('tab').allTextContents()
    expect(labels.length).toBeGreaterThan(1)
    for (const label of labels) {
      const tab = page.getByRole('tab', { name: label, exact: true })
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByText('Something went wrong')).toHaveCount(0)
    }
    expect(pageErrors).toHaveLength(0)
  })

  test('Preferences link switches to Notifications tab', async ({ page }) => {
    await page.getByRole('tab', { name: 'Preferences', exact: true }).click()
    await page.getByRole('button', { name: 'Settings → Notifications' }).click()
    await expect(page.getByRole('tab', { name: 'Notifications', exact: true }))
      .toHaveAttribute('aria-selected', 'true')
  })
})
