import { expect, test } from '@playwright/test'

const user = {
  id: 'calendar-fixture',
  user_id: 'calendar-fixture',
  plan: 'studio',
  role: 'user',
  email: 'calendar@example.invalid',
}
const now = new Date()
const at = (hours: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, 0).toISOString()
const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
const fixtures = [
  {
    id: 'queue-1',
    source: 'queue',
    type: 'Shorts',
    title: 'School day',
    status: 'pending',
    scheduled_at: at(9),
    channel_slug: 'kids',
    queue_id: 1,
  },
  {
    id: 'queue-2',
    source: 'queue',
    type: 'Manual',
    title: 'History story',
    status: 'pending',
    scheduled_at: at(10),
    channel_slug: 'history',
    queue_id: 2,
  },
  {
    id: 'video-3',
    source: 'video',
    type: 'Scheduled publication',
    title: 'Ocean film',
    status: 'scheduled',
    published_date: at(12),
    channel_slug: 'kids',
    youtube_id: 'fixture',
  },
  {
    id: 'video-4',
    source: 'video',
    type: 'Published',
    title: 'ABC video',
    status: 'published',
    published_date: at(14),
    channel_slug: 'kids',
    youtube_id: 'fixture2',
  },
  {
    id: 'forecast-5',
    source: 'schedule',
    type: 'Generation slot',
    title: 'Account default · Generation slot',
    status: 'planned',
    scheduled_at: at(16),
  },
]

test.beforeEach(async ({ page }) => {
  await page.addInitScript((account) => {
    localStorage.setItem('vidora_access_token', 'fixture-token')
    localStorage.setItem('vidora_refresh_token', 'fixture-refresh')
    localStorage.setItem('vidora_user', JSON.stringify(account))
  }, user)
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/auth/me') return route.fulfill({ json: user })
      if (path === '/api/channels')
        return route.fulfill({
          json: {
            channels: [
              { slug: 'kids', name: 'Kids Channel' },
              { slug: 'history', name: 'History Channel' },
            ],
          },
        })
      if (path === '/api/calendar/events') {
        const filter = new URL(route.request().url()).searchParams.get('channel_slug')
        return route.fulfill({
          json: {
            ok: true,
            events: filter ? fixtures.filter((event) => event.channel_slug === filter) : fixtures,
          },
        })
      }
      if (path === '/api/scheduler/schedule')
        return route.fulfill({
          json: {
            ok: true,
            schedule: { lead_minutes: 120 },
            effective_schedule: { lead_minutes: 120, mode: 'custom' },
          },
        })
      if (path === '/api/analytics/best-times')
        return route.fulfill({
          json: {
            ok: true,
            has_enough_data: true,
            recommendations: [{ day: 'Wednesday', time_block: '4pm–8pm', sample_size: 5 }],
          },
        })
      if (path === '/api/queue/pending') return route.fulfill({ json: { items: [] } })
      return route.fulfill({ json: { ok: true } })
    },
  )
})

test('calendar distinguishes publication states and opens every event in a crowded day', async ({ page }) => {
  await page.goto('/app/calendar')
  await expect(page.getByRole('heading', { name: 'Content calendar' })).toBeVisible()
  await expect(page.getByRole('button', { name: /YouTube scheduled 1/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Published 1/ })).toBeVisible()
  await page.getByRole('button', { name: '+2 more', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Calendar event details' })
  await expect(drawer.getByRole('button', { name: /ABC video/ })).toBeVisible()
  await expect(drawer.getByRole('button', { name: /Account default · Generation slot/ })).toBeVisible()
  await drawer.getByRole('button', { name: /Ocean film/ }).click()
  await expect(drawer.getByText('Scheduled on YouTube', { exact: true })).toBeVisible()
  await expect(drawer.getByRole('link', { name: 'Open YouTube Studio' })).toBeVisible()
  await drawer.getByRole('button', { name: 'Close calendar event details' }).click()
  await page.getByRole('button', { name: /Published 1/ }).click()
  await expect(page.getByRole('button', { name: /ABC video/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Ocean film/ })).toHaveCount(0)
  await page.getByRole('button', { name: /Showing Published/ }).click()
  await page.getByRole('button', { name: 'Week', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Previous week' })).toBeVisible()
  await page.getByRole('button', { name: 'Agenda', exact: true }).click()
  await expect(page.getByRole('button', { name: /School day/ })).toBeVisible()
  await page.getByRole('button', { name: /School day/ }).click()
  let reschedule: any
  await page.route('**/api/calendar/update-scheduled', async (route) => {
    reschedule = route.request().postDataJSON()
    await route.fulfill({ json: { ok: true } })
  })
  await drawer.getByLabel('Date and time').fill(`${day}T15:00`)
  await drawer.getByRole('button', { name: 'Save schedule' }).click()
  await expect(page.getByText('Topic rescheduled')).toBeVisible()
  expect(reschedule).toMatchObject({ topic_id: 1, exact_publish: false })
})

test('quick planning inherits the channel filter and submits the selected short and exact time', async ({
  page,
}) => {
  let added: any
  await page.route('**/api/queue/add', async (route) => {
    added = route.request().postDataJSON()
    await route.fulfill({ json: { ok: true, added: 1 } })
  })
  await page.goto('/app/calendar')
  await page.getByLabel('Filter calendar by channel').selectOption('kids')
  await page.getByRole('button', { name: 'Plan video', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Channel for new topic')).toHaveValue('kids')
  await dialog.getByPlaceholder('Topic...').fill('Learning numbers')
  await dialog.getByLabel('Format', { exact: true }).selectOption('shorts')
  await dialog.getByRole('button', { name: 'Exact YouTube publish' }).click()
  await expect(dialog.getByText('Generation starts 120 minutes before publication.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Suggest publishing time' }).click()
  await dialog.getByRole('button', { name: /Wednesday · 4pm–8pm UTC/ }).click()
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('Topic added to the calendar')).toBeVisible()
  expect(added).toMatchObject({
    topic: 'Learning numbers',
    channel_slug: 'kids',
    content_type: 'shorts',
    exact_publish: true,
  })
  expect(new Date(added.scheduled_date).getTime()).toBeGreaterThan(Date.now())
})

test('mobile starts in agenda mode without horizontal page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/app/calendar')
  await expect(page.getByRole('button', { name: 'Agenda', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('button', { name: /ABC video/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: /ABC video/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('dragging a pending topic moves its date and preserves the local time', async ({ page }) => {
  let reschedule: any
  await page.route('**/api/calendar/update-scheduled', async (route) => {
    reschedule = route.request().postDataJSON()
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto('/app/calendar')
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getDate() === 1 ? 1 : -1))
  const targetDay = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`
  const cell = page.getByTitle(`Add topic for ${targetDay}`).locator('../..')
  await page.getByRole('button', { name: /School day/ }).dragTo(cell)
  await expect(page.getByText('Topic rescheduled')).toBeVisible()
  expect(reschedule).toMatchObject({ topic_id: 1, exact_publish: false })
  const result = new Date(reschedule.scheduled_at)
  expect(result.getDate()).toBe(target.getDate())
  expect(result.getHours()).toBe(9)
})
