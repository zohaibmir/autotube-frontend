import { expect, test } from '@playwright/test'
import { suggestCaptionTiming, suggestTimingFromTranscript } from '../src/lib/captionTimingSuggestions'

const user = { id: 'studio-fixture', user_id: 'studio-fixture', plan: 'studio', role: 'user', email: 'tester@example.invalid' }

async function setDetailsOpen(root: import('@playwright/test').Page | import('@playwright/test').Locator, label: string) {
  const summary = root.locator('summary').filter({hasText: label})
  if (!await summary.evaluate(node => node.parentElement?.hasAttribute('open'))) await summary.click()
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(account => {
    localStorage.setItem('vidora_access_token', 'fixture-token')
    localStorage.setItem('vidora_refresh_token', 'fixture-refresh')
    localStorage.setItem('vidora_user', JSON.stringify(account))
  }, user)
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/auth/me')) return route.fulfill({ json: user })
    if (path.endsWith('/channels')) return route.fulfill({ json: { channels: [] } })
    if (path.endsWith('/generations')) return route.fulfill({ json: { generations: [] } })
    if (path.endsWith('/readiness')) return route.fulfill({ json: { ready: true, provider: 'kling', model: 'kling-4.0', resolution: '720p' } })
    return route.fulfill({ json: { ok: true } })
  })
})

test('switching accounts in the same tab discards cached channels and cast', async ({page}) => {
  const secondUser = {...user, id: 'second-account', user_id: 'second-account', email: 'second@example.invalid'}
  const secondToken = 'second-account-token'
  let allowChannels!: () => void
  const channelsReady = new Promise<void>(resolve => { allowChannels = resolve })

  await page.route('**/api/auth/login', route => route.fulfill({json: {
    user: secondUser, access_token: secondToken, refresh_token: 'second-refresh',
  }}))
  await page.route('**/api/auth/me', route => route.fulfill({json:
    route.request().headers().authorization === `Bearer ${secondToken}` ? secondUser : user,
  }))
  await page.route(url => url.pathname === '/api/channels', async route => {
    const second = route.request().headers().authorization === `Bearer ${secondToken}`
    if (second) await channelsReady
    return route.fulfill({json: {channels: [
      {slug: 'classroom', name: second ? 'Second classroom' : 'First classroom', is_default: true},
      ...(!second ? [{slug: 'first-private', name: 'First private channel'}] : []),
    ]}})
  })
  await page.route(url => url.pathname === '/api/character-profiles', route => route.fulfill({json: {
    profiles: [{
      id: 1, is_active: true,
      profile_name: route.request().headers().authorization === `Bearer ${secondToken}` ? 'Second cast' : 'First cast',
    }],
  }}))

  await page.goto('/app/kids')
  const channel = page.getByLabel('Channel', {exact: true})
  await expect(channel.getByRole('option', {name: 'First private channel'})).toHaveCount(1)
  await expect(page.getByText('Active cast: First cast.')).toBeVisible()

  await page.getByRole('button', {name: 'Sign out'}).click()
  await page.getByPlaceholder('you@example.com').fill(secondUser.email)
  await page.locator('input[autocomplete="current-password"]').fill('fixture-password')
  await page.getByRole('button', {name: 'Sign in', exact: true}).click()
  await page.getByRole('link', {name: 'Kids Studio', exact: true}).click()

  try {
    await expect(channel).toBeVisible()
    await expect(channel.getByRole('option', {name: 'First private channel'})).toHaveCount(0)
    await expect(page.getByText('Active cast: First cast.')).toHaveCount(0)
  } finally {
    allowChannels()
  }

  await expect(channel.getByRole('option', {name: 'Second classroom'})).toHaveCount(1)
  await expect(page.getByText('Active cast: Second cast.')).toBeVisible()
  await page.getByRole('button', {name: 'Characters', exact: true}).click()
  await expect(page.getByText('Second cast', {exact: true})).toBeVisible()
  await expect(page.getByText('First cast', {exact: true})).toHaveCount(0)
})

test('a deleted saved project returns to setup and is forgotten', async ({page}) => {
  const storageKey = `vidora.animation.generation.${user.id}`
  await page.addInitScript(key => {
    if (sessionStorage.getItem('seeded-missing-project')) return
    localStorage.setItem(key, 'missing')
    sessionStorage.setItem('seeded-missing-project', 'true')
  }, storageKey)
  await page.route('**/api/promo/animated/generation/missing', route =>
    route.fulfill({status: 404, json: {detail: 'Generation not found'}}))

  await page.goto('/app/kids')
  await expect(page.getByRole('alert')).toContainText('This project could not be found')
  await expect(page.getByLabel('Video title')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), storageKey)).toBeNull()
  await page.reload()
  await expect(page.getByLabel('Video title')).toBeVisible()
})

test('a cancelled storyboard stays closed when its outstanding poll completes', async ({page}) => {
  await page.addInitScript(id => localStorage.setItem(`vidora.animation.generation.${id}`, 'pending'), user.id)
  let releasePoll!: () => void
  const ready = new Promise<void>(resolve => { releasePoll = resolve })
  await page.route('**/api/promo/animated/generation/pending', async route => {
    await ready
    await route.fulfill({json: {status: 'prompts_ready', title: 'Cancelled storyboard'}})
  })
  const polling = page.waitForRequest('**/api/promo/animated/generation/pending')
  await page.goto('/app/kids')
  await polling
  try {
    await page.getByRole('button', {name: 'Cancel', exact: true}).click()
  } finally { releasePoll() }
  await expect(page.getByLabel('Video title')).toBeVisible()
  await expect(page.getByText('Cancelled storyboard', {exact: true})).toHaveCount(0)
})

test('a known verse keeps its format and words across refresh and tab changes', async ({ page }) => {
  await page.goto('/app/kids')
  await expect(page.getByLabel('Video format')).toHaveValue('16:9')
  await page.getByLabel('Video format').selectOption('9:16')
  await page.getByRole('button', {name: 'Create a song'}).click()
  await expect(page.getByRole('button', {name: 'Create a song'})).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Song lyrics').selectOption('Twinkle, Twinkle, Little Star')
  const verse = await page.getByLabel('Confirm the words to sing').inputValue()
  await page.reload()
  await page.getByRole('button', { name: 'Characters', exact: true }).click()
  await page.getByRole('button', { name: 'Video', exact: true }).click()
  await expect(page.getByLabel('Video format')).toHaveValue('9:16')
  await expect(page.getByLabel('Confirm the words to sing')).toHaveValue(verse)
  await page.route('**/api/promo/animated/generate', route => route.fulfill({ json: { ok: true, gen_id: 'private-test' } }))
  const submitted = page.waitForRequest(request => request.url().endsWith('/api/promo/animated/generate'))
  await page.getByRole('button', { name: 'Create storyboard' }).click()
  expect((await submitted).postDataJSON()).toMatchObject({ aspect_ratio: '9:16', purpose: 'rhyme', locked_lyrics: verse })
})

