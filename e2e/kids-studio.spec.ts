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
  await page.route('**/api/promo/animated/generation/pending', route =>
    route.fulfill({json: {gen_id: 'pending', status: 'generating_prompts'}}))
  await page.route('**/api/promo/animated/generation/pending/status', async route => {
    await ready
    await route.fulfill({json: {status: 'prompts_ready', title: 'Cancelled storyboard'}})
  })
  const polling = page.waitForRequest('**/api/promo/animated/generation/pending/status')
  await page.goto('/app/kids')
  await polling
  try {
    await page.getByRole('button', {name: 'Cancel', exact: true}).click()
  } finally { releasePoll() }
  await expect(page.getByLabel('Video title')).toBeVisible()
  await expect(page.getByText('Cancelled storyboard', {exact: true})).toHaveCount(0)
})

test('a reference picture only becomes saved artwork when explicitly selected', async ({page}) => {
  const fixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA24AAAAASUVORK5CYII=', 'base64')
  let image = ''
  let saves = 0
  await page.route('**/api/channels', route => route.fulfill({json: {
    channels: [{slug: 'stories', name: 'Story Channel', is_default: true}],
  }}))
  await page.route(url => url.pathname === '/api/character-profiles', route => route.fulfill({json: {profiles: [
    {id: 42, profile_name: 'Dad', channel_slug: 'stories', character_lock: 'Adult teacher', image_data_url: image},
  ]}}))
  await page.route('**/api/character-profiles/generate-image', route =>
    route.fulfill({json: {ok: true, image_url: 'https://example.invalid/only-a-link'}}))
  await page.route('**/api/character-profiles/42', route => {
    image = route.request().postDataJSON().image_data_url
    saves++
    return route.fulfill({json: {ok: true}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: 'Characters', exact: true}).click()
  await page.getByRole('button', {name: 'Edit', exact: true}).click()
  await page.getByRole('button', {name: 'Generate character image'}).click()
  await expect(page.getByRole('alert').filter({hasText: 'did not return a savable image'})).toBeVisible()
  await page.getByLabel('Reference picture').setInputFiles({name: 'dad.png', mimeType: 'image/png', buffer: fixture})
  await expect(page.getByAltText('Uploaded reference')).toBeVisible()
  const submitted = page.waitForRequest('**/api/character-profiles/generate-image')
  await page.getByRole('button', {name: 'Generate from reference'}).click()
  expect((await submitted).postDataJSON().reference_image_data_url).toBe(`data:image/png;base64,${fixture.toString('base64')}`)
  await expect(page.getByRole('alert').filter({hasText: 'did not return a savable image'})).toBeVisible()
  await expect(page.getByAltText('Uploaded reference')).toBeVisible()
  expect(saves).toBe(0)
  await page.getByRole('button', {name: 'Use as character artwork'}).click()
  await page.getByRole('button', {name: 'Save Changes'}).click()
  await expect(page.getByAltText('Dad', {exact: true})).toBeVisible()
  expect(saves).toBe(1)
  expect(image).toBe(`data:image/png;base64,${fixture.toString('base64')}`)
})

test('choose a project cast without changing the channel’s defaults', async ({page}) => {
  await page.route('**/api/channels', route => route.fulfill({json: {
    channels: [{slug: 'stories', name: 'Story Channel', is_default: true}],
  }}))
  await page.route('**/api/character-profiles?**', route => route.fulfill({json: {profiles: [
    {id: 14, profile_name: 'Riley', is_active: true},
    {id: 15, profile_name: 'Sam', is_active: false},
  ]}}))
  await page.route('**/api/promo/animated/generate', route => route.fulfill({json: {ok: true, gen_id: 'chosen-cast'}}))
  await page.goto('/app/kids')
  await expect(page.getByText('Active cast: Riley.')).toBeVisible()
  await page.getByText('Choose cast for this project', {exact: true}).click()
  await page.getByRole('checkbox', {name: 'Riley'}).uncheck()
  await page.getByRole('checkbox', {name: 'Sam'}).check()
  await expect(page.getByText('Active cast: Sam.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Active cast: Sam.')).toBeVisible()
  await page.getByLabel('Video title').fill('A kite for a friend')
  const submitted = page.waitForRequest('**/api/promo/animated/generate')
  await page.getByRole('button', {name: 'Create storyboard'}).click()
  expect((await submitted).postDataJSON().character_profile_ids).toEqual([15])
})

test('draft and edit music direction for the current video with either provider', async ({page}) => {
  const project = {
    status: 'media_ready', purpose: 'rhyme', title: 'The parade',
    locked_lyrics: 'March together, one and two.',
    result: {video: {path: 'parade.mp4'}},
  }
  await page.route('**/api/promo/animated/generation/parade', route => route.fulfill({json: project}))
  await page.route('**/parade/preview', route => route.fulfill({contentType: 'video/mp4', body: ''}))
  await page.route('**/parade/music-direction**', route => {
    const request = route.request()
    if (request.method() === 'GET') {
      expect(new URL(request.url()).searchParams.get('source_version')).toBe('parade.mp4')
      return route.fulfill({json: {direction: 'Start softly and lift at the parade entrance.'}})
    }
    const body = request.postDataJSON()
    expect(body.source_version).toBe('parade.mp4')
    expect(body.vocals).toBe(true)
    return route.fulfill({json: {direction: `Draft for ${body.provider}`}})
  })
  await page.route('**/api/promo/animated/audio/remix', route => {
    expect(route.request().postDataJSON()).toMatchObject({
      music_provider: 'suno', music_direction: 'Warm piano, lift at 0:05.',
      music_lyrics: 'Parade together, sing and play.', sync_mode: 'trim',
    })
    return route.fulfill({json: {generation: project}})
  })
  await page.goto('/app/kids?project=parade')
  await page.getByRole('button', {name: /^Sound /}).click()
  const direction = page.getByLabel('Music direction', {exact: true})
  const draft = page.getByRole('button', {name: /Draft with AI/})
  await expect(direction).toHaveValue('Start softly and lift at the parade entrance.')
  await draft.click()
  await expect(direction).toHaveValue('Draft for elevenlabs')
  await page.getByRole('button', {name: 'Reset to video'}).click()
  await expect(direction).toHaveValue('Start softly and lift at the parade entrance.')
  await page.getByLabel('Music provider').selectOption('suno')
  await draft.click()
  await expect(direction).toHaveValue('Draft for suno')
  await direction.fill('Warm piano, lift at 0:05.')
  await setDetailsOpen(page, 'Approved lyrics')
  await expect(page.getByLabel('Song lyrics')).toHaveValue(project.locked_lyrics)
  await page.getByLabel('Song lyrics').fill('Parade together, sing and play.')
  const remixed = page.waitForResponse('**/api/promo/animated/audio/remix')
  await page.getByRole('button', {name: 'Create remix'}).click()
  expect((await remixed).ok()).toBe(true)
})

test('create an explicitly instrumental remix without exposing lyrics', async ({page}) => {
  const project = {
    status: 'media_ready', purpose: 'movie', title: 'The school garden',
    result: {video: {path: 'garden.mp4'}},
  }
  await page.route('**/api/promo/animated/generation/garden', route => route.fulfill({json: project}))
  await page.route('**/garden/preview', route => route.fulfill({contentType: 'video/mp4', body: ''}))
  await page.route('**/api/promo/animated/generation/garden/music-direction**', route => {
    const url = new URL(route.request().url())
    expect(url.searchParams.get('vocals')).toBe('false')
    return route.fulfill({json: {direction: 'A gentle instrumental score.'}})
  })
  await page.route('**/api/promo/animated/audio/remix', route => {
    expect(route.request().postDataJSON()).toMatchObject({
      audio_mode: 'music', music_provider: 'suno',
      music_direction: 'Soft piano with a warm ending.', music_lyrics: '',
    })
    return route.fulfill({json: {generation: project}})
  })
  await page.goto('/app/kids?project=garden')
  await page.getByRole('button', {name: /^Sound /}).click()
  await page.getByRole('button', {name: 'Music soundtrack'}).click()
  await page.getByLabel('Music provider').selectOption('suno')
  await expect(page.getByRole('button', {name: /^Instrumental score/})).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Song lyrics')).toHaveCount(0)
  await page.getByLabel('Music direction', {exact: true}).fill('Soft piano with a warm ending.')
  const remixed = page.waitForResponse('**/api/promo/animated/audio/remix')
  await page.getByRole('button', {name: 'Create remix'}).click()
  expect((await remixed).ok()).toBe(true)
})

test('draft and revise lyrics for an existing video before creating a vocal remix', async ({page}) => {
  const project = {
    status: 'media_ready', title: 'The school garden',
    result: {video: {path: 'garden.mp4'}},
  }
  await page.route('**/api/promo/animated/generation/garden', route => route.fulfill({json: project}))
  await page.route('**/garden/preview', route => route.fulfill({contentType: 'video/mp4', body: ''}))
  await page.route('**/api/promo/animated/generation/garden/music-direction**', route => {
    const url = new URL(route.request().url())
    return route.fulfill({json: {
      direction: url.searchParams.get('vocals') === 'true' ? 'A bright sing-along.' : 'A gentle instrumental score.',
    }})
  })
  let lyricDrafts = 0
  await page.route('**/api/promo/animated/generation/garden/music-lyrics', route => {
    const body = route.request().postDataJSON()
    expect(body).toMatchObject({
      source_version: 'garden.mp4', provider: 'suno',
    })
    expect(body.music_direction).toBe('A bright sing-along.')
    expect(body.current_lyrics).toBe(lyricDrafts === 0 ? '' : 'Grow a garden, row by row.')
    lyricDrafts += 1
    return route.fulfill({json: {lyrics: lyricDrafts === 1
      ? 'Grow a garden, row by row.'
      : 'Plant a seed and watch it grow.'}})
  })
  await page.route('**/api/promo/animated/audio/remix', route => {
    expect(route.request().postDataJSON()).toMatchObject({
      audio_mode: 'music', music_provider: 'suno',
      music_direction: 'A bright sing-along.',
      music_lyrics: 'Plant a seed and watch it grow.',
    })
    return route.fulfill({json: {generation: project}})
  })
  await page.goto('/app/kids?project=garden')
  await page.getByRole('button', {name: /^Sound /}).click()
  await page.getByRole('button', {name: 'Music soundtrack'}).click()
  await page.getByLabel('Music provider').selectOption('suno')
  await page.getByRole('button', {name: /Song with vocals/}).click()
  await setDetailsOpen(page, 'Add lyrics for a vocal track')
  await expect(page.getByRole('button', {name: 'Create remix'})).toBeDisabled()
  await page.getByRole('button', {name: 'Draft lyrics with AI · 1 credit'}).click()
  const lyrics = page.getByLabel('Song lyrics')
  await expect(lyrics).toHaveValue('Grow a garden, row by row.')
  await lyrics.fill('Grow a garden, row by row.')
  await page.getByRole('button', {name: 'Improve with AI · 1 credit'}).click()
  await expect(lyrics).toHaveValue('Plant a seed and watch it grow.')
  const remixed = page.waitForResponse('**/api/promo/animated/audio/remix')
  await page.getByRole('button', {name: 'Create remix'}).click()
  expect((await remixed).ok()).toBe(true)
})

test('reopen the lyrics and provider from the current saved music take', async ({page}) => {
  const project = {
    status: 'media_ready', title: 'The school garden', locked_lyrics: 'Original approved words.',
    result: {
      video: {path: 'garden-mix.mp4'},
      audio_versions: [{
        id: 'saved-song', audio_mode: 'music', video_path: 'garden-mix.mp4',
        lyrics: 'Plant a seed and watch it grow.', music_direction: 'Warm guitar and soft claps.',
        audio: {provider: 'Suno'},
      }],
    },
  }
  await page.route('**/api/promo/animated/generation/garden-mix', route => route.fulfill({json: project}))
  await page.route('**/garden-mix/preview', route => route.fulfill({contentType: 'video/mp4', body: ''}))
  await page.route('**/api/promo/animated/generation/garden-mix/music-direction**', route =>
    route.fulfill({json: {direction: 'A gentle instrumental score.'}}))
  await page.goto('/app/kids?project=garden-mix')
  await page.getByRole('button', {name: /^Sound /}).click()
  await expect(page.getByLabel('Music provider')).toHaveValue('suno')
  await setDetailsOpen(page, 'Song lyrics')
  await expect(page.getByLabel('Song lyrics')).toHaveValue('Plant a seed and watch it grow.')
  await expect(page.getByLabel('Music direction', {exact: true})).toHaveValue('Warm guitar and soft claps.')
})

test('a recording appears as a separate audio take for the current cut', async ({page}) => {
  const gen = {status: 'media_ready', purpose: 'rhyme', title: 'The parade',
    result: {video: {path: 'parade.mp4'}, audio_versions: []}}
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({json: {
    generations: [{gen_id: 'parade', title: gen.title, status: gen.status, purpose: gen.purpose}],
  }}))
  await page.route('**/api/promo/animated/generation/parade', route => route.fulfill({json: gen}))
  await page.route('**/parade/preview', route => route.fulfill({contentType: 'video/mp4', body: ''}))
  await page.route('**/parade/recording', route => {
    const body = route.request().postData() ?? ''
    expect(body).toContain('parade.mp4')
    expect(body).toContain('filename="Parade vocal.wav"')
    return route.fulfill({json: {generation: {...gen, result: {...gen.result, audio_versions: [
      {id: 'take', audio_mode: 'recording', label: 'Parade vocal.wav', video_path: 'vocal.mp4'},
    ]}}}})
  })
  let selectCount = 0
  await page.route('**/api/promo/animated/audio/select', route => {
    selectCount++
    expect(route.request().postDataJSON()).toEqual({gen_id: 'parade', version_id: 'take'})
    return route.fulfill({json: {generation: {...gen, result: {
      ...gen.result, video: {path: 'vocal.mp4'}, audio_versions: [
        {id: 'take', audio_mode: 'recording', label: 'Parade vocal.wav', video_path: 'vocal.mp4'},
      ],
    }}}})
  })

  await page.goto('/app/kids')
  await page.getByRole('button', {name: /The parade.*Open song/}).click()
  await page.getByRole('button', {name: /^Sound /}).click()
  await page.getByText('Add a recorded soundtrack', {exact: true}).click()
  await page.getByLabel('MP3 or WAV recording').setInputFiles({
    name: 'Parade vocal.wav', mimeType: 'audio/wav', buffer: Buffer.from('mock wave'),
  })
  const takePreviewRequest = page.waitForRequest(request =>
    new URL(request.url()).searchParams.get('audio_version') === 'take')
  await page.getByRole('button', {name: 'Save recording as a take'}).click()
  await takePreviewRequest
  await expect(page.getByRole('status').filter({hasText: 'Recording saved.'})).toBeVisible()
  await expect(page.getByLabel('Take to audition').locator('option[value="take"]')).toContainText('Parade vocal.wav')
  await expect(page.getByLabel('Take to audition')).toHaveValue('take')
  await page.getByRole('button', {name: 'Use this take'}).click()
  await expect(page.getByRole('button', {name: 'Use this take'})).toHaveCount(0)
  expect(selectCount).toBe(1)
})

test('a known verse keeps its format and words across refresh and tab changes', async ({ page }) => {
  await page.goto('/app/kids')
  await expect(page.getByLabel('Video format')).toHaveValue('16:9')
  await page.getByLabel('Video format').selectOption('9:16')
  await page.getByRole('button', {name: 'Create a song'}).click()
  await expect(page.getByRole('button', {name: 'Create a song'})).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Song lyrics').selectOption('Twinkle, Twinkle, Little Star')
  await page.getByText('Supporting cast and wardrobe', {exact: true}).click()
  await page.getByLabel('Who else appears?').fill('Classmates join Ayra and Arham')
  await page.getByLabel('What do they wear?').fill('Navy school uniforms')
  await expect(page.getByLabel('Song soundtrack')).toHaveValue('native')
  const verse = await page.getByLabel('Confirm the words to sing').inputValue()
  await page.reload()
  await page.getByRole('button', { name: 'Characters', exact: true }).click()
  await page.getByRole('button', { name: 'Video', exact: true }).click()
  await expect(page.getByLabel('Video format')).toHaveValue('9:16')
  await expect(page.getByLabel('Confirm the words to sing')).toHaveValue(verse)
  await page.route('**/api/promo/animated/generate', route => route.fulfill({ json: { ok: true, gen_id: 'private-test' } }))
  const submitted = page.waitForRequest(request => request.url().endsWith('/api/promo/animated/generate'))
  await page.getByRole('button', { name: 'Create storyboard' }).click()
  const payload = (await submitted).postDataJSON()
  expect(payload).toMatchObject({aspect_ratio: '9:16', purpose: 'rhyme', audio_mode: 'native', locked_lyrics: verse})
  expect(payload.outline).toContain('Classmates join Ayra and Arham')
  expect(payload.outline).toContain('Navy school uniforms')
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
  await page.getByPlaceholder('e.g. Riley', {exact: true}).fill('Ayra')
  await page.getByRole('button', {name: 'Create Character', exact: true}).click()
  await expect(page.getByLabel('Video title')).toHaveValue('A school sing-along')
  await expect(page.getByRole('button', {name: 'Create a song'})).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Active cast: Ayra.')).toBeVisible()
  await expect(page.getByLabel('Voice preview for Ayra')).toHaveAttribute('src', '/test/ayra-sample.mp3')
  await page.getByRole('button', {name: 'Ayra for Ayra'}).click()
  await expect(page.getByPlaceholder('e.g. Riley', {exact: true})).toHaveValue('Ayra')
  await page.getByRole('button', {name: 'Close character editor', exact: true}).click()
  await expect(page.getByLabel('Video title')).toHaveValue('A school sing-along')
  await page.getByText('Render settings', {exact: true}).click()
  await expect(page.getByRole('button', {name: 'Check provider'})).toBeVisible()
  await page.getByRole('button', {name: /^Song \/ Music/}).click()
  await expect(page.getByText('Audio comes from the song soundtrack.', {exact: false})).toBeVisible()
  await expect(page.getByLabel('Voice preview for Ayra')).toHaveCount(0)
})

test('reopen a draft, add a scene and get the updated quote before rendering', async ({ page }) => {
  await page.route('**/api/billing/usage', route => route.fulfill({ json: {
    plan: 'studio', credits_remaining: 0, credits_topup: 20, credits_total: 20,
  } }))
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
  await expect(page.getByText(/Rendering uses 20 credits from your 20/)).toBeVisible()
  await expect(page.getByText('2 animation segments')).toBeVisible()
  let approvedCut: {id: string; label: string; durations: number[]; audio_seconds: number; stale: boolean} | null = null
  await page.route('**/school/rough-cut', route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postData()).toContain('[2,5]')
      approvedCut = {id: 'approved', label: 'teacher.wav', durations: [2, 5], audio_seconds: 7, stale: false}
    }
    return route.fulfill({json: approvedCut})
  })
  await page.getByText('Rough-cut preview', {exact: true}).click()
  const roughCut = page.getByRole('region', {name: 'Rough-cut preview'})
  await expect(roughCut.getByRole('heading', {name: 'Shot 1'})).toBeVisible()
  await roughCut.getByLabel('Shot length in preview').fill('2')
  await roughCut.getByRole('button', {name: 'Shot 2', exact: true}).click()
  await expect(roughCut.getByLabel('Rough-cut playhead')).toHaveValue('2')
  await roughCut.getByLabel('Shot 2 still').setInputFiles({
    name: 'scene.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA24AAAAASUVORK5CYII=', 'base64'),
  })
  await expect(roughCut.getByAltText('Shot 2 still')).toBeVisible()
  const wav = Buffer.alloc(44 + 8000 * 2 * 7)
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40)
  await roughCut.getByLabel('Rough-cut soundtrack').setInputFiles({name: 'teacher.wav', mimeType: 'audio/wav', buffer: wav})
  await expect(roughCut.getByText('teacher.wav', {exact: true})).toBeVisible()
  await roughCut.getByRole('button', {name: 'Shot 1', exact: true}).click()
  await roughCut.getByRole('button', {name: 'Play rough cut'}).click()
  await expect(roughCut.getByRole('heading', {name: 'Shot 2'})).toBeVisible()
  await roughCut.getByRole('button', {name: 'Pause rough cut'}).click()
  await roughCut.getByRole('button', {name: 'Approve rough cut for render'}).click()
  await expect(roughCut.getByRole('status')).toContainText('Approved recording · teacher.wav')
  await expect(page.getByText('Final render uses the approved recording and shot timings.')).toBeVisible()
  await page.route('**/school/rough-cut/sample', route => {
    expect(route.request().postDataJSON()).toEqual({approved_id: 'approved', first_shot: 1, shot_count: 2})
    return route.fulfill({json: {gen_id: 'school-sample'}})
  })
  await page.route('**/api/promo/animated/generation/school-sample', route => route.fulfill({json: {
    ...board(), title: 'The empty seat · Sample shots 1–2', sample_of: 'school', sample_shots: [1, 2], rough_cut: approvedCut,
  }}))
  await roughCut.getByRole('button', {name: 'Shot 1', exact: true}).click()
  await roughCut.getByRole('button', {name: 'Prepare animation sample'}).click()
  await expect(page.getByText('Animation sample · shots 1, 2.', {exact: false})).toBeVisible()
  await expect(page.getByRole('button', {name: 'Render animation sample'})).toBeVisible()
  await page.getByRole('button', {name: 'Return to full storyboard'}).click()
  await expect(page.getByRole('button', {name: 'Return to full storyboard'})).toHaveCount(0)

})

