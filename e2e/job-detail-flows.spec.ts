import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

const channels = {
  ok: true,
  channels: [{ slug: 'truthnevershared', name: 'WildFactBook', auth_status: 'ok', has_token: true }],
}

async function mockJob(page: Parameters<typeof gotoAuthed>[0], job: Record<string, unknown>) {
  await page.route('**/api/pipeline/jobs/job-flow', (route) =>
    route.fulfill({ json: { ok: true, job } }),
  )
  await page.route('**/api/pipeline/status', (route) =>
    route.fulfill({ json: { status: job.status === 'running' ? 'running' : 'idle', run_id: 'job-flow' } }),
  )
  await page.route('**/api/channels**', (route) => route.fulfill({ json: channels }))
}

test.describe('Job detail states', () => {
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
    await page.route('**/api/pipeline/upload', (route) =>
      route.fulfill({ json: { ok: true, youtube_url: 'https://youtube.com/watch?v=abc' } }),
    )
    await gotoAuthed(page, '/app/jobs/job-flow')
    await expect(page.getByText('Video not yet uploaded')).toBeVisible()
    await expect(page.getByLabel('Channel')).toHaveValue('truthnevershared')
    await expect(page.getByLabel('Privacy')).toHaveValue('public')
    await page.getByRole('button', { name: 'Upload to YouTube' }).click()
    await expect(page.getByText('Uploaded to YouTube!')).toBeVisible()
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
})
