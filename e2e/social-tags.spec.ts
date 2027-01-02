import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { socialImagePath } from '../src/lib/socialImages'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { BLOG_POSTS, CATEGORIES, CONTENT_CLUSTERS, getRelatedPosts } from '../src/content/blogPosts'

const output = JSON.parse(readFileSync(resolve('.vercel/output/config.json'), 'utf8')) as {
  routes: Array<{ src?: string; dest?: string; status?: number; continue?: boolean }>
}
const publicRoutes = output.routes
  .filter((route) => route.dest?.endsWith('.html') && !route.status && route.dest !== '/app-shell.html')
  .map((route) => ({ path: route.src?.slice(1, -1), file: route.dest }))
const homeHtml = readFileSync(resolve('dist/index.html'), 'utf8')
const origin = homeHtml.match(/rel="canonical" href="([^"]+)"/)?.[1].replace(/\/$/, '') || ''
const enabled = /name="robots" content="index, follow"/.test(homeHtml)

test.beforeEach(async ({ page }) => {
  // These tests never contact provider APIs, font services, or the old domain.
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort()
  })
})

test('bundle report includes the scripts loaded by public templates', async ({ page }) => {
  const report = JSON.parse(readFileSync(resolve('performance-results/bundle.json'), 'utf8')) as {
    publicPages: Array<{ path: string; chunks: Array<{ file: string }> }>
    largestModules: Array<{ module: string }>
    chunks: Array<{ file: string }>
  }
  expect(report.largestModules.some((entry) => entry.module.endsWith('/react-dom-client.production.js'))).toBe(true)
  expect(report.largestModules.some((entry) => entry.module.endsWith('/react-dom-client.development.js'))).toBe(false)
  for (const path of ['/', '/pricing', `/blog/${BLOG_POSTS[0].slug}`]) {
    const scripts = new Set<string>()
    const record = (request: import('@playwright/test').Request) => {
      const url = new URL(request.url())
      if (url.hostname === '127.0.0.1' && url.pathname.endsWith('.js')) scripts.add(url.pathname.slice(1))
    }
    page.on('request', record)
    await page.goto(path)
    await expect(page.locator('h1')).toBeVisible()
    await page.waitForLoadState('networkidle')
    page.off('request', record)
    const template = report.publicPages.find((entry) => entry.path === (path.startsWith('/blog/') ? '/blog/:slug' : path))
    if (!template) throw new Error(`Missing bundle report for ${path}`)
    expect([...scripts].sort()).toEqual(template.chunks.map((chunk) => chunk.file).sort())
    const rawHtml = readFileSync(resolve(`dist/${path === '/' ? 'index' : path.slice(1)}.html`), 'utf8')
    for (const chunk of template.chunks.filter((chunk) => !report.chunks.some((entry) => entry.file === chunk.file))) {
      expect(rawHtml).toContain(`<link rel="modulepreload" crossorigin href="/${chunk.file}"`)
    }
  }
})

test('static copy, SEO metadata and public URLs do not advertise the former brand', () => {
  const files = [...publicRoutes.map(route => route.file), '/404.html', '/app-shell.html', '/sitemap.xml', '/robots.txt']
  for (const file of files) {
    const content = readFileSync(resolve(`dist${file}`), 'utf8')
    // The inline bootstrap reads existing consent records; keep JSON-LD in the check.
    const published = content.replace(/<script data-consent-bootstrap>[\s\S]*?<\/script>/, '')
    expect(published.match(/.{0,25}vidora.{0,25}/gi), file).toBeNull()
  }
})