test('an Own Keys draft stays editable at the cap, even with enough purchased credits', async ({page}) => {
  await page.route('**/api/billing/usage', route => route.fulfill({json: {
    plan: 'own_keys', credits_remaining: 0, credits_topup: 100, credits_total: 100, renders_limit: 40, renders_used: 40,
  }}))
  await page.route('**/api/promo/animated/generation/capped', route => route.fulfill({json: {
    status: 'prompts_ready', title: 'Clouds', purpose: 'movie', audio_mode: 'native',
    kling_prompt: { segments: [{segment_number: 1, duration_seconds: 5, narration: 'Clouds form.', visual_keyword: 'Clouds'}] },
  }}))
  await page.route('**/api/promo/animated/quote', route => route.fulfill({json: {
    credits: 20, clips: 1, byok_providers: [], resolutions_allowed: ['720p'], resolution: '720p',
  }}))
  await page.route('**/api/promo/animated/quality', route => route.fulfill({json: {
    ready: true, scenes: [], blockers: [], warnings: [], score: 100, duration_seconds: 5,
  }}))
  await page.goto('/app/kids?project=capped')
  await expect(page.getByText(/Monthly render limit reached.*Top-ups do not add renders/)).toBeVisible()
  await expect(page.getByRole('button', {name: /Render (preview|full episode)/})).toBeDisabled()
  await page.getByText('Add scene to this draft').click()
  await expect(page.getByLabel('Line', {exact: true})).toBeEditable()
})