test('add a character to the active cast and return to the same song brief', async ({page}) => {
  const channel = {slug: 'classroom', name: 'Classroom', is_default: true}
  let savedProfile: {id: number; profile_name: string; is_active: boolean; kling_voice_id: string} | undefined
  await page.route('**/api/channels', r => r.fulfill({json: {channels: [channel]}}))
  await page.route(url => url.pathname === '/api/character-profiles', route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({
        channel_slug: 'classroom', profile_name: 'Ayra', set_active: true,
      })
      savedProfile = {id: 14, profile_name: 'Ayra', is_active: true, kling_voice_id: 'ayra-voice'}
      return route.fulfill({json: savedProfile})
    }
    return route.fulfill({json: {profiles: savedProfile ? [savedProfile] : []}})
  })
  await page.route('**/character-profiles/kling-voices', r => r.fulfill({json: {
    voices: [{voice_id: 'ayra-voice', name: 'Ayra', preview_url: '/test/ayra-sample.mp3', source: 'preset'}],
  }}))
  await page.setViewportSize({width: 390, height: 844})
  await page.goto('/app/kids')
  await expect(page.getByRole('button', {name: 'Check provider'})).toBeHidden()
  await page.getByRole('button', {name: 'Create a song'}).click()
  await page.getByLabel('Video title').fill('A school sing-along')
  await page.getByRole('button', {name: 'Add character to cast'}).click()
  await page.getByPlaceholder('e.g. Ayra', {exact: true}).fill('Ayra')
  await page.getByRole('button', {name: 'Create Character', exact: true}).click()
  await expect(page.getByLabel('Video title')).toHaveValue('A school sing-along')
  await expect(page.getByRole('button', {name: 'Create a song'})).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Active cast: Ayra.')).toBeVisible()
  await expect(page.getByLabel('Voice preview for Ayra')).toHaveAttribute('src', '/test/ayra-sample.mp3')
  await page.getByRole('button', {name: 'Ayra for Ayra'}).click()
  await expect(page.getByPlaceholder('e.g. Ayra', {exact: true})).toHaveValue('Ayra')
  await page.getByRole('button', {name: 'Close character editor', exact: true}).click()
  await expect(page.getByLabel('Video title')).toHaveValue('A school sing-along')
  await page.getByText('Render settings', {exact: true}).click()
  await expect(page.getByRole('button', {name: 'Check provider'})).toBeVisible()
  await page.getByRole('button', {name: /^Song \/ Music/}).click()
  await expect(page.getByText('Audio comes from the song soundtrack.', {exact: false})).toBeVisible()
  await expect(page.getByLabel('Voice preview for Ayra')).toHaveCount(0)
})

test('reopen a draft, add a scene and get the updated quote before rendering', async ({ page }) => {
  const segments = [{ segment_number: 1, duration_seconds: 5, narration: 'Hi!', visual_keyword: 'Ayra walks into school.' }]
  const board = () => ({ status: 'prompts_ready', title: 'The empty seat', purpose: 'movie', audio_mode: 'native',
    aspect_ratio: '16:9', suno_prompt: segments.map(scene => scene.narration).join('\n'), kling_prompt: { segments } })
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({ json: {
    generations: [{ gen_id: 'school', title: 'The empty seat', status: 'prompts_ready', purpose: 'movie', episode_number: 1 }],
  } }))
  await page.route('**/api/promo/animated/generation/school', route => route.fulfill({ json: board() }))
  await page.route('**/api/promo/animated/quality', route => route.fulfill({ json: {
    ready: true, scenes: [], blockers: [], warnings: [], score: 100, duration_seconds: 5,
  } }))
  await page.route('**/api/promo/animated/quote', route => route.fulfill({ json: {
    credits: segments.length * 10, clips: segments.length, byok_providers: [], resolutions_allowed: ['720p'],
    resolution: '720p', credits_by_resolution: { '720p': 10, '1080p': 20 },
  } }))
  await page.route('**/api/promo/animated/generation/school/scenes', route => {
    const body = route.request().postDataJSON()
    expect(body.expected_count).toBe(1)
    segments.push({ segment_number: 2, duration_seconds: 5, narration: body.narration, visual_keyword: body.visual })
    return route.fulfill({ json: board() })
  })
  await page.goto('/app/kids')
  await page.getByRole('button', { name: 'Resume episode' }).click()
  await page.getByText('Add scene to this draft').click()
  await page.getByLabel('Line', { exact: true }).fill('Sit with me.')
  await page.getByLabel('Visible action', { exact: true }).fill('Ayra lifts her bag off the chair.')
  const repriced = page.waitForResponse(response => response.url().endsWith('/animated/quote') && segments.length === 2)
  await page.getByRole('button', { name: 'Add five-second scene and update quote' }).click()
  expect((await (await repriced).json()).credits).toBe(20)
  await expect(page.getByText('2 animation segments')).toBeVisible()
})

