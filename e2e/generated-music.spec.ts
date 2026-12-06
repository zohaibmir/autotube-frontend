import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

const draft = {
  state: {
    step: 3,
    channelSlug: 'wild',
    contentType: 'longform',
    selectedTopic: {
      id: 'topic-1',
      topic: 'Why the sky changes color',
      score: 80,
      type: 'evergreen',
      angle: 'Science',
      hook: 'Look up',
      thumbnailText: 'WHY THE SKY CHANGES',
      shortsAngle: 'Color',
      cpmEstimate: '$5',
      competition: 'low',
    },
    scriptContent: 'Narration',
    voiceId: '',
    shortsDurationSeconds: 120,
    retentionScore: null,
    seoPackage: null,
    thumbnailData: null,
    visualSource: 'stock',
    visualCustomVideoPath: null,
    artStyle: null,
    imageProvider: '',
    bgMusicPath: null,
    musicMode: 'inherit',
    musicTrackId: null,
    musicAssetId: null,
    musicVolumeDb: null,
  },
  version: 0,
}

test('generated music can be quoted, previewed, approved and selected', async ({ page }) => {
  await page.addInitScript((value) => {
    localStorage.setItem('yt-create-workspace', JSON.stringify(value))
  }, draft)

  await page.route('**/api/music/platform', (route) =>
    route.fulfill({ json: { ok: true, enabled: true, uploads_enabled: true, settings: {}, tracks: [] } }),
  )
  await page.route('**/api/music/uploads', (route) =>
    route.fulfill({ json: { ok: true, assets: [] } }),
  )
  await page.route('**/api/music/generated', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: { ok: true, assets: [] } })
      return
    }
    await route.fulfill({ json: {
      ok: true,
      candidate: {
        id: 'generated-1',
        title: 'calm cinematic background',
        original_filename: 'generated.mp3',
        duration_seconds: 90,
        preview_url: '/api/music/uploads/generated-1/preview',
        provider: 'ElevenLabs',
        cost_usd: 0.225,
      },
    } })
  })
  await page.route('**/api/music/generated/quote', (route) =>
    route.fulfill({ json: {
      ok: true, provider: 'ElevenLabs', duration_seconds: 90,
      cost_usd: 0.225, credits: 3, byok: false,
    } }),
  )
  await page.route('**/api/music/generated/generated-1/approve', (route) =>
    route.fulfill({ json: {
      ok: true,
      asset: {
        id: 'generated-1',
        title: 'calm cinematic background',
        original_filename: 'generated.mp3',
        duration_seconds: 90,
        preview_url: '/api/music/uploads/generated-1/preview',
      },
    } }),
  )

  await gotoAuthed(page, '/app/create/visuals')
  await page.getByRole('button', { name: 'Generate with ElevenLabs' }).click()
  await page.getByLabel('Style description').fill('Minimal atmosphere with warm piano and soft strings')
  await page.getByRole('button', { name: 'Generate preview' }).click()

  await expect(page.getByText('calm cinematic background', { exact: true })).toBeVisible()
  await expect(page.getByText(/ElevenLabs · 90s · \$0.23/)).toBeVisible()
  await page.getByRole('button', { name: 'Use for this video' }).click()

  await expect(page.getByRole('button', { name: 'My upload' })).toHaveClass(/bg-\[#0A0A0A\]/)
})

test('generated history can reuse and regenerate an approved track', async ({ page }) => {
  await page.addInitScript((value) => {
    localStorage.setItem('yt-create-workspace', JSON.stringify({
      ...value,
      state: { ...value.state, musicMode: 'generate' },
    }))
  }, draft)
  const generated = {
    id: 'saved-1',
    title: 'Calm science bed',
    original_filename: 'saved.mp3',
    duration_seconds: 90,
    preview_url: '/api/music/uploads/saved-1/preview',
    provider: 'elevenlabs',
    generation_prompt: 'calm instrumental background',
    generation_cost_usd: 0.225,
    status: 'ready',
  }
  await page.route('**/api/music/platform', (route) =>
    route.fulfill({ json: { ok: true, enabled: true, uploads_enabled: true, settings: {}, tracks: [] } }),
  )
  await page.route('**/api/music/uploads', (route) =>
    route.fulfill({ json: { ok: true, assets: [generated] } }),
  )
  await page.route('**/api/music/generated', (route) =>
    route.fulfill({ json: { ok: true, assets: [generated] } }),
  )
  await page.route('**/api/music/generated/quote', (route) =>
    route.fulfill({ json: {
      ok: true, provider: 'ElevenLabs', duration_seconds: 90,
      cost_usd: 0.225, credits: 3, byok: false,
    } }),
  )
  await page.route('**/api/music/generated/saved-1/regenerate', (route) =>
    route.fulfill({ json: {
      ok: true,
      candidate: {
        ...generated, id: 'saved-2', title: 'Calm science bed — variation',
        status: 'pending', cost_usd: 0.225,
      },
    } }),
  )

  await gotoAuthed(page, '/app/create/visuals')
  await expect(page.getByText('Generated music history')).toBeVisible()
  await expect(page.getByText('Calm science bed', { exact: true })).toBeVisible()
  await page.getByPlaceholder('Optional variation').fill('more piano')
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Regenerate' }).click()
  await expect(page.getByText('Calm science bed — variation', { exact: true })).toBeVisible()
})