test('review cinematic storyboard direction and apply only selected shots', async ({page}) => {
  const segments = [
    {segment_number: 1, duration_seconds: 5, narration: 'Twinkle little star', visual_keyword: 'Child looks up'},
    {segment_number: 2, duration_seconds: 5, narration: 'How I wonder', visual_keyword: 'Child looks up again'},
  ]
  const quality = {ready: true, score: 100, scene_count: 2, duration_seconds: 10,
    summary: 'Ready.', blockers: [], warnings: [], scenes: []}
  const board = () => ({status: 'prompts_ready', title: 'Star song', purpose: 'rhyme', audio_mode: 'native',
    locked_lyrics: 'Twinkle little star\nHow I wonder', kling_prompt: {segments}, quality_report: quality})
  await page.route('**/api/promo/animated/generation/cinematic', route => route.fulfill({json: board()}))
  await page.route('**/api/promo/animated/quality', route => route.fulfill({json: quality}))
  await page.route('**/api/promo/animated/quote', route => route.fulfill({json: {
    credits: 10, clips: 2, picks: [0, 1], byok_providers: [], resolutions_allowed: ['720p'],
    resolution: '720p', credits_by_resolution: {'720p': 10}, generated_seconds: 10,
  }}))
  const changes = [
    {scene_number: 1, visual_keyword: 'Wide sky with one bright star.', reason: 'Establish the subject.'},
    {scene_number: 2, visual_keyword: 'Close view of the child pointing.', reason: 'Show a reaction.', continue_from_previous: false},
  ]
  await page.route('**/cinematic/storyboard-direction', route => route.fulfill({json: {
    signature: 'a'.repeat(64), summary: 'Show the star before the reaction.', changes,
  }}))
  await page.route('**/cinematic/storyboard-direction/apply', route => {
    const body = route.request().postDataJSON()
    expect(body.signature).toBe('a'.repeat(64))
    expect(body.changes).toEqual([{...changes[1], visual_keyword: 'Medium view of the child pointing.'}])
    segments[1] = {...segments[1], visual_keyword: body.changes[0].visual_keyword}
    return route.fulfill({json: board()})
  })
  await page.goto('/app/kids?project=cinematic')
  const review = page.getByRole('region', {name: 'Cinematic storyboard review'})
  await review.getByRole('button', {name: 'Review storyboard with AI · 1 credit'}).click()
  await expect(review.getByText('Show the star before the reaction.')).toBeVisible()
  await expect(page.getByPlaceholder('What is on screen').nth(1)).toHaveValue('Child looks up again')
  await review.getByRole('checkbox', {name: 'Apply shot 1'}).uncheck()
  await review.getByLabel('Suggested action and camera').nth(1).fill('Medium view of the child pointing.')
  await review.getByRole('button', {name: 'Apply selected shot suggestions'}).click()
  await expect(page.getByPlaceholder('What is on screen').first()).toHaveValue('Child looks up')
  await expect(page.getByPlaceholder('What is on screen').nth(1)).toHaveValue('Medium view of the child pointing.')
  await expect(page.getByPlaceholder('Narration').nth(1)).toHaveValue('How I wonder')
})