test('add a saved character to an existing song shot without rewriting it', async ({page}) => {
  const shot = {segment_number: 1, duration_seconds: 5, narration: 'Wheels on the bus',
    speaker: 'Cap', visual_keyword: 'Cap drives the bus.'}
  let attached = false
  let visible = false
  const board = () => ({status: 'prompts_ready', title: 'The bus', purpose: 'rhyme', audio_mode: 'native',
    channel: 'school', character_profile_names: attached ? ['Ayra'] : [],
    kling_prompt: {segments: [{...shot, visible_cast: visible ? ['Ayra'] : []}]},
  })
  await page.route('**/api/channels', r => r.fulfill({json: {channels: [{slug: 'school', name: 'School'}]}}))
  await page.route('**/api/character-profiles?**', r => r.fulfill({json: {
    profiles: [{id: 7, profile_name: 'Ayra', is_active: false}],
  }}))
  await page.route('**/api/promo/animated/generations?**', r => r.fulfill({json: {
    generations: [{gen_id: 'bus', title: 'The bus', status: 'prompts_ready', purpose: 'rhyme'}],
  }}))
  await page.route('**/api/promo/animated/generation/bus', r => r.fulfill({json: board()}))
  await page.route('**/api/promo/animated/quality', r => r.fulfill({json: {
    ready: true, scenes: [], blockers: [], warnings: [], score: 100,
  }}))
  await page.route('**/api/promo/animated/quote', r => r.fulfill({json: {
    credits: 10, clips: 1, picks: [0], byok_providers: [], resolutions_allowed: ['720p'],
    resolution: '720p', credits_by_resolution: {'720p': 10},
  }}))
  await page.route('**/bus/song-cast', r => {
    expect(r.request().postDataJSON()).toEqual({channel: 'school', profile_id: 7, scene_number: 1})
    attached = true
    visible = true
    return r.fulfill({json: board()})
  })
  await page.route('**/api/promo/animated/scene', route => {
    expect(route.request().postDataJSON().visible_cast).toEqual([])
    visible = false
    return route.fulfill({json: {scene: board().kling_prompt.segments[0]}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: 'Resume song'}).click()
  await page.getByText('Add saved characters', {exact: true}).click()
  await page.getByRole('combobox', {name: 'Saved character', exact: true}).selectOption('7')
  const quote = page.waitForResponse(r => r.url().endsWith('/animated/quote') && attached)
  await page.getByRole('button', {name: 'Add to shot'}).click()
  await quote
  await expect(page.getByText('Ayra added to scene 1.')).toBeVisible()
  await expect(page.getByRole('checkbox', {name: 'Ayra', exact: true})).toBeChecked()
  await page.getByRole('checkbox', {name: 'Ayra', exact: true}).uncheck()
  await expect(page.getByRole('checkbox', {name: 'Ayra', exact: true})).not.toBeChecked()
  await expect(page.getByRole('textbox', {name: 'What is on screen'})).toHaveValue('Cap drives the bus.')
})

for (const purpose of ['movie', 'rhyme']) {
test(`compare and apply a scene correction to a ${purpose}`, async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('shot.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-c:v', 'libx264', '-an', fixture])
  const media = readFileSync(fixture)
  const gen = {status: 'media_ready', title: 'School day', audio_mode: purpose === 'rhyme' ? 'music' : 'native', purpose,
    caption_versions: {'original.mp4': {revision: 1, cues: [{start: .2, end: 1, text: 'Sit here.'}]}},
    result: {video: {path: 'original.mp4'}, native_video: {path: purpose === 'rhyme' ? 'other.mp4' : 'original.mp4'}, scene_takes: [{index: 0}]}}
  const note = {id: 'review', lock_recording: purpose === 'rhyme', index: 0, credits: 12, direction: 'Ayra speaks softly', source: 'original.mp4', time: purpose === 'rhyme' ? .6 : 0}
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({json: {
    generations: [{gen_id: 'episode', title: gen.title, status: gen.status, purpose: gen.purpose}],
  }}))
  await page.route('**/api/promo/animated/generation/episode', route => route.fulfill({json: gen}))
  await page.route('**/api/promo/animated/generation/alternate', route => route.fulfill({json: {
    ...gen, correction_of: 'episode', result: {video: {path: 'alternate.mp4'}},
  }}))
  await page.route(url => url.pathname.endsWith('/preview'), r => r.fulfill({body: media, contentType: 'video/mp4'}))
  await page.route('**/episode/corrections', route => {
    expect(route.request().postDataJSON()).toMatchObject({source_version: 'original.mp4', direction: note.direction, lock_recording: note.lock_recording})
    expect(route.request().postDataJSON().time).toBeCloseTo(note.time, 2)
    return route.fulfill({json: note})
  })
  await page.route('**/episode/corrections/review/render', route => route.fulfill({json: {...note, candidate: 'take.mp4'}}))
  await page.route('**/episode/corrections/review/apply', route => route.fulfill({json: {gen_id: 'alternate'}}))
  await page.goto('/app/kids')
  await page.getByRole('button', {name: purpose === 'rhyme' ? /Open song/ : /Open episode/}).click()
  if (purpose === 'rhyme') {
    await setDetailsOpen(page, 'Time captions to the recording')
    await page.getByRole('button', {name: 'Fix this moment, line 1'}).click()
    await expect(page.getByLabel(/Pause the preview/)).toBeFocused()
    await expect(page.getByLabel('Lock this recording for the visual correction')).toBeChecked()
  } else {
    await page.getByText('Correct one scene').click()
  }
  await page.getByLabel(/Pause the preview/).fill(note.direction)
  await page.getByRole('button', {name: /Save note at playhead/}).click()
  await page.getByRole('button', {name: 'Generate replacement · 12 credits'}).click()
  await expect(page.getByText('Original take', {exact: true})).toBeVisible()
  await expect(page.getByText('Replacement take', {exact: true})).toBeVisible()
  await page.getByRole('button', {name: /Use replacement in a new private cut/}).click()
  await expect(page.getByRole('button', {name: 'Open the original cut'})).toBeVisible()
  await expect.poll(() => page.locator('video').first().evaluate((node: HTMLVideoElement) => node.currentTime)).toBeCloseTo(note.time, 2)
})
}

test('repair an older song with an uploaded MP4 and reopen the same moment', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('old-song.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-c:v', 'libx264', '-an', fixture])
  const media = readFileSync(fixture)
  const generation = (path: string) => ({title: 'An older song', status: 'media_ready', purpose: 'rhyme',
    result: {video: {path}}})
  await page.route('**/api/promo/animated/generations?**', r => r.fulfill({json: {generations: [
    {gen_id: 'old', title: 'An older song', status: 'media_ready', purpose: 'rhyme'},
  ]}}))
  await page.route('**/api/promo/animated/generation/old', r => r.fulfill({json: generation('old.mp4')}))
  await page.route('**/api/promo/animated/generation/repaired', r => r.fulfill({json: {
    ...generation('repaired.mp4'), correction_of: 'old',
  }}))
  await page.route(url => url.pathname.endsWith('/preview'), r => r.fulfill({body: media, contentType: 'video/mp4'}))
  await page.route('**/old/shot-timeline?**', r => r.fulfill({json: {shots: []}}))
  await page.route('**/old/picture-repair', route => {
    const body = route.request().postData() || ''
    expect(body).toContain('name="source_version"')
    expect(body).toContain('old.mp4')
    expect(body).toContain('name="replacement"; filename="old-song.mp4"')
    expect(body).toContain('0.4')
    return route.fulfill({json: {gen_id: 'repaired'}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open song/}).click()
  await page.getByText('Review or repair a time range', {exact: true}).click()
  await page.getByRole('spinbutton', {name: 'Review start (seconds)'}).fill('0.4')
  await page.getByRole('spinbutton', {name: 'Review end (seconds)'}).fill('1.5')
  await page.getByLabel('Replacement MP4').setInputFiles(fixture)
  await page.getByRole('button', {name: 'Save new private cut'}).click()
  await expect(page.getByRole('button', {name: 'Open the original cut'})).toBeVisible()
  await expect.poll(() => page.locator('video').first().evaluate((player: HTMLVideoElement) => player.currentTime)).toBeCloseTo(0.4, 2)
})

test('review two neighboring movie shots and reopen the remembered shot', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('movie-review.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=4',
    '-c:v', 'libx264', '-an', fixture])
  const media = readFileSync(fixture)
  const source = 'movie-preview.mp4'
  let savedShots = true
  await page.route('**/api/promo/animated/generations?**', r => r.fulfill({json: {generations: [
    {gen_id: 'movie', title: 'The empty seat', status: 'media_ready', purpose: 'movie'},
  ]}}))
  await page.route('**/api/promo/animated/generation/movie', r => r.fulfill({json: {
    status: 'media_ready', title: 'The empty seat', purpose: 'movie', aspect_ratio: '16:9', result: {video: {path: source}},
    kling_prompt: {segments: [{narration: 'Come in.'}, {narration: 'Skipped shot'}, {narration: 'Sit here.'}, {narration: 'Thank you.'}]},
  }}))
  await page.route('**/movie/preview', r => r.fulfill({body: media, contentType: 'video/mp4'}))
  await page.route('**/movie/shot-timeline?**', route => {
    expect(new URL(route.request().url()).searchParams.get('source_version')).toBe(source)
    return route.fulfill({json: {shots: savedShots ? [
      {scene_index: 0, start: 0, end: 1.1},
      {scene_index: 2, start: 1.1, end: 2.3},
      {scene_index: 3, start: 2.3, end: 4},
    ] : []}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open episode/}).click()
  await page.getByText('Review shot transitions', {exact: true}).click()
  const shots = page.getByRole('combobox', {name: 'Shot to review'})
  await expect(shots.getByRole('option', {name: /Scene 3.*Sit here/})).toBeAttached()
  await expect(shots.getByRole('option', {name: /Skipped shot/})).toHaveCount(0)
  await shots.selectOption('1')
  const player = page.locator('video').first()
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.currentTime)).toBeCloseTo(1.1, 2)
  await page.getByRole('button', {name: 'Play with previous shot'}).click()
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.paused ? media.currentTime : -1)).toBeCloseTo(2.3, 2)
  await page.reload()
  await expect(shots).toHaveValue('1')
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.currentTime)).toBeCloseTo(1.1, 2)
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.paused)).toBe(true)
  await page.getByRole('button', {name: 'Make a reel of this transition'}).click()
  await expect(page.getByRole('spinbutton', {name: 'Start (seconds)', exact: true})).toHaveValue('1.1')
  await expect(page.getByRole('spinbutton', {name: 'End (seconds)', exact: true})).toHaveValue('4')
  await page.getByRole('combobox', {name: 'Opening crop'}).selectOption('fit')
  await expect(page.getByText('Keeps the entire widescreen shot', {exact: false})).toBeVisible()
  await expect(page.getByRole('button', {name: 'Add crop change at widescreen playhead'})).toHaveCount(0)
  savedShots = false
  await page.reload()
  await page.getByRole('navigation', {name: 'Studio workspaces'}).getByRole('button', {name: /^Review/}).click()
  await page.getByRole('spinbutton', {name: 'Review start (seconds)'}).fill('0.4')
  await page.getByRole('spinbutton', {name: 'Review end (seconds)'}).fill('1.7')
  await page.getByRole('button', {name: 'Play review range'}).click()
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.paused ? media.currentTime : -1)).toBeCloseTo(1.7, 2)
  await page.getByRole('button', {name: 'Make a reel of this range'}).click()
  await expect(page.getByRole('spinbutton', {name: 'Start (seconds)', exact: true})).toHaveValue('0.4')
  await expect(page.getByRole('spinbutton', {name: 'End (seconds)', exact: true})).toHaveValue('1.7')
})