test('every public page has unique metadata, one H1, and valid local links in raw HTML', async ({ browser, request }) => {
  test.setTimeout(90_000)
  const context = await browser.newContext({ javaScriptEnabled: false })
  await context.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  const page = await context.newPage()
  const titles = new Set<string>()
  const links = new Set<string>()
  const guideTargets = new Set<string>()
  const pricingSections = new Set<string>()
  const images = new Set<string>()
  try {
    for (const route of publicRoutes) {
      await page.goto(route.file!)
      const title = await page.title()
      expect(title, route.path).toContain('Plotfinch')
      expect(titles.has(title), `Duplicate title: ${title}`).toBe(false)
      titles.add(title)
      await expect(page.locator('h1')).toHaveCount(1)
      await expect(page.getByRole('main')).toHaveCount(1)
      if (route.path === '/pricing') {
        for (const id of await page.locator('main [id]').evaluateAll(nodes => nodes.map(node => node.id))) pricingSections.add(id)
      }
      if (route.path?.startsWith('/blog/')) {
        const next = page.getByRole('complementary', { name: 'Related tool' }).getByRole('link')
        await expect(next).toHaveCount(1)
        const target = await next.getAttribute('href')
        if (target?.startsWith('/pricing#')) guideTargets.add(target.slice('/pricing#'.length))
      }
      const levels = await page.locator('h1,h2,h3,h4,h5,h6').evaluateAll((headings) => headings.map((heading) => Number(heading.tagName.slice(1))))
      expect(levels[0]).toBe(1)
      for (let i = 1; i < levels.length; i++) expect(levels[i], `Skipped heading level on ${route.path}`).toBeLessThanOrEqual(levels[i - 1] + 1)
      await expect(page.locator('head title')).toHaveCount(1)
      await expect(page.locator('head meta[name="description"]')).toHaveCount(1)
      await expect(page.locator('head meta[property="og:title"]')).toHaveAttribute('content', title)
      await expect(page.locator('head meta[name="twitter:title"]')).toHaveAttribute('content', title)
      const imagePath = socialImagePath(route.path)
      await expect(page.locator('head meta[property="og:image"]')).toHaveAttribute('content', `${origin}${imagePath}`)
      await expect(page.locator('head meta[name="twitter:image"]')).toHaveAttribute('content', `${origin}${imagePath}`)
      const image = await request.get(imagePath)
      expect(image.status()).toBe(200)
      const bytes = await image.body()
      const size = await sharp(bytes).metadata()
      expect([size.width, size.height, size.format]).toEqual([1200, 630, 'png'])
      expect(bytes.length).toBeLessThanOrEqual(120_000)
      const digest = createHash('sha256').update(bytes).digest('hex')
      expect(images.has(digest), `Duplicate social image: ${route.path}`).toBe(false)
      images.add(digest)
      await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', enabled ? 'index, follow' : 'noindex, nofollow')
      if (origin) {
        await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', `${origin}${route.path}`)
      } else {
        await expect(page.locator('link[rel="canonical"]')).toHaveCount(0)
        await expect(page.locator('meta[property="og:url"]')).toHaveCount(0)
      }
      for (const href of await page.locator('a[href]').evaluateAll((elements) => elements.map((element) => element.getAttribute('href') || ''))) {
        if (href.startsWith('/') && !href.startsWith('//')) links.add(href.split(/[?#]/)[0])
      }
      const schema = []
      for (const json of await page.locator('script[type="application/ld+json"]').allTextContents()) {
        expect(() => JSON.parse(json)).not.toThrow()
        schema.push(JSON.parse(json))
      }
      if (origin && route.path === '/') {
        const organization = schema.find((item) => item['@type'] === 'Organization')
        const website = schema.find((item) => item['@type'] === 'WebSite')
        expect(organization.url).toBe(`${origin}/`)
        expect(organization.legalName).toBeTruthy()
        expect(website.publisher['@id']).toBe(organization['@id'])
        expect((await request.get(new URL(organization.logo.url).pathname)).status()).toBe(200)
        const application = schema.find((item) => item['@type'] === 'SoftwareApplication')
        expect(application.offers.url).toBe(`${origin}/pricing`)
        expect(application.offers.name).toBe('Free plan')
        expect(application.offers.description).toContain('7 stock Shorts or 1 standard video free every 30 days')
      }
      if (origin && route.path?.startsWith('/blog/')) {
        const post = schema.find((item) => item['@type'] === 'BlogPosting')
        expect(post.image).toBe(`${origin}${imagePath}`)
        expect(post.publisher.logo.url).toBe(`${origin}/brand-logo.png`)
        expect(post.headline).toBe(await page.locator('h1').innerText())
        expect(post.author['@id']).toBe(post.publisher['@id'])
        await expect(page.getByText(`By ${post.author.name}`, { exact: false })).toBeVisible()
        const expected = BLOG_POSTS.find((item) => `/blog/${item.slug}` === route.path)!
        await expect(page.locator(`time[datetime="${post.datePublished}"]`).first()).toBeVisible()
        if (expected.dateModified) {
          expect(post.dateModified).toBe(expected.dateModified)
          await expect(page.locator(`time[datetime="${post.dateModified}"]`)).toBeVisible()
        } else expect(post).not.toHaveProperty('dateModified')
        for (const source of expected.sources ?? []) {
          await expect(page.getByRole('region', { name: 'References', exact: true })
            .getByRole('link', { name: source.label, exact: true })).toHaveAttribute('href', source.url)
        }
      }
    }
    for (const target of guideTargets) expect(pricingSections.has(target), `Missing pricing section: ${target}`).toBe(true)
    const knownPaths = new Set([...publicRoutes.map((route) => route.path), '/login', '/signup', '/forgot-password', '/reset-password'])
    for (const href of links) {
      const isStaticAsset = href.startsWith('/videos/') || href.startsWith('/art-styles/')
      if (isStaticAsset) {
        expect((await request.get(href)).status(), `Missing static asset: ${href}`).toBe(200)
      } else {
        expect(knownPaths.has(href) || href.startsWith('/app/'), `Broken internal link: ${href}`).toBe(true)
      }
    }
    const image = await request.get('/og-image.png')
    expect(image.status()).toBe(200)
    expect(image.headers()['content-type']).toContain('image/png')
    const favicon = await sharp(await (await request.get('/favicon.png')).body()).metadata()
    expect([favicon.width, favicon.height]).toEqual([48, 48])
  } finally {
    await context.close()
  }
})

test('Creator publishing example and Own Keys terms appear in the static HTML', async ({ request }) => {
  for (const path of ['/', '/pricing', '/blog/run-a-youtube-channel-on-creator', '/blog/creator-monthly-production-calendar']) {
    const html = await (await request.get(path)).text()
    expect(html, path).toContain('Publish a Short every day and a long video every week for $19/month.')
    expect(html, path).toContain('stock footage and standard narration')
  }
  for (const path of ['/pricing', '/blog/own-keys-or-hosted-plan', '/guides/api-keys']) {
    const html = await (await request.get(path)).text()
    expect(html, path).toContain('Own Keys is a separate subscription, not an add-on.')
    expect(html, path).toContain('Top-ups do not add renders')
  }
})

test('pricing promises match the destination of each feature guide', async ({ page }) => {
  await page.goto('/terms')
  await expect(page.locator('main')).toContainText('Free allowance resets to 21 credits every 30 days')
  await expect(page.locator('main')).toContainText('40 renders per month')
  for (const path of ['/terms', '/guides/api-keys', '/blog/byok-vs-platform-credits-ai-video-budget']) {
    await page.goto(path)
    await expect(page.locator('main')).toContainText('Stock renders on credit plans keep their quoted price.')
    await expect(page.locator('main')).toContainText('Creator adds a 2-credit platform fee per episode')
  }
  for (const [slug, disclosure, destination] of [
    ['animated-series-character-profiles', 'Animation requires a paid plan', '/pricing#credit-costs'],
    ['queue-a-month-of-content-with-plotfinch', 'recurring schedules need a paid plan', '/pricing#plan-starter'],
    ['create-your-first-video-with-plotfinch', '7 stock Shorts or 1 standard video every 30 days', '/signup'],
    ['youtube-seo-checks-you-can-do-in-60-seconds', 'permissions', '/extension'],
  ]) {
    await page.goto(`/blog/${slug}`)
    const resource = page.getByRole('complementary', { name: 'Related tool' })
    await expect(resource).toContainText(disclosure)
    await expect(resource.getByRole('link')).toHaveAttribute('href', destination)
    if (destination.includes('#')) {
      await resource.getByRole('link').click()
      await expect(page.locator(`#${destination.split('#')[1]}`)).toBeInViewport()
    }
  }
})

test('curated guide clusters link supporting posts to an existing pillar', () => {
  const slugs = new Set(BLOG_POSTS.map((post) => post.slug))
  for (const cluster of CONTENT_CLUSTERS) {
    expect(slugs.has(cluster.pillar)).toBe(true)
    for (const slug of cluster.slugs) {
      expect(slugs.has(slug), `Unknown guide: ${slug}`).toBe(true)
      if (slug !== cluster.pillar) {
        const post = BLOG_POSTS.find((item) => item.slug === slug)!
        expect(getRelatedPosts(post).some((related) => related.slug === cluster.pillar)).toBe(true)
      }
    }
  }
})

test('cinematic case study shows the real artwork and links to a paid-aware workflow', async ({ page }) => {
  await page.setViewportSize({width:390,height:844})
  await page.goto('/blog/cinematic-studio-last-dragon-mage-ai-short-film')
  await expect(page.getByRole('heading',{level:1})).toHaveText('The Last Dragon Mage: How We Made a Cinematic AI Film in Plotfinch')
  await expect(page.locator('article')).not.toContainText(/two.minutes|126.seconds/i)
  const cover=page.getByRole('img',{name:'A frame from The Last Dragon Mage, an AI-generated fantasy film made in Plotfinch'})
  await expect(cover).toBeVisible()
  await expect.poll(()=>cover.evaluate((e:HTMLImageElement)=>e.naturalWidth)).toBe(1080)
  await expect(page.locator('article video')).toHaveCount(0)
  await expect(page.getByRole('link',{name:'Create your first cinematic AI film: the step-by-step guide'})).toHaveAttribute('href','/blog/cinematic-studio-create-your-first-ai-film')
  const resource=page.getByRole('complementary',{name:'Related tool'})
  await expect(resource).toContainText('require eligible paid access')
  await expect(resource.getByRole('link')).toHaveAttribute('href','/signup')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('link',{name:'Create your first cinematic AI film: the step-by-step guide'}).click()
  await expect(page.getByRole('heading',{name:'How to Create Your First Cinematic AI Film in Plotfinch',exact:true})).toBeVisible()
})

test('blog index lists newest articles first and category filters retain their guide links', async ({ page }) => {
  await page.goto('/blog')
  const cards = page.locator('main a[href^="/blog/"]')
  const hrefs = await cards.evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  const sortedPosts = [...BLOG_POSTS].sort((a, b) => b.date.localeCompare(a.date))
  expect(hrefs).toEqual(sortedPosts.map((post) => `/blog/${post.slug}`))
  await expect(cards.first()).toHaveClass(/public-blog-feature/)
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const dates = hrefs.map((href) => BLOG_POSTS.find((post) => href === `/blog/${post.slug}`)!.date)
  expect(dates).toEqual([...dates].sort().reverse())
  for (const category of CATEGORIES) {
    await page.getByRole('button', { name: category, exact: true }).click()
    const expected = BLOG_POSTS.filter((post) => post.category === category)
    await expect(cards).toHaveCount(expected.length)
    await expect(page.getByRole('button', { name: category, exact: true })).toHaveAttribute('aria-pressed', 'true')
    if (expected.length) {
      const newestInCategory = sortedPosts.find((post) => post.category === category)!
      await expect(cards.first()).toHaveAttribute('href', `/blog/${newestInCategory.slug}`)
      await expect(cards.first()).toHaveClass(/public-blog-feature/)
    }
    expect(new Set(await cards.evaluateAll((links) => links.map((link) => link.getAttribute('href')))))
      .toEqual(new Set(expected.map((post) => `/blog/${post.slug}`)))
  }
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(cards).toHaveCount(BLOG_POSTS.length)
  const newest = [...BLOG_POSTS].sort((a, b) => b.date.localeCompare(a.date))[0]
  await page.locator(`main a[href="/blog/${newest.slug}"]`).click()
  await expect(page.getByRole('heading', { name: newest.title, exact: true })).toBeVisible()
})

test('the dashboard retains query context after moving providers out of marketing', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: { detail: 'Offline regression test: data is unavailable.' } }))
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: {
    user_id: 'offline-user', email: 'test@example.invalid', plan: 'free', role: 'user',
  } }))
  await page.addInitScript(() => {
    localStorage.setItem('vidora_access_token', 'offline-test-token')
    localStorage.setItem('vidora_user', JSON.stringify({
      id: 'offline-user', email: 'test@example.invalid', name: 'Offline Test', plan: 'free',
      created_at: '2026-01-01T00:00:00Z',
    }))
  })
  const session = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/me')
  await page.goto('/')
  expect((await session).status()).toBe(200)
  await page.evaluate(() => {
    history.pushState(null, '', '/app')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('link', { name: 'Queue', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Queue', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/queue$/)
  expect(errors).toEqual([])
})

test('Replay is downloaded only after consent in a telemetry-configured build', async ({ page }) => {
  const bundle = JSON.parse(readFileSync('performance-results/bundle.json', 'utf8')) as {
    telemetryEnabled: boolean; replayFiles: string[]; chunks: Array<{ file: string }>
  }
  test.skip(!bundle.telemetryEnabled, 'Run against a build with a reserved test Sentry DSN.')
  expect(bundle.replayFiles.length).toBeGreaterThan(0)
  expect(bundle.chunks.some((chunk) => bundle.replayFiles.includes(chunk.file))).toBe(false)
  const requested = new Set<string>()
  page.on('request', (request) => requested.add(new URL(request.url()).pathname.slice(1)))
  await page.goto('/', { waitUntil: 'networkidle' })
  expect(bundle.replayFiles.some((file) => requested.has(file))).toBe(false)
  await page.getByRole('button', { name: 'Accept all', exact: true }).click()
  await expect.poll(() => bundle.replayFiles.some((file) => requested.has(file))).toBe(true)
})

for (const decision of ['unset', 'granted', 'denied', 'stale', 'malformed', 'unavailable']) {
  test(`consent is correct before hydration and remains stable: ${decision}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error' && /hydration|hydrating|Minified React error/.test(message.text())) errors.push(message.text())
    })
    await page.addInitScript((value) => {
      if (value === 'unset') return
      if (value === 'unavailable') {
        const getItem = Storage.prototype.getItem
        Storage.prototype.getItem = function (key) {
          if (key === 'vidora_consent') throw new DOMException('Storage blocked for offline test', 'SecurityError')
          return getItem.call(this, key)
        }
        return
      }
      localStorage.setItem('vidora_consent', value === 'malformed' ? '{invalid' : JSON.stringify({
        version: value === 'stale' ? 0 : 1,
        replay: value === 'granted' ? 'granted' : 'denied',
        decidedAt: '2026-01-01T00:00:00Z',
      }))
    }, decision)
    let releaseScripts!: () => void
    const scriptsReady = new Promise<void>((resolve) => { releaseScripts = resolve })
    await page.route('http://127.0.0.1:*/**/*.js', async (route) => {
      await scriptsReady
      await route.continue()
    })
    const banner = page.getByRole('dialog', { name: 'Cookies and stored data' })
    const decided = decision === 'granted' || decision === 'denied'
    try {
      await page.goto('/', { waitUntil: 'commit' })
      // Public configuration resolves after hydration. The inline bootstrap
      // records prior choices without rendering an interactive banner yet.
      await expect(page.locator('body')).toBeAttached()
      expect(await page.locator('html').evaluate(el => el.hasAttribute('data-consent-decided'))).toBe(decided)
      await expect(page.locator('[data-consent-banner]')).toHaveCount(0)
      await expect(page.locator('h1')).toBeVisible()
      await expect(banner).toBeHidden()
    } finally {
      releaseScripts()
    }
    await page.waitForLoadState('networkidle')
    if (decided) await expect(page.locator('[data-consent-banner]')).toHaveCount(0)
    else {
      await expect(banner).toBeVisible()
      await page.getByRole('button', { name: 'Essential only', exact: true }).click()
      if (decision === 'unavailable') await expect(banner).toBeVisible()
      else await expect(banner).toBeHidden()
    }
    await page.goto('/cookies')
    await page.getByRole('button', { name: 'Change my choice', exact: true }).click()
    await expect(banner).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('slow first navigation keeps site navigation visible while the next page loads', async ({ page }) => {
  let release: () => void = () => {}
  let requested: () => void = () => {}
  const gate = new Promise<void>((resolve) => { release = resolve })
  const requestStarted = new Promise<void>((resolve) => { requested = resolve })
  await page.route('**/assets/HomePage-*.js', async (route) => {
    requested()
    await gate
    await route.continue()
  })
  try {
    await page.goto('/pricing')
    await page.getByRole('button', { name: 'Essential only' }).click()
    await page.getByRole('link', { name: 'Plotfinch home' }).first().click()
    await requestStarted
    await expect(page.getByRole('status')).toContainText('Loading page...')
    await expect(page.locator('header:visible')).toBeVisible()
  } finally {
    release()
  }
  await expect(page.getByRole('heading', { name: 'Make AI films, shot by shot.' })).toBeVisible()
})

test('hydration and client navigation replace metadata without stale tags', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && /hydration|hydrating|Minified React error/.test(message.text())) errors.push(message.text())
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Essential only' }).click()
  for (const label of ['Pricing', 'Blog', 'About']) {
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: label, exact: true }).click()
    await expect(page).toHaveTitle(new RegExp(`^${label} \\| Plotfinch$`))
    await expect(page.locator('head title')).toHaveCount(1)
    for (const selector of [
      'meta[name="description"]', 'meta[name="robots"]', 'meta[property="og:title"]',
      'meta[property="og:description"]', 'meta[property="og:image"]', 'meta[name="twitter:card"]',
    ]) {
      await expect(page.locator(`head ${selector}`)).toHaveCount(1)
    }
    await expect(page.locator('head meta[property="og:title"]')).toHaveAttribute('content', `${label} | Plotfinch`)
    if (origin) await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${origin}/${label.toLowerCase()}`)
  }
  await page.goto('/cookies')
  await expect(page.getByText('You have chosen essential only. Error replays are off. You can change this at any time.')).toBeVisible()
  expect(errors).toEqual([])
})

