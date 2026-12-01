import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

test.describe('Calendar, Social, and Community workflows', () => {
  test('Calendar quick-add is discoverable and reports success', async ({ page }) => {
    let queued = false
    await page.route('**/api/calendar/events**', (route) =>
      route.fulfill({ json: { ok: true, events: [], queue_count: 0, video_count: 0 } }),
    )
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts' }] } }),
    )
    await page.route('**/api/queue/add', async (route) => {
      queued = route.request().postDataJSON().topic === 'Calendar test topic'
      await route.fulfill({ json: { ok: true, added: 1 } })
    })
    await gotoAuthed(page, '/app/calendar')
    const add = page.getByTitle(/^Add topic for /).first()
    await expect(add).toBeVisible()
    await add.click()
    await page.getByPlaceholder('Topic...').fill('Calendar test topic')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByText('Topic added to the calendar')).toBeVisible()
    await expect.poll(() => queued).toBe(true)
  })

  test('Social sync failures are retryable', async ({ page }) => {
    let attempts = 0
    await page.route('**/api/social/posts/stats**', (route) =>
      route.fulfill({ json: { ok: true, stats: {}, today: {} } }),
    )
    await page.route('**/api/social/posts**', (route) =>
      route.fulfill({ json: { ok: true, posts: [] } }),
    )
    await page.route('**/api/social/posts/sync-metrics', (route) => {
      attempts += 1
      return attempts === 1
        ? route.fulfill({ status: 503, json: { detail: 'Provider offline' } })
        : route.fulfill({ json: { ok: true } })
    })
    await gotoAuthed(page, '/app/social')
    await page.getByRole('button', { name: 'Sync Metrics' }).click()
    await expect(page.getByText('Sync failed')).toBeVisible()
    await page.getByRole('button', { name: 'Sync Metrics' }).click()
    await expect(page.getByText('Metrics synced')).toBeVisible()
  })

  test('Community deletion requires confirmation', async ({ page }) => {
    let deleted = false
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts' }] } }),
    )
    await page.route('**/api/community-posts**', async (route) => {
      if (route.request().method() === 'DELETE') {
        deleted = true
        return route.fulfill({ json: { ok: true } })
      }
      return route.fulfill({ json: {
        ok: true,
        posts: [{
          id: 7,
          text: 'A useful community post',
          channel_slug: 'wild',
          posted: 0,
          created_at: '2026-12-01T10:00:00Z',
        }],
      } })
    })
    await gotoAuthed(page, '/app/community')
    await page.getByRole('button', { name: 'Delete post' }).click()
    expect(deleted).toBe(false)
    await expect(page.getByRole('button', { name: 'Keep' })).toBeVisible()
    await page.getByRole('button', { name: 'Confirm delete' }).click()
    await expect.poll(() => deleted).toBe(true)
  })
})
