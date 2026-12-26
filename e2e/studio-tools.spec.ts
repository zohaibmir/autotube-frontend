import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { gotoAuthed, gotoAuthedAs, hasRole, type E2ERole } from './helpers'

const source = '/test-output/source.mp4'
const thumbnail = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')

async function mockClipPlayback(page: Page) {
  const video = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=96x160:r=10:d=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'])
  await page.route('**/api/studio/assets/*/preview-url', route => route.fulfill({ json: {
    ok: true, url: '/api/studio/assets/test-preview/file?token=test-only', expires_in: 600,
  } }))
  await page.route('**/api/studio/assets/test-preview/file?token=test-only', route => route.fulfill({
    contentType: 'video/mp4', body: video,
  }))
}

async function expectPlayingClip(page: Page, label: string) {
  await page.getByRole('button', { name: `Play ${label}`, exact: true }).click()
  const player = page.locator(`video[aria-label="Preview ${label}"]`)
  await expect(player).toBeVisible()
  await player.evaluate(async (element: HTMLVideoElement) => { await element.play() })
  await expect.poll(() => player.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.1)
  await player.evaluate((element: HTMLVideoElement) => element.pause())
}

async function mockInputs(page: Page) {
  await page.route('**/api/channels', route => route.fulfill({ json: {
    ok: true, channels: [{ slug: 'mine', name: 'WildFactBook', is_default: true },
      { slug: 'other', name: 'Other channel' }],
  } }))
  await page.route('**/api/studio/videos', route => route.fulfill({ json: {
    ok: true, videos: [{ path: source, name: 'source.mp4', dir: '/test-output',
      size_mb: 2, mtime: Date.now() / 1000 }],
  } }))
  await page.route('**/api/studio/info/**', route => route.fulfill({ json: {
    ok: true, duration: 120, duration_str: '2:00', width: 1080, height: 1920, size_mb: 2,
  } }))
}

