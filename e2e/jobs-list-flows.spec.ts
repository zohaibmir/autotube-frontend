import { expect, test, type Route } from '@playwright/test'
import { gotoAuthed } from './helpers'

const JOBS = [
  { job_id: 'error-1', topic: 'Bird facts', status: 'error', progress: 40, channel_slug: 'wild', start_time: '2026-11-30T10:00:00Z' },
  { job_id: 'done-1', topic: 'Octopus facts', status: 'done', progress: 100, channel_slug: 'wild', start_time: '2026-12-01T10:00:00Z' },
]

function fulfillFilteredJobs(route: Route) {
  const url = new URL(route.request().url())
  const search = (url.searchParams.get('search') ?? '').toLowerCase()
  const status = url.searchParams.get('status')
  const channel = url.searchParams.get('channel_slug')
  const jobs = JOBS.filter((job) =>
    (!search || `${job.topic} ${job.job_id} ${job.channel_slug}`.toLowerCase().includes(search))
    && (!status || job.status === status)
    && (!channel || job.channel_slug === channel),
  )
  return route.fulfill({ json: { ok: true, jobs, total: jobs.length, limit: 25, offset: 0 } })
}

test.describe('Jobs list workflows', () => {
  test('filters persist in the URL and narrow visible jobs', async ({ page }) => {
    await page.route('**/api/pipeline/jobs**', fulfillFilteredJobs)
    await page.route('**/api/pipeline/lock-status', (route) => route.fulfill({ json: { running: false, jobs: [] } }))
    await gotoAuthed(page, '/app/jobs')
    await page.getByRole('button', { name: 'error', exact: true }).click()
    await page.getByPlaceholder('Search topic or channel…').fill('Bird')
    await expect(page).toHaveURL(/status=error/)
    await expect(page).toHaveURL(/q=Bird/)
    await expect(page.getByText('Bird facts')).toBeVisible()
    await expect(page.getByText('Octopus facts')).toHaveCount(0)
  })

  test('newest jobs render before older jobs even if the response is unordered', async ({ page }) => {
    await page.route('**/api/pipeline/jobs**', fulfillFilteredJobs)
    await page.route('**/api/pipeline/lock-status', (route) =>
      route.fulfill({ json: { running: false, jobs: [] } }),
    )
    await gotoAuthed(page, '/app/jobs')
    const rows = page.locator('tbody tr')
    await expect(rows.first()).toContainText('Octopus facts')
    await expect(rows.nth(1)).toContainText('Bird facts')
  })

  test('status pills show the lifecycle, never "Published" without public visibility', async ({ page }) => {
    const jobs = [
      { job_id: 'preview', topic: 'Preview only', status: 'done', start_time: '2026-12-05T10:00:00Z' },
      { job_id: 'private', topic: 'Private upload', status: 'done', youtube_id: 'p1', upload_privacy: 'private', start_time: '2026-12-04T10:00:00Z' },
      { job_id: 'legacy', topic: 'Legacy upload', status: 'done', youtube_id: 'l1', start_time: '2026-12-03T10:00:00Z' },
      {
        job_id: 'public', topic: 'Public upload', status: 'done', youtube_id: 'q1', upload_privacy: 'public', start_time: '2026-12-02T10:00:00Z',
        lifecycle: { state: 'published', label: 'Published', tone: 'success' },
      },
      { job_id: 'killed', topic: 'Stopped run', status: 'error', cancelled_at: '2026-12-01T10:05:00Z', start_time: '2026-12-01T10:00:00Z' },
    ]
    await page.route('**/api/pipeline/jobs**', (route) =>
      route.fulfill({ json: { ok: true, jobs, total: jobs.length, limit: 25, offset: 0 } }),
    )
    await page.route('**/api/pipeline/lock-status', (route) => route.fulfill({ json: { running: false, jobs: [] } }))
    await gotoAuthed(page, '/app/jobs')
    const badge = (topic: string) => page.locator('tbody tr', { hasText: topic }).getByTestId('job-lifecycle-badge')
    await expect(badge('Preview only')).toHaveText(/Ready to publish/)
    await expect(badge('Private upload')).toHaveText(/Uploaded \(private\)/)
    await expect(badge('Legacy upload')).toHaveText(/On YouTube/)
    await expect(badge('Public upload')).toHaveText(/Published/)
    await expect(badge('Stopped run')).toHaveText(/Cancelled/)
  })

  test('load failures provide a real retry state', async ({ page }) => {
    let requests = 0
    await page.route('**/api/pipeline/jobs**', (route) => {
      requests += 1
      return requests <= 2
        ? route.fulfill({ status: 500, json: { detail: 'Temporary failure' } })
        : route.fulfill({ json: { ok: true, jobs: JOBS } })
    })
    await page.route('**/api/pipeline/lock-status', (route) => route.fulfill({ json: { running: false, jobs: [] } }))
    await gotoAuthed(page, '/app/jobs')
    await expect(page.getByText("Couldn't load jobs")).toBeVisible()
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByText('Octopus facts')).toBeVisible()
  })

  test('selection controls expose bulk actions without overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/api/pipeline/jobs**', (route) => route.fulfill({ json: { ok: true, jobs: JOBS } }))
    await page.route('**/api/pipeline/lock-status', (route) => route.fulfill({ json: { running: false, jobs: [] } }))
    await gotoAuthed(page, '/app/jobs')
    await page.getByRole('checkbox', { name: 'Select Bird facts' }).check()
    await expect(page.getByText('1 selected')).toBeVisible()
    await expect(page.getByRole('button', { name: /Retry \(1\)/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})