test('private shell and unknown blog URLs stay noindex without home canonicals', async ({ page, request }) => {
  const shell = await request.get('/app-shell.html')
  expect(await shell.text()).toContain('content="noindex, nofollow"')
  expect(await shell.text()).not.toContain('rel="canonical"')
  await page.goto('/')
  await page.getByRole('button', { name: 'Essential only' }).click()
  await page.evaluate(() => {
    history.pushState(null, '', '/blog/this-post-does-not-exist')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0)
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0)
})

test('sitemap and robots use only the configured, approved public origin', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text()
  const robots = await (await request.get('/robots.txt')).text()
  const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1])
  expect(urls).toEqual(enabled ? publicRoutes.map((route) => `${origin}${route.path}`) : [])
  expect(robots).not.toContain('Disallow:')
  expect(robots.includes('Sitemap:')).toBe(enabled)
  if (enabled) expect(robots).toContain(`Sitemap: ${origin}/sitemap.xml`)
})

test('every public route hydrates without errors in a non-UTC browser', async ({ browser }) => {
  test.setTimeout(90_000)
  const context = await browser.newContext({ timezoneId: 'America/Los_Angeles' })
  await context.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(`${page.url()}: ${error.message}`))
  try {
    for (const route of publicRoutes) {
      await page.goto(route.path!, { waitUntil: 'networkidle' })
      await expect(page.locator('head title')).toHaveCount(1)
      await expect(page.locator('h1')).toHaveCount(1)
    }
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
})

