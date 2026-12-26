import { expect, Page, test } from '@playwright/test'
import { mockApp, USAGE } from './offlineApp'

/** The Free first-video checklist: make, finish, publish, schedule — fully offline (see offlineApp.ts). */

const identityChannel = {
  slug: 'wild', name: 'WildFacts', is_default: true, auth_status: 'missing', channel_id: null,
  niche: 'Nordic wildlife', audience: 'Beginner birdwatchers', language: 'english', category_id: '27',
  tone: 'Calm', preview_voice_id: '', default_format: 'short',
}

async function dashboard(page: Page, opts: {
  plan?: string
  usage?: Record<string, unknown>
  jobs?: Record<string, unknown>
  channels?: Record<string, unknown>[]
  readiness?: Record<string, object>
}) {
  await mockApp(page, opts.plan ?? 'free', opts.usage)
  await page.route('**/api/channels**', (route) =>
    route.fulfill({ json: { ok: true, channels: opts.channels ?? [identityChannel] } }),
  )
  await page.route('**/api/user/api-keys**', (route) =>
    route.fulfill({ json: { readiness: opts.readiness ?? { anthropic: { usable: true, state: 'platform', funding: 'platform' } } } }),
  )
  await page.route('**/api/pipeline/dashboard**', (route) =>
    route.fulfill({ json: { total: 0, done: 0, failed: 0, running: 0, uploaded: 0, recent: [], preview: null, ...opts.jobs } }),
  )
  await page.goto('/app')
  return page.locator('.app-surface', { has: page.getByRole('heading', { name: 'Get started' }) })
}

const go = (checklist: ReturnType<Page['locator']>, step: string) =>
  checklist.locator(`[data-step="${step}"]`).getByRole('link', { name: 'Go' })

test('Own Keys needs a script key, and a pack cannot extend its render limit', async ({ page }) => {
  const checklist = await dashboard(page, {
    plan: 'own_keys',
    usage: { renders_used: 40, renders_limit: 40, pct: 100, limit: 0, plan_credits: 0,
      credits_remaining: 0, credits_topup: 100, credits_total: 100 },
    readiness: { anthropic: { usable: true, state: 'platform', funding: 'platform' },
      pexels: { usable: true, state: 'user_key', funding: 'byok' } },
  })
  await expect(checklist).toContainText('Connect a script API key')
  await expect(go(checklist, 'apikey')).toHaveAttribute('href', '/app/settings')
  await expect(page.getByText(/Top-ups do not add renders/)).toBeVisible()
  await page.goto('/app/billing')
  await expect(page.getByText(/Top-ups do not add renders/)).toBeVisible()
  await expect(page.getByText('100 purchased')).toBeVisible()
  await page.goto('/app/settings?tab=account')
  await expect(page.getByText('Renders used this period')).toBeVisible()
  await expect(page.getByText('40 / 40', { exact: true })).toBeVisible()
  await expect(page.getByText('100 purchased credits', { exact: true })).toBeVisible()
})

