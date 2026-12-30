import { expect, test } from '@playwright/test'

const queueItem = {
  id: 91,
  topic: 'Accessible queue topic',
  channel_slug: 'wild',
  type: 'Manual',
  payload: '{"content_type":"video"}',
}

test.describe('Queue workflow states', () => {
  test.beforeEach(async ({ page }) => {
    const user = {id:'queue-fixture', user_id:'queue-fixture', role:'user', plan:'studio', email:'queue@example.invalid'}
    await page.addInitScript(account => {
      localStorage.setItem('vidora_access_token','queue-test-token')
      localStorage.setItem('vidora_refresh_token','queue-test-refresh')
      localStorage.setItem('vidora_user',JSON.stringify(account))
    }, user)
    await page.route(url => url.pathname.startsWith('/api/'), route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/auth/me') return route.fulfill({json:user})
      if (path === '/api/billing/usage') return route.fulfill({json:{plan:'studio',used:0,limit:100,pct:0}})
      if (path === '/api/generations') return route.fulfill({json:{generations:[]}})
      return route.fulfill({json:{ok:true}})
    })
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts' }] } }),
    )
    await page.route('**/api/queue/pending**', (route) =>
      route.fulfill({ json: { ok: true, items: [queueItem], total: 1 } }),
    )
    await page.route('**/api/queue/history**', (route) =>
      route.fulfill({ json: {
        ok: true,
        total: 1,
        items: [{ ...queueItem, id: 11, status: 'done', added_at: '2026-12-01T10:00:00Z' }],
      } }),
    )
    await page.goto('/app/queue')
  })

  test('mobile keeps row actions visible and accessible', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const row = page.locator('.group', { hasText: queueItem.topic }).first()
    await expect(row.getByTitle('Add to calendar (choose date and time)')).toBeVisible()
    await expect(row.getByTitle('Run now')).toBeVisible()
    await expect(row.getByTitle('Remove from queue')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

  test('all-channel queue paginates and searches beyond the first page', async ({ page }) => {
    const topics = Array.from({ length: 205 }, (_, i) => ({
      ...queueItem, id: i + 1, topic: i === 204 ? 'Rare second-channel topic' : `Topic ${i + 1}`,
      channel_slug: i < 150 ? 'wild' : 'another',
    }))
    await page.route('**/api/channels**', route => route.fulfill({ json: { ok: true, channels: [
      { slug: 'wild', name: 'WildFacts' }, { slug: 'another', name: 'Another channel' },
    ] } }))
    await page.route('**/api/queue/pending**', route => {
      const params = new URL(route.request().url()).searchParams
      const q = (params.get('q') || '').toLowerCase()
      const channel = params.get('channel_slug')
      const filtered = topics.filter(item => (!channel || item.channel_slug === channel) && item.topic.toLowerCase().includes(q))
      const offset = Number(params.get('offset') || 0)
      const limit = Number(params.get('limit') || 300)
      return route.fulfill({ json: { ok: true, total: filtered.length, items: filtered.slice(offset, offset + limit) } })
    })
    let reorder: { ordered_ids: number[]; preserve_positions: boolean } | undefined
    await page.route('**/api/queue/reorder', route => {
      reorder = route.request().postDataJSON()
      return route.fulfill({ json: { ok: true } })
    })
    await page.reload()
    await expect(page.getByText('Showing 1–100 of 205')).toBeVisible()
    const handles = page.getByRole('button', { name: 'Drag to reorder' })
    await handles.nth(0).dragTo(handles.nth(1), { steps: 10 })
    await expect.poll(() => reorder?.ordered_ids.slice(0, 3)).toEqual([2, 1, 3])
    expect(reorder?.preserve_positions).toBe(true)
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByText('Showing 101–200 of 205')).toBeVisible()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByText('Rare second-channel topic').first()).toBeVisible()
    await page.getByLabel('Search queue topics').fill('Rare')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByText('Showing 1–1 of 1')).toBeVisible()
    await expect(page.getByText('Rare second-channel topic').first()).toBeVisible()
    await page.getByLabel('Filter queue by channel').selectOption('wild')
    await expect(page.getByText('No matching topics')).toBeVisible()
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(page.getByText('Showing 1–100 of 150')).toBeVisible()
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
    const steps: string[] = []
    await page.route('**/api/analytics/product-activity', route => {
      steps.push(route.request().postDataJSON().name)
      return route.fulfill({status:204})
    })
    await page.evaluate(() => localStorage.setItem('vidora_consent', JSON.stringify({version:3,replay:'denied',product:'granted'})))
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
    await expect.poll(() => steps).toEqual(['queue_form_opened','queue_topic_added'])
  })

  test('queue topic can override the channel companion count to zero', async ({ page }) => {
    await page.route('**/api/channel-profiles/wild', route => route.fulfill({ json: { ok: true, profile: {
      default_format: 'longform', default_long_duration_minutes: 8, default_companion_shorts_count: 2, default_companion_shorts_mode: 'separate',
    } } }))
    let submitted: Record<string, unknown> | undefined
    await page.route('**/api/queue/add', async route => {
      submitted = route.request().postDataJSON()
      await route.fulfill({ json: { ok: true, added: 1 } })
    })
    await page.getByRole('button', { name: 'Add Topic', exact: true }).click()
    await expect(page.getByLabel('Companion Shorts count').locator('option', { hasText: 'Channel default (2)' })).toHaveCount(1)
    await expect(page.getByLabel('Queue long-video length').locator('option', { hasText: 'Channel default (8 min)' })).toHaveCount(1)
    await page.getByLabel('Queue long-video length').selectOption('12')
    await page.getByLabel('Companion Shorts count').selectOption('0')
    await page.getByPlaceholder('Topic or video title...').fill('Long video only')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect.poll(() => submitted).toMatchObject({ content_type: 'video', payload: { shortsCount: 0, long_duration_minutes: 12 } })
  })

  test('existing long video queue item can edit its companion settings', async ({ page }) => {
    let submitted: Record<string, unknown> | undefined
    await page.route('**/api/queue/91/companion-shorts', async route => {
      submitted = route.request().postDataJSON()
      await route.fulfill({ json: { ok: true } })
    })
    await page.getByRole('button', { name: 'Edit video generation settings' }).click()
    await page.getByLabel('Queue long-video length').selectOption('20')
    await page.getByLabel('Companion Shorts count').selectOption('2')
    await page.getByLabel('Companion Shorts mode').selectOption('extract')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => submitted).toEqual({ shorts_count: 2, shorts_mode: 'extract', long_duration_minutes: 20 })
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