test('site branding uses the approved transparent mark', async ({ page, request }) => {
  await page.goto('/')
  const marks = page.getByRole('link', { name: 'Plotfinch home' }).locator('img')
  await expect(marks).toHaveCount(2)
  await expect(marks.nth(0)).toHaveAttribute('src', '/plotfinch-mark.png')
  await expect(marks.nth(1)).toHaveAttribute('src', '/plotfinch-mark-white.png')
  for (const mark of await marks.all()) await expect(mark).toBeVisible()
  for (const src of ['/plotfinch-mark.png', '/plotfinch-mark-white.png']) {
    const response = await request.get(src)
    expect(response.status(), src).toBe(200)
    const image = sharp(await response.body())
    const metadata = await image.metadata()
    expect([metadata.width, metadata.height, metadata.hasAlpha], src).toEqual([256, 256, true])
    const alpha = (await image.stats()).channels[3]
    expect([alpha.min, alpha.max], src).toEqual([0, 255])
  }
})

test('publishing guidance distinguishes launch destinations and optional sharing', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  const destinations = page.locator('section').filter({ hasText: 'Publishing & sharing' }).first()
  for (const name of ['YouTube Shorts', 'Instagram Reels', 'Facebook Reels', 'Threads', 'TikTok']) {
    await expect(destinations).toContainText(name)
  }
  await expect(destinations).toContainText('TikTok defaults to an inbox draft')
  await expect(page.getByRole('heading', { name: 'Cinematic Studio' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Make your first cinematic film' })).toHaveAttribute('href', '/blog/cinematic-studio-create-your-first-ai-film')
  await destinations.getByRole('link', { name: /Explore publishing and social sharing/ }).click()
  await expect(page).toHaveURL(/\/how-it-works#publishing$/)
  const guide = page.locator('#publishing')
  await expect(guide.getByRole('heading', { name: 'Publish with control, share with context.' })).toBeInViewport()
  await expect(guide).toContainText('account, plan and provider approval')
  await expect(guide).toContainText('inbox draft')
  await expect(guide).toContainText('link announcement')
  await expect(guide).toContainText('queued')
  await guide.getByRole('link', { name: 'Read the social distribution guide' }).click()
  await expect(page.getByRole('heading', { name: 'One Video, More Destinations: Plotfinch Social Distribution' })).toBeVisible()
  await expect(page.locator('main')).toContainText('do not post automatically unless you enable Post automatically')
  await expect(page.locator('main')).toContainText('not an upload of the full video')
})

test('publishing pages fit desktop, tablet and small mobile widths', async ({ page }) => {
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of ['/', '/how-it-works#publishing', '/blog/publish-one-video-to-more-platforms-with-plotfinch']) {
      await page.goto(path, { waitUntil: 'networkidle' })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path} overflows at ${width}px`).toBe(true)
    }
  }
})

test('key marketing pages fit narrow mobile viewports', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  for (const path of ['/', '/how-it-works#publishing', '/pricing', '/tools/seo-analyzer']) {
    await page.goto(path, { waitUntil: 'networkidle' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path} overflows on mobile`).toBe(true)
    await page.getByRole('button', { name: 'Open navigation menu' }).click()
    await expect(page.getByRole('navigation', { name: 'Mobile', exact: true })).toBeVisible()
  }
})

