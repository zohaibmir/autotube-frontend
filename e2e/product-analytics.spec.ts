import { expect, test } from '@playwright/test'

test('admin can compare product milestones on mobile and retry an unavailable report', async ({page}) => {
  const admin = {id:'admin-test',user_id:'admin-test',role:'admin',plan:'studio',email:'admin@example.invalid'}
  await page.setViewportSize({width:390,height:844})
  await page.addInitScript(user => {
    localStorage.setItem('vidora_access_token','test-token')
    localStorage.setItem('vidora_refresh_token','test-refresh')
    localStorage.setItem('vidora_user',JSON.stringify(user))
  },admin)
  let attempts = 0
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path.endsWith('/auth/me')) return route.fulfill({json:admin})
    if (path.endsWith('/channels')) return route.fulfill({json:{channels:[]}})
    if (path.endsWith('/generations')) return route.fulfill({json:{generations:[]}})
    if (path.endsWith('/analytics/product-funnel')) {
      const days = Number(url.searchParams.get('days'))
      if (days===180 && attempts++===0) return route.fulfill({status:503,json:{detail:'Unavailable'}})
      const counts:Record<string,number[]> = {
        signups:[10,10],channel_setup:[8,10],job_started:[7,10],first_render:[5,10],first_render_24h:[3,8],
        second_render_day:[2,10],first_publication:[1,10],failure_recovery:[1,3],retained_day_7:[1,5],retained_day_30:[0,0],
      }
      const steps = Object.entries(counts).map(([name,[count,eligible]]) => ({
        name,count:days===30?0:count,eligible,rate:eligible?count/eligible:null,evidence:'Test evidence',
      }))
      return route.fulfill({json:{steps,window_days:days,methodology:'Job activity proxy',freshness:new Date().toISOString(),
        timed_accounts:5,median_first_render_minutes:15}})
    }
    return route.fulfill({status:404,json:{detail:'Fixture unavailable'}})
  })
  await page.goto('/app/admin')
  const panel = page.getByRole('region',{name:'Product analytics'})
  await expect(panel.getByText('37.5%')).toBeVisible()
  await expect(panel.getByText('15 min')).toBeVisible()
  await expect(panel.getByText(/3 accounts have no recorded job. 2 started/)).toBeVisible()
  await expect(panel.getByText('Not eligible yet')).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await panel.getByText('How these numbers are calculated').click()
  await expect(panel.getByText('Job activity proxy')).toBeVisible()
  await panel.getByLabel('Signup period').selectOption('30')
  await expect(panel.getByText(/No new customer/)).toBeVisible()
  await panel.getByLabel('Signup period').selectOption('180')
  await panel.getByText('Try again').click()
  await expect(panel.getByText('37.5%')).toBeVisible()
})
