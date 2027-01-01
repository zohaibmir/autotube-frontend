import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BASE_URL, realErrors } from './helpers'

const margin = {
  ok: true,
  days: 30,
  generated_at: '2026-12-01T00:00:00Z',
  throttle_ratio: 0.75,
  totals: {
    users: 2,
    paying_users: 1,
    revenue_usd: 29,
    cost_usd: 4.25,
    priced_cost_usd: 3,
    margin_pct: 89.7,
    custom_priced_users: 0,
  },
  by_plan: [
    { plan: 'pro', users: 1, revenue_usd: 29, cost_usd: 3, margin_pct: 89.7, custom_pricing: false },
    { plan: 'free', users: 1, revenue_usd: 0, cost_usd: 1.25, margin_pct: null, custom_pricing: false },
  ],
  top_spenders: [{
    user_id: 'user-1234',
    email: 'creator@example.com',
    plan: 'pro',
    credits_remaining: 42,
    cost_usd: 3,
    events: 8,
    byok_events: 1,
    revenue_usd: 29,
    margin_pct: 89.7,
    custom_pricing: false,
    throttled: false,
    top_provider: 'elevenlabs',
  }],
  users: [],
}

async function primeRole(page: Page, role: 'user' | 'super_admin') {
  await page.route('**/api/public/config', route => route.fulfill({json:{ga4MeasurementId:''}}))
  await page.route('**/api/notifications/unread-count',route=>route.fulfill({json:{count:0}}))
  await page.addInitScript((nextRole) => {
    localStorage.setItem('vidora_access_token', 'e2e-token')
    localStorage.setItem('vidora_refresh_token', 'e2e-refresh')
    localStorage.setItem('vidora_user', JSON.stringify({
      id: 'admin-e2e',
      email: 'operator@example.com',
      name: 'Operator',
      plan: roleToPlan(nextRole),
      role: nextRole,
      created_at: '2026-01-01T00:00:00Z',
    }))
    function roleToPlan(value: string) {
      return value === 'super_admin' ? 'unlimited' : 'free'
    }
  }, role)
  await page.route('**/api/auth/me', (route) => route.fulfill({
    json: {
      user_id: role === 'super_admin' ? 'admin-e2e' : 'user-e2e',
      email: 'operator@example.com',
      plan: role === 'super_admin' ? 'unlimited' : 'free',
      role,
    },
  }))
}