test('Own Keys cannot run a blocked render, but can prepare a queued draft', async ({ page }) => {
  await mockApp(page, 'own_keys', {
    renders_used: 39, renders_limit: 40, plan_credits: 0, credits_remaining: 0, credits_total: 0,
  })
  await page.addInitScript(() => localStorage.setItem('yt-create-workspace', JSON.stringify({
    version: 0, state: { step: 6, contentType: 'longform', channelSlug: 'wild', visualSource: 'ai_image',
      imageProvider: 'replicate', selectedTopic: { topic: 'A walk in the forest' }, scriptContent: 'A short walk.' },
  })))
  await page.route('**/api/channels**', route => route.fulfill({ json: { channels: [identityChannel] } }))
  await page.route('**/api/channel/video-categories**', route => route.fulfill({ json: { categories: [] } }))
  await page.route('**/api/channel-profiles/wild', route => route.fulfill({ json: { profile: { default_long_duration_minutes: 5 } } }))
  await page.route('**/api/pipeline/quote', route => route.fulfill({ json: {
    pricing: { mode: 'measured', credits: 0, affordable: true },
    readiness: { ok: false, blockers: [{ error_code: 'own_keys_missing_key', error: 'Connect a script key.' }] },
  } }))
  const quote = page.waitForRequest(request => request.url().endsWith('/api/pipeline/quote'))
  await page.goto('/app/create/submit')
  expect((await quote).postDataJSON()).toMatchObject({ visualSource: 'ai_image', imageProvider: 'replicate' })
  await expect(page.getByText(/Uses one Own Keys render/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Connect a script key' })).toHaveAttribute('href', '/app/settings')
  await expect(page.getByRole('button', { name: 'Render preview', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: /Add to Queue.*Queue for next scheduled slot/ }).click()
  await expect(page.getByRole('button', { name: 'Add to Queue', exact: true })).toBeEnabled()
})

test('Own Keys cannot spend a top-up to build a Short after the render cap', async ({ page }) => {
  await mockApp(page, 'own_keys', {
    renders_used: 40, renders_limit: 40, pct: 100, plan_credits: 0, credits_remaining: 0, credits_topup: 100, credits_total: 100,
  })
  await page.addInitScript(() => localStorage.setItem('yt-create-workspace', JSON.stringify({
    version: 0, state: { step: 6, contentType: 'short', selectedTopic: { topic: 'Clouds' }, scriptContent: 'Clouds form.' },
  })))
  await page.goto('/app/create/submit')
  await expect(page.getByText(/Monthly render limit reached/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build Short', exact: true })).toBeDisabled()
  await page.route('**/api/channels**', route => route.fulfill({ json: { channels: [identityChannel] } }))
  await page.route('**/api/channel-profiles/wild', route => route.fulfill({ json: { profile: { shorts_duration_seconds: 60 } } }))
  await page.route('**/api/shorts/script/status', route => route.fulfill({ json: { status: 'idle' } }))
  await page.goto('/app/shorts')
  await page.getByRole('button', { name: /Script Short.*Voice narration/ }).click()
  await page.getByPlaceholder('e.g. 3 Facts About the Ocean').fill('Clouds')
  await page.getByPlaceholder('Hook: One specific, truthful surprise.', { exact: false }).fill('Clouds form.')
  await expect(page.getByText(/Stock mode.*1 Own Keys render/)).toBeVisible()
  await expect(page.getByText(/estimated cost 3 credits/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Build stock preview/ })).toBeDisabled()
})

test('using all included credits does not hide a purchased balance', async ({ page }) => {
  await dashboard(page, { plan: 'starter', usage: {
    limit: 300, used: 300, pct: 100, plan_credits: 300, credits_remaining: 0, credits_topup: 100, credits_total: 100,
  } })
  await expect(page.getByText(/100 purchased credits remain/)).toBeVisible()
  await expect(page.getByText('Upgrade or top up')).toHaveCount(0)
})

for (const { plan, renders, balance, cost, allowed } of [
  { plan: 'own_keys', renders: 39, balance: 0, cost: 0, allowed: true },
  { plan: 'own_keys', renders: 40, balance: 100, cost: 0, allowed: false },
  { plan: 'starter', renders: null, balance: 1, cost: 2, allowed: false },
]) {
  test(`animated Short checks ${plan}: ${renders ?? 'no cap'} renders used, ${balance} credits`, async ({ page }) => {
    await mockApp(page, plan, { renders_used: renders, renders_limit: renders == null ? null : 40,
      credits_remaining: 0, plan_credits: 0, credits_total: balance, credits_topup: balance })
    await page.route('**/api/channels**', route => route.fulfill({ json: { channels: [identityChannel] } }))
    await page.route('**/api/promo/animated/readiness**', route => route.fulfill({ json: {
      ready: true, provider: 'kling', model: 'kling-4.0', resolution: '720p', funding: 'byok', message: 'Ready',
    } }))
    await page.route('**/api/shorts/validate-scenes', route => route.fulfill({ json: {
      ready: true, summary: 'Scene ready', characters: [], score: 100, scene_count: 1, duration_seconds: 5, blockers: [], warnings: [],
    } }))
    let failQuote = allowed
    await page.route('**/api/shorts/animation-quote', route => failQuote
      ? route.fulfill({ status: 503, json: { detail: 'Quote temporarily unavailable' } })
      : route.fulfill({ json: {
          ok: true, clips: 1, scenes: 1, duration_seconds: 5, resolution: '720p', video_provider: 'kling',
          credits: cost, cost_usd: 0.25, byok_providers: ['kling'], credits_remaining: balance, affordable: balance >= cost,
        } }))
    await page.goto('/app/shorts')
    await page.getByPlaceholder('e.g. The Power of Compound Interest').fill('Clouds')
    await page.getByRole('button', { name: 'Add Scene' }).click()
    await page.getByLabel('Scene 1 prompt').fill('White clouds move across the sky.')
    await expect(page.getByText('Scene ready', { exact: true })).toBeVisible()
    const render = page.getByRole('button', { name: 'Generate Preview Clips', exact: true })
    if (failQuote) {
      await expect(render).toBeDisabled()
      failQuote = false
      await page.getByRole('button', { name: 'Retry quote' }).click()
    }
    await expect(page.getByText(`Plotfinch charge: ${cost} credits`, { exact: false })).toBeVisible()
    if (plan === 'starter') {
      await expect(page.getByText('Not enough credits', { exact: true })).toBeVisible()
      await expect(page.getByText(/2-credit platform fee/)).toBeVisible()
    }
    await expect(render).toBeEnabled({ enabled: allowed })
  })
}

test('a changed balance at submission offers review and a way back to the draft', async ({ page }) => {
  await mockApp(page, 'free')
  await page.addInitScript(() => localStorage.setItem('yt-create-workspace', JSON.stringify({
    version: 0, state: { step: 6, contentType: 'short', selectedTopic: { topic: 'Clouds' }, scriptContent: 'Clouds form.' },
  })))
  await page.route('**/api/channels**', route => route.fulfill({ json: { channels: [] } }))
  await page.route('**/api/shorts/script/run', route => route.fulfill({ status: 402, json: { detail: {
    code: 'insufficient_credits', cost_credits: 3, credits_remaining: 2,
  } } }))
  await page.goto('/app/create/submit')
  await expect(page.getByText(/Uses 3 credits/)).toBeVisible()
  await page.route('**/api/billing/usage', route => route.fulfill({ json: { ...USAGE, credits_remaining: 2, credits_total: 2 } }))
  await page.getByRole('button', { name: 'Build Short', exact: true }).click()
  await expect(page.getByRole('link', { name: /Review Creator.*\$19/ })).toHaveAttribute('href', '/app/billing?upgrade=starter&interval=month')
  await page.getByRole('button', { name: 'Back to my draft' }).click()
  await expect(page.getByRole('button', { name: 'Build Short', exact: true })).toBeDisabled()
  await expect(page.getByText('Clouds', { exact: true }).first()).toBeVisible()
})

for (const [service, label] of [['openai', 'OpenAI'], ['gemini', 'Gemini'], ['anthropic', 'Claude']]) {
  test(`Own Keys accepts ${label} without requiring a second script provider`, async ({ page }) => {
    const checklist = await dashboard(page, {
      plan: 'own_keys',
      readiness: { [service]: { usable: true, state: 'user_key', funding: 'byok' } },
    })
    await expect(checklist).toContainText(`Using your own ${label} key`)
    await expect(go(checklist, 'apikey')).toHaveCount(0)
  })
}

test.describe('Free onboarding', () => {
  test('switching accounts in one browser clears the previous account query cache', async ({ page }) => {
    let activeUser = {
      id: '11111111-1111-1111-1111-111111111111',
      email: 'account-a@example.test',
      plan: 'free',
    }

    await mockApp(page, activeUser.plan)
    await page.addInitScript(user => localStorage.setItem('vidora_user', JSON.stringify(user)), activeUser)
    await page.route('**/api/auth/me', route => route.fulfill({ json: {
      user_id: activeUser.id, email: activeUser.email, plan: activeUser.plan, role: 'user', channels: [],
    } }))
    await page.route('**/api/auth/login', route => route.fulfill({ json: {
      access_token: 'account-b-test-access', refresh_token: 'account-b-test-refresh',
      user: { id: activeUser.id, email: activeUser.email, plan: activeUser.plan, role: 'user' },
    } }))
    await page.route('**/api/channels**', route => route.fulfill({ json: { ok: true, channels: [
      activeUser.id === '11111111-1111-1111-1111-111111111111'
        ? { ...identityChannel, slug: 'account-a-channel', name: 'Account A private channel' }
        : { ...identityChannel, slug: 'account-b-channel', name: 'Account B private channel' },
    ] } }))

    await page.goto('/app/channels')
    await expect(page.getByText('account-a@example.test')).toBeVisible()
    await expect(page.getByText('Account A private channel')).toBeVisible()

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/login$/)
    activeUser = {
      id: '22222222-2222-2222-2222-222222222222',
      email: 'account-b@example.test',
      plan: 'starter',
    }

    await page.getByLabel('Email').fill(activeUser.email)
    await page.getByRole('textbox', { name: 'Password' }).fill('offline-test-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/app$/)
    await page.goto('/app/channels')
    await expect(page.getByText('account-b@example.test')).toBeVisible()
    await expect(page.getByText('Account B private channel')).toBeVisible()
    await expect(page.getByText('Account A private channel')).toHaveCount(0)
  })

  test('after a first render a Free customer can review Creator without starting checkout', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    const checkouts: string[] = []
    page.on('request', request => {
      if (request.url().endsWith('/api/billing/checkout')) checkouts.push(request.url())
    })
    await dashboard(page, { jobs: { total: 1, done: 1 }, usage: { credits_total: 18, credits_remaining: 18 } })
    const offer = page.getByRole('region', { name: 'Free and Creator' })
    await expect(offer).toContainText('Publish a Short every day and a long video every week for $19/month.')
    await expect(offer).toContainText('170 of 300 credits')
    await expect(offer).toContainText('stock footage and standard narration')
    await expect(page.getByRole('link', { name: 'Create video preview' })).toBeVisible()
    await offer.getByRole('link', { name: 'Review Creator' }).click()
    const card = page.locator('#plan-starter')
    await expect(card.getByText('Your selection')).toBeVisible()
    await expect(card).toContainText('300 credits / month')
    await expect(card.getByRole('button', { name: 'Upgrade to Creator' })).toBeEnabled()
    await expect(page.locator('#plan-own_keys')).toContainText('40 renders / month')
    expect(checkouts).toEqual([])
  })

  test('Free can preview styles on mobile and continue with stock without buying or generating', async ({ page }) => {
    await mockApp(page, 'free')
    await page.setViewportSize({ width: 375, height: 812 })
    const posts: string[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().includes('/api/')) posts.push(request.url())
    })
    await page.goto('/app/create/visuals')
    await expect(page.getByRole('button', { name: /Upload your own video/ })).toBeDisabled()
    await expect(page.getByRole('button', { name: /Generate with ElevenLabs/ })).toBeDisabled()
    await page.getByRole('button', { name: /Preview AI styles/ }).click()
    await expect(page.getByText('Soft Watercolor', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Stock footage/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('link', { name: 'Compare Creator' })).toHaveAttribute('href', '/app/billing?upgrade=starter')
    await expect(page.getByRole('button', { name: /Soft Watercolor/ })).toBeDisabled()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL(/\/app\/create\/seo$/)
    await page.goto('/app/create/thumbnail')
    await expect(page.getByRole('link', { name: 'AI backgrounds with Creator' })).toHaveAttribute('href', '/app/billing?upgrade=starter')
    await expect(page.getByRole('button', { name: 'Pexels Stock' })).toBeEnabled()
    expect(posts).toEqual([])
  })

  test('Creator can still select a style, image provider and generated music', async ({ page }) => {
    await mockApp(page, 'starter')
    await page.goto('/app/create/visuals')
    await page.getByRole('button', { name: /AI-generated images/ }).click()
    await page.getByRole('button', { name: /Soft Watercolor/ }).click()
    await expect(page.getByRole('option', { name: /Replicate/ })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Generate with ElevenLabs' })).toBeEnabled()
    await expect(page.getByRole('link', { name: 'Compare Creator' })).toHaveCount(0)
  })

  test('Shorts Studio explains a one-credit gap and accepts a purchased credit without unlocking animation', async ({ page }) => {
    await mockApp(page, 'free', { credits_remaining: 2, credits_total: 2 })
    await page.route('**/api/channels**', route => route.fulfill({ json: { channels: [] } }))
    await page.route('**/api/shorts/script/status', route => route.fulfill({ json: { status: 'idle' } }))
    const stock = page.getByRole('region', { name: 'Script Short creator' })
    const build = stock.getByRole('button', { name: /Build stock preview/ })
    for (const purchased of [0, 1]) {
      await page.route('**/api/billing/usage', route => route.fulfill({ json: {
        ...USAGE, credits_remaining: 2, credits_total: 2 + purchased, credits_topup: purchased,
      } }))
      await page.goto('/app/shorts')
      await stock.getByPlaceholder('e.g. 3 Facts About the Ocean').fill('Clouds')
      await stock.getByPlaceholder('Hook: One specific, truthful surprise.', { exact: false }).fill('Clouds form.')
      await expect(stock.getByText(/You need 1 more credit for this Short/)).toHaveCount(purchased ? 0 : 1)
      await expect(build).toBeEnabled({ enabled: purchased === 1 })
      await expect(page.getByRole('button', { name: /Animated Short/ })).toBeDisabled()
    }
  })

  test('Free explains personal keys without asking for one and keeps saved keys removable', async ({ page }) => {
    await mockApp(page, 'free')
    await page.route('**/api/user/api-keys**', route => route.fulfill({ json: { keys: { openai: true } } }))
    await page.goto('/app/settings?tab=api-keys')
    await expect(page.getByText(/Free uses Plotfinch/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Compare Creator' })).toHaveAttribute('href', '/app/billing?upgrade=starter')
    await page.getByRole('button', { name: /OpenAI.*Saved/ }).click()
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeVisible()
    await page.getByRole('button', { name: /Anthropic.*Paid plan/ }).click()
    await expect(page.getByRole('button', { name: 'Show API key' })).toHaveCount(0)
  })

  test('a new Free account sees its allowance and the path to a published video', async ({ page }) => {
    const checklist = await dashboard(page, {})
    await expect(checklist.getByText('1/5')).toBeVisible()
    await expect(checklist.getByText('21 free credits left. Enough for 7 stock Shorts or 1 standard video')).toBeVisible()
    await expect(go(checklist, 'job')).toHaveAttribute('href', '/app/create/ideas?preview=1&channel=wild')
    await expect(go(checklist, 'publish')).toHaveAttribute('href', '/app/channels')
    await expect(go(checklist, 'schedule')).toHaveAttribute('href', '/app/calendar')
    await expect(checklist.locator('[data-step="apikey"]')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Free and Creator' })).toHaveCount(0)
  })

  test('after publishing, only the scheduled-post trial is left', async ({ page }) => {
    const checklist = await dashboard(page, {
      usage: { credits_remaining: 18, credits_total: 18 },
      jobs: { total: 1, done: 1, uploaded: 1, preview: { job_id: 'job-1', status: 'done' } },
      channels: [{ ...identityChannel, channel_id: 'UC123', auth_status: 'ok' }],
    })
    await expect(checklist.getByText('4/5')).toBeVisible()
    await expect(checklist).toContainText('Enough for 6 stock Shorts. Free allowance resets')
    await expect(checklist.getByRole('link', { name: 'Go' })).toHaveCount(1)
    await expect(go(checklist, 'schedule')).toHaveAttribute('href', '/app/calendar')
  })

  test('a finished video on a connected channel links straight to its job to publish', async ({ page }) => {
    const checklist = await dashboard(page, {
      jobs: { total: 1, done: 1, uploaded: 0, preview: { job_id: 'job-1', status: 'done' } },
      channels: [{ ...identityChannel, channel_id: 'UC123', auth_status: 'ok' }],
    })
    await expect(checklist.getByText('3/5')).toBeVisible()
    await expect(go(checklist, 'publish')).toHaveAttribute('href', '/app/jobs/job-1')
  })

  test('the checklist disappears once the trial is booked', async ({ page }) => {
    await dashboard(page, {
      usage: { schedule_trial: 'booked' },
      jobs: { total: 1, done: 1, uploaded: 1, preview: { job_id: 'job-1', status: 'done' } },
      channels: [{ ...identityChannel, channel_id: 'UC123', auth_status: 'ok' }],
    })
    await expect(page.getByRole('heading', { name: 'Dashboard' }).first()).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Get started' })).toHaveCount(0)
  })

  for (const balance of [0, 1, 2]) {
    test(`${balance} credits shows the gap without advertising zero outputs`, async ({ page }) => {
      const checklist = await dashboard(page, { usage: { credits_remaining: balance, credits_total: balance } })
      await expect(checklist).toContainText(`${balance} free credit${balance === 1 ? '' : 's'} left. You need ${3 - balance} more credit${balance === 2 ? '' : 's'} for a stock Short.`)
      await expect(checklist).not.toContainText('0 Shorts')
      await expect(go(checklist, 'job')).toHaveAttribute('href', '/app/billing?upgrade=starter')
    })
  }

  test('purchased credits survive resets and count towards what can be made', async ({ page }) => {
    const checklist = await dashboard(page, { usage: { credits_remaining: 1, credits_topup: 100, credits_total: 101 } })
    await expect(checklist).toContainText('101 credits available: 1 included, 100 purchased. Purchased credits never expire. Enough for 33 stock Shorts or 5 standard videos.')
    await expect(checklist).not.toContainText('101 free credits')
  })

  test('weekly challenge uses stock renders rather than all completed jobs or remaining credits', async ({ page }) => {
    await dashboard(page, { usage: { stock_shorts_last_week: 2 }, jobs: { done: 8 } })
    await page.getByText('7-day Creator Challenge').click()
    await expect(page.getByRole('progressbar', { name: /Stock Shorts/ })).toHaveAttribute('value', '2')
    await expect(page.getByRole('link', { name: 'Make a stock Short' })).toHaveAttribute('href', '/app/shorts')
    await expect(page.getByText(/not a daily refill/)).toBeVisible()
  })

  test('returning from Shorts updates progress and stops at the goal, even with extra renders', async ({ page }) => {
    await dashboard(page, { usage: { stock_shorts_last_week: 6 } })
    await page.route('**/api/channel-profiles/wild', route => route.fulfill({ json: { ok: true, profile: identityChannel } }))
    await page.route('**/api/shorts/script/status', route => route.fulfill({ json: { status: 'idle' } }))
    await page.getByText('7-day Creator Challenge').click()
    await page.getByRole('link', { name: 'Make a stock Short' }).click()
    await expect(page).toHaveURL(/\/app\/shorts$/)
    await expect(page.getByRole('region', { name: 'Script Short creator' })).toBeVisible()
    await expect(page.getByRole('link', { name: /Creator for animation/ })).toHaveAttribute('href', '/app/billing?upgrade=starter')
    await page.route('**/api/billing/usage', route => route.fulfill({ json: { ...USAGE, stock_shorts_last_week: 8 } }))
    await page.goBack()
    await page.getByText('7 of 7 stock Shorts rendered').click()
    await expect(page.getByRole('link', { name: 'Review jobs' })).toHaveAttribute('href', '/app/jobs')
  })

  test('paid accounts keep the four-step checklist', async ({ page }) => {
    const checklist = await dashboard(page, {
      plan: 'starter',
      usage: { plan_credits: 300, credits_remaining: 300, credits_total: 300, schedule_trial: null },
    })
    await expect(checklist.getByText('2/4')).toBeVisible()
    await expect(checklist.locator('[data-step="apikey"]')).toBeVisible()
    await expect(checklist.locator('[data-step="publish"], [data-step="schedule"]')).toHaveCount(0)
    await expect(checklist.getByText(/free credits/)).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Free and Creator' })).toHaveCount(0)
  })
})