test('Kids character editor saves Kling voices separately and surfaces catalogue failures', async ({ page }) => {
  const profile = { id: 21, channel_slug: 'mine', profile_name: 'Milo', is_active: true,
    kling_voice_id: '', voice_assignments: { Milo: 'tts-milo', Narrator: 'tts-narrator' } }
  await page.route('**/api/channels**', route => route.fulfill({ json: {
    channels: [{ slug: 'mine', name: 'My channel', is_default: true }],
  } }))
  await page.route('**/api/character-profiles?**', route => route.fulfill({ json: { profiles: [profile] } }))
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({ json: { generations: [] } }))
  await page.route('**/api/promo/animated/creative-draft', route => {
    expect(route.request().postDataJSON().field).toBe('character appearance')
    return route.fulfill({json: {text: 'Curly brown hair and a coral sweater.'}})
  })
  let failCatalogue = false
  await page.route('**/api/character-profiles/kling-voices', route => route.fulfill({
    status: failCatalogue ? 502 : 200,
    json: failCatalogue ? { detail: 'Kling credentials rejected' } : { voices: [
      { voice_id: 'kling-milo', name: 'Milo preset', source: 'preset', preview_url: '' },
    ] },
  }))
  await page.route('**/api/character-profiles/21', route => {
    const body = route.request().postDataJSON()
    expect(body.kling_voice_id).toBe('kling-milo')
    expect(body).not.toHaveProperty('voice_assignments')
    profile.kling_voice_id = body.kling_voice_id
    return route.fulfill({ json: { ok: true, profile } })
  })
  await gotoAuthed(page, '/app/kids')
  await page.getByRole('button', { name: 'Characters', exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const appearance = page.getByRole('group', {name: 'character appearance AI assistance'})
  const description = page.getByPlaceholder(/3-year-old girl, curly brown hair/)
  await appearance.getByRole('button', {name: 'Draft with AI · 1 credit'}).click()
  await expect(description).toHaveValue('')
  await appearance.getByRole('button', {name: 'Apply suggestion'}).click()
  await expect(description).toHaveValue('Curly brown hair and a coral sweater.')
  await appearance.getByRole('button', {name: 'Undo AI edit'}).click()
  await expect(description).toHaveValue('')
  await page.getByRole('button', { name: 'Load / refresh Kling voices' }).click()
  await page.getByLabel('Kling native character voice').selectOption('kling-milo')
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click()
  await expect(page.getByLabel('Kling native character voice')).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Kling native character voice')).toHaveValue('kling-milo')
  failCatalogue = true
  await page.getByRole('button', { name: 'Load / refresh Kling voices' }).click()
  await expect(page.getByRole('alert')).toContainText('Kling credentials rejected')
})

test('Kids setup shows channel cast and review separates Kling units from Plotfinch credits', async ({ page }) => {
  await page.route('**/api/channels**', route => route.fulfill({ json: { channels: [
    { slug: 'no-cast', name: 'No cast', is_default: true }, { slug: 'cast', name: 'Saved cast' },
  ] } }))
  await page.route('**/api/character-profiles?**', route => route.fulfill({ json: { profiles:
    new URL(route.request().url()).searchParams.get('channel') === 'cast'
      ? [{ id: 1, profile_name: 'Ayra', is_active: true }, { id: 2, profile_name: 'Arham', is_active: true }]
      : [],
  } }))
  await page.route('**/api/promo/animated/readiness?**', route => route.fulfill({ json: {
    ready: true, provider: 'kling', model: 'kling-4.0-flash', resolution: '720p', funding: 'byok',
  } }))
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({ json: { generations: [] } }))
  await page.route('**/api/promo/animated/generate', route => {
    expect(route.request().postDataJSON().audio_mode).toBe('music')
    return route.fulfill({ json: { ok: true, gen_id: 'quote-test' } })
  })
  await page.route('**/api/promo/animated/generation/quote-test', route => route.fulfill({ json: {
    status: 'prompts_ready', step: 'prompts_ready', title: 'Spider', audio_mode: 'music',
    kling_prompt: { segments: Array.from({ length: 24 }, (_, i) => ({
      segment_number: i + 1, duration_seconds: 5, narration: 'The spider climbs.',
      visual_keyword: 'A friendly spider climbs the waterspout.',
    })) },
    quality_report: { ready: true, score: 100, scene_count: 24, duration_seconds: 120,
      summary: 'Ready.', blockers: [], warnings: [], scenes: [] },
  } }))
  await page.route('**/api/promo/animated/quote', route => route.fulfill({ json: {
    ok: true, video_provider: 'kling', video_model: 'kling-4.0-flash', resolution: '720p',
    clips: 4, segments: 24, picks: [0, 8, 15, 23], generated_seconds: 20,
    credits: 0, cost_usd: 2.19, video_cost_usd: 1.884, kling_units: 12, kling_units_per_clip: 3,
    byok_providers: ['kling'], fee_credits: 0, platform_credits: 121, byok_credits: 0,
    credits_by_resolution: { '720p': 0, '1080p': 0 }, resolutions_allowed: ['720p', '1080p'],
    affordable: true,
  } }))
  await gotoAuthed(page, '/app/kids')
  await expect(page.getByText('No active characters on this channel.', { exact: false })).toBeVisible()
  await page.getByLabel('Channel', { exact: true }).selectOption('cast')
  await expect(page.getByText('Active cast: Ayra, Arham.')).toBeVisible()
  await page.getByLabel('Channel', { exact: true }).selectOption('no-cast')
  await page.getByText('Render settings', {exact: true}).click()
  await page.getByRole('button', { name: /^Song \/ Music/ }).click()
  await page.getByLabel('Video title').fill('Spider')
  await page.getByRole('button', { name: 'Create storyboard', exact: true }).click()
  await expect(page.getByText('No saved character profiles were applied.', { exact: false })).toBeVisible()
  await expect(page.getByText('Estimated Kling usage: 12 resource units', { exact: false })).toBeVisible()
  await expect(page.getByText('0 Plotfinch credits', { exact: false })).toBeVisible()
  await expect(page.getByText('Video-only cost estimate: $1.88', { exact: false })).toBeVisible()
})