test('generate and approve a continuous song before animation', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const fixture = testInfo.outputPath('song-audition.mp3')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=600:duration=7', fixture])
  const board = {status: 'prompts_ready', title: 'The bus', purpose: 'rhyme', audio_mode: 'native',
    locked_lyrics: 'Round and round', kling_prompt: {segments: [
      {segment_number: 1, duration_seconds: 5, narration: 'Round and round', visual_keyword: 'The bus drives along.'},
    ]}}
  await page.route('**/api/promo/animated/quality', route => route.fulfill({json: {
    ready: true, score: 100, scene_count: 1, duration_seconds: 5, summary: 'Ready.',
    blockers: [], warnings: [], scenes: [],
  }}))
  await page.route('**/api/promo/animated/quote', route => route.fulfill({json: {
    credits: 10, clips: 1, picks: [0], byok_providers: [], resolutions_allowed: ['720p'],
    resolution: '720p', credits_by_resolution: {'720p': 10}, generated_seconds: 5,
  }}))
  await page.route('**/api/promo/animated/generation/song-audition', route => route.fulfill({json: board}))
  await page.route('**/api/promo/animated/creative-draft', route => {
    expect(route.request().postDataJSON().field).toBe('music direction')
    return route.fulfill({json: {text: 'Gentle and upbeat'}})
  })
  await page.route('**/song-audition/rough-cut/song-quote', route =>
    route.fulfill({json: {credits: 4, duration_seconds: 5}}))
  await page.route('**/song-audition/rough-cut/song', route => {
    expect(route.request().postDataJSON()).toEqual({provider: 'suno', direction: 'Gentle and upbeat'})
    return route.fulfill({path: fixture, contentType: 'audio/mpeg'})
  })
  let approved: {id: string; label: string; durations: number[]; audio_seconds: number; stale: boolean} | null = null
  await page.route('**/song-audition/rough-cut', route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postData()).toContain('filename="suno-song.mp3"')
      approved = {id: 'approved', label: 'suno-song.mp3', durations: [7], audio_seconds: 7, stale: false}
    }
    return route.fulfill({json: approved})
  })
  await page.goto('/app/kids?project=song-audition')
  await page.getByText('Rough-cut preview', {exact: true}).click()
  const rough = page.getByRole('region', {name: 'Rough-cut preview'})
  await rough.getByLabel('Music provider').selectOption('suno')
  const direction = rough.getByRole('group', {name: 'music direction AI assistance'})
  await direction.getByRole('button', {name: 'Draft with AI · 1 credit'}).click()
  await expect(rough.getByLabel('Song direction (optional)')).toHaveValue('')
  await direction.getByRole('button', {name: 'Apply suggestion'}).click()
  await expect(rough.getByLabel('Song direction (optional)')).toHaveValue('Gentle and upbeat')
  await rough.getByRole('button', {name: 'Generate song audition · 4 credits'}).click()
  await expect(rough.getByText('suno-song.mp3', {exact: true})).toBeVisible()
  expect(approved).toBeNull()
  await rough.getByRole('button', {name: 'Fit shot timings to recording'}).click()
  await rough.getByRole('button', {name: 'Approve rough cut for render'}).click()
  await expect(rough.getByRole('status')).toContainText('Approved recording · suno-song.mp3')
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
  await page.route('**/api/promo/animated/generation/alternate/status', route =>
    route.fulfill({json: {status: 'media_ready', step: 'media_ready'}}))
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
  await page.route('**/api/promo/animated/generation/repaired/status', route =>
    route.fulfill({json: {status: 'media_ready', step: 'media_ready'}}))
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

