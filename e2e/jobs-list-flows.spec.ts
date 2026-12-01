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