test('private routes load on demand and unauthenticated workspaces still redirect', async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(request.url())
  })
  await page.goto('/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Essential only' }).click()
  expect(scripts.filter((url) => /\/(?:LoginPage|SignupPage|DashboardPage)-/.test(url))).toEqual([])
  await page.getByRole('link', { name: 'Sign in', exact: true }).click()
  await expect(page.locator('input[type="email"]')).toBeVisible()
  await expect(page.locator('input[type="password"]')).toBeVisible()
  expect(scripts.some((url) => /\/LoginPage-/.test(url))).toBe(true)
  for (const path of ['/signup', '/forgot-password', '/reset-password', '/app/settings']) {
    await page.evaluate((next) => {
      history.pushState(null, '', next)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }, path)
    if (path.startsWith('/app')) {
      await expect(page).toHaveURL(/\/login$/)
      await expect(page.locator('input[type="email"]')).toBeVisible()
    } else {
      const heading = path === '/signup' ? 'Create account' : path === '/forgot-password' ? 'Reset your password' : 'Link not valid'
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    }
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  }
})

test('creator pages and film previews work on phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 })
  const media: string[] = []
  page.on('request', request => {
    if (request.resourceType() === 'media') media.push(request.url())
  })
  await page.goto('/', { waitUntil: 'networkidle' })
  const essential = page.getByRole('button', { name: 'Essential only' })
  if (await essential.isVisible()) await essential.click()
  expect(media).toHaveLength(0)
  await page.getByRole('button', { name: /Play 18s preview/ }).click()
  const player = page.locator('main video')
  await expect(player).toHaveAttribute('controls', '')
  if (await player.evaluate((v: HTMLVideoElement) => v.canPlayType('video/mp4; codecs="avc1.42E01E"'))) {
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
  }
  await page.getByText('Watch film previews', { exact: false }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('AI film gallery')
  const pages = await page.locator('main a').evaluateAll(links => links.map(link => link.getAttribute('href')!))
  expect(new Set(pages).size).toBe(7)
  for (const path of pages) {
    await page.goto(path, { waitUntil: 'networkidle' })
    await expect(page.locator('h1')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320)
    if (path.startsWith('/gallery/')) {
      await expect(player).toHaveAttribute('preload', 'none')
      const src = await player.getAttribute('src')
      expect((await page.request.get(src!)).headers()['content-type']).toContain('video/mp4')
      if (origin) expect(await page.locator('script[type="application/ld+json"]').first().textContent()).toContain(origin + src)
    }
  }
})