test('edit timed teaching graphics from the clip workspace', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const fixture = testInfo.outputPath('teaching-graphics.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=4',
    '-c:v', 'libx264', '-an', fixture])
  const cut = {status: 'media_ready', title: 'Alphabet lesson', purpose: 'movie', aspect_ratio: '16:9'}
  await page.route('**/api/promo/animated/generation/teaching', route =>
    route.fulfill({json: {...cut, result: {video: {path: 'wide.mp4'}}}}))
  await page.route('**/api/promo/animated/generation/teaching-overlay', route =>
    route.fulfill({json: {...cut, correction_of: 'teaching', result: {
      video: {path: 'graphics.mp4'},
      teaching_graphics: {output: 'graphics.mp4', cues: [{text: 'A B C', start: 0, end: 2}]},
    }}}))
  await page.route('**/api/promo/animated/generation/teaching-overlay/status', route =>
    route.fulfill({json: {status: 'media_ready', step: 'media_ready'}}))
  await page.route(url => /\/teaching(?:-overlay)?\/preview$/.test(url.pathname), route =>
    route.fulfill({path: fixture, contentType: 'video/mp4'}))
  await page.route('**/teaching/teaching-graphics', route => {
    expect(route.request().postDataJSON()).toEqual({
      source_version: 'wide.mp4', cues: [{text: 'A B C', start: 0, end: 2}],
    })
    return route.fulfill({json: {gen_id: 'teaching-overlay'}})
  })
  await page.goto('/app/kids?project=teaching')
  await page.getByRole('button', {name: /^Clips & cover /}).click()
  await setDetailsOpen(page, 'Teaching graphics')
  await page.getByRole('button', {name: 'Add A–Z closing card'}).click()
  await expect(page.getByRole('group', {name: 'Graphic 1'}).getByLabel('Text', {exact: true}))
    .toHaveValue(/^A B C .* X Y Z$/)
  await page.getByRole('button', {name: 'Remove graphic'}).click()
  await page.getByRole('button', {name: 'Add graphic at playhead'}).click()
  await page.getByRole('group', {name: 'Graphic 1'}).getByLabel('Text', {exact: true}).fill('A B C')
  await page.getByRole('button', {name: 'Save new cut with graphics'}).click()
  await expect(page.getByRole('button', {name: 'Open the original cut'})).toBeVisible()
  await page.getByRole('button', {name: /^Clips & cover /}).click()
  await setDetailsOpen(page, 'Teaching graphics')
  await expect(page.getByRole('group', {name: 'Graphic 1'}).getByLabel('Text', {exact: true})).toHaveValue('A B C')
})

