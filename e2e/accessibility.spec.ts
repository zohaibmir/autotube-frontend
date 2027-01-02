import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { BLOG_POSTS } from '../src/content/blogPosts'

const routing = JSON.parse(readFileSync('.vercel/output/config.json', 'utf8')) as {
  routes: Array<{ dest?: string; status?: number }>
}
const article = routing.routes.find((route) => route.dest?.startsWith('/blog/') && !route.status)?.dest?.replace(/\.html$/, '')
if (!article) throw new Error('No prerendered article available to audit.')
const allPaths = routing.routes.filter((route) => route.dest?.endsWith('.html') && !route.status && route.dest !== '/app-shell.html')
  .map((route) => route.dest === '/index.html' ? '/' : route.dest!.replace(/\.html$/, ''))
const paths = [
  '/', '/pricing', '/tools/seo-analyzer', '/how-it-works', '/contact', '/blog', article,
  '/cookies', '/about', '/faq', '/extension', '/extension/privacy', '/terms', '/privacy',
]

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
})

for (const path of allPaths) {
  test(`WCAG 2.2 AA and visual integrity: ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'networkidle' })
    await expect(page.locator('main')).toBeVisible()
    await expect(page.locator('h1')).toBeVisible()
    expect(await page.locator('main').innerText(), `${path} rendered without meaningful content`).not.toHaveLength(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path} has horizontal overflow`).toBe(true)

    const invisibleControls = await page.locator('main a:visible, main button:visible').evaluateAll((controls) => controls
      .filter((control) => {
        const style = getComputedStyle(control)
        const text = control.textContent?.trim() ?? ''
        const accessibleName = control.getAttribute('aria-label') ?? control.getAttribute('title') ?? ''
        return Boolean(text || accessibleName) && (style.visibility === 'hidden' || style.opacity === '0' || style.color === style.backgroundColor)
      })
      .map((control) => control.textContent?.trim() || control.getAttribute('aria-label') || control.tagName))
    expect(invisibleControls, `${path} contains visually hidden labelled controls`).toEqual([])

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    await test.info().attach('axe-results', { body: JSON.stringify(results), contentType: 'application/json' })
    expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }))).toEqual([])
  })
}

test('analyzer results and errors remain accessible on mobile without live providers', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 })
  const video = {
    title: 'An example video for an offline accessibility test', title_len: 55, status: 'public',
    views: 12345, tags_count: 8, desc_len: 400, category: 'Education', language: 'en',
    duration_secs: 240, has_chapters: true, is_short: false, issues: [],
  }
  for (const response of [
    { status: 200, body: { ok: true, video_id: 'offline0001', score: 90, video } },
    { status: 200, body: { ok: true, video_id: 'offline0001', score: 50, video: { ...video, tags_count: 0, issues: ['Missing tags'] } } },
    { status: 429, body: { detail: 'Please wait before analyzing another video.' } },
    { status: 500, body: { detail: 'Analysis temporarily unavailable.' } },
  ]) {
    await page.route('**/api/public/seo-analyze', (route) => route.fulfill({ status: response.status, json: response.body }))
    await page.goto('/tools/seo-analyzer')
    await page.getByRole('textbox', { name: 'YouTube video URL' }).fill('https://www.youtube.com/watch?v=offline0001')
    await page.getByRole('button', { name: 'Analyze', exact: true }).click()
    if (response.status === 200) {
      await expect(page.getByText(video.title, { exact: true })).toBeVisible()
      const thumbnail = page.getByRole('region', { name: 'SEO analysis results' }).locator('img')
      await expect(thumbnail).toHaveAttribute('width', '480')
      await expect(thumbnail).toHaveAttribute('height', '360')
    } else {
      await expect(page.getByRole('alert')).toContainText(response.body.detail!)
    }
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(audit.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.unroute('**/api/public/seo-analyze')
  }
})

