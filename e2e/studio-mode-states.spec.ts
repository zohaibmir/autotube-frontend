import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { gotoAuthed } from './helpers'

test.describe('Studio mode states', () => {
  test('Shorts modes and Kids tabs remain usable and accessible', async ({ page }) => {
    test.setTimeout(120_000)
    await page.route('**/api/channels**', (route) =>
      route.fulfill({ json: { ok: true, channels: [{ slug: 'wild', name: 'WildFacts', is_default: true }] } }),
    )
    await page.route('**/api/channel-profiles/**', (route) =>
      route.fulfill({ json: { ok: true, profile: { shorts_duration_seconds: 120 } } }),
    )
    await page.route('**/api/shorts/script/status', (route) =>
      route.fulfill({ json: { status: 'idle' } }),
    )

    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await gotoAuthed(page, '/app/shorts')
      await page.getByRole('button', { name: /Script Short.*Voice narration/ }).click()
      await expect(page.getByRole('region', { name: 'Script Short creator' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

      await page.goto('/app/kids')
      const characters = page.getByRole('button', { name: 'Characters', exact: true })
      await characters.click()
      await expect(characters).toHaveClass(/bg-white/)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      const audit = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze()
      expect(audit.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map(({ target }) => target),
      }))).toEqual([])
    }
  })

  test('Studio Content and Tools keep URL state and mobile navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await gotoAuthed(page, '/app/studio?tab=tools')
    await expect(page.getByRole('button', { name: 'Tools' })).toHaveClass(/border-b-2/)
    await page.getByRole('button', { name: 'Content' }).click()
    await expect(page).toHaveURL(/\/app\/studio$/)
    await page.getByRole('button', { name: 'Tools' }).click()
    await expect(page).toHaveURL(/tab=tools/)
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeHidden()
  })
})
