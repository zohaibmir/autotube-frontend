import { test, expect } from '@playwright/test'
import { gotoAuthed } from './helpers'

test('a channel can save an independent publishing schedule without changing account defaults', async ({ page }) => {
  // Recurring schedules require a paid plan. Keep the fixture independent of the login.
  await page.route('**/api/billing/usage', route => route.fulfill({ json: { plan: 'studio', used: 0, limit: 100, pct: 0 } }))
  const account = {
    mode: 'custom', enabled: true, times: ['09:30'], time: '09:30', timezone: 'Europe/Stockholm',
    days: ['mon', 'tue', 'wed', 'thu', 'fri'], per_run: 1, publish_mode: 'auto',
    daily_limit: 0, daily_credit_limit: 0, lead_minutes: 90, master_paused: false,
  }
  let channel = { ...account, mode: 'inherit' }
  const details = (schedule: typeof account) => ({
    ok: true, schedule, effective_schedule: schedule.mode === 'inherit' ? account : schedule,
    master_paused: false, next_run_at: null, daily_limit_reached: false,
  })
  await page.route('**/api/scheduler/channel-schedules', route => route.fulfill({ json: {
    ok: true, account: details(account), channels: [
      { ...details(channel), channel_slug: 'raaznama-test', channel_name: 'Raaznama Test', pending_count: 2 },
      { ...details({ ...account, mode: 'inherit' }), channel_slug: 'other-test', channel_name: 'Other Channel', pending_count: 1 },
    ],
  } }))
  await page.route('**/api/scheduler/dispatch-history*', route => route.fulfill({ json: { ok: true, history: [] } }))
  await page.route(/\/api\/scheduler\/schedule(?:\?.*)?$/, async route => {
    const request = route.request()
    const slug = new URL(request.url()).searchParams.get('channel_slug')
    if (request.method() === 'PUT') {
      expect(slug).toBe('raaznama-test')
      channel = request.postDataJSON()
    }
    await route.fulfill({ json: details(slug === 'raaznama-test' ? channel : account) })
  })
  await gotoAuthed(page, '/app/settings')
  await page.getByRole('tab', { name: 'Scheduler', exact: true }).click()
  const row = page.getByRole('row', { name: /Raaznama Test/ })
  await expect(row).toContainText('Account default (shared)')
  await row.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByRole('heading', { name: 'Raaznama Test' })).toBeVisible()
  await page.getByLabel('Scheduling mode').selectOption('custom')
  await page.getByLabel('Timezone').selectOption('Asia/Kolkata')
  await page.getByRole('combobox', { name: 'Publishing', exact: true }).selectOption('scheduled')
  await page.getByLabel('Time 1', { exact: true }).fill('18:30')
  await page.getByLabel('Start generation before publishing (minutes)').fill('120')
  await page.getByRole('button', { name: 'Save schedule' }).click()
  await expect(row).toContainText('Custom schedule')
  await expect(row).toContainText('18:30')
  expect(channel).toMatchObject({ mode: 'custom', timezone: 'Asia/Kolkata', times: ['18:30'], publish_mode: 'scheduled', lead_minutes: 120 })
  await expect(page.getByRole('row', { name: /Other Channel/ })).toContainText('Account default (shared)')
  await page.getByRole('row', { name: /Account default Custom schedule/ }).getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Timezone')).toHaveValue('Europe/Stockholm')
  await expect(page.getByLabel('Time 1', { exact: true })).toHaveValue('09:30')
})