test('approve episode facts and reuse them after reopening without a local sequel draft', async ({page}) => {
  const source = 'episode-one.mp4'
  const facts = 'Ayra saves Arham a seat by the window.'
  let cards: Record<string, unknown>[] = []
  let summaries: Record<string, {text: string; revision: number}> = {}
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({json: {generations: [
    {gen_id: 'school', title: 'The empty seat', status: 'media_ready', purpose: 'movie'},
  ]}}))
  await page.route('**/api/promo/animated/generation/school', route => route.fulfill({json: {
    status: 'media_ready', purpose: 'movie', title: 'The empty seat', approved_cut: source,
    character_profile: {profile_name: 'Ayra', kling_voice_id: 'ayra-kling'}, series_card_versions: {[source]: cards},
    story_summaries: summaries, result: {video: {path: source}}, kling_prompt: {segments: [
      {visual_keyword: 'Ayra moves her bag off the chair.', narration: 'Sit here.'},
    ]},
  }}))
  await page.route('**/school/series-card', route => {
    const body = route.request().postDataJSON()
    expect(body.cast).toMatchObject([{name: 'Ayra', outfit: 'Yellow sweater', height: '', personality: '',
      pronunciation: 'EYE-rah', pronunciation_audio: expect.stringMatching(/^data:audio\/wav;base64,/)}])
    expect(body.setting_artwork).toMatch(/^data:image\/png;base64,/)
    cards = [{revision: 1, generation_id: 'school', source_version: source, setting: body.setting,
      setting_artwork: body.setting_artwork, cast: body.cast}]
    return route.fulfill({json: cards[0]})
  })
  await page.route('**/school/story-summary', async route => {
    expect(route.request().postDataJSON()).toEqual({source_version: source, revision: 0, text: facts})
    summaries = {[source]: {text: facts, revision: 1}}
    await route.fulfill({json: summaries[source]})
  })
  let savedBrief: {key: string; title: string; idea: string; setting: string} | null = null
  await page.route('**/school/sequel-brief**', route => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      expect(body).toMatchObject({source_version: source, version: savedBrief ? 'v1' : '', title: 'The missing lunchbox',
        idea: 'Find the lunchbox under the chair.', setting: savedBrief ? 'School library' : ''})
      savedBrief = {key: body.draft_key, title: body.title, idea: body.idea, setting: body.setting}
    }
    return route.fulfill({json: {version: savedBrief ? 'v1' : '', brief: savedBrief}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open episode/}).click()
  await page.getByRole('button', {name: /^Series /}).click()
  await expect(page.getByLabel('Episode summary', {exact: true})).toHaveValue('Ayra moves her bag off the chair.')
  await page.getByLabel('Episode summary', {exact: true}).fill(facts)
  await page.getByRole('button', {name: 'Approve episode summary'}).click()
  await expect(page.getByText('Approved for this cut.', {exact: false})).toBeVisible()
  await page.getByText('Series card', {exact: true}).click()
  await page.getByLabel('Recurring setting').fill('Green classroom')
  await page.getByLabel('Usual outfit').fill('Yellow sweater')
  await page.getByLabel('Setting reference image (optional)').setInputFiles({
    name: 'classroom.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA24AAAAASUVORK5CYII=', 'base64'),
  })
  await expect(page.getByAltText('Recurring setting reference')).toBeVisible()
  await page.getByLabel('Name pronunciation (optional)').fill('EYE-rah')
  await page.getByLabel('Pronunciation sample (optional)').setInputFiles({
    name: 'name.wav', mimeType: 'audio/wav',
    buffer: Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex'),
  })
  await expect(page.getByLabel('Ayra pronunciation sample')).toBeVisible()
  await page.getByRole('button', {name: 'Confirm series card'}).click()
  await expect(page.getByText('Series card · version 1')).toBeVisible()
  await page.getByText('Create next episode', {exact: true}).click()
  await page.getByLabel('Next episode title').fill('The missing lunchbox')
  await page.getByLabel('What happens next?').fill('Find the lunchbox under the chair.')
  await page.getByRole('button', {name: 'Save brief to account'}).click()
  await expect(page.getByText(/You can reopen this brief on another device/)).toBeVisible()
  await page.getByLabel('Setting for this episode (optional)').fill('School library')
  await page.getByRole('button', {name: 'Replace saved brief'}).click()
  await expect(page.getByText(/You can reopen this brief on another device/)).toBeVisible()
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('vidora.sequel.') || key.startsWith('vidora.animation.generation.')) localStorage.removeItem(key) })
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({json: {generations: []}}))
  await page.route(url => url.pathname.endsWith('/animated/series'), route => {
    const params = new URL(route.request().url()).searchParams
    if (params.get('series_id') === 'school') {
      return route.fulfill({json: {episodes: [
        {gen_id: 'school', title: 'The empty seat', status: 'media_ready', episode_number: 1, approved: true, recap: facts},
        {gen_id: 'later-draft', title: 'A rainy day', status: 'prompts_ready', episode_number: 2, approved: false},
      ], latest_approved_id: 'school'}})
    }
    const older = params.get('offset') === '20'
    return route.fulfill({json: {
      series: older ? [{gen_id: 'school', title: 'The empty seat'}] : [{gen_id: 'new', title: 'A new series'}],
      previous_offset: older ? 0 : null, next_offset: older ? null : 20,
    }})
  })
  await page.reload()
  await page.getByText('Continue a story series', {exact: true}).click()
  await page.getByRole('button', {name: 'More series'}).click()
  await page.getByRole('button', {name: 'The empty seat', exact: true}).click()
  await expect(page.getByRole('list', {name: 'Episodes'}).getByText('Storyboard draft')).toBeVisible()
  await expect(page.getByText(facts, {exact: true})).toBeVisible()
  await page.getByRole('button', {name: 'Continue series'}).click()
  await expect(page.getByLabel('Next episode title')).toBeFocused()
  await expect(page.getByLabel('Episode summary', {exact: true})).toHaveValue(facts)
  await page.getByText('Series card · version 1').click()
  await expect(page.getByLabel('Usual outfit')).toHaveValue('Yellow sweater')
  await expect(page.getByLabel('Name pronunciation (optional)')).toHaveValue('EYE-rah')
  await expect(page.getByAltText('Recurring setting reference')).toBeVisible()
  await expect(page.getByLabel('Ayra pronunciation sample')).toBeVisible()
  await expect(page.getByLabel('Next episode title')).toHaveValue('The missing lunchbox')
  await expect(page.getByLabel('What happens next?')).toHaveValue('Find the lunchbox under the chair.')
  await expect(page.getByLabel('Setting for this episode (optional)')).toHaveValue('School library')
  await page.route('**/api/promo/animated/generate', route => route.fulfill({json: {gen_id: 'episode-two'}}))
  const submitted = page.waitForRequest(request => request.url().endsWith('/animated/generate'))
  await page.getByRole('button', {name: 'Prepare 20-second storyboard'}).click()
  const body = (await submitted).postDataJSON()
  expect(body).toMatchObject({predecessor_id: 'school', predecessor_version: source, summary_revision: 1, series_card_revision: 1, episode_setting: 'School library'})
  expect(body.draft_key).toBe((savedBrief as {key: string} | null)?.key)
  expect(body.previous_ending).toBeUndefined()
})