async function mockAdminApis(page: Page, options: { marginFailsOnce?: boolean } = {}) {
  await page.route('**/api/admin/cinematic-budget?*', route => route.fulfill({json:{items:[],has_more:false}}))
  await page.route('**/api/admin/video-keys',route=>route.fulfill({json:{}}))
  await page.route('**/api/admin/video-settings',route=>route.fulfill({json:{settings:{fast:'off',pro:'off',wan:'off',budget_usd:10},prices:{}}}))
  let marginAttempts = 0
  const schedulerScopes: string[] = []
  const analyticsRequests: string[] = []
  await page.route('**/api/channels?*', (route) => route.fulfill({
    json: { ok: true, scope: 'all', channels: [{ slug: 'alpha', name: 'Alpha', is_mine: true }] },
  }))
  await page.route('**/api/billing/usage', (route) => route.fulfill({
    json: { plan: 'unlimited', used: 0, limit: -1, pct: 0, credits_remaining: 9999 },
  }))
  await page.route('**/api/queue/pending*', (route) => route.fulfill({
    json: { ok: true, items: [] },
  }))
  await page.route('**/api/auth/refresh', (route) => route.fulfill({
    json: { access_token: 'e2e-refreshed', refresh_token: 'e2e-refresh' },
  }))
  await page.route('**/api/user/api-keys*', (route) => route.fulfill({
    json: { keys: { anthropic: true, elevenlabs: true, pexels: true, suno: true } },
  }))
  await page.route('**/api/scheduler/status*', (route) => {
    const scope = new URL(route.request().url()).searchParams.get('channel_slug') ?? ''
    schedulerScopes.push(scope)
    return route.fulfill({ json: {
      ok: true,
      status: { is_running: !!scope, trigger: 'manual', last_run: { end_time: '2026-12-01T00:00:00Z', status: 'failed' } },
      queue: { pending_count: scope ? 2 : 5 },
    } })
  })
  await page.route('**/api/db/costs', (route) => route.fulfill({ json: [{ cost: 4.25 }] }))
  await page.route('**/api/admin/margin*', (route) => {
    marginAttempts += 1
    if (options.marginFailsOnce && marginAttempts === 1) {
      return route.fulfill({ status: 503, json: { detail: 'Margin unavailable' } })
    }
    return route.fulfill({ json: margin })
  })
  await page.route('**/api/admin/overview', (route) => route.fulfill({
    json: {
      ok: true,
      users: 3,
      active_users_7d: 2,
      channels: 4,
      stale_channels: 1,
      running_jobs: 0,
      failed_jobs_24h: 1,
      pending_topics: 8,
      recent_failures: [{
        job_id: 'job-failed',
        topic: 'A failed render',
        status: 'error',
        channel_slug: 'alpha',
        start_time: '2026-12-01T00:00:00Z',
        owner_email: 'creator@example.com',
      }],
    },
  }))
  await page.route('**/api/analytics/digest*', (route) => {
    analyticsRequests.push(route.request().url())
    return route.fulfill({ json: { status: 'insufficient_data', message: 'Sync at least three videos.' } })
  })
  await page.route('**/api/analytics/insights*', (route) => {
    analyticsRequests.push(route.request().url())
    return route.fulfill({ json: { status: 'ok', insights: [] } })
  })
  await page.route('**/api/analytics/status*', (route) => {
    analyticsRequests.push(route.request().url())
    return route.fulfill({ json: { ok: true, status: 'ok', last_sync: '2026-12-01T00:00:00Z' } })
  })
  await page.route('**/api/analytics/history*', (route) => {
    analyticsRequests.push(route.request().url())
    return route.fulfill({ json: { history: [] } })
  })
  return {
    schedulerScopes,
    analyticsRequests,
    getMarginAttempts: () => marginAttempts,
  }
}

const uncertainCommitment = {
  id: 'uncertain-take', user_id: 'creator-fixture', estimated_usd: .4, actual_usd: null,
  status: 'uncertain', sample_status: 'failed', credit_status: 'released', provider: 'minimax',
  model: 'MiniMax-H3', task: 'provider-task', outcome: null, reference: null,
  actor_id: null, charged_at: null, resolved_at: null,
}

test('admin budget reconciliation requires evidence and explicit confirmation on mobile',async({page})=>{
  await primeRole(page,'super_admin')
  await mockAdminApis(page)
  await page.setViewportSize({width:390,height:844})
  let resolved=false
  let submitted:Record<string,unknown>|undefined
  await page.route('**/api/admin/cinematic-budget?*',route=>{
    const archived=new URL(route.request().url()).searchParams.get('state')==='resolved'
    const items=archived&&resolved?[{...uncertainCommitment,outcome:'no_charge',reference:'invoice-fixture',
      status:'released',actual_usd:0,actor_id:'admin-e2e',resolved_at:'2027-01-01T00:00:00Z'}]:
      !archived&&!resolved?[uncertainCommitment]:[]
    return route.fulfill({json:{items,has_more:false}})
  })
  await page.route('**/api/admin/cinematic-budget/uncertain-take/reconcile',route=>{
    submitted=route.request().postDataJSON()
    resolved=true
    return route.fulfill({json:{id:'uncertain-take',status:'released',already_reconciled:false}})
  })
  await page.goto('/app/admin')
  const panel=page.getByRole('region',{name:'Cinematic budget reconciliation'})
  await panel.getByRole('button',{name:'Review commitment uncertain-take'}).click()
  const submit=panel.getByRole('button',{name:'Confirm budget reconciliation'})
  await expect(submit).toBeDisabled()
  await panel.getByLabel('Invoice or task evidence reference').fill('invoice-fixture')
  page.once('dialog',dialog=>dialog.dismiss())
  await submit.click()
  expect(submitted).toBeUndefined()
  page.once('dialog',dialog=>dialog.accept())
  await submit.click()
  await expect(panel.getByText('Budget reconciliation recorded. Customer credits were not changed.')).toBeVisible()
  expect(submitted).toMatchObject({outcome:'no_charge',cost_usd:'0',charged_at:null,reference:'invoice-fixture',confirmed:true})
  await panel.getByLabel('Review status').selectOption('resolved')
  await expect(panel.getByText('Evidence: invoice-fixture')).toBeVisible()
  expect(await panel.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true)
})

