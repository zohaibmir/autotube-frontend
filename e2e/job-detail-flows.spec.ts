import { expect, test, type Page } from '@playwright/test'

async function gotoAuthed(page: Page, path: string) {
  await page.goto(path)
}

const channels = {
  ok: true,
  channels: [{ slug: 'truthnevershared', name: 'WildFactBook', auth_status: 'ok', has_token: true }],
}

async function mockJob(page: Page, job: Record<string, unknown>) {
  const companion = job.companion_shorts as { items?: Array<{index: number; youtube_id?: string; status?: string}> } | undefined
  await page.route('**/api/pipeline/jobs/job-flow/publication', route => route.fulfill({ json: {
    version: 1, assets: [
      { asset_key: 'main', status: job.youtube_id ? 'accepted' : 'ready', youtube_id: job.youtube_id,
        channel_slug: job.channel_slug, privacy: job.upload_privacy },
      ...(companion?.items || []).map(item => ({ asset_key: `short:${item.index}`, short_index: item.index,
        status: item.youtube_id ? 'accepted' : 'ready', youtube_id: item.youtube_id,
        channel_slug: job.channel_slug, privacy: job.upload_privacy })),
    ],
  } }))
  await page.route('**/api/pipeline/jobs/job-flow', (route) =>
    route.fulfill({ json: { ok: true, job } }),
  )
  await page.route('**/api/pipeline/status', (route) =>
    route.fulfill({ json: { status: job.status === 'running' ? 'running' : 'idle', run_id: 'job-flow' } }),
  )
  await page.route('**/api/channels**', (route) => route.fulfill({ json: channels }))
  await page.route('**/api/pipeline/jobs/job-flow/youtube-status*', route => route.fulfill({ json: {
    video_id: new URL(route.request().url()).searchParams.has('short_index') ? 'short-id' : job.youtube_id,
    readiness: 'ready', upload_status: 'processed', processing_status: 'succeeded',
    privacy: job.upload_privacy || 'public', failure_reason: null, duration: 'PT1M44S',
    definition: 'hd', checked_at: new Date().toISOString(),
  } }))
}