test('review, reopen and publish a saved portrait with recoverable attachments', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const source = 'wide-master.mp4'
  const fixture = testInfo.outputPath('widescreen.webm')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-c:v', 'libvpx', '-an', fixture])
  const media = readFileSync(fixture)
  const entry = {id: 'portrait', start_seconds: 0.24, end_seconds: 1.6, framing: 'left', changes: [{time: 1, framing: 'right'}],
    captions: 'top', caption_revision: 1, created_at: '2026-01-01T10:00:00Z'}
  let uploadCount = 0
  let receipt: Record<string, unknown> = {status: 'ready'}
  let portraitCover = ''
  await page.route('**/api/channels', r => r.fulfill({json: {channels: [{slug: 'classroom', name: 'Classroom channel'}]}}))
  await page.route('**/portrait/publication?**', r => r.fulfill({json: {
    publication: receipt, cover: portraitCover || null, cover_revision: portraitCover ? 'cover-v1' : '',
  }}))
  await page.route('**/portrait/cover?**', r => {
    portraitCover = r.request().postDataJSON().image
    return r.fulfill({json: {cover_revision: 'cover-v1'}})
  })
  await page.route('**/portrait/publish?**', r => {
    expect(r.request().postDataJSON()).toMatchObject({title: 'School excerpt', channel: 'classroom',
      visibility: 'private', made_for_kids: true, caption_language: 'sv', include_captions: true, cover_revision: 'cover-v1'})
    uploadCount++
    receipt = {status: 'published', channel: 'classroom', visibility: 'private', video_id: 'fixture1234',
      cover: {status: 'failed', message: 'Upload the cover in Studio.'}, captions: {status: 'failed', message: 'Reconnect captions.'}}
    return r.fulfill({json: receipt})
  })
  await page.route('**/portrait/retry-attachments?**', r => {
    receipt = {...receipt, cover: {status: 'delivered'}, captions: {status: 'delivered', track_id: 'track1'}}
    return r.fulfill({json: receipt})
  })
  let saved = false
  let cover = ''
  await page.route('**/api/promo/animated/generations?**', r => r.fulfill({json: {generations: [
    {gen_id: 'wide', title: 'School', status: 'media_ready', purpose: 'movie'},
  ]}}))
  await page.route('**/api/promo/animated/generation/wide', r => r.fulfill({json: {
    title: 'School', status: 'media_ready', purpose: 'movie', aspect_ratio: '16:9', result: {video: {path: source}},
    caption_versions: {[source]: {revision: 1, cues: [{start: entry.start_seconds, end: entry.end_seconds, text: 'Hello!'}]}},
  }}))
  await page.route('**/wide/preview', r => r.fulfill({contentType: 'video/webm', body: media}))
  await page.route('**/wide/cover?**', r => {
    if (r.request().method() === 'PUT') cover = r.request().postDataJSON().image
    return r.fulfill({json: {image: cover || null}})
  })
  await page.route(url => url.pathname.endsWith('/wide/portrait-exports'), r => {
    if (r.request().method() === 'POST') {
      expect(r.request().postDataJSON()).toMatchObject({source_version: source,
        start_seconds: entry.start_seconds, end_seconds: entry.end_seconds, changes: entry.changes,
        captions: 'top', caption_revision: 1, framing: 'left'})
      saved = true
      return r.fulfill({json: entry})
    }
    return r.fulfill({json: saved ? [entry] : []})
  })
  await page.route('**/portrait-exports/portrait/video?**', r => r.fulfill({contentType: 'video/webm', body: media}))
  await page.route('**/portrait-exports/portrait/captions?**', r => r.fulfill({contentType: 'text/vtt', body: 'WEBVTT\n\n00:00:00.000 --> 00:00:01.360 line:10%\nHello!\n'}))
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open episode/}).click()
  const master = page.locator('video').first()
  async function seek(time: number) {
    await master.evaluate(async (node: HTMLVideoElement, t) => {
      await new Promise<void>(resolve => {
        node.addEventListener('seeked', () => resolve(), {once: true})
        node.currentTime = t
      })
    }, time)
  }
  await setDetailsOpen(page, 'Time captions to the recording')
  const makeReel = page.getByRole('button', {name: 'Make a reel from this line, line 1'})
  await seek(0.65)
  await page.getByRole('button', {name: 'Set line 1 end from playhead'}).click()
  await expect(page.getByRole('spinbutton', {name: 'Line 1 end'})).toHaveValue('0.65')
  await expect(makeReel).toBeDisabled()
  await seek(1)
  await page.getByRole('button', {name: 'Play line 1', exact: true}).click()
  await expect.poll(() => master.evaluate((node: HTMLVideoElement) => node.paused ? node.currentTime : -1)).toBeCloseTo(0.65, 2)
  await page.reload()
  await page.getByRole('button', {name: /^Clips & cover /}).click()
  await expect(page.getByText('Make a vertical version', {exact: false})).toBeVisible()
  await setDetailsOpen(page, 'Create cover')
  await seek(.2)
  await page.getByRole('button', {name: 'Use current frame'}).click()
  const firstCover = await page.getByAltText('Selected cover').getAttribute('src')
  await seek(1)
  await page.getByRole('button', {name: 'Use current frame'}).click()
  await page.getByRole('button', {name: 'Frame at 0.2s', exact: true}).click()
  await page.getByRole('button', {name: 'Save cover for upload'}).click()
  await expect(page.getByRole('button', {name: 'Cover saved'})).toBeVisible()
  expect(cover).toBe(firstCover)
  await page.getByRole('button', {name: 'Compare suggested frames'}).click()
  for (const label of ['Opening', 'Middle', 'Ending']) {
    await expect(page.getByRole('button', {name: new RegExp(`^${label} ·`)})).toBeVisible()
  }
  await page.getByRole('button', {name: /^Review /}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  await makeReel.click()
  await expect(page.getByRole('spinbutton', {name: 'Start (seconds)', exact: true})).toBeFocused()
  await expect(page.getByRole('spinbutton', {name: 'Start (seconds)', exact: true})).toHaveValue('0.24')
  await expect(page.getByRole('spinbutton', {name: 'End (seconds)', exact: true})).toHaveValue('1.6')
  await expect(page.getByRole('combobox', {name: 'Caption track', exact: true})).toHaveValue('bottom')
  await seek(1)
  await page.getByLabel('Opening crop').selectOption('left')
  await page.getByRole('button', {name: 'Add crop change at widescreen playhead'}).click()
  await page.getByLabel('Crop at 1s').selectOption('right')
  await page.getByRole('combobox', {name: 'Caption track', exact: true}).selectOption('top')
  await page.getByRole('button', {name: 'Save and preview vertical clip'}).click()
  await expect(page.getByRole('link', {name: 'Download caption track'})).toBeVisible()
  await page.reload()
  await page.getByRole('button', {name: /^Clips & cover /}).click()
  await setDetailsOpen(page, 'Make a vertical version')
  await page.getByRole('combobox', {name: 'Saved vertical clips'}).selectOption('portrait')
  await expect(page.getByLabel('Opening crop')).toHaveValue('left')
  await expect(page.getByRole('link', {name: 'Download vertical clip'})).toBeVisible()
  await page.setViewportSize({width: 390, height: 844})
  expect(await page.locator('main').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  const panel = page.getByRole('region', {name: 'YouTube publication'})
  await page.getByLabel('Opening crop').selectOption('center')
  await expect(page.getByText('This preview shows the saved clip.', {exact: false})).toBeVisible()
  await expect(panel).toHaveCount(0)
  await page.getByLabel('Opening crop').selectOption('left')
  await expect(panel.getByRole('combobox', {name: 'Clip visibility'})).toHaveValue('private')
  await panel.getByLabel('Clip title').fill('School excerpt')
  await panel.getByRole('combobox', {name: 'Caption language'}).selectOption('sv')
  await setDetailsOpen(panel, 'Create cover')
  const portraitPlayer = page.locator('video').nth(1)
  await portraitPlayer.evaluate(async (node: HTMLVideoElement) => {
    await new Promise<void>(resolve => {
      node.addEventListener('seeked', () => resolve(), {once: true})
      node.currentTime = .3
    })
  })
  await panel.getByRole('button', {name: 'Use current frame'}).click()
  await panel.getByRole('button', {name: 'Save cover for upload'}).click()
  await expect(panel.getByAltText('Cover selected for this portrait upload')).toBeVisible()
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await panel.getByRole('button', {name: 'Upload private clip'}).click()
  await expect(panel.getByRole('link', {name: 'View performance'})).toHaveAttribute('href', '/app/analytics?channel=classroom&video=fixture1234')
  await expect(panel.getByRole('link', {name: 'Open vertical clip on YouTube'})).toHaveAttribute('href', /fixture1234$/)
  await expect(panel.getByRole('link', {name: 'Download saved cover'})).toHaveAttribute('href', portraitCover)
  await expect(panel.getByRole('link', {name: 'Open clip in YouTube Studio'})).toHaveAttribute('href', 'https://studio.youtube.com/video/fixture1234/edit')
  await panel.getByRole('button', {name: 'Retry remaining attachments'}).click()
  await expect(panel.getByText('Captions · delivered')).toBeVisible()
  await expect(panel.getByRole('button', {name: 'Upload private clip'})).toHaveCount(0)
  expect(uploadCount).toBe(1)
  await page.route('**/api/analytics/animation-source/fixture1234', route => route.fulfill({json: {
    source: {kind: 'portrait', generation_id: 'wide', asset_id: 'portrait'},
  }}))
  await page.goto('/app/analytics?source=fixture1234')
  await expect(page).toHaveURL(/\/app\/kids\?project=wide&portrait=portrait$/)
  await expect(page.getByRole('combobox', {name: 'Saved vertical clips'})).toHaveValue('portrait')
  await expect(panel.getByText('Captions · delivered')).toBeVisible()
})