test('contact form works with keyboard, exposes failures and distinguishes stored messages', async ({ page }) => {
  await page.route('**/api/contact', (route) => route.fulfill({ status: 503, json: { detail: 'Please try again later.' } }))
  await page.goto('/contact')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.focus()
  await expect(name).toBeFocused()
  expect(await name.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid')
  await name.fill('Offline Test')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeFocused()
  await page.keyboard.type('test@example.invalid')
  await page.getByRole('textbox', { name: 'Subject', exact: true }).fill('Accessibility test')
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('This message stays in the test browser.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('alert')).toContainText('Please try again later.')
  await page.unroute('**/api/contact')
  await page.route('**/api/contact', (route) => route.fulfill({ json: { ok: true, emailed: false } }))
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('heading', { name: 'Message sent' })).toBeVisible()
  await expect(page.getByText(/We have recorded your message/)).toBeVisible()
  await expect(page.getByText(/within 24 hours/)).toHaveCount(0)
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(audit.violations.map(({ id }) => id)).toEqual([])
})

test('public templates and mobile navigation fit small screens and tablets', async ({ page }) => {
  test.setTimeout(90_000)
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of paths) {
      await page.goto(path, { waitUntil: 'networkidle' })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path} overflows at ${width}px`).toBe(true)
    }
    await page.goto('/')
    await page.getByRole('button', { name: 'Open navigation menu' }).click()
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })), `Open mobile menu at ${width}px`).toEqual([])
  }
})

test('homepage preview and hero actions remain usable across screen sizes', async ({ page }) => {
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/')
    const consent = page.getByRole('dialog', { name: 'Cookies and stored data' })
    if (await consent.isVisible()) await consent.getByRole('button', { name: 'Essential only' }).click()

    const preview = page.getByRole('figure', { name: 'Illustrative Plotfinch Cinematic Studio workflow' })
    await expect(page.locator('h1')).toHaveText('Make AI films, shot by shot.')
    await expect(preview.getByText('Sample workflow', { exact: true })).toBeVisible()
    const reassurance = page.getByText(/Free story planning/)
    expect((await reassurance.boundingBox())!.y).toBeLessThan((await preview.boundingBox())!.y)
    const frame = preview.getByRole('img', { name: /wizard facing a dragon/ })
    await expect(frame).toBeVisible()
    await expect.poll(() => frame.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    const example = preview.getByRole('link', { name: /18 shots/ })
    await expect(example).toHaveAttribute('href', '/blog/cinematic-studio-last-dragon-mage-ai-short-film')
    await expect(preview.locator('.cinematic-preview-step')).toHaveCount(4)
    await expect(preview.locator('.cinematic-preview-sidebar')).toBeVisible({ visible: width >= 768 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const start = page.getByRole('link', { name: 'Plan a film for free', exact: true })
    const workflow = page.getByRole('link', { name: /See the studio workflow/ })
    await expect(start).toHaveAttribute('href', '/signup')
    for (const action of [start, workflow, example]) {
      const bounds = await action.boundingBox()
      expect(bounds!.height).toBeGreaterThanOrEqual(44)
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    }
    await workflow.click()
    await expect(page).toHaveURL(/#product-tour$/)
    const heading = page.getByRole('heading', { name: 'How to make an AI film in Plotfinch' })
    await expect(heading).toBeInViewport()
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual((await page.locator('header').boundingBox())!.height)
  }
})

test('redesigned homepage remains accessible on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 })
  await page.goto('/', { waitUntil: 'networkidle' })
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(audit.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([])
})

test('workflow map links to visible stages and blog feature fits narrow screens', async ({ page }) => {
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/how-it-works')
    const map = page.getByRole('navigation', { name: 'Workflow stages' })
    await expect(map.getByRole('link')).toHaveCount(5)
    for (const link of await map.getByRole('link').all()) {
      const bounds = await link.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    }
    await map.getByRole('link', { name: /Review & Publish/ }).click()
    await expect(page).toHaveURL(/#stage-04$/)
    const stage = page.getByRole('heading', { name: 'Review & Publish' })
    await expect(stage).toBeInViewport()
    const heading = await stage.boundingBox()
    const header = await page.locator('header').boundingBox()
    expect(heading!.y).toBeGreaterThanOrEqual(header!.y + header!.height)

    await page.goto('/blog')
    const feature = page.locator('main a.public-blog-feature')
    await expect(feature).toHaveCount(1)
    const bounds = await feature.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    await expect(feature.getByText('Latest article')).toBeVisible()
    if (width < 768) {
      const filters = page.getByRole('group', { name: 'Filter articles by topic' })
      const lastCategory = filters.getByRole('button', { name: 'Automation & Productivity' })
      await lastCategory.focus()
      await page.keyboard.press('Enter')
      await expect(lastCategory).toHaveAttribute('aria-pressed', 'true')
      expect(await filters.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
    }
  }
})

test('redesigned workflow and blog remain accessible on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 })
  for (const path of ['/how-it-works', '/blog']) {
    await page.goto(path, { waitUntil: 'networkidle' })
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(audit.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })), path).toEqual([])
  }
})

test('mobile navigation supports keyboard dismissal and restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/', { waitUntil: 'networkidle' })
  const toggle = page.getByRole('button', { name: 'Open navigation menu' })
  await toggle.focus()
  await page.keyboard.press('Enter')
  const openToggle = page.getByRole('button', { name: 'Close navigation menu' })
  await expect(openToggle).toHaveAttribute('aria-controls', 'mobile-navigation')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('navigation', { name: 'Mobile', exact: true }).getByRole('link', { name: 'How it works' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('navigation', { name: 'Mobile', exact: true })).toHaveCount(0)
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
})

test('mobile navigation identifies the current section on nested pages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/extension/privacy')
  await page.getByRole('button', { name: 'Open navigation menu' }).click()
  const current = page.getByRole('navigation', { name: 'Mobile' }).getByRole('link', { name: 'Extension', exact: true })
  await expect(current).toHaveAttribute('aria-current', 'location')
  expect(await current.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
})

test('cookie policy content fits mobile screens and tables can be scrolled with a keyboard', async ({ page }) => {
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/cookies')
    const intro = page.getByText('Plotfinch does not use advertising cookies', { exact: false })
    const box = await intro.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x + box!.width, `Cookie policy content at ${width}px`).toBeLessThanOrEqual(width)

    for (const name of ['Essential stored data', 'Optional stored data']) {
      const region = page.getByRole('region', { name })
      const bounds = await region.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x + bounds!.width, `${name} at ${width}px`).toBeLessThanOrEqual(width)
      expect(await region.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
      await region.focus()
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
      await region.evaluate((element) => { element.scrollLeft = element.scrollWidth })
      expect(await region.evaluate((element) => element.scrollLeft + element.clientWidth >= element.scrollWidth - 1)).toBe(true)
    }
  }
})

test('pricing comparison tables can be scrolled with a keyboard on mobile', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/pricing')
    for (const name of ['What your credits buy', 'Plan entitlements']) {
      const region = page.getByRole('region', { name })
      expect(await region.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
      await region.focus()
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
    }
  }
})

test('pricing plans remain readable and billing choices preserve prices on mobile and desktop', async ({ page }) => {
  const plans = [
    { name: 'Free', monthly: '$0', yearly: '$0', billed: null, action: 'Start free', href: '/signup' },
    { name: 'Own Keys', monthly: '$10/mo', yearly: '$8/mo', billed: '$96 billed yearly', action: 'Start Own Keys', href: '/signup?upgrade=own_keys&interval=month' },
    { name: 'Creator', monthly: '$19/mo', yearly: '$15.83/mo', billed: '$190 billed yearly', action: 'Start Creator', href: '/signup?upgrade=starter&interval=month' },
    { name: 'Pro', monthly: '$49/mo', yearly: '$40.83/mo', billed: '$490 billed yearly', action: 'Start Pro', href: '/signup?upgrade=pro&interval=month' },
    { name: 'Studio', monthly: '$99/mo', yearly: '$82.50/mo', billed: '$990 billed yearly', action: 'Start Studio', href: '/signup?upgrade=studio&interval=month' },
    { name: 'Agency', monthly: 'From $299/mo', yearly: 'From $249.17/mo', billed: 'From $2,990 billed yearly', action: 'Contact sales', href: '/contact' },
  ]
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/pricing')
    await expect(page.locator('main a[href="/signup"]').first()).toBeInViewport({ ratio: 1 })
    const hosted = page.getByRole('region', { name: 'Hosted plans' })
    await expect(hosted.getByRole('article')).toHaveCount(4)
    await expect(hosted.getByRole('article', { name: 'Free' })).toContainText('7 stock Shorts or 1 standard video')
    await expect(hosted.getByRole('article', { name: 'Creator' })).toContainText('Recommended')
    await expect(page.getByRole('row', { name: /Long-form video, premium AI voice/ }).getByRole('cell').nth(1)).toContainText('Not available')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const monthly = page.getByRole('button', { name: 'Monthly', exact: true })
    const yearly = page.getByRole('button', { name: 'Yearly · 2 months free', exact: true })
    await expect(monthly).toHaveAttribute('aria-pressed', 'true')
    for (const plan of plans) {
      const card = page.getByRole('article', { name: plan.name, exact: true })
      await expect(card.locator('.public-pricing-card-price')).toHaveText(plan.monthly)
      await expect(card.getByRole('link', { name: plan.action })).toHaveAttribute('href', plan.href)
      const bounds = await card.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    }
    await yearly.focus()
    await page.keyboard.press('Enter')
    await expect(yearly).toHaveAttribute('aria-pressed', 'true')
    await expect(monthly).toHaveAttribute('aria-pressed', 'false')
    for (const plan of plans) {
      const card = page.getByRole('article', { name: plan.name, exact: true })
      await expect(card.locator('.public-pricing-card-price')).toHaveText(plan.yearly)
      await expect(card.getByRole('link', { name: plan.action })).toHaveAttribute('href', plan.href.replace('interval=month', 'interval=year'))
      if (plan.billed) await expect(card.getByText(plan.billed, { exact: true })).toBeVisible()
    }
    await page.getByRole('link', { name: 'Compare all plan features' }).click()
    await expect(page).toHaveURL(/#plan-entitlements$/)
    const heading = await page.getByRole('heading', { name: 'Plan entitlements' }).boundingBox()
    const header = await page.locator('header').boundingBox()
    expect(heading!.y).toBeGreaterThanOrEqual(header!.y + header!.height)
  }
})

test('pricing calculator recommends a hosted plan by credits, features and channels', async ({ page }) => {
  await page.goto('/pricing')
  const calculator = page.locator('#calculator')
  const result = calculator.getByRole('status')
  await expect(result).toContainText('170 credits')
  await expect(result).toContainText('130 credits left from 300')
  await expect(result.getByRole('link')).toHaveAttribute('href', '/signup?upgrade=starter&interval=month')
  await page.getByRole('button', { name: /Yearly/ }).click()
  await expect(result).toContainText('$190 billed yearly')
  await expect(result.getByRole('link')).toHaveAttribute('href', '/signup?upgrade=starter&interval=year')
  await calculator.getByLabel('Stock Shorts').fill('31')
  await calculator.getByRole('spinbutton', { name: 'Long-form videos' }).fill('5')
  await expect(result).toContainText('193 credits')
  await expect(result).toContainText('107 credits left from 300')
  await calculator.getByLabel('Stock Shorts').fill('7')
  const videos = calculator.getByRole('spinbutton', { name: 'Long-form videos' })
  await videos.fill('0')
  await expect(result.getByRole('link')).toHaveAttribute('href', '/signup')
  await calculator.getByLabel(/Recurring schedules/).check()
  await expect(result).toContainText('Creator')
  await calculator.getByLabel(/Recurring schedules/).uncheck()
  await calculator.getByLabel('Stock Shorts').fill('0')
  await videos.fill('1')
  await calculator.getByLabel(/Premium narration/).check()
  await expect(result).toContainText('35 credits')
  await calculator.getByLabel('Animated episodes').fill('1')
  await expect(result).toContainText('261 credits')
  await calculator.getByLabel(/Animate every scene/).check()
  await expect(result).toContainText('677 credits')
  await expect(result).toContainText('Pro')
  await calculator.getByLabel('YouTube channels').fill('6')
  await expect(result).toContainText('Studio')
  await calculator.getByLabel('YouTube channels').fill('11')
  await expect(result.getByRole('link')).toHaveAttribute('href', '/contact')
  await calculator.getByLabel('YouTube channels').fill('1.5')
  await expect(result).toContainText('Enter whole numbers')
  await expect(result.getByRole('link')).toHaveCount(0)
})

test('pricing compares actual hosted output and separates optional keys from a subscription', async ({ page }) => {
  await page.goto('/pricing')
  const table = page.locator('#plan-entitlements')
  for (const [label, values] of [
    ['Bring your own API keys', ['Not included', 'Required', 'Optional', 'Optional', 'Optional', 'Optional']],
    ['Platform fee on own-key animation', ['Not included', 'None', '2 credits', 'None', 'None', 'None']],
    ['Recurring schedules and bulk queues', ['Not included', 'Included', 'Included', 'Included', 'Included', 'Included']],
    ['Character profiles and Custom Studio', ['Not included', 'Included', 'Included', 'Included', 'Included', 'Included']],
    ['AI-generated images', ['Not included', 'By provider', 'By provider', 'By provider', 'By provider', 'By provider']],
    ['Unused credits roll over', ['Not included', 'Not included', '1 month', '1 month', '1 month', '1 month']],
  ] as const) {
    const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) })
    await expect(row.getByRole('cell')).toHaveText([...values])
  }
  for (const [label, outputs] of [
    ['Vertical Short (stock footage)', ['3', '~7', '100', '300', '733']],
    ['Long-form video, standard voice', ['20', '~1', '15', '45', '110']],
  ] as const) {
    const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) })
    await expect(row.getByRole('cell')).toHaveText([...outputs])
  }
})

test('pricing is accessible on a small screen with yearly billing selected', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 })
  await page.goto('/pricing', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Yearly · 2 months free' }).click()
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(audit.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([])
  const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Animated episodes', exact: true }) })
  await expect(row.getByRole('cell').nth(0)).toContainText('Not included')
  await expect(row.getByRole('cell').nth(2)).toContainText('Included')
})

test('mobile footer keeps legal links alongside the product links', async ({ page }) => {
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/')
    const groups = page.getByRole('navigation', { name: 'Footer' }).locator(':scope > div')
    const product = await groups.nth(0).boundingBox()
    const company = await groups.nth(1).boundingBox()
    const legal = await groups.nth(2).boundingBox()
    expect(product).not.toBeNull()
    expect(company).not.toBeNull()
    expect(legal).not.toBeNull()
    expect(legal!.x).toBe(company!.x)
    expect(legal!.y).toBeGreaterThan(company!.y)
    expect(legal!.y).toBeLessThan(product!.y + product!.height)
  }
})

test('mobile navigation remains usable on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 })
  await page.goto('/')
  const consent = page.getByRole('dialog', { name: 'Cookies and stored data' })
  await expect(consent.getByRole('button', { name: 'Essential only' })).toBeInViewport()
  await expect(consent.getByRole('button', { name: 'Accept all' })).toBeInViewport()
  await consent.getByRole('button', { name: 'Essential only' }).click()
  await page.getByRole('button', { name: 'Open navigation menu' }).click()
  const panel = page.locator('#mobile-navigation')
  const signIn = panel.getByRole('link', { name: 'Sign in' })
  await signIn.focus()
  await expect(signIn).toBeInViewport()
  expect(await panel.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeFocused()
})

test('public navigation starts the next page at the top', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/extension')
  const pricing = page.getByRole('navigation', { name: 'Footer' }).getByRole('link', { name: 'Pricing' })
  await pricing.click()
  await expect(page).toHaveURL(/\/pricing$/)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.locator('h1')).toBeInViewport()
})

test('video article prioritizes its poster in the initial document', async ({ page, request }) => {
  for (const post of BLOG_POSTS) {
    if (!post.video) continue
    const response = await request.get(`/blog/${post.slug}`)
    expect(response.ok()).toBe(true)
    const html = await response.text()
    expect(html).toMatch(/<link[^>]*rel="preload"[^>]*as="image"[^>]*fetchpriority="high"/i)
    expect(html).toContain(`href="${post.video.poster}"`)
    const poster = await request.get(post.video.poster)
    expect(poster.ok()).toBe(true)
    expect(poster.headers()['content-type']).toContain('image/webp')
  }
  await page.goto('/blog/plotfinch-platform-tour-one-publishing-system')
  await expect(page.locator('video')).toHaveAttribute('poster', '/videos/plotfinch-platform-overview.webp')
})

test('homepage fits phones, landscape, tablets and wide desktops', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' })
  const essential = page.getByRole('button', { name: 'Essential only' })
  if (await essential.isVisible()) await essential.click()
  for (const [width, height] of [
    [320, 568], [360, 800], [375, 667], [390, 844], [430, 932],
    [499, 850], [500, 850], [667, 375], [767, 1024], [768, 1024],
    [820, 1180], [844, 390], [1024, 768], [1280, 720], [1440, 900],
    [1920, 1080], [2560, 1440],
  ]) {
    await page.setViewportSize({ width, height })
    const clipped = await page.evaluate(async () => {
      await document.fonts.ready
      const elements = document.querySelectorAll('header a, main a, main button, main h1, main h2, main summary, footer a, .public-hero-workbench, .public-distribution-platform')
      return Array.from(elements).filter(element => {
        const rect = element.getBoundingClientRect()
        return rect.width && (rect.left < -1 || rect.right > innerWidth + 1 ||
          (element.clientWidth && element.scrollWidth > element.clientWidth + 1))
      }).map(element => element.textContent?.trim().slice(0, 50))
    })
    expect.soft(clipped, width + 'px clipped controls or headings').toEqual([])
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), width + 'px horizontal scrolling').toBeLessThanOrEqual(width)
  }
})