test.describe('Job detail states', () => {
  test.beforeEach(async ({ page }) => {
    const user = { id: 'test', user_id: 'test', role: 'user', plan: 'studio', email: 'jobs@example.invalid' }
    await page.addInitScript(account => {
      localStorage.setItem('vidora_access_token', 'fixture-token')
      localStorage.setItem('vidora_refresh_token', 'fixture-refresh')
      localStorage.setItem('vidora_user', JSON.stringify(account))
    }, user)
    // State tests must not log in to or mutate a real backend.
    await page.route(url => url.pathname.startsWith('/api/'), route => {
      const request = route.request()
      if (new URL(request.url()).pathname === '/api/auth/me') {
        return route.fulfill({ json: user })
      }
      return route.fulfill(request.method() === 'GET'
        ? { json: { ok: true } }
        : { status: 501, json: { detail: 'Unexpected non-fixture mutation' } })
    })
  })

  test('download requests a fresh private link and saves the attachment', async ({ page }) => {
    await mockJob(page, { job_id: 'job-flow', topic: 'Private film', user_id: 'test',
      status: 'done', progress: 100, events: [], channel_slug: 'truthnevershared' })
    await page.route('**/api/pipeline/jobs/job-flow/preview-url', route => route.fulfill({
      json: { url: '/api/pipeline/jobs/job-flow/preview?token=fixture' },
    }))
    await page.route('**/api/pipeline/jobs/job-flow/preview?token=fixture&download=true', route =>
      route.fulfill({ contentType: 'video/mp4', headers: { 'Content-Disposition': 'attachment; filename="film.mp4"' }, body: 'fixture' }))
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByRole('heading', { name: 'Video preview', exact: true })).toHaveCount(1)
    const saved = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download MP4' }).click()
    const file = await saved
    expect(file.suggestedFilename()).toBe('film.mp4')
    expect(await file.failure()).toBeNull()
  })

  test('running job shows live progress and actions', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow',
      topic: 'Live long-form video',
      status: 'running',
      progress: 58,
      current_step: 'Building video',
      user_id: 'test',
      channel_slug: 'truthnevershared',
      start_time: new Date().toISOString(),
      eta_seconds: 120,
      events: [],
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByText('Building video', { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cancel Job' })).toBeVisible()
  })

  test('failed job exposes recovery action and copyable detail', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow',
      topic: 'Failed long-form video',
      status: 'error',
      progress: 42,
      current_step: 'voiceover',
      user_id: 'test',
      error: 'Pexels API quota exceeded',
      events: [{ message: 'Step: voiceover' }],
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByText('Pipeline stopped')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retry from start' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible()
  })

  test('rendered job can upload with channel and privacy controls', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow',
      topic: 'Rendered long-form video',
      status: 'done',
      progress: 100,
      user_id: 'test',
      channel_slug: 'truthnevershared',
      events: [],
    })
    let body: unknown
    await page.route('**/api/pipeline/jobs/job-flow/publish', route => {
      body = route.request().postDataJSON()
      return route.fulfill({ json: { ok: true, youtube_id: 'accepted123', warnings: [] } })
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByText('Publish videos separately')).toBeVisible()
    await expect(page.getByLabel('Channel', { exact: true })).toHaveValue('truthnevershared')
    await expect(page.getByLabel('Privacy')).toHaveValue('public')
    await page.getByRole('button', { name: 'Upload main video', exact: true }).click()
    await expect(page.getByText('Upload receipt saved; YouTube may still be processing.')).toBeVisible()
    expect(body).toEqual({ asset_key: 'main', channel_slug: 'truthnevershared', privacy_status: 'public' })
  })

  test('long job shows companion video counts, duration, YouTube link and private preview action', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow', topic: 'Nalanda University Ki Ankahi Kahani', status: 'done', progress: 100,
      user_id: 'test', channel_slug: 'truthnevershared', youtube_id: 'long-id', events: [],
      companion_shorts: { requested: 2, rendered: 2, render_complete: true, uploaded: 1, upload_failed: 1, mode: 'separate', items: [
        { index: 0, title: 'Nalanda University #Shorts', status: 'uploaded', privacy: 'public', youtube_id: 'short-id', duration_seconds: 118.4, width: 1080, height: 1920, preview_available: true },
        { index: 1, title: 'Second Short', status: 'upload_failed', duration_seconds: 45, width: 1080, height: 1920, preview_available: true },
      ] },
    })
    let previewOpened = false
    await page.route('**/api/pipeline/jobs/job-flow/companion-shorts/0/preview-url', async route => {
      previewOpened = true
      await route.fulfill({ json: { url: '/api/pipeline/jobs/job-flow/companion-shorts/0/preview?token=fixture' } })
    })
    await page.route('**/api/pipeline/jobs/job-flow/companion-shorts/0/preview?token=fixture', route => route.fulfill({ status: 404, body: '' }))
    await gotoAuthed(page, '/app/jobs/job-flow')
    const panel = page.getByRole('region', { name: 'Companion Shorts' })
    await expect(panel).toBeVisible()
    await expect(panel.getByText('Separate generation')).toBeVisible()
    await expect(panel.getByText('1m 58s')).toBeVisible()
    await expect(panel.getByText('1080 × 1920').first()).toBeVisible()
    await expect(panel.getByText('Upload failed', { exact: true })).toBeVisible()
    await expect(panel.getByRole('link', { name: 'YouTube', exact: true })).toHaveAttribute('href', 'https://www.youtube.com/shorts/short-id')
    await panel.getByRole('button', { name: 'Preview', exact: true }).first().click()
    await expect.poll(() => previewOpened).toBe(true)
    await expect(panel.getByRole('button', { name: 'Hide preview' })).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(panel).toBeVisible()
  })

  test('only the selected companion uploads; main and other Shorts stay independent', async ({ page }) => {
    await mockJob(page, { job_id: 'job-flow', topic: 'History', status: 'done', progress: 100,
      channel_slug: 'truthnevershared', events: [], companion_shorts: { requested: 2, rendered: 2,
        render_complete: true, uploaded: 0, upload_failed: 0, items: [
          { index: 0, title: 'First', status: 'ready' }, { index: 1, title: 'Second', status: 'ready' },
        ] } })
    let received = false
    const mutations: Array<{ url: string; body: unknown }> = []
    await page.route('**/api/pipeline/jobs/job-flow/publication', route => route.fulfill({ json: {
      version: 1, assets: [
        { asset_key: 'main', status: 'ready' },
        { asset_key: 'short:0', short_index: 0, status: 'ready' },
        { asset_key: 'short:1', short_index: 1, status: received ? 'accepted' : 'ready',
          youtube_id: received ? 'shortvideo1' : null },
      ],
    } }))
    await page.route('**/api/pipeline/jobs/job-flow/publish', async route => {
      mutations.push({ url: new URL(route.request().url()).pathname, body: route.request().postDataJSON() })
      received = true
      await route.fulfill({ json: { youtube_id: 'shortvideo1', warnings: [] } })
    })
    await page.route('**/api/pipeline/upload', route => {
      mutations.push({ url: '/api/pipeline/upload', body: route.request().postDataJSON() })
      return route.fulfill({ status: 501, json: { detail: 'Bundled uploads are forbidden in this test' } })
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    await page.getByRole('button', { name: 'Upload Short 2', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Upload Short 2', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Upload main video', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Upload Short 1', exact: true })).toBeVisible()
    expect(mutations).toEqual([{ url: '/api/pipeline/jobs/job-flow/publish', body: {
      asset_key: 'short:1', channel_slug: 'truthnevershared', privacy_status: 'public',
    } }])
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('region', { name: 'Independent YouTube uploads' })).toBeVisible()
  })

  test('uncertain companion can be linked but cannot be blindly uploaded again', async ({ page }) => {
    await mockJob(page, { job_id: 'job-flow', topic: 'History', status: 'done', progress: 100,
      channel_slug: 'truthnevershared', youtube_id: 'mainvideo01', events: [] })
    let linked = false
    let checks = 0
    await page.route('**/api/pipeline/jobs/job-flow/publication', route => route.fulfill({ json: {
      version: 1, assets: [{ asset_key: 'main', status: 'accepted', youtube_id: 'mainvideo01' },
        { asset_key: 'short:1', short_index: 1, status: linked ? 'accepted' : 'unconfirmed',
          youtube_id: linked ? 'shortvideo1' : null }],
    } }))
    await page.route('**/api/pipeline/jobs/job-flow/publication/reconcile', route => {
      expect(route.request().postDataJSON()).toEqual({ asset_key: 'short:1', youtube_id: 'shortvideo1' })
      linked = true
      checks += 1
      return route.fulfill({ json: { youtube_id: 'shortvideo1', warnings: [] } })
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    const panel = page.getByRole('region', { name: 'Independent YouTube uploads' })
    await expect(panel.getByRole('button', { name: /upload/i })).toHaveCount(0)
    await panel.getByLabel('YouTube video ID for Short 2').fill('shortvideo1')
    await panel.getByRole('button', { name: 'Check and link Short 2' }).click()
    await expect(panel.getByLabel('YouTube video ID for Short 2')).toHaveCount(0)
    await expect(panel.getByRole('link', { name: 'Open delivery in Studio' })).toHaveCount(2)
    expect(checks).toBe(1)
  })

  test('older publishing API never falls back to uploading a bundle', async ({ page }) => {
    await mockJob(page, { job_id: 'job-flow', topic: 'History', status: 'done', progress: 100,
      channel_slug: 'truthnevershared', events: [] })
    await page.route('**/api/pipeline/jobs/job-flow/publication', route =>
      route.fulfill({ status: 404, json: { detail: 'Not Found' } }))
    const writes: string[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().includes('/api/pipeline/')) writes.push(request.url())
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByText('Separate uploads are unavailable.', { exact: false })).toBeVisible()
    const panel = page.getByRole('region', { name: 'Independent YouTube uploads' })
    await expect(panel.getByRole('button', { name: /^Upload/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Upload to YouTube', exact: true })).toHaveCount(0)
    expect(writes).toEqual([])
  })

  test('private upload explains why the first comment is unavailable', async ({ page }) => {
    await mockJob(page, { job_id: 'job-flow', topic: '[Short] Private video', status: 'done', progress: 100,
      channel_slug: 'truthnevershared', youtube_id: 'short-id', upload_privacy: 'private',
      events: [{ level: 'warning', message: 'First comment could not be posted; retry later' }] })
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByText('First comment unavailable while the video is private.')).toBeVisible()
  })

  test('published Short links to Shorts watch URL', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow',
      topic: '[Short] Three hearts',
      status: 'done',
      progress: 100,
      user_id: 'test',
      channel_slug: 'truthnevershared',
      youtube_id: 'short-id',
      events: [],
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByRole('link', { name: 'Watch' })).toHaveAttribute(
      'href',
      'https://youtube.com/shorts/short-id',
    )
  })

  test('server error offers retry without claiming the job is missing', async ({ page }) => {
    await page.route('**/api/pipeline/jobs/job-flow', (route) =>
      route.fulfill({ status: 500, json: { detail: 'Temporary database failure' } }),
    )
    await page.route('**/api/pipeline/status', (route) => route.fulfill({ json: { status: 'idle' } }))
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByText("Couldn't load this job")).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  })

  test('public upload stays processing until a read-only refresh confirms readiness', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow', topic: 'Processing main video', status: 'done', progress: 100,
      channel_slug: 'truthnevershared', youtube_id: 'main-id', upload_privacy: 'public', events: [],
      companion_shorts: { requested: 1, rendered: 1, render_complete: true, uploaded: 1,
        upload_failed: 0, mode: 'separate', items: [{ index: 0, title: 'Ready companion',
          status: 'uploaded', privacy: 'public', youtube_id: 'short-id', preview_available: false }] },
    })
    let ready = false
    let writes = 0
    await page.route('**/api/pipeline/upload', async route => {
      writes += 1
      await route.fulfill({ status: 500, json: { detail: 'Status checks must not upload' } })
    })
    await page.route('**/api/pipeline/jobs/job-flow/youtube-status*', async route => {
      expect(route.request().method()).toBe('GET')
      const short = new URL(route.request().url()).searchParams.get('short_index') === '0'
      const assetReady = short || ready
      await route.fulfill({ json: {
        video_id: short ? 'short-id' : 'main-id', readiness: assetReady ? 'ready' : 'processing',
        upload_status: assetReady ? 'processed' : 'uploaded',
        processing_status: assetReady ? 'succeeded' : 'processing',
        privacy: 'public', failure_reason: null, duration: assetReady ? 'PT6M30S' : 'P0D',
        definition: assetReady ? 'hd' : 'sd', checked_at: new Date().toISOString(),
      } })
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    const output = page.getByRole('region', { name: 'Main video processing' })
    await expect(output.getByText('Processing on YouTube', { exact: true })).toBeVisible()
    await expect(output.getByRole('link', { name: 'Open on YouTube' })).toBeVisible()
    await expect(output.getByRole('link', { name: 'Watch', exact: true })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Companion Shorts' })
      .getByText('Public · Ready', { exact: true }).first()).toBeVisible()
    ready = true
    await output.getByRole('button', { name: 'Refresh YouTube status' }).click()
    await expect(output.getByText('Public · Ready', { exact: true })).toBeVisible()
    await expect(output.getByRole('link', { name: 'Watch', exact: true })).toHaveAttribute(
      'href', 'https://youtube.com/watch?v=main-id',
    )
    expect(writes).toBe(0)
  })

  test('failed status lookup remains unverified and can be retried without an upload', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow', topic: 'Status lookup error', status: 'done', progress: 100,
      channel_slug: 'truthnevershared', youtube_id: 'main-id', upload_privacy: 'public', events: [],
    })
    let calls = 0
    await page.route('**/api/pipeline/jobs/job-flow/youtube-status*', async route => {
      calls += 1
      await route.fulfill(calls === 1
        ? { status: 502, json: { detail: 'YouTube status temporarily unavailable' } }
        : { json: { video_id: 'main-id', readiness: 'failed', privacy: 'public',
          failure_reason: 'invalidFile', checked_at: new Date().toISOString() } })
    })
    await gotoAuthed(page, '/app/jobs/job-flow')
    const output = page.getByRole('region', { name: 'Main video processing' })
    await expect(output.getByText('Uploaded · Not verified', { exact: true })).toBeVisible()
    await expect(output.getByRole('alert')).toHaveText('YouTube status temporarily unavailable')
    expect(calls).toBe(1)
    await output.getByRole('button', { name: 'Refresh YouTube status' }).click()
    await expect(output.getByText('YouTube processing failed', { exact: true })).toBeVisible()
    await expect(output.getByRole('alert')).toHaveText('YouTube reason: invalidFile')
    await expect(page.getByRole('button', { name: 'Retry from start' })).toHaveCount(0)
  })

  test('older API without processing checks offers Studio rather than claiming readiness', async ({ page }) => {
    await mockJob(page, {
      job_id: 'job-flow', topic: 'Older API', status: 'done', progress: 100,
      channel_slug: 'truthnevershared', youtube_id: 'main-id', upload_privacy: 'public', events: [],
    })
    await page.route('**/api/pipeline/jobs/job-flow/youtube-status*', route =>
      route.fulfill({ status: 404, json: { detail: 'Not Found' } }),
    )
    await gotoAuthed(page, '/app/jobs/job-flow')
    const output = page.getByRole('region', { name: 'Main video processing' })
    await expect(output.getByRole('alert')).toContainText('An API update may be required')
    await expect(output.getByText('Uploaded · Not verified', { exact: true })).toBeVisible()
    await expect(output.getByRole('link', { name: 'Open YouTube Studio' })).toHaveAttribute(
      'href', 'https://studio.youtube.com/video/main-id/edit',
    )
    await expect(output.getByRole('link', { name: 'Watch', exact: true })).toHaveCount(0)
  })
})