test('a reel reopens from the library with its approved cover on mobile', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('reel.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=90x160:rate=10:duration=2',
    '-c:v', 'libx264', fixture])
  const source = '/api/shorts/jobs/retained/preview/0'
  let cover: string | null = null
  await page.route('**/api/shorts/list', route => route.fulfill({json: {
    shorts: [{job_id: 'retained', clips: [source], count: 1, status: 'ready'}],
  }}))
  await page.route('**/api/shorts/status?job_id=retained', route => route.fulfill({json: {status: 'ready', paths: [source]}}))
  await page.route('**' + source, route => route.fulfill({body: readFileSync(fixture), contentType: 'video/mp4'}))
  await page.route('**' + source + '/cover', route => {
    if (route.request().method() === 'PUT') cover = route.request().postDataJSON().image
    return route.fulfill({json: {image: cover}})
  })
  await page.setViewportSize({width: 390, height: 844})
  await page.goto('/app/shorts')
  const open = page.getByRole('button', {name: 'Review clips and covers'})
  await open.click()
  const creator = page.getByRole('region', {name: 'Animated Short creator'})
  await expect(creator).toBeFocused()
  await creator.locator('video').evaluate(async (video: HTMLVideoElement) => { await video.play(); video.pause() })
  await setDetailsOpen(creator, 'Create cover')
  await creator.getByRole('button', {name: 'Use current frame'}).click()
  await creator.getByRole('button', {name: 'Save cover for upload'}).click()
  await expect(creator.getByRole('button', {name: 'Cover saved'})).toBeVisible()
  expect(cover).toMatch(/^data:image\/jpeg;base64,/)
  await page.reload()
  await open.click()
  await setDetailsOpen(creator, 'Create cover')
  await expect(creator.getByAltText('Selected cover')).toHaveAttribute('src', cover!)
  await expect(creator.getByRole('link', {name: 'Download', exact: true})).toHaveAttribute('download', 'vidora-short-retained-1.mp4')
})

test('clip performance compares videos on the same channel and distinguishes pending data', async ({page}) => {
  await page.route('**/api/analytics/clip/**', route => {
    const url = new URL(route.request().url())
    expect(url.searchParams.get('channel_slug')).toBe('classroom')
    if (url.pathname.endsWith('/similar')) return route.fulfill({json: {
      videos: url.pathname.includes('fixture1234') ? [{video_id: 'fixture5678', title: 'The school run', duration_seconds: 31}] : [],
    }})
    return route.fulfill({json: {metrics: url.pathname.endsWith('/fixture1234')
      ? {views: 73, minutes: 5, average_seconds: 4} : null}})
  })
  await page.goto('/app/analytics?channel=classroom&video=fixture1234')
  await expect(page.getByText('73', {exact: true})).toBeVisible()
  await page.getByRole('button', {name: 'Compare The school run · 31s'}).click()
  await expect(page.getByRole('region', {name: 'Performance for fixture5678'}).getByText(/Waiting for YouTube data/)).toBeVisible()
  await expect(page.getByRole('region', {name: 'Performance for fixture1234'}).getByText('73', {exact: true})).toBeVisible()
  await page.goto('/app/analytics?channel=classroom&video=fixture5678')
  await expect(page.getByText(/Waiting for YouTube data/)).toBeVisible()
  await expect(page.getByText('73', {exact: true})).toHaveCount(0)
})