test('Kids native sound allows two clips and explains the shorter unrepeated output', async ({ page }) => {
  await page.route('**/api/channels**', route => route.fulfill({ json: { channels: [
    { slug: 'kids', name: 'Kids Channel', is_default: true },
  ] } }))
  await page.route('**/api/character-profiles?**', route => route.fulfill({ json: { profiles: [] } }))
  await page.route('**/api/promo/animated/readiness?**', route => route.fulfill({ json: {
    ready: true, provider: 'kling', model: 'kling-4.0-flash', resolution: '720p', funding: 'byok',
  } }))
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({ json: { generations: [] } }))
  await page.route('**/api/promo/animated/generate', route => {
    expect(route.request().postDataJSON().audio_mode).toBe('native')
    return route.fulfill({ json: { ok: true, gen_id: 'native-test' } })
  })
  await page.route('**/api/promo/animated/generation/native-test/status', route =>
    route.fulfill({json: {status: 'prompts_ready', step: 'prompts_ready'}}))
  await page.route('**/api/promo/animated/generation/native-test', route => route.fulfill({ json: {
    status: 'prompts_ready', step: 'prompts_ready', title: 'Row Your Boat', audio_mode: 'native', resume_requested: true,
    kling_prompt: { segments: Array.from({ length: 6 }, (_, i) => ({
      segment_number: i + 1, duration_seconds: 5, narration: 'We row our boat.',
      visual_keyword: i === 1 ? 'The children hold letter cards.' : 'The children row their boat.',
      wardrobe: i === 1 ? 'Navy school jumpers' : i === 0 ? 'Red raincoats' : undefined,
    })) },
    quality_report: { ready: true, score: 100, scene_count: 6, duration_seconds: 30,
      summary: 'Ready.', blockers: [], warnings: [{
        code: 'narration_too_dense', scene: 2, message: 'Scene 2 has about 20 words in 5s.',
        action: 'Shorten the line or extend the scene.',
      }], scenes: [] },
  } }))
  await page.route('**/api/promo/animated/quote', route => {
    expect(route.request().postDataJSON().coverage_ratio).toBe(0.3)
    return route.fulfill({ json: {
      ok: true, video_provider: 'kling', video_model: 'kling-4.0-flash', resolution: '720p',
      clips: 2, segments: 6, picks: [0, 5], generated_seconds: 10,
      retry_video: {reusable_shots: [1], missing_shots: [6], kling_units: 3, video_cost_usd: 0.471},
      full_render_credits: 10,
      credits: 0, cost_usd: 0.942, video_cost_usd: 0.942, kling_units: 6, kling_units_per_clip: 3,
      byok_providers: ['kling'], fee_credits: 0, platform_credits: 60, byok_credits: 0,
      credits_by_resolution: { '720p': 0, '1080p': 0 }, resolutions_allowed: ['720p', '1080p'],
      affordable: true,
    } })
  })
  await page.route('**/api/promo/animated/shot-direction', route => {
    expect(route.request().postDataJSON().context).toContain('We row our boat.')
    return route.fulfill({json: {
      visual_keyword: 'Hold wide as the oars touch the water.',
      performance_note: 'Keep a steady rowing rhythm.',
    }})
  })
  let approvalAttempts = 0
  await page.route('**/api/promo/animated/approve', route => {
    expect(route.request().postDataJSON()).toEqual({
      gen_id: 'native-test', coverage_ratio: 0.3, resolution: '720p', retry_missing_shots: [6], expected_credits: 0,
    })
    approvalAttempts += 1
    if (approvalAttempts === 1) return route.fulfill({status: 409, json: {detail: 'This storyboard changed. Review the latest draft.'}})
    return route.fulfill({ json: { ok: true, status: 'generating_media' } })
  })
  await gotoAuthed(page, '/app/kids')
  await page.getByLabel('Video title').fill('Row Your Boat')
  await page.getByText('Render settings', {exact: true}).click()
  await expect(page.getByRole('button', { name: /^Kling sound/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Create storyboard', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Recommended Balanced', exact: true })).toBeEnabled()
  await expect(page.getByText('Native output: 10 seconds from 2 generated clips', { exact: false })).toBeVisible()
  await expect(page.getByText('2 of 6 scenes · 0:10', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Recommended Balanced', exact: true }).click()
  await expect(page.getByText('Scheduled for this preview · 1, 6')).toBeVisible()
  const retryEstimate = page.getByRole('region', {name: 'Retry estimate'})
  await expect(retryEstimate).toContainText('Reusable shots · 1')
  await expect(retryEstimate).toContainText('Shots still needed · 6')
  await expect(retryEstimate).toContainText('3 Kling units')
  await expect(retryEstimate).toContainText('Reduced reservation · 0 credits (full render: 10)')
  await expect(page.getByRole('definition').filter({hasText: '6 Kling units'})).toBeVisible()
  await expect(page.getByRole('definition').filter({hasText: '2 of 6 shots · 10s'})).toBeVisible()
  await page.getByText('Cast, wardrobe and setting references', {exact: true}).click()
  await expect(page.getByText('· Navy school jumpers', {exact: false})).toBeVisible()
  await expect(page.getByText(/Wardrobe directions change/)).toBeVisible()
  await page.getByText('Teaching text to review', {exact: true}).click()
  await expect(page.getByText('· The children hold letter cards.', {exact: false})).toBeVisible()
  await expect(page.getByText('Review window · 5s · Spoken line: We row our boat.')).toBeVisible()
  await expect(page.getByText('Planned audio · Kling native sound · No speaker selected').first()).toBeVisible()
  await page.getByRole('button', {name: 'Hide the 6 scenes'}).click()
  await page.getByRole('button', {name: 'Review line in shot 2'}).click()
  await expect(page.getByPlaceholder('Narration').nth(1)).toBeFocused()
  await page.getByRole('button', {name: 'Draft shot direction · 1 credit'}).first().click()
  await expect(page.getByText('Hold wide as the oars touch the water.')).toBeVisible()
  await expect(page.getByPlaceholder('What is on screen').first()).toHaveValue('The children row their boat.')
  await page.getByRole('button', {name: 'Dismiss suggestion'}).click()
  const render = page.getByRole('button', { name: 'Render preview · 2 generated shots', exact: true })
  await render.click()
  await expect(page.getByRole('alert')).toContainText('This storyboard changed.')
  const approval = page.waitForRequest('**/api/promo/animated/approve')
  await render.click()
  await approval
})

test('Kids creative suggestion waits for approval and can be undone', async ({page}) => {
  await page.route('**/api/promo/animated/creative-draft', route =>
    route.fulfill({json: {text: 'The class builds a kite together.'}}))
  await gotoAuthed(page, '/app/kids')
  const outline = page.locator('#kids-outline')
  await outline.fill('A school story')
  await page.getByRole('button', {name: 'Improve with AI · 1 credit', exact: true}).click()
  await expect(outline).toHaveValue('A school story')
  await page.getByRole('button', {name: 'Apply suggestion', exact: true}).click()
  await expect(outline).toHaveValue('The class builds a kite together.')
  await page.getByRole('button', {name: 'Undo AI edit', exact: true}).click()
  await expect(outline).toHaveValue('A school story')
})

test('Kids setup plan preserves existing text unless selected', async ({page}) => {
  await page.route('**/api/promo/animated/setup-draft', route =>
    route.fulfill({json: {outline: 'The class builds a kite.', wardrobe: 'Navy school jumpers.'}}))
  await gotoAuthed(page, '/app/kids')
  await page.getByLabel('Video title').fill('School story')
  const outline = page.locator('#kids-outline')
  await outline.fill('The class makes paper boats.')
  await page.getByRole('button', {name: /Draft production plan with AI/}).click()
  await expect(page.getByText('The class builds a kite.', {exact: true})).toBeVisible()
  await expect(page.getByRole('checkbox', {name: /Outline.*paper boats/})).not.toBeChecked()
  await page.getByRole('button', {name: 'Apply selected suggestions'}).click()
  await expect(outline).toHaveValue('The class makes paper boats.')
  await page.getByText('Supporting cast and wardrobe', {exact: true}).click()
  await expect(page.getByLabel('What do they wear?')).toHaveValue('Navy school jumpers.')
})

test('Kids applies channel pacing recommendations only after review', async ({page}) => {
  await page.route('**/api/channels**', route => route.fulfill({json: {channels: [
    {slug: 'school', name: 'School', is_default: true},
  ]}}))
  await page.route('**/api/promo/animated/recommendations?**', route => {
    const params = new URL(route.request().url()).searchParams
    expect(params.get('channel')).toBe('school')
    expect(params.get('aspect_ratio')).toBe('16:9')
    return route.fulfill({json: {
      indexed: 4, curves: 3, paired: 0, pattern: {state: 'ok', videos: 3, share: 1, window: [0, .1]},
      recommendation: 'Show the main action earlier.', packaging: null,
    }})
  })
  await gotoAuthed(page, '/app/kids')
  const outline = page.locator('#kids-outline')
  await outline.fill('A new school story.')
  await page.getByText('Suggestions from channel performance', {exact: true}).click()
  await expect(page.getByText('Show the main action earlier.', {exact: true})).toBeVisible()
  await expect(outline).toHaveValue('A new school story.')
  await page.getByRole('button', {name: 'Add pacing suggestion to outline'}).click()
  await expect(outline).toHaveValue('A new school story.\nShow the main action earlier.')
})

test('Kids preview generates editable metadata without losing existing text on failure', async ({ page }) => {
  let requests = 0
  await page.route('**/api/channels**', (route) =>
    route.fulfill({ json: { ok: true, channels: [{ slug: 'kids', name: 'Kids Channel', is_default: true }] } }),
  )
  await page.route('**/api/promo/animated/generations?**', (route) =>
    route.fulfill({ json: { ok: true, generations: [{ gen_id: 'test-gen', title: 'Garden story', status: 'media_ready' }] } }),
  )
  await page.route('**/api/promo/animated/generation/test-gen', (route) =>
    route.fulfill({ json: {
      status: 'media_ready', step: 'complete', title: 'Garden story', channel: 'kids',
      result: { description: 'Existing description', tags: 'old tag', audio_versions: [] },
    } }),
  )
  await page.route('**/api/promo/animated/generation/test-gen/preview', (route) =>
    route.fulfill({ contentType: 'video/mp4', body: '' }),
  )
  await page.route('**/api/promo/animated/audio/quote', (route) =>
    route.fulfill({ json: { ok: true, credits: 0, duration_seconds: 30 } }),
  )
  await page.route('**/api/studio/generate-metadata', (route) => {
    requests++
    expect(route.request().postDataJSON()).toEqual({ title: 'Garden story', channel: 'kids' })
    return route.fulfill({ json: requests === 1
      ? { ok: false, error: 'Provider unavailable' }
      : { ok: true, description: 'A garden adventure.', tags: ['garden', 'friendship'],
          warning: 'Model unavailable; used another model.' } })
  })

  await gotoAuthed(page, '/app/kids')
  await page.getByRole('button', { name: /Garden story.*Open preview/ }).click()
  await page.getByRole('navigation', {name: 'Studio workspaces'}).getByRole('button', {name: /^Publish/}).click()
  const generate = page.getByRole('button', { name: 'Generate description and tags with AI' })
  const description = page.getByLabel('Description', { exact: true })
  const tags = page.getByLabel('Tags (comma-separated)')

  page.once('dialog', (dialog) => dialog.dismiss())
  await generate.click()
  expect(requests).toBe(0)
  await expect(description).toHaveValue('Existing description')

  page.once('dialog', (dialog) => dialog.accept())
  await generate.click()
  await expect(page.getByRole('alert')).toHaveText('Provider unavailable')
  await expect(description).toHaveValue('Existing description')
  await expect(tags).toHaveValue('old tag')

  page.once('dialog', (dialog) => dialog.accept())
  await generate.click()
  await expect(description).toHaveValue('A garden adventure.')
  await expect(tags).toHaveValue('garden, friendship')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('Model unavailable; used another model.')
  await description.fill('Reviewed description')
  await expect(description).toHaveValue('Reviewed description')
})

test('a published Kids video can reopen its saved native audio without reuploading', async ({ page }) => {
  const generation = {
    status: 'published', step: 'done', title: 'Garden story', channel: 'kids',
    youtube_url: 'https://www.youtube.com/watch?v=example',
    result: { video: {path: 'music.mp4'}, audio_versions: [
      { id: 'music', video_path: 'music.mp4', audio_mode: 'music', audio: { provider: 'ElevenLabs', model: 'music_v2_5' } },
      { id: 'native', video_path: 'native.mp4', audio_mode: 'native', audio: { provider: 'Kling' } },
    ] },
  }
  let publications = 0
  await page.route('**/api/channels**', route =>
    route.fulfill({ json: { ok: true, channels: [{ slug: 'kids', name: 'Kids Channel', is_default: true }] } }),
  )
  await page.route('**/api/promo/animated/generations?**', route =>
    route.fulfill({ json: { ok: true, generations: [{ gen_id: 'test-gen', title: generation.title, status: 'published' }] } }),
  )
  await page.route('**/api/promo/animated/generation/test-gen', route => route.fulfill({ json: generation }))
  await page.route('**/api/promo/animated/generation/test-gen/preview*', route =>
    route.fulfill({ contentType: 'video/mp4', body: '' }),
  )
  await page.route('**/api/promo/animated/audio/quote', route =>
    route.fulfill({ json: { ok: true, credits: 0, duration_seconds: 30 } }),
  )
  await page.route('**/api/promo/animated/audio/select', route => {
    expect(route.request().postDataJSON()).toEqual({ gen_id: 'test-gen', version_id: 'native' })
    return route.fulfill({ json: { ok: true, generation: { ...generation, status: 'media_ready', result: {...generation.result, video: {path: 'native.mp4'}} } } })
  })
  await page.route('**/generation/test-gen/review', route => {
    expect(route.request().postDataJSON()).toEqual({source_version: 'native.mp4', approved: true, caption_revision: 0})
    return route.fulfill({json: {ok: true}})
  })
  await page.route('**/api/promo/animated/publish', route => {
    publications++
    return route.fulfill({ status: 500 })
  })

  await gotoAuthed(page, '/app/kids')
  await page.getByRole('button', { name: /Garden story.*Open preview/ }).click()
  const workspaces = page.getByRole('navigation', {name: 'Studio workspaces'})
  await workspaces.getByRole('button', {name: /^Publish/}).click()
  await expect(page.getByRole('button', { name: 'Publish to YouTube' })).toBeDisabled()
  await workspaces.getByRole('button', {name: /^Sound/}).click()
  const takes = page.getByLabel('Take to audition')
  await expect(takes.locator('option[value="music"]')).toContainText('Current cut')
  await takes.selectOption('native')
  await page.getByRole('button', {name: 'Use this take'}).click()
  await expect(page.getByLabel('Take to audition')).toBeHidden()
  await workspaces.getByRole('button', {name: /^Publish/}).click()
  await expect(page.getByRole('button', { name: 'Publish to YouTube' })).toBeDisabled()
  const reviewed = page.getByLabel('I reviewed this cut’s picture and sound')
  await reviewed.click()
  await expect(reviewed).toBeChecked()
  await expect(page.getByRole('button', { name: 'Publish to YouTube' })).toBeEnabled()
  expect(publications).toBe(0)
})

test('upload requires a source and displays real API errors rather than doing nothing', async ({ page }) => {
  await mockInputs(page)
  let payload: Record<string, unknown> | null = null
  await page.route('**/api/studio/upload-main', async route => {
    payload = route.request().postDataJSON()
    await route.fulfill({ status: 409, json: { detail: 'Reconnect this YouTube channel.' } })
  })
  await gotoAuthed(page, '/app/studio?tab=tools&tool=upload')
  const upload = page.getByRole('tabpanel').getByRole('button', { name: 'Upload to YouTube', exact: true })
  await page.getByRole('textbox', { name: 'Video title' }).fill('Brain cleaning')
  await expect(upload).toBeDisabled()
  await expect(page.getByText('Choose a rendered video from the video list, or add a file below.')).toBeVisible()
  await page.getByRole('button', { name: /source.mp4/ }).click()
  await page.getByLabel('YouTube visibility', { exact: true }).selectOption('private')
  await page.getByLabel('Notify subscribers', { exact: true }).uncheck()
  await expect(upload).toBeEnabled()
  await upload.click()
  await expect(page.getByRole('tabpanel').getByRole('alert')).toContainText('Reconnect this YouTube channel.')
  expect(payload).toMatchObject({ video_path: source, title: 'Brain cleaning', channel: 'mine',
    privacy_status: 'private', notify_subscribers: false })
})

test('adding a computer file opens Content review without publishing', async ({ page }) => {
  await mockInputs(page)
  let publications = 0
  await page.route('**/api/studio/upload-main', async route => {
    publications += 1
    await route.fulfill({ status: 500 })
  })
  await page.route('**/api/studio/assets', async route => {
    if (route.request().method() === 'POST') {
      expect(route.request().headers()['content-type']).toContain('multipart/form-data')
      await route.fulfill({ json: { ok: true, asset: { public_id: 'uploaded-file' } } })
    } else await route.fulfill({ json: { ok: true, assets: [], count: 0 } })
  })
  await page.route('**/api/studio/assets/uploaded-file', route => route.fulfill({ json: {
    ok: true, asset: { public_id: 'uploaded-file', title: 'My video', status: 'draft' }, publications: [],
  } }))
  await gotoAuthed(page, '/app/studio?tab=tools&tool=upload')
  await page.getByLabel('Add a video from your computer').setInputFiles({
    name: 'my-video.mp4', mimeType: 'video/mp4', buffer: Buffer.from('mock video upload'),
  })
  await expect(page).toHaveURL(/\/app\/studio\?asset=uploaded-file/)
  expect(publications).toBe(0)
})

test('upload previews a thumbnail and retries a refused cover without duplicating the video', async ({ page }) => {
  await mockInputs(page)
  let uploads = 0
  let retries = 0
  await page.route('**/api/studio/upload-main', async route => {
    uploads++
    expect(route.request().postDataJSON().thumbnail_data).toBe(`data:image/png;base64,${thumbnail.toString('base64')}`)
    await route.fulfill({ json: { ok: true, video_id: 'abcdefghijk',
      url: 'https://www.youtube.com/watch?v=abcdefghijk',
      thumbnail: { ok: false, detail: 'Video is still processing.' },
    } })
  })
  await page.route('**/api/youtube/set-thumbnail', async route => {
    retries++
    expect(route.request().postDataJSON()).toMatchObject({ video_id: 'abcdefghijk', channel_slug: 'mine' })
    await route.fulfill({ json: { ok: true, video_id: 'abcdefghijk' } })
  })
  await gotoAuthed(page, '/app/studio?tab=tools&tool=upload')
  await page.getByRole('button', { name: /source.mp4/ }).click()
  await page.getByLabel('Video title').fill('Review cover')
  await page.getByLabel('YouTube thumbnail (optional)').setInputFiles({
    name: 'cover.gif', mimeType: 'image/gif', buffer: Buffer.from('not a PNG'),
  })
  await expect(page.getByRole('alert')).toContainText('JPEG or PNG')
  await page.getByLabel('YouTube thumbnail (optional)').setInputFiles({
    name: 'cover.png', mimeType: 'image/png', buffer: thumbnail,
  })
  await expect(page.getByAltText('Selected YouTube thumbnail')).toBeVisible()
  await page.getByRole('tabpanel').getByRole('button', { name: 'Upload to YouTube', exact: true }).click()
  await expect(page.getByText(/Video uploaded, but thumbnail was not applied/)).toBeVisible()
  await expect(page.getByRole('tabpanel').getByRole('button', { name: 'Upload to YouTube', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Retry thumbnail only' }).click()
  await expect(page.getByText(/Video uploaded; thumbnail accepted by YouTube/)).toBeVisible()
  expect(uploads).toBe(1)
  expect(retries).toBe(1)
})

test('clip extraction validates times and enables first upload after success', async ({ page }) => {
  await mockInputs(page)
  await mockClipPlayback(page)
  let renders = 0
  let uploads = 0
  await page.route('**/api/studio/extract-clips', async route => {
    renders += 1
    await route.fulfill({ json: { ok: true, clips: [{
      label: 'clip-1', path: '/test-output/clips/clip.mp4', duration: 30, size_mb: 1, asset_id: 'clip-result',
    }] } })
  })
  await page.route('**/api/studio/upload-clips', async route => {
    uploads += 1
    await route.fulfill({ json: { ok: false, results: { youtube_shorts: [{
      path: '/test-output/clips/clip.mp4', error: 'YouTube refused this upload',
    }] } } })
  })
  await gotoAuthed(page, '/app/studio?tab=tools&tool=extract')
  await page.getByRole('button', { name: /source.mp4/ }).click()
  await page.getByLabel('Clip 1 end seconds').fill('0')
  const extract = page.getByRole('tabpanel').getByRole('button', { name: 'Extract Clips', exact: true })
  await extract.click()
  await expect(page.getByText(/Use valid start\/end seconds/)).toBeVisible()
  expect(renders).toBe(0)
  await page.getByLabel('Clip 1 end seconds').fill('30')
  await extract.click()
  await expectPlayingClip(page, 'clip-1')
  await page.locator('video[aria-label="Preview clip-1"]').dispatchEvent('error')
  await expect(page.getByRole('tabpanel').getByRole('alert')).toContainText('preview link expired')
  await expectPlayingClip(page, 'clip-1')
  const upload = page.getByRole('button', { name: 'Upload to Shorts', exact: true })
  await expect(upload).toBeEnabled()
  await upload.click()
  await expect(page.getByText(/0\/1 uploaded.*YouTube refused this upload/).first()).toBeVisible()
  expect(uploads).toBe(1)
})

test('Import displays analysis errors and extracted clips on the same tool', async ({ page }) => {
  await mockInputs(page)
  await mockClipPlayback(page)
  let analyses = 0
  let extractedUrl = ''
  await page.route('**/api/studio/import/analyze', async route => {
    analyses += 1
    await route.fulfill({ json: analyses === 1
      ? { ok: false, error: 'No captions available.' }
      : { ok: true, title: 'Brain cleaning', suggested_clips: [
        { start: 5, end: 25, label: 'Brain fact', reason: 'One complete idea' },
      ] } })
  })
  await page.route('**/api/studio/import/extract', async route => {
    extractedUrl = route.request().postDataJSON().url
    await route.fulfill({ json: { ok: true, clips: [{
      label: 'Brain fact', duration: 20, size_mb: 1, path: '/output/import.mp4', asset_id: 'import-result',
    }] } })
  })
  await gotoAuthed(page, '/app/studio?tab=tools&tool=import')
  await page.getByPlaceholder('https://www.youtube.com/watch?v=…').fill('https://www.youtube.com/shorts/WxUMiBqZJTQ')
  await page.getByRole('button', { name: 'Analyze', exact: true }).click()
  await expect(page.getByRole('tabpanel').getByRole('alert')).toContainText('No captions available.')
  await page.getByRole('button', { name: 'Analyze', exact: true }).click()
  await page.getByRole('button', { name: 'Extract Selected (1)' }).click()
  await expect(page.getByRole('link', { name: 'Review Brain fact in Content' })).toHaveAttribute('href', '/app/studio?asset=import-result')
  await expectPlayingClip(page, 'Brain fact')
  expect(extractedUrl).toContain('WxUMiBqZJTQ')
})

test('Brand Kit loads explicit default channel once, saves clears and switches channels', async ({ page }) => {
  await mockInputs(page)
  const gets: string[] = []
  let saveAttempts = 0
  let saved: Record<string, unknown> | null = null
  await page.route('**/api/brand-kit**', async route => {
    if (route.request().method() === 'PUT') {
      if (++saveAttempts === 1) {
        await route.fulfill({ status: 503, json: { detail: 'Temporary save failure' } })
        return
      }
      saved = route.request().postDataJSON()
      await route.fulfill({ json: { ...saved, channel_slug: saved?.channel } })
    } else {
      const channel = new URL(route.request().url()).searchParams.get('channel')
      expect(channel).toBeTruthy()
      gets.push(channel!)
      await route.fulfill({ json: { channel_slug: channel, avatar_url: 'https://example.com/avatar.png', thumbnail_template: 'default' } })
    }
  })
  await page.route('**/api/voices/list', route => route.fulfill({ json: {
    groups: [{ voices: [{ id: 'voice-one', name: 'Narrator' }] }],
  } }))
  await page.route('**/api/channels/*/voice', route => route.fulfill({ json: { ok: true, voice_id: null } }))
  await gotoAuthed(page, '/app/studio?tab=tools&tool=brandkit')
  await expect(page.getByLabel('Avatar URL', { exact: true })).toHaveValue('https://example.com/avatar.png')
  const initialGets = gets.length
  await page.getByLabel('Avatar URL', { exact: true }).fill('')
  await page.getByRole('button', { name: 'Save brand kit', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Temporary save failure')
  await expect(page.getByLabel('Avatar URL', { exact: true })).toHaveValue('')
  await page.getByRole('button', { name: 'Save brand kit', exact: true }).click()
  await expect.poll(() => saved).toMatchObject({ channel: 'mine', avatar_url: '' })
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible()
  expect(gets).toHaveLength(initialGets)
  expect(initialGets).toBeLessThanOrEqual(2) // React StrictMode mounts effects twice in development.
  await page.getByLabel('Destination channel').selectOption('other')
  await expect.poll(() => gets[gets.length - 1]).toBe('other')
  await expect(page).toHaveURL(/tool=brandkit/)
})

for (const role of ['admin', 'user_a'] satisfies E2ERole[]) {
  test(`Brand Kit prerequisites are usable as ${role} without an empty-channel request`, async ({ page }) => {
    test.skip(!hasRole(role), `Missing ${role} test credentials`)
    const invalidCalls: string[] = []
    await page.route('**/api/brand-kit**', async route => {
      const channel = new URL(route.request().url()).searchParams.get('channel')
      if (!channel) invalidCalls.push(route.request().url())
      await route.continue()
    })
    await gotoAuthedAs(page, role, '/app/studio?tab=tools&tool=brandkit')
    const select = page.getByLabel('Destination channel')
    await expect(select).toBeVisible()
    await expect(page.getByText('Choose a connected channel above to load its brand kit.')
      .or(page.getByRole('button', { name: 'Saved', exact: true }))).toBeVisible()
    expect(invalidCalls).toEqual([])
  })
}

test('tools remain readable on mobile and support keyboard tool switching', async ({ page }, testInfo) => {
  await mockInputs(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoAuthed(page, '/app/studio?tab=tools&tool=import')
  const importTab = page.getByRole('tab', { name: /Import & Clip/ })
  await expect(importTab).toHaveAttribute('aria-selected', 'true')
  await importTab.focus()
  await page.keyboard.press('End')
  await expect(page.getByRole('tab', { name: /Thumbnail A\/B/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(/tool=thumbnailAb/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  const panel = await page.getByRole('tabpanel').boundingBox()
  expect(panel?.width).toBeGreaterThan(350)
  const input = page.getByRole('textbox', { name: 'Thumbnail test video ID' })
  await input.scrollIntoViewIfNeeded()
  await expect(input).toBeInViewport()
  const inputBounds = await input.boundingBox()
  expect(inputBounds!.x + inputBounds!.width).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeHidden()
  await page.screenshot({ path: testInfo.outputPath('studio-tools-mobile.png'), fullPage: true })
})

test('all five tools keep their controls inside the panel on desktop and mobile', async ({ page }, testInfo) => {
  await mockInputs(page)
  await page.route('**/api/brand-kit**', route => route.fulfill({ json: {
    channel_slug: 'mine', thumbnail_template: 'default',
  } }))
  await page.route('**/api/voices/list', route => route.fulfill({ json: { groups: [] } }))
  await page.route('**/api/channels/*/voice', route => route.fulfill({ json: { ok: true, voice_id: null } }))
  await gotoAuthed(page, '/app/studio?tab=tools&tool=upload')
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [tool, label] of [
      ['upload', /Upload to YouTube/], ['extract', /Extract Clips/], ['import', /Import & Clip/],
      ['brandkit', /Brand Kit/], ['thumbnailAb', /Thumbnail A\/B/],
    ] as const) {
      await page.getByRole('tab', { name: label }).click()
      const panel = page.getByRole('tabpanel')
      await expect(panel).toBeVisible()
      const controls = panel.locator('input:visible, select:visible, textarea:visible, button:visible')
      for (const control of await controls.all()) {
        const bounds = await control.boundingBox()
        expect(bounds?.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1)
      }
      await panel.scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath(`${tool}-${width}.png`), fullPage: true })
    }
  }
})