test('review recorded voice fallbacks and confirm a provider change', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const fixture = testInfo.outputPath('dialogue-take.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=4',
    '-f', 'lavfi', '-i', 'sine=duration=4', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', fixture])
  const versions = [
    {id: 'original', video_path: 'original.mp4', audio_mode: 'native', audio: {provider: 'Kling'}},
    {id: 'dialogue', video_path: 'dialogue.mp4', audio_mode: 'dialogue', audio: {
      provider: 'Edge-TTS + ElevenLabs', scene_timeline: [
        {scene: 1, start_seconds: 0, duration_seconds: 2, speaker: 'Teacher',
          provider: 'ElevenLabs', requested_voice_id: 'teacher', actual_voice_id: 'teacher'},
        {scene: 2, start_seconds: 2, duration_seconds: 2, speaker: 'Student',
          provider: 'Edge-TTS', requested_voice_id: 'student', actual_voice_id: 'en-US-JennyNeural', fallback: true},
      ],
    }},
  ]
  const cut = (path: string) => ({status: 'media_ready', title: 'School story', purpose: 'movie',
    result: {video: {path}, audio_versions: versions}})
  await page.route('**/api/promo/animated/generation/voice-review', route =>
    route.fulfill({json: cut('original.mp4')}))
  await page.route(url => url.pathname.endsWith('/voice-review/preview'), route =>
    route.fulfill({path: fixture, contentType: 'video/mp4'}))
  let applied = 0
  await page.route('**/api/promo/animated/audio/select', route => {
    applied++
    return route.fulfill({json: {generation: cut('dialogue.mp4')}})
  })
  await page.goto('/app/kids?project=voice-review')
  await page.getByRole('button', {name: /^Sound /}).click()
  const compare = page.getByRole('region', {name: 'Compare saved audio'})
  await compare.getByLabel('Take to audition').selectOption('dialogue')
  await compare.getByText('Recorded speakers and voices', {exact: true}).click()
  await expect(compare.getByText('Fallback from student')).toBeVisible()
  await compare.getByRole('button', {name: 'Audition scenes 1 and 2'}).click()
  await page.getByRole('region', {name: 'Compare saved audio'}).getByLabel('Audio take preview').evaluate((node: HTMLVideoElement) => node.pause())
  page.once('dialog', dialog => dialog.dismiss())
  await compare.getByRole('button', {name: 'Use this take'}).click()
  expect(applied).toBe(0)
  page.once('dialog', dialog => dialog.accept())
  await compare.getByRole('button', {name: 'Use this take'}).click()
  await expect.poll(() => applied).toBe(1)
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
  await page.route('**/movie/portrait-suggestions', route => {
    expect(route.request().postDataJSON()).toEqual({source_version: source, start_seconds: 1.1, end_seconds: 4})
    return route.fulfill({json: {
      framing: 'center', changes: [{time: 2.3, framing: 'fit'}],
      shots: [{time: 1.1, framing: 'center', reason: 'Possible portrait footage'}, {time: 2.3, framing: 'fit', reason: 'Keep group visible'}],
    }})
  })
  await page.route('**/movie/finished-cut-review?**', route => {
    expect(new URL(route.request().url()).searchParams.get('source_version')).toBe(source)
    return route.fulfill({json: {duration: 4, width: 160, height: 90, has_audio: true,
      issues: [{kind: 'held_picture', start: .1, end: .5, message: 'Very little picture movement.'}]}})
  })
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open episode/}).click()
  const qualityReview = page.getByRole('region', {name: 'Finished cut quality review'})
  await qualityReview.getByRole('button', {name: 'Check video quality'}).click()
  await expect(qualityReview.getByText(/Very little picture movement/)).toBeVisible()
  await qualityReview.getByRole('button', {name: 'Play flagged interval'}).click()
  await expect.poll(() => page.locator('video').first().evaluate((node: HTMLVideoElement) => node.paused ? node.currentTime : -1)).toBeCloseTo(.5, 1)
  await page.getByText('Review shot transitions', {exact: true}).click()
  const shots = page.getByRole('combobox', {name: 'Shot to review'})
  await expect(shots.getByRole('option', {name: /Scene 3.*Sit here/})).toBeAttached()
  await expect(shots.getByRole('option', {name: /Skipped shot/})).toHaveCount(0)
  await shots.selectOption('1')
  const player = page.locator('video').first()
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.currentTime)).toBeCloseTo(1.1, 2)
  await page.getByRole('button', {name: 'Repair this shot'}).click()
  await expect(page.getByRole('spinbutton', {name: 'Review start (seconds)'})).toHaveValue('1.1')
  await expect(page.getByRole('spinbutton', {name: 'Review end (seconds)'})).toHaveValue('2.3')
  await page.getByRole('button', {name: 'Play with previous shot'}).click()
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.paused ? media.currentTime : -1)).toBeCloseTo(2.3, 2)
  await page.reload()
  await expect(shots).toHaveValue('1')
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.currentTime)).toBeCloseTo(1.1, 2)
  await expect.poll(() => player.evaluate((media: HTMLVideoElement) => media.paused)).toBe(true)
  await page.getByRole('button', {name: 'Make a reel of this transition'}).click()
  await expect(page.getByRole('spinbutton', {name: 'Start (seconds)', exact: true})).toHaveValue('1.1')
  await expect(page.getByRole('spinbutton', {name: 'End (seconds)', exact: true})).toHaveValue('4')
  await page.getByRole('button', {name: 'Suggest framing by shot'}).click()
  await expect(page.getByLabel('Opening crop')).toHaveValue('center')
  await expect(page.getByLabel('Crop at 2.3s')).toHaveValue('fit')
  await expect(page.getByText(/Possible portrait footage/)).toBeVisible()
  await page.getByRole('combobox', {name: 'Opening crop'}).selectOption('fit')
  await expect(page.getByText('Keeps the entire widescreen shot', {exact: false})).toBeVisible()
  await expect(page.getByRole('button', {name: 'Add crop change at widescreen playhead'})).toBeVisible()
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
  const draftedOutline = '1. They notice a lunchbox under the chair.\n2. They ask nearby classmates who it belongs to.\n3. Ayra and Arham return it to its owner.'
  let cards: Record<string, unknown>[] = []
  let summaries: Record<string, {text: string; revision: number}> = {}
  await page.route('**/api/promo/animated/generations?**', route => route.fulfill({json: {generations: [
    {gen_id: 'school', title: 'The empty seat', status: 'media_ready', purpose: 'movie'},
  ]}}))
  await page.route('**/api/promo/animated/generation/school', route => route.fulfill({json: {
    status: 'media_ready', purpose: 'movie', title: 'The empty seat', approved_cut: source, audio_mode: 'dialogue',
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
  await page.route('**/school/sequel-idea', async route => {
    expect(route.request().postDataJSON()).toEqual({
      source_version: source, summary: facts, title: 'The missing lunchbox',
      idea: 'Find the lunchbox under the chair.', setting: '', duration_seconds: 20,
    })
    await route.fulfill({json: {idea: draftedOutline}})
  })
  let savedBrief: {key: string; title: string; idea: string; setting: string} | null = null
  await page.route('**/school/sequel-brief**', route => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      expect(body).toMatchObject({source_version: source, version: savedBrief ? 'v1' : '', title: 'The missing lunchbox',
        idea: draftedOutline, setting: savedBrief ? 'School library' : ''})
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
  await page.getByRole('button', {name: 'Improve scene outline with AI · 1 credit'}).click()
  await expect(page.getByLabel('What happens next?')).toHaveValue(draftedOutline)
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
  await expect(page.getByLabel('What happens next?')).toHaveValue(draftedOutline)
  await expect(page.getByLabel('Setting for this episode (optional)')).toHaveValue('School library')
  await page.route('**/api/promo/animated/generate', route => route.fulfill({json: {gen_id: 'episode-two'}}))
  const submitted = page.waitForRequest(request => request.url().endsWith('/animated/generate'))
  await expect(page.getByLabel('Episode length')).toHaveValue('20')
  await page.getByLabel('Episode length').selectOption('50')
  await page.getByRole('button', {name: 'Prepare 50-second storyboard'}).click()
  const body = (await submitted).postDataJSON()
  expect(body).toMatchObject({predecessor_id: 'school', predecessor_version: source, summary_revision: 1, series_card_revision: 1, episode_setting: 'School library', target_duration_seconds: 50, audio_mode: 'native'})
  expect(body.draft_key).toBe((savedBrief as {key: string} | null)?.key)
  expect(body.previous_ending).toBeUndefined()
})

test('caps portrait excerpt duration at the stored picture duration', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('audio-longer-than-picture.webm')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=600:duration=2.2', '-c:v', 'libvpx', '-c:a', 'libopus', fixture])
  const media = readFileSync(fixture)
  await page.route('**/api/promo/animated/generations?**', r => r.fulfill({json: {generations: [
    {gen_id: 'wide', title: 'School', status: 'media_ready', purpose: 'movie'},
  ]}}))
  await page.route('**/api/promo/animated/generation/wide', r => r.fulfill({json: {
    title: 'School', status: 'media_ready', purpose: 'movie', aspect_ratio: '16:9',
    result: {video: {path: 'wide-master.mp4'}, animation: {duration_seconds: 1.83}},
  }}))
  await page.route('**/wide/preview', r => r.fulfill({contentType: 'video/webm', body: media}))
  await page.goto('/app/kids')
  await page.getByRole('button', {name: /Open episode/}).click()
  await expect.poll(() => page.locator('video').first().evaluate(node => (node as HTMLVideoElement).duration))
    .toBeGreaterThan(2)
  await page.getByRole('button', {name: /^Clips & cover /}).click()
  await setDetailsOpen(page, 'Make a vertical version')
  await expect(page.getByRole('spinbutton', {name: 'End (seconds)'})).toHaveAttribute('max', '1.83')
  await expect(page.getByRole('spinbutton', {name: 'End (seconds)'})).toHaveValue('1.83')
})

test('review, reopen and publish a saved portrait with recoverable attachments', async ({page}, testInfo) => {
  const milestones: string[] = []
  await page.addInitScript(() => localStorage.setItem('vidora_consent', JSON.stringify({version:3,replay:'denied',product:'granted'})))
  await page.route('**/api/analytics/product-activity', route => {
    milestones.push(route.request().postDataJSON().name)
    return route.fulfill({status:204})
  })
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
  let artworkCalls = 0
  await page.route('**/api/cinematic/frames/thumbnail/review', r =>
    r.fulfill({json:{signature:'kids-art',credits:3,byok:false,quality:'medium',takes:[]}}))
  await page.route('**/api/cinematic/frames/thumbnail/generate', r => {
    artworkCalls++
    expect(r.request().postDataJSON()).toMatchObject({poster:true,poster_title:'School'})
    return r.fulfill({json:{id:'kids-artwork'}})
  })
  await page.route('**/api/cinematic/frames/kids-artwork', r =>
    r.fulfill({contentType:'image/jpeg',body:Buffer.from(cover.split(',')[1], 'base64')}))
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
  await page.getByRole('button', {name:'Use cinematic poster style'}).click()
  await expect(page.getByLabel('Optional cover text')).toHaveValue('School')
  await page.getByRole('button', {name:'Review AI artwork cost'}).click()
  await expect(page.getByText('One medium-quality image · 3 credits.')).toBeVisible()
  expect(artworkCalls).toBe(0)
  await page.getByRole('button', {name:'Generate AI artwork · 3 credits'}).click()
  await expect(page.getByRole('button', {name:'AI artwork',exact:true})).toBeVisible()
  expect(cover).toBe(firstCover)
  await page.getByRole('button', {name:'Save cover for upload'}).click()
  await expect(page.getByRole('button', {name:'Cover saved'})).toBeVisible()
  await page.getByRole('button', {name: 'Compare suggested frames'}).click()
  for (const label of ['Opening', 'Middle', 'Ending']) {
    await expect(page.getByRole('button', {name: new RegExp(`^${label} ·`)})).toBeVisible()
  }
  await page.getByRole('button', {name: /^Review Picture/}).click()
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
  await expect.poll(() => milestones).toEqual(['clip_editor_opened', 'clip_saved'])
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
  await page.getByRole('button', {name: 'Restore saved settings'}).click()
  await expect(page.getByLabel('Opening crop')).toHaveValue('left')
  await page.getByRole('checkbox', {name: 'Show safe-area guide'}).check()
  await expect(page.getByText('Keep faces and text inside the guide.', {exact: false})).toBeVisible()
  await expect(panel.getByRole('combobox', {name: 'Clip visibility'})).toHaveValue('private')
  await panel.getByLabel('Clip title').fill('School excerpt')
  await panel.getByLabel('Description', {exact: true}).fill('A private classroom excerpt for reviewing the vertical framing and caption track.')
  await panel.getByLabel('Tags (comma-separated)').fill('classroom, school')
  await panel.getByRole('combobox', {name: 'Caption language'}).selectOption('sv')
  await setDetailsOpen(panel, 'Create cover')
  const portraitPlayer = page.locator('video').nth(1)
  expect(milestones).not.toContain('result_played')
  await portraitPlayer.evaluate(async (node: HTMLVideoElement) => {
    node.muted = true
    node.currentTime = 0
    await node.play()
  })
  await expect.poll(() => milestones.filter(name => name === 'result_played')).toHaveLength(1)
  await portraitPlayer.evaluate((node: HTMLVideoElement) => node.pause())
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
  await expect(creator.getByRole('link', {name: 'Download', exact: true})).toHaveAttribute('download', 'plotfinch-short-retained-1.mp4')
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
  await page.route('**/api/promo/animated/generation/timing/status', r => r.fulfill({json: {status: 'media_ready'}}))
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
  await page.getByRole('button', {name: /^Sound /}).click()
  await page.getByRole('button', {name: 'Music soundtrack'}).click()
  const provider = page.locator('select').filter({has: page.locator('option[value="elevenlabs"]')})
  await expect(provider).toBeEnabled()
  await expect(provider).toHaveValue('elevenlabs')
  await expect(provider.locator('option[value="elevenlabs"]')).toHaveCount(1)
  await page.getByRole('button', {name: /^Review /}).click()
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
  test.setTimeout(60_000)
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
  await page.route('**/api/promo/animated/generation/song/status', route =>
    route.fulfill({json: {status: 'media_ready', step: 'media_ready'}}))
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
  await page.route('**/api/promo/animated/generation/repeated-chorus/status', route =>
    route.fulfill({json: {status: 'media_ready', step: 'media_ready'}}))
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
  await expect(audition).toHaveCSS('max-height', await master.evaluate(node => getComputedStyle(node).maxHeight))
  await expect.poll(() => audition.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeCloseTo(0.8, 1)
  expect(applyCount).toBe(0)
  await compare.getByRole('button', {name: 'Use this take'}).click()
  await expect(compare.getByRole('button', {name: 'Use this take'})).toHaveCount(0)
  expect(applyCount).toBe(1)
  await page.getByRole('button', {name: /^Review /}).click()
  await setDetailsOpen(page, 'Time captions to the recording')
  await expect(page.getByText('Saved on this recording', {exact: false})).toHaveCount(0)
})