test('word timing matches repeated lyric occurrences and skips mismatched lines', () => {
  const cues = [
    {start: 0, end: 2, text: 'Sjung igen!'},
    {start: 2, end: 4, text: 'Sjung igen!'},
    {start: 4, end: 6, text: 'Sjung med mig!'},
  ]
  const words = [
    {word: 'sjung', start: 0.3, end: 0.5}, {word: 'igen', start: 0.6, end: 1.4},
    {word: 'Sjung', start: 2.4, end: 2.6}, {word: 'igen!', start: 2.7, end: 3.2},
    {word: 'sjung', start: 4.2, end: 4.5}, {word: 'nu', start: 4.6, end: 5.2},
  ]
  expect(suggestTimingFromTranscript({words}, 6, cues)).toEqual([
    {index: 0, start: 0.3, end: 1.4}, {index: 1, start: 2.4, end: 3.2},
  ])
  expect(() => suggestTimingFromTranscript({words: [...words].reverse()}, 6, cues)).toThrow()
})

test('timing suggestions abstain for continuous audio and invalid draft cues', () => {
  const continuous = {activity: new Float32Array(400).fill(0.13), frameSeconds: 0.01}
  const cues = [{start: 0, end: 2}, {start: 2, end: 4}]
  expect(suggestCaptionTiming(continuous, 4, cues)).toEqual([])
  const separated = {activity: Float32Array.from({length: 400}, (_, frame) =>
    (frame >= 35 && frame < 162) || (frame >= 232 && frame < 365) ? 0.13 : 0.003), frameSeconds: 0.01}
  expect(suggestCaptionTiming(separated, 4, cues)).toEqual([
    {index: 0, start: 0.35, end: 1.62}, {index: 1, start: 2.32, end: 3.65},
  ])
  expect(suggestCaptionTiming(separated, 4, [{start: 0, end: 2.1}, cues[1]])).toEqual([])
})

test('suggest lyric timings from the saved recording and apply only the approved line', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('timing-suggestions.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=4',
    '-f', 'lavfi', '-i', "sine=frequency=620:duration=4,volume=0:enable='not(between(t,0.35,1.62)+between(t,2.32,3.65))'",
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', fixture])
  const media = readFileSync(fixture)
  const source = 'timing.mp4'
  let revision = 1
  let cues = [{start: 0, end: 2, text: 'Clap with me'}, {start: 2, end: 4, text: 'Clap with me'}]

  await page.route('**/api/promo/animated/generations?**', r => r.fulfill({json: {generations: [
    {gen_id: 'timing', title: 'Clap with me', status: 'media_ready', purpose: 'rhyme'},
  ]}}))
  await page.route('**/api/promo/animated/generation/timing', r => r.fulfill({json: {
    title: 'Clap with me', status: 'media_ready', purpose: 'rhyme', locked_lyrics: cues.map(cue => cue.text).join('\n'),
    result: {video: {path: source}}, caption_versions: {[source]: {revision, cues}},
  }}))
  await page.route('**/timing/preview', r => r.fulfill({body: media, contentType: 'video/mp4'}))
  await page.route('**/timing/caption-timing', r => {
    const body = r.request().postDataJSON()
    expect(body.source_version).toBe(source)
    expect(body.revision).toBe(1)
    expect(body.timings[0].start).toBeCloseTo(0.35, 1)
    expect(body.timings[0].end).toBeCloseTo(1.62, 1)
    expect(body.timings[1]).toEqual({start: 2, end: 4})
    cues = cues.map((cue, index) => ({...cue, ...body.timings[index]}))
    return r.fulfill({json: {revision: ++revision, cues}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open song/}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  const review = page.getByRole('region', {name: 'Lyric timing suggestions'})
  await page.route('**/timing/caption-transcript?**', r => {
    expect(new URL(r.request().url()).searchParams.get('source_version')).toBe(source)
    return r.fulfill({json: {words: [
      {word: 'Clap', start: 0.39, end: 0.6}, {word: 'with', start: 0.7, end: 0.9}, {word: 'me', start: 1.1, end: 1.59},
      {word: 'Clap', start: 2.4, end: 2.6}, {word: 'with', start: 2.7, end: 2.9, confidence: 0.1},
      {word: 'me', start: 3.1, end: 3.6},
    ]}})
  })
  await page.getByRole('button', {name: 'Match sung words'}).click()
  await expect(review.getByText(/Suggested 0.39–1.59 s/)).toBeVisible()
  await expect(review.getByRole('checkbox', {name: 'Use suggested timing for line 2'})).toHaveCount(0)
  await setDetailsOpen(review, 'Import word timing')
  await review.getByLabel('Timed transcript (JSON)').setInputFiles({
    name: 'timed-words.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({words: [
      {word: 'Clap', start: 0.35, end: 0.6}, {word: 'with', start: 0.7, end: 0.9}, {word: 'me', start: 1.1, end: 1.62},
    ]})),
  })
  await expect(review.getByText(/Suggested 0.35–1.62 s/)).toBeVisible()
  await expect(review.getByRole('checkbox', {name: 'Use suggested timing for line 2'})).toHaveCount(0)
  await page.getByRole('button', {name: 'Suggest lyric timing'}).click()
  await expect(review.getByRole('checkbox', {name: 'Use suggested timing for line 1'})).toBeChecked()
  await expect(review.getByRole('checkbox', {name: 'Use suggested timing for line 2'})).toBeChecked()
  const start = page.getByRole('spinbutton', {name: 'Line 1 start', exact: true})
  await expect(start).toHaveValue('0')
  await review.getByRole('button', {name: 'Play suggested timing for line 1'}).click()
  const player = page.locator('video').first()
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.paused ? media.currentTime : -1)).toBeCloseTo(1.62, 1)
  await review.getByRole('checkbox', {name: 'Use suggested timing for line 2'}).uncheck()
  await review.getByRole('button', {name: 'Apply selected timings'}).click()
  expect(Number(await start.inputValue())).toBeCloseTo(0.35, 1)
  await expect(page.getByRole('spinbutton', {name: 'Line 2 start', exact: true})).toHaveValue('2')
  expect(revision).toBe(1)
  await page.getByRole('button', {name: 'Save caption timing'}).click()
  await expect.poll(() => revision).toBe(2)
  await page.reload()
  await page.getByRole('button', {name: /^Review /}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  await expect(start).toHaveValue(String(cues[0].start))
  await expect(page.getByRole('group', {name: 'Line 1 · Clap with me'})).toBeVisible()
  await expect(page.getByRole('group', {name: 'Line 2 · Clap with me'})).toBeVisible()
})

