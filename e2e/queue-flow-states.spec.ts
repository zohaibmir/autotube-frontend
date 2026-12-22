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
    const opener = page.getByRole('button', { name: 'Bulk Add' })
    await opener.click()
    const dialog = page.getByRole('dialog', { name: 'Bulk add topics' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Close bulk add topics' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Close bulk add topics' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('topic-only queue entry leaves narration generation to the pipeline', async ({ page }) => {
    await page.route('**/api/channels**', route => route.fulfill({ json: { ok: true, channels: [
      { slug: 'wild', name: 'WildFacts' }, { slug: 'another', name: 'Another channel' },
    ] } }))
    await page.reload()
    let submitted: Record<string, unknown> | undefined
    await page.route('**/api/queue/add', async route => {
      submitted = route.request().postDataJSON()
      await route.fulfill({ json: { ok: true, added: 1 } })
    })
    await page.getByLabel('Filter queue by channel').selectOption('wild')
    await page.getByRole('button', { name: 'Add Topic', exact: true }).click()
    await page.getByPlaceholder('Topic or video title...').fill('Mohenjo-daro ka rahasya')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect.poll(() => submitted).toMatchObject({ topic: 'Mohenjo-daro ka rahasya', channel_slug: 'wild', content_type: 'video', payload: { content_type: 'video' } })
    expect(submitted?.payload).not.toHaveProperty('scriptText')
  })

  test('AI Ideas opens with labelled controls and restores with Escape', async ({ page }) => {
    const opener = page.getByRole('button', { name: 'AI Ideas' })
    await opener.click()
    await expect(page.getByRole('dialog', { name: 'AI topic ideas' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Close AI topic ideas' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'AI topic ideas' })).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('History exposes filters and row actions without hovering', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'History' }).click()
    await expect(page.getByLabel('Filter history by status')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Re-add Accessible queue topic to queue' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Delete Accessible queue topic from history/ })).toBeVisible()
  })

  test('reduced-motion preference collapses interface transitions', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const duration = await page.getByRole('button', { name: 'Bulk Add' }).evaluate((element) =>
      getComputedStyle(element).transitionDuration,
    )
    expect(duration).toMatch(/0\.0+1ms|1e-05s/)
  })
})