test('admin reconciliation keeps evidence on a conflict and can retry',async({page})=>{
  await primeRole(page,'super_admin')
  await mockAdminApis(page)
  let attempts=0
  await page.route('**/api/admin/cinematic-budget?*',route=>route.fulfill({json:{items:[uncertainCommitment],has_more:false}}))
  await page.route('**/api/admin/cinematic-budget/uncertain-take/reconcile',route=>{
    attempts++
    return route.fulfill(attempts===1?{status:409,json:{detail:'This commitment was already reconciled differently. Refresh the review.'}}:
      {json:{id:'uncertain-take',status:'released',already_reconciled:true}})
  })
  await page.goto('/app/admin')
  const panel=page.getByRole('region',{name:'Cinematic budget reconciliation'})
  await panel.getByRole('button',{name:'Review commitment uncertain-take'}).click()
  await panel.getByLabel('Invoice or task evidence reference').fill('invoice-fixture')
  page.once('dialog',dialog=>dialog.accept())
  await panel.getByRole('button',{name:'Confirm budget reconciliation'}).click()
  await expect(panel.getByRole('alert')).toContainText('Refresh the review')
  await expect(panel.getByLabel('Invoice or task evidence reference')).toHaveValue('invoice-fixture')
  expect(attempts).toBe(1)
  await panel.getByRole('button',{name:'Refresh budget review'}).click()
  page.once('dialog',dialog=>dialog.accept())
  await panel.getByRole('button',{name:'Confirm budget reconciliation'}).click()
  await expect(panel.getByText('Budget reconciliation recorded. Customer credits were not changed.')).toBeVisible()
  expect(attempts).toBe(2)
})

test('confirmed provider charges require a positive cost and a past charge time',async({page})=>{
  await primeRole(page,'super_admin')
  await mockAdminApis(page)
  let submitted:Record<string,unknown>|undefined
  await page.route('**/api/admin/cinematic-budget?*',route=>route.fulfill({json:{items:[uncertainCommitment],has_more:false}}))
  await page.route('**/api/admin/cinematic-budget/uncertain-take/reconcile',route=>{
    submitted=route.request().postDataJSON()
    return route.fulfill({json:{id:'uncertain-take',status:'captured',already_reconciled:false}})
  })
  await page.goto('/app/admin')
  const panel=page.getByRole('region',{name:'Cinematic budget reconciliation'})
  await panel.getByRole('button',{name:'Review commitment uncertain-take'}).click()
  await panel.getByLabel('Provider outcome').selectOption('charged')
  await panel.getByLabel('Invoice or task evidence reference').fill('provider-invoice')
  await panel.getByLabel('Actual provider cost ($)').fill('0.8')
  await panel.getByLabel('Provider charge date/time (your timezone)').fill('2999-01-01T10:00')
  await expect(panel.getByRole('button',{name:'Confirm budget reconciliation'})).toBeDisabled()
  await panel.getByLabel('Provider charge date/time (your timezone)').fill('2026-12-31T10:00')
  page.once('dialog',dialog=>dialog.accept())
  await panel.getByRole('button',{name:'Confirm budget reconciliation'}).click()
  await expect.poll(()=>submitted).toMatchObject({outcome:'charged',cost_usd:'0.8',reference:'provider-invoice',confirmed:true})
  expect(Number.isFinite(Date.parse(String(submitted?.charged_at)))).toBe(true)
})