test('adjust waveform timing, reopen it and audition a soundtrack before applying it', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('audio-take.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'sine=duration=2', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', fixture])
  const media = readFileSync(fixture)
  const versions = [{id: 'first', audio_mode: 'native', video_path: 'first.mp4'},
    {id: 'second', audio_mode: 'music', video_path: 'second.mp4'}]
  let timingRevision = 1
  let lyricMismatches: number[] = []
  let chorus: {first_line: number; last_line: number; start: number; end: number; caption_revision: number} | undefined
  let cues = [{start: 0, end: 1, text: 'Clap with me'}, {start: 1, end: 2, text: 'Clap with me'}]
  const generation = (path: string) => ({title: 'School song', status: 'media_ready', purpose: 'rhyme',
    aspect_ratio: '16:9', locked_lyrics: 'Clap with me\nClap with me', result: {video: {path}, audio_versions: versions, animation: {scene_indices: [1, 2]}},
    kling_prompt: {segments: [
      {narration: 'Clap with me', speaker: 'Skipped performer', visual_keyword: 'Wave'},
      {narration: 'Clap with me', speaker: 'Ayra', visual_keyword: 'Clap once', performance_note: 'Smile on the beat'},
      {narration: 'Clap with me', speaker: 'Arham', visual_keyword: 'Clap twice'},
    ]},
    caption_versions: {[path]: {revision: timingRevision, cues, lyric_mismatches: lyricMismatches}},
    chorus_versions: {'first.mp4': chorus},
  })
  await page.route('**/api/promo/animated/generations?**', r => r.fulfill({json: {generations: [
    {gen_id: 'song', title: 'School song', status: 'media_ready', purpose: 'rhyme'},
  ]}}))
  await page.route('**/api/promo/animated/generation/song', r => r.fulfill({json: generation('first.mp4')}))
  await page.route(url => url.pathname.endsWith('/song/preview') || url.pathname.endsWith('/repeated-chorus/preview'), r => r.fulfill({body: media, contentType: 'video/mp4'}))
  await page.route('**/song/caption-timing', route => {
    const body = route.request().postDataJSON()
    expect(body.source_version).toBe('first.mp4')
    expect(body.revision).toBe(1)
    expect(body.timings[1]).toEqual({start: 1, end: 2})
    cues = cues.map((cue, index) => ({...cue, ...body.timings[index]}))
    lyricMismatches = body.lyric_mismatches
    return route.fulfill({json: {revision: ++timingRevision, cues, lyric_mismatches: lyricMismatches}})
  })
  await page.route('**/song/chorus', route => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({source_version: 'first.mp4', caption_revision: 2, first_line: 1, last_line: 2})
    chorus = {first_line: 1, last_line: 2, caption_revision: 2, start: cues[0].start, end: cues[1].end}
    return route.fulfill({json: chorus})
  })
  await page.route('**/song/chorus/repeat', route => {
    expect(route.request().postDataJSON()).toEqual({source_version: 'first.mp4', caption_revision: 2, first_line: 1, last_line: 2})
    return route.fulfill({json: {gen_id: 'repeated-chorus'}})
  })
  await page.route('**/api/promo/animated/generation/repeated-chorus', r => r.fulfill({json: {
    ...generation('repeated.mp4'), chorus_repeat_of: 'song',
  }}))
  let applyCount = 0
  await page.route('**/api/promo/animated/audio/select', r => {
    applyCount++
    expect(r.request().postDataJSON()).toEqual({gen_id: 'song', version_id: 'second'})
    return r.fulfill({json: {generation: generation('second.mp4')}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open song/}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  const firstLine = page.getByRole('group', {name: 'Line 1 · Clap with me'})
  await expect(firstLine.getByText('Ayra', {exact: true})).toBeVisible()
  await expect(firstLine.getByText('Clap once', {exact: true})).toBeVisible()
  await expect(firstLine.getByText('Smile on the beat', {exact: true})).toBeVisible()
  const secondLine = page.getByRole('group', {name: 'Line 2 · Clap with me'})
  await expect(secondLine.getByText('Arham', {exact: true})).toBeVisible()
  await expect(secondLine.getByText('Clap twice', {exact: true})).toBeVisible()
  await expect(page.getByText('Skipped performer', {exact: true})).toHaveCount(0)
  await firstLine.getByRole('button', {name: 'Adjust timing for line 1'}).click()
  const waveform = firstLine.getByRole('region', {name: 'Waveform for line 1'})
  await expect(waveform).toBeVisible()
  expect(await waveform.locator('canvas').evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0))).toBe(true)
  const handle = waveform.getByRole('slider', {name: 'Line 1 waveform end'})
  await handle.scrollIntoViewIfNeeded()
  const track = await handle.boundingBox()
  if (!track) throw new Error('Timing handle is not visible')
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.35, track.y + track.height / 2, {steps: 6})
  await page.mouse.up()
  const lineEnd = Number(await handle.inputValue())
  expect(lineEnd).toBeGreaterThan(0.5)
  expect(lineEnd).toBeLessThan(0.9)
  const master = page.locator('video').first()
  await firstLine.getByRole('button', {name: 'Play line 1', exact: true}).click()
  await expect.poll(() => master.evaluate((node: HTMLVideoElement) => node.paused ? node.currentTime : -1)).toBeCloseTo(lineEnd, 2)
  await page.getByRole('checkbox', {name: 'Flag lyric mismatch on line 1'}).check()
  await page.getByRole('button', {name: 'Save caption timing'}).click()
  await expect.poll(() => timingRevision).toBe(2)
  await page.reload()
  await page.getByRole('button', {name: /^Review /}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  await expect(page.getByRole('spinbutton', {name: 'Line 1 end'})).toHaveValue(String(lineEnd))
  await expect(firstLine.getByText('Clap with me', {exact: true})).toBeVisible()
  await expect(page.getByRole('checkbox', {name: 'Flag lyric mismatch on line 1'})).toBeChecked()
  await page.getByRole('button', {name: 'Keep this chorus'}).click()
  await expect(page.getByText('Saved on this recording', {exact: false})).toBeVisible()
  await page.reload()
  await page.getByRole('button', {name: /^Review /}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  await expect(page.getByText('Saved on this recording', {exact: false})).toBeVisible()
  await master.evaluate((node: HTMLVideoElement) => {
    node.dataset.chorusStarts = '0'
    node.addEventListener('seeked', () => {
      if (node.currentTime < 0.1) node.dataset.chorusStarts = String(Number(node.dataset.chorusStarts) + 1)
    })
    node.currentTime = 0.5
  })
  await page.getByRole('button', {name: 'Play saved chorus twice'}).click()
  await expect.poll(() => master.getAttribute('data-chorus-starts')).toBe('2')
  await expect.poll(() => master.evaluate((node: HTMLVideoElement) => node.paused ? node.currentTime : -1)).toBeCloseTo(2, 1)
  await page.getByRole('button', {name: 'Make a reel from this chorus'}).click()
  await expect(page.getByRole('spinbutton', {name: 'Start (seconds)', exact: true})).toHaveValue('0')
  await expect(page.getByRole('spinbutton', {name: 'End (seconds)', exact: true})).toHaveValue('2')
  await expect(page.getByRole('combobox', {name: 'Caption track', exact: true})).toHaveValue('bottom')
  await expect.poll(() => master.evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThan(0)
  await page.getByRole('button', {name: /^Review /}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  await page.getByRole('button', {name: 'Add a repeat to a new private cut'}).click()
  await expect(page.getByRole('button', {name: 'Open the original cut'})).toBeVisible()
  await page.getByRole('button', {name: 'Open the original cut'}).click()
  await expect.poll(() => master.evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThan(0)
  await master.evaluate((node: HTMLVideoElement) => { node.currentTime = 0.8 })
  await page.getByRole('button', {name: /^Sound /}).click()
  const compare = page.getByRole('region', {name: 'Compare saved audio'})
  const takeRequest = page.waitForRequest(r => new URL(r.url()).searchParams.get('audio_version') === 'second')
  await compare.getByLabel('Take to audition').selectOption('second')
  await takeRequest
  const audition = compare.getByLabel('Audio take preview')
  await expect.poll(() => audition.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeCloseTo(0.8, 1)
  expect(applyCount).toBe(0)
  await compare.getByRole('button', {name: 'Use this take'}).click()
  await expect(compare.getByRole('button', {name: 'Use this take'})).toHaveCount(0)
  expect(applyCount).toBe(1)
  await page.getByRole('button', {name: /^Review /}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  await expect(page.getByText('Saved on this recording', {exact: false})).toHaveCount(0)
})
