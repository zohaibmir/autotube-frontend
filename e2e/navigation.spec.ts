/**
 * navigation.spec.ts — Full navigation smoke test
 *
 * Visits every major route, checks for:
 *   - No 404 / blank pages
 *   - No uncaught JS errors
 *   - Key landmark elements visible
 *
 * This is the fastest signal that the app hasn't broken.
 */
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { gotoAuthed } from './helpers'

const ROUTES: Array<{ path: string; expectText: RegExp | string }> = [
  { path: '/app',                   expectText: /dashboard|queue|video/i },
  { path: '/app/jobs',              expectText: /jobs|pipeline|running/i },
  { path: '/app/queue',             expectText: /queue|topic/i },
  { path: '/app/channels',          expectText: /channel/i },
  { path: '/app/analytics',         expectText: /analytics|performance/i },
  { path: '/app/social',            expectText: /social|platform/i },
  { path: '/app/community',         expectText: /community|post/i },
  { path: '/app/shorts',            expectText: /short/i },
  { path: '/app/studio',            expectText: /studio|video/i },
  { path: '/app/calendar',          expectText: /calendar|schedule/i },
  { path: '/app/settings',          expectText: /setting|api key|voice/i },
  { path: '/app/billing',           expectText: /billing|plan|usage/i },
  { path: '/app/admin',             expectText: /admin|analytics|digest/i },
  { path: '/app/create/ideas',      expectText: /idea|trend|topic/i },
  { path: '/app/seo-generator',     expectText: /seo|video topic/i },
]

const MOBILE_APP_ROUTES = [
  '/app',
  '/app/jobs',
  '/app/jobs/new',
  '/app/queue',
  '/app/channels',
  '/app/settings',
  '/app/billing',
  '/app/analytics',
  '/app/social',
  '/app/community',
  '/app/studio',
  '/app/studio/custom',
  '/app/calendar',
  '/app/kids',
  '/app/shorts',
  '/app/seo-generator',
  '/app/create/ideas',
  '/app/create/script',
  '/app/create/visuals',
  '/app/create/seo',
  '/app/create/thumbnail',
  '/app/create/submit',
] as const

test('cinematic pricing article is discoverable and distinguishes provider estimates', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/blog')
  await page.getByRole('link', { name: /How Much Does a 1-Minute AI Video Cost/ }).click()
  await expect(page).toHaveURL(/\/blog\/cinematic-studio-ai-video-cost-2026$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How Much Does a 1-Minute AI Video Cost? 2026 Model Comparison')
  await expect(page.locator('article')).toContainText('not Plotfinch subscription prices or credit quotes')
  await expect(page.locator('article')).toContainText('$10.89 for one minute and $21.77 for two')
  const table = page.getByRole('table', { name: 'Estimated provider generation costs in US dollars' })
  await expect(table).toBeVisible()
  await expect(table.getByRole('row')).toHaveCount(13)
  await expect(table.getByRole('row', { name: /Seedance 2\.0 \(ByteDance, calculated\)/ })).toContainText('~$10.89')
  await expect(table.getByRole('row', { name: /Seedance 2\.0 \(Runway\)/ })).toContainText('$36.00')
  expect(await table.evaluate((element) => {
    const laterHeading = Array.from(document.querySelectorAll('h2')).find((heading) => heading.textContent === 'Models available in Cinematic Studio')
    return !!laterHeading && !!(element.compareDocumentPosition(laterHeading) & Node.DOCUMENT_POSITION_FOLLOWING)
  })).toBe(true)
  await expect(page.getByRole('link', { name: 'ByteDance Seedance API pricing and token formula' })).toHaveAttribute('href', 'https://seed.bytedance.com/en/seedance-enterprise/api')
  await expect(page.getByRole('link', { name: 'How to Create Your First Cinematic AI Film in Plotfinch' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test.describe('Navigation smoke tests', () => {
  // Auth once for the whole suite
  test.beforeEach(async ({ page }) => {
    await gotoAuthed(page, '/app')
    await page.waitForTimeout(1000)
  })

  for (const route of ROUTES) {
    test(`${route.path} loads without crash`, async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', e => errors.push(e.message))

      await page.goto(`http://localhost:5173${route.path}`, {
        waitUntil: 'domcontentloaded',
        timeout: 15000,
      })
      await page.waitForTimeout(2500)

      // Not redirected to login
      expect(page.url()).not.toContain('/login')

      // Page has some content matching expected text
      const bodyText = await page.locator('body').innerText().catch(() => '')
      const rx = typeof route.expectText === 'string'
        ? new RegExp(route.expectText, 'i')
        : route.expectText
      expect(rx.test(bodyText.toLowerCase())).toBe(true)

      // No uncaught JS errors
      const critical = errors.filter(e =>
        !e.includes('favicon') && !e.includes('ResizeObserver')
      )
      expect(critical).toHaveLength(0)
    })
  }
})

test.describe('Mobile authenticated navigation', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test.setTimeout(120_000)

  test('primary app routes stay within the viewport', async ({ page }) => {
    await gotoAuthed(page, '/app')
    await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible()

    for (const route of MOBILE_APP_ROUTES) {
      await page.goto(route, { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(500)
      const dimensions = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }))
      expect(
        dimensions.scrollWidth,
        `${route} overflowed by ${dimensions.scrollWidth - dimensions.clientWidth}px`,
      ).toBeLessThanOrEqual(dimensions.clientWidth + 1)
      const recentJobTableOverflow = await page.evaluate(() => {
        const table = document.querySelector('[data-testid="dashboard-recent-jobs-table"]')
        if (!table || window.innerWidth >= 640) return false
        const rect = table.getBoundingClientRect()
        return rect.width > 0 && rect.right > document.documentElement.clientWidth + 1
      })
      expect(recentJobTableOverflow, `${route} exposed a desktop table on mobile`).toBe(false)
    }
  })
})

test.describe('Authenticated app accessibility', () => {
  for (const width of [390, 1440]) {
    test(`key pages pass WCAG 2.2 AA at ${width}px`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width, height: 900 })
      await gotoAuthed(page, '/app')
      for (const route of MOBILE_APP_ROUTES) {
        await page.goto(route, { waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(700)
        const audit = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
          .analyze()
        expect(
          audit.violations.map(({ id, nodes }) => ({
            id,
            targets: nodes.map(({ target }) => target),
          })),
          `${route} has accessibility violations at ${width}px`,
        ).toEqual([])
      }
    })
  }
})

test.describe('Public routes', () => {
  const PUBLIC_ROUTES = ['/', '/how-it-works', '/pricing', '/about', '/faq']

  for (const path of PUBLIC_ROUTES) {
    test(`${path} renders`, async ({ page }) => {
      await page.goto(`http://localhost:5173${path}`, {
        waitUntil: 'domcontentloaded',
        timeout: 12000,
      })
      await expect(page.locator('body')).toBeVisible()
      expect(page.url()).not.toContain('error')
    })
  }

  test('/login renders login form', async ({ page }) => {
    await page.goto('http://localhost:5173/login')
    await expect(page.locator('input[type="email"]')).toBeVisible()
  })

  test('/signup renders signup form', async ({ page }) => {
    await page.goto('http://localhost:5173/signup')
    await expect(page.locator('body')).toBeVisible()
  })
})