async function mockShellApis(page: Page) {
  // The redirect mounts the regular dashboard with the fixture account.
  await page.route('**/api/pipeline/dashboard*',route=>route.fulfill({json:{jobs:[],generations:[]}}))
  await page.route('**/api/pipeline/status*',route=>route.fulfill({json:{running:false}}))
  await page.route('**/api/user/api-keys*',route=>route.fulfill({json:{keys:{}}}))
  await page.route('**/api/channels?strategy=true', route => route.fulfill({ json: { channels: [] } }))
  await page.route('**/api/extension/tokens', route => route.fulfill({ json: { tokens: [] } }))
  await page.route('**/api/channels',route=>route.fulfill({json:{channels:[]}}))
  await page.route('**/api/analytics/fleet*',route=>route.fulfill({json:{channels:[]}}))
  await page.route('**/api/billing/usage', (route) => route.fulfill({
    json: { plan: 'free', used: 0, limit: 100, pct: 0, credits_remaining: 100 },
  }))
  await page.route('**/api/queue/pending*', (route) => route.fulfill({
    json: { ok: true, items: [] },
  }))
  await page.route('**/api/auth/refresh', (route) => route.fulfill({
    json: { access_token: 'e2e-refreshed', refresh_token: 'e2e-refresh' },
  }))
}

test.describe('Admin operational workflow', () => {
  test('renders platform health, filters scheduler by channel, and keeps working links', async ({ page }) => {
    await primeRole(page, 'super_admin')
    const state = await mockAdminApis(page)
    await page.goto(`${BASE_URL}/app/admin`)

    await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Platform overview' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Recent failures' })).toBeVisible()
    await expect(page.getByText('Gross margin by customer')).toBeVisible()
    await expect(page.getByText('89.7%').first()).toBeVisible()
    await expect(page.getByText('Manual only', { exact: true })).toBeVisible()
    await expect(page.getByText(/Last run .* · failed/)).toBeVisible()
    expect(state.analyticsRequests).toEqual([])
    await expect(page.getByText('Choose a channel for AI and sync details')).toBeVisible()
    await page.getByRole('combobox', { name: 'Admin channel scope' }).selectOption('alpha')
    await expect.poll(() => state.schedulerScopes).toContain('alpha')
    await expect(page.getByText('Running', { exact: true }).first()).toBeVisible()
    await expect.poll(() => state.analyticsRequests.length).toBeGreaterThan(0)
    await page.getByRole('link', { name: /Manage in Settings/ }).click()
    await expect(page).toHaveURL(/\/app\/settings$/)
  })

  test('margin failure is visible and retryable without hiding the rest of admin', async ({ page }) => {
    await primeRole(page, 'super_admin')
    const state = await mockAdminApis(page, { marginFailsOnce: true })
    await page.goto(`${BASE_URL}/app/admin`)

    await expect(page.getByRole('alert').filter({ hasText: 'Could not load customer margin data.' })).toBeVisible()
    await expect(page.getByText('Choose a channel for AI and sync details')).toBeVisible()
    await page.getByRole('button', { name: 'Retry margin' }).click()
    await expect(page.getByText('Gross margin by customer')).toBeVisible()
    expect(state.getMarginAttempts()).toBe(2)
  })

  test('non-admin direct navigation redirects without starting cross-account requests', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await primeRole(page, 'user')
    await mockShellApis(page)
    const adminRequests: string[] = []
    await page.route('**/api/admin/**', (route) => {
      adminRequests.push(route.request().url())
      return route.fulfill({ status: 403, json: { detail: 'Admin access required' } })
    })
    await page.route('**/api/channels?all=true', (route) => {
      adminRequests.push(route.request().url())
      return route.fulfill({ status: 403, json: { detail: 'Admin access required' } })
    })
    await page.goto(`${BASE_URL}/app/admin`)

    await expect(page).toHaveURL(/\/app$/)
    expect(adminRequests).toEqual([])
    expect(realErrors(errors)).toEqual([])
  })

  test('admin page remains accessible and within the mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await primeRole(page, 'super_admin')
    await mockAdminApis(page)
    await page.goto(`${BASE_URL}/app/admin`)
    await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible()

    const dimensions = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }))
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(audit.violations).toEqual([])
  })
})

