import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

const queueItem = {
  id: 91,
  topic: 'Accessible queue topic',
  channel_slug: 'wild',
  type: 'Manual',
  payload: '{"content_type":"video"}',
}

test.describe('Queue workflow states', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts' }] } }),
    )
    await page.route('**/api/queue/pending**', (route) =>
      route.fulfill({ json: { ok: true, items: [queueItem] } }),
    )
    await page.route('**/api/queue/history**', (route) =>
      route.fulfill({ json: {
        ok: true,
        total: 1,
        items: [{ ...queueItem, id: 11, status: 'done', added_at: '2026-12-01T10:00:00Z' }],
      } }),
    )
    await gotoAuthed(page, '/app/queue')
  })

  test('mobile keeps row actions visible and accessible', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const row = page.locator('.group', { hasText: queueItem.topic }).first()
    await expect(row.getByTitle('Add to calendar (choose date and time)')).toBeVisible()
    await expect(row.getByTitle('Run now')).toBeVisible()
    await expect(row.getByTitle('Remove from queue')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

  test('Bulk Add opens, labels controls, and closes with Escape', async ({ page }) => {
    await page.getByRole('button', { name: 'Bulk Add' }).click()
    await expect(page.getByRole('dialog', { name: 'Bulk add topics' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Bulk add topics' })).toHaveCount(0)
  })

  test('AI Ideas opens with labelled controls and restores with Escape', async ({ page }) => {
    await page.getByRole('button', { name: 'AI Ideas' }).click()
    await expect(page.getByRole('dialog', { name: 'AI topic ideas' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Close AI topic ideas' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'AI topic ideas' })).toHaveCount(0)
  })

  test('History exposes filters and row actions without hovering', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'History' }).click()
    await expect(page.getByLabel('Filter history by status')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Re-add Accessible queue topic to queue' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Delete Accessible queue topic from history/ })).toBeVisible()
  })
})
