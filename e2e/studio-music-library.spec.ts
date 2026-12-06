import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

test('Studio music library generates, saves, previews and assigns a channel default', async ({ page }) => {
  let channelPayload: Record<string, unknown> | null = null
  const candidate = {
    id: 'studio-music-1',
    title: 'Science focus bed',
    original_filename: 'science.mp3',
    duration_seconds: 90,
    preview_url: '/api/music/uploads/studio-music-1/preview',
    provider: 'elevenlabs',
    generation_prompt: 'calm instrumental science bed',
    generation_cost_usd: 0.225,
    status: 'pending',
  }

  await page.route('**/api/channels**', (route) =>
    route.fulfill({ json: { channels: [{ slug: 'wild', name: 'WildFacts', is_default: true }] } }),
  )
  await page.route('**/api/studio/videos', (route) =>
    route.fulfill({ json: { ok: true, videos: [] } }),
  )
  await page.route('**/api/music/generated', (route) => {
    if (route.request().method() === 'GET') {
      route.fulfill({ json: { ok: true, assets: [] } })
      return
    }
    route.fulfill({ json: { ok: true, candidate: { ...candidate, cost_usd: 0.225 } } })
  })
  await page.route('**/api/music/generated/quote', (route) =>
    route.fulfill({ json: {
      ok: true, provider: 'ElevenLabs', duration_seconds: 90,
      cost_usd: 0.225, credits: 3, byok: false,
    } }),
  )
  await page.route('**/api/music/generated/studio-music-1/approve', (route) =>
    route.fulfill({ json: { ok: true, asset: { ...candidate, status: 'ready' } } }),
  )
  await page.route('**/api/channel-profiles/wild', async (route) => {
    channelPayload = route.request().postDataJSON()
    await route.fulfill({ json: { ok: true, profile: channelPayload } })
  })

  await gotoAuthed(page, '/app/studio?tab=tools&tool=music')
  await expect(page.getByRole('heading', { name: 'Music Library' })).toBeVisible()
  await page.getByLabel('Track title').fill('Science focus bed')
  await page.getByLabel('Style description').fill('Soft piano and restrained ambient texture')
  await page.getByRole('button', { name: 'Generate preview' }).click()

  await expect(page.getByText('Science focus bed', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Set channel default' }).click()
  await expect.poll(() => channelPayload).toMatchObject({
    background_music_mode: 'upload',
    background_music_asset_id: 'studio-music-1',
  })
})