test('admin can stage LTX defaults and compare prices across reload', async ({page}) => {
  await primeRole(page, 'super_admin')
  await mockAdminApis(page)
  let settings = {wan:'off',fast:'off', pro:'off', songs:'current', stories:'current', cinematic:'current', budget_usd:10}
  await page.route('**/api/admin/video-settings', route => {
    if(route.request().method()==='PUT') settings = route.request().postDataJSON()
    return route.fulfill({json:{settings, ltx_configured:false, prices:{
      'wan2.7-i2v':{label:'Wan 2.7', estimates:[1,6,12,1.5,9,18].map(usd=>({usd,credits:10}))},
      'wan2.6-i2v-flash':{label:'Wan 2.6 Flash', estimates:[0.5,3,6].map(usd=>({usd,credits:10}))},
      'ltx-2-3-fast':{label:'LTX 2.3 Fast', estimates:[0.3,1.8,3.6,0.6,3.6,7.2].map(usd=>({usd,credits:10}))}
    }}})
  })
  await page.goto(BASE_URL+'/app/admin')
  await page.getByLabel('Wan access').selectOption('admin')
  await page.getByRole('combobox',{name:/Cinematic Studio/}).selectOption('wan2.7-i2v')
  await page.getByLabel('Kids stories').selectOption('wan2.6-i2v-flash')
  await expect(page.getByText('$6.00',{exact:true})).toBeVisible()
  await page.getByLabel('LTX Fast access').selectOption('admin')
  await page.getByLabel('Kids songs').selectOption('ltx-2-3-fast')
  await expect(page.getByText('$3.60',{exact:true})).toBeVisible()
  await page.getByLabel('Preview resolution').selectOption('1')
  await expect(page.getByText('$7.20',{exact:true})).toBeVisible()
  await page.getByText('Save pilot settings').click()
  await expect(page.getByText('Pilot settings saved.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Kids stories')).toHaveValue('wan2.6-i2v-flash')
  await expect(page.getByLabel('Kids songs')).toHaveValue('ltx-2-3-fast')
  await page.getByLabel('LTX Fast access').selectOption('off')
  await expect(page.getByText('Save pilot settings')).toBeDisabled()
})

test('admin can save a Cinematic Studio key without displaying it again',async({page})=>{
  await primeRole(page,'super_admin')
  await mockAdminApis(page)
  await page.route('**/api/admin/video-settings',route=>route.fulfill({json:{settings:{wan:'off',fast:'off',pro:'off',budget_usd:10},prices:{}}}))
  await page.route('**/api/admin/video-keys',route=>route.fulfill({json:{wan:'missing'}}))
  await page.route('**/api/admin/video-keys/wan',route=>{
    expect(route.request().postDataJSON()).toEqual({secret:'fake-key',workspace:'example'})
    return route.fulfill({json:{wan:'saved'}})
  })
  await page.goto(BASE_URL+'/app/admin')
  await page.getByRole('combobox',{name:'Video provider',exact:true}).selectOption('wan')
  await page.getByLabel('Provider API key').fill('fake-key')
  await page.getByLabel('Workspace ID').fill('example')
  await page.getByRole('button',{name:'Save key',exact:true}).click()
  await expect(page.getByText('Key saved. Connection unverified.')).toBeVisible()
  await expect(page.getByLabel('Provider API key')).toHaveValue('')
})

test('Azure storage is shown as managed infrastructure', async ({ page }) => {
  await primeRole(page, 'super_admin')
  await mockShellApis(page)
  await page.route('**/api/music/platform', route => route.fulfill({ json: {} }))
  await page.route('**/api/settings/infrastructure', route => route.fulfill({ json: {
    storage: 'azure', database: 'postgresql', storage_managed: true,
  } }))
  await page.route('**/api/env', route => route.fulfill({ json: {
    STORAGE_BACKEND: 'azure', STORAGE_BACKEND_MANAGED: true,
    STORAGE_BACKEND_AVAILABLE: ['local', 'azure'], STORAGE_ACCOUNT: 'vidora-storage', STORAGE_CONTAINER: 'vidora-prod',
  } }))
  await page.route('**/api/music/catalogue', route => route.fulfill({ json: [] }))
  await page.goto(`${BASE_URL}/app/settings?tab=integrations`)
  await expect(page.getByText('Azure Blob Storage', { exact: true })).toBeVisible()
  await expect(page.getByText('PostgreSQL', { exact: true })).toBeVisible()
  await expect(page.getByText('Cloudflare R2', { exact: true })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Automation', exact: true }).click()
  await expect(page.getByText('Managed by your Azure deployment using managed identity.')).toBeVisible()
  await expect(page.getByText('Private container: vidora-prod')).toBeVisible()
  await expect(page.locator('select').filter({ has: page.locator('option[value="azure"]') })).toBeDisabled()
})
