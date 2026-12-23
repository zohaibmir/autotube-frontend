import { test, expect } from '@playwright/test'
import { gotoAuthed } from './helpers'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/channels**', route => route.fulfill({
    json: { ok: true, channels: [{ slug: 'duration-channel', name: 'Duration Channel', is_default: true }] },
  }))
})

test('Short script generator uses channel duration, accepts override and persists it', async ({ page }) => {
  await page.route('**/api/channel-profiles/*', route => route.fulfill({
    json: { ok: true, profile: { shorts_duration_seconds: 90 } },
  }))
  let prompt = ''
  await page.route('**/api/ai/claude', async route => {
    prompt = JSON.stringify(route.request().postDataJSON())
    await route.fulfill({ json: { text: '[0:00-0:03] HOOK\nAn octopus has three hearts.' } })
  })
  await page.addInitScript(() => {
    if (!localStorage.getItem('yt-create-workspace')) {
      localStorage.setItem('yt-create-workspace', JSON.stringify({
        state: { contentType: 'short', channelSlug: 'duration-channel',
          selectedTopic: { topic: 'Why octopuses have three hearts' }, shortsDurationSeconds: null },
        version: 0,
      }))
    }
  })
  await gotoAuthed(page, '/app/create/script')
  const select = page.getByLabel('Shorts length', { exact: true })
  await expect(select.getByRole('option', { name: 'Channel default (90s)' })).toBeAttached()
  await select.selectOption('120')
  await page.getByRole('button', { name: /Generate script/i }).click()
  await expect.poll(() => prompt).toContain('120-second')
  expect(prompt).toContain('238-322')
  expect(prompt).not.toContain('70-100')
  await page.reload()
  await expect(select).toHaveValue('120')
})

test('Script Short forwards override instead of the channel default', async ({ page }) => {
  await page.route('**/api/channel-profiles/*', route => route.fulfill({
    json: { ok: true, profile: { shorts_duration_seconds: 150 } },
  }))
  await page.route('**/api/shorts/script/status', route => route.fulfill({ json: { status: 'idle' } }))
  let duration: number | undefined
  let uploadNow: boolean | undefined
  await page.route('**/api/shorts/script/run', async route => {
    const payload = route.request().postDataJSON()
    duration = payload.duration_seconds
    uploadNow = payload.upload_now
    await route.fulfill({ json: { ok: true } })
  })
  await gotoAuthed(page, '/app/shorts')
  await page.getByRole('button', { name: /Script Short.*Voice narration/ }).click()
  const select = page.getByLabel('Shorts length', { exact: true })
  await expect(select.getByRole('option', { name: 'Channel default (150s)' })).toBeAttached()
  await select.selectOption('60')
  await page.getByPlaceholder('e.g. 3 Facts About the Ocean').fill('Octopus hearts')
  await page.getByPlaceholder('Hook: One specific, truthful surprise.', { exact: false }).fill('Two hearts supply the gills; one supplies the body.')
  await page.getByRole('button', { name: 'Build stock preview · 60s' }).click()
  await expect.poll(() => duration).toBe(60)
  expect(uploadNow).toBe(false)
})

test('channel Shorts default is saved and restored on reload', async ({ page }) => {
  let savedDuration = 120
  let savedCount = 1
  let savedMode = 'separate'
  await page.route('**/api/channel-profiles/duration-channel', async route => {
    if (route.request().method() === 'POST') {
      const data = route.request().postDataJSON()
      savedDuration = data.shorts_duration_seconds
      savedCount = data.default_companion_shorts_count
      savedMode = data.default_companion_shorts_mode
    }
    await route.fulfill({ json: { ok: true, profile: { shorts_duration_seconds: savedDuration,
      default_companion_shorts_count: savedCount, default_companion_shorts_mode: savedMode } } })
  })

  await gotoAuthed(page, '/app/channels/duration-channel/content-generation')
  const input = page.getByLabel('Default Shorts length', { exact: true })
  await expect(input).toHaveValue('120')
  await input.fill('181')
  await expect(page.getByRole('button', { name: 'Save content generation settings', exact: true })).toBeDisabled()
  await input.fill('90')
  await page.getByLabel('Companion Shorts per long video').selectOption('2')
  await page.getByLabel('Companion Shorts mode').selectOption('extract')
  await page.getByRole('button', { name: 'Save content generation settings', exact: true }).click()
  await expect.poll(() => savedDuration).toBe(90)
  await page.reload()
  await expect(input).toHaveValue('90')
  await expect(page.getByLabel('Companion Shorts per long video')).toHaveValue('2')
  await expect(page.getByLabel('Companion Shorts mode')).toHaveValue('extract')
  await page.getByLabel('Companion Shorts per long video').selectOption('0')
  await page.getByRole('button', { name: 'Save content generation settings', exact: true }).click()
  await expect.poll(() => savedCount).toBe(0)
})

test('completed stock preview downloads and uploads without rerendering', async ({ page }) => {
  let uploads = 0
  await page.route('**/api/shorts/script/status', (route) => route.fulfill({
    json: {
      status: 'done',
      job_id: 'stock-preview',
      channel_slug: 'wild',
      privacy_status: 'private',
      duration_seconds: 60,
      message: 'Short preview is ready.',
    },
  }))
  await page.route('**/api/shorts/jobs/stock-preview/rendered', (route) => route.fulfill({
    body: 'video-preview',
    contentType: 'video/mp4',
  }))
  await page.route('**/api/shorts/jobs/stock-preview/upload', async (route) => {
    uploads += 1
    await route.fulfill({ json: {
      ok: true,
      youtube_id: 'abcdefghijk',
      youtube_url: 'https://youtube.com/shorts/abcdefghijk',
    } })
  })
  await gotoAuthed(page, '/app/shorts')
  await page.getByRole('button', { name: /Script Short.*Voice narration/ }).click()
  await expect(page.getByRole('link', { name: 'Download preview' })).toBeVisible()
  await page.getByRole('button', { name: 'Upload private to YouTube' }).click()
  await expect.poll(() => uploads).toBe(1)
  await expect(page.getByRole('link', { name: /View on YouTube/ })).toBeVisible()
})
