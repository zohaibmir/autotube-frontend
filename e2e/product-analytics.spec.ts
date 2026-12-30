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
    if (path === '/api/public/config') return route.fulfill({json:{ga4MeasurementId:'G-TEST123456'}})
    if (path.endsWith('/auth/me')) return route.fulfill({json:admin})
    if (path.endsWith('/channels')) return route.fulfill({json:{channels:[]}})
    if (path.endsWith('/generations')) return route.fulfill({json:{generations:[]}})
    if (path.endsWith('/analytics/product-evidence')) return route.fulfill({json:{
      minimum:5, usable:{count:4,eligible:10}, day7:{count:3,eligible:9}, day30:null,
      campaigns:[{name:'kids',signups:11,paid:{count:2,eligible:7}}],
      money:[{currency:'usd',gross:1000,refunded:145,pending:20,net:855}],live:false,
    }})
    if (path.endsWith('/analytics/product-health')) {
      const days = Number(url.searchParams.get('days'))
      if (days === 90) return route.fulfill({status:503,json:{detail:'Unavailable'}})
      const row = {successful:8,failed:2,cancelled:1,unresolved:1,rate:.2,previous:{rate:.1}}
      return route.fulfill({json:{
        days, start:'2026-03-01', through:'2026-03-07', minimum:5,
        signals:days===7 ? [{reason:'timeout',failures:6}] : [],
        operations:{creators:10,spend_usd:42,per_creator_usd:4.2,refunded:null,extension:11},
        workflows:days===7 ? [{...row,segment:'cinematic'},{...row,segment:'ltx'}] : [],
        conversion:{start:'2026-01-30',through:'2026-02-05',
          current:days===7 ? {signups:8,paid:2,rate:.25} : null,previous:null},
      }})
    }
    if (path.endsWith('/analytics/product-activity')) {
      const enough=url.searchParams.get('days')==='30'
      return route.fulfill({json:{minimum:5,workflows:[
        {studio:'new_video',accounts:enough ? 12:null,counts:enough?{topic_chosen:10,script_accepted:4,queued:2,submitted:3}:{},reached:enough?4:null},
        {studio:'cinematic',accounts:null,counts:{},reached:null},
      ]}})
    }
    if (path.endsWith('/analytics/product-funnel')) {
      const days = Number(url.searchParams.get('days'))
      if (days===180 && attempts++===0) return route.fulfill({status:503,json:{detail:'Unavailable'}})
      const counts:Record<string,number[]> = {
        signups:[10,10],channel_setup:[8,10],job_started:[7,10],first_render:[5,10],first_render_24h:[5,8],video_job_24h:[3,8],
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
  await expect(panel.getByText('Video job within 24h', {exact:true}).first()).toBeVisible()
  await expect(panel.getByText(/Completion does not confirm playback/)).toBeVisible()
  await expect(panel.getByText('15 min')).toBeVisible()
  await expect(panel.getByText(/3 accounts have no recorded job. 2 started/)).toBeVisible()
  await expect(panel.getByText('Not eligible yet')).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await panel.getByText('How these numbers are calculated').click()
  await expect(panel.getByText('Job activity proxy')).toBeVisible()
  await page.getByRole('button',{name:'Results & revenue'}).click()
  const results = page.getByRole('region',{name:'Results & revenue'})
  await expect(results.getByText('40% · 4 of 10')).toBeVisible()
  await expect(results.getByText('Paid · 28.6% · 2 of 7')).toBeVisible()
  await expect(results.getByText(/USD\s*8.55/)).toBeVisible()
  expect(await results.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.getByRole('button',{name:'Public website'}).click()
  const site = page.getByRole('region',{name:'Website analytics'})
  await expect(site.getByText('GA4 configured')).toBeVisible()
  await expect(site.getByText('G-TEST123456')).toBeVisible()
  await expect(site.getByRole('link',{name:'Open Google Analytics'})).toHaveAttribute('href','https://analytics.google.com/')
  await expect(page.locator('iframe[title="Audience measurement"]')).toHaveCount(0)
  expect(await site.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.getByRole('button',{name:'Product health'}).click()
  const health = page.getByRole('region',{name:'Product health'})
  await expect(health.getByText('Review Cinematic takes first.')).toBeVisible()
  await expect(health.getByText('2 of 8 signups', {exact:false})).toBeVisible()
  await expect(health.getByText('+10 percentage points').first()).toBeVisible()
  await expect(health.getByText('$4.20',{exact:true})).toBeVisible()
  await health.getByText('Video job failure signals').click()
  await expect(health.getByText('Timeouts')).toBeVisible()
  await health.getByText('Cinematic takes by provider').click()
  await expect(health.getByText('LTX')).toBeVisible()
  expect(await health.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await health.getByLabel('Health period').selectOption('30')
  await expect(health.getByText(/Waiting for 5/)).toHaveCount(2)
  await health.getByLabel('Health period').selectOption('90')
  await expect(health.getByRole('alert')).toContainText('Report unavailable')
  await page.getByRole('button',{name:'Editor activity'}).click()
  const activity=page.getByRole('region',{name:'Editor activity'})
  await expect(activity.getByText('4 of 10')).toBeVisible()
  await activity.getByLabel('Activity period').selectOption('7')
  await expect(activity.getByText(/Counts appear after 5/)).toHaveCount(2)
  await page.getByRole('button',{name:'Activation',exact:true}).click()
  await panel.getByLabel('Signup period').selectOption('30')
  await expect(panel.getByText(/No new customer/)).toBeVisible()
  await panel.getByLabel('Signup period').selectOption('180')
  await panel.getByText('Try again').click()
  await expect(panel.getByText('37.5%')).toBeVisible()
})

test('optional product counts are private, deduplicated and independent from replay',async({page})=>{
  const user={id:'fixture',user_id:'fixture',role:'user',plan:'studio',email:'fixture@example.invalid'}
  await page.addInitScript(account=>{
    localStorage.setItem('vidora_access_token','test-token')
    localStorage.setItem('vidora_refresh_token','test-refresh')
    localStorage.setItem('vidora_user',JSON.stringify(account))
  },user)
  const sent:unknown[]=[]
  let deletes=0
  await page.route(url=>url.pathname.startsWith('/api/'),r=>{
    const req=r.request()
    const path=new URL(req.url()).pathname
    if (path.endsWith('/product-activity')){
      if(req.method()==='DELETE') deletes++
      else sent.push(req.postDataJSON())
      return r.fulfill({status:204})
    }
    if(path.endsWith('/auth/me'))return r.fulfill({json:user})
    if(path.endsWith('/channels'))return r.fulfill({json:{channels:[]}})
    if(path.endsWith('/calendar/events'))return r.fulfill({json:{events:[]}})
    if(path.endsWith('/queue/pending') || path.endsWith('/queue/history'))return r.fulfill({json:{items:[],total:0}})
    if(path.endsWith('/generations'))return r.fulfill({json:{generations:[]}})
    if(path.endsWith('/billing/usage'))return r.fulfill({json:{plan:'studio',used:0,limit:100,pct:0}})
    if(path.endsWith('/cinematic/animation/preferences'))return r.fulfill({json:{models:{},frame_options:{},access:{studio:true}}})
    if(path.endsWith('/cinematic/animation/progress'))return r.fulfill({json:{shots:req.postDataJSON().shots.map(()=>({}))}})
    if(path.endsWith('/cinematic/animation/takes'))return r.fulfill({json:req.postDataJSON().shots.map(()=>[])})
    if(path.endsWith('/cinematic/locations'))return r.fulfill({json:[]})
    return r.fulfill({json:{ok:true}})
  })
  await page.goto('/app/cinematic')
  await page.getByLabel('Story idea',{exact:true}).fill('secret before consent')
  expect(sent).toEqual([])
  await page.goto('/cookies')
  await page.getByRole('button',{name:'Change my choice'}).click()
  await page.getByRole('button',{name:'Customize'}).click()
  await page.getByLabel(/Product usage/).check()
  await page.getByRole('button',{name:'Save choices'}).click()
  await expect(page.getByText('Product usage on this browser is on.')).toBeVisible()
  expect(await page.evaluate(()=>JSON.parse(localStorage.vidora_consent).replay)).toBe('denied')
  await page.goto('/app/cinematic')
  await expect(page.getByLabel('Story idea',{exact:true})).toBeVisible()
  await page.evaluate(() => { localStorage.vidora_user = JSON.stringify({id:'another-account'}) })
  await page.getByLabel('Story idea',{exact:true}).fill('stale tab')
  expect(sent).toEqual([])
  await page.evaluate(account => { localStorage.vidora_user = JSON.stringify(account) }, user)
  await page.getByLabel('Story idea',{exact:true}).fill('secret example')
  await page.getByLabel('Story idea',{exact:true}).fill('sensitive example')
  await expect.poll(()=>sent).toEqual([{name:'story_edited',version:3,consent:true}])
  await page.goto('/app/create/ideas')
  await page.getByPlaceholder('Enter your topic idea…').fill('secret topic')
  await page.getByPlaceholder('Enter your topic idea…').press('Enter')
  await expect.poll(()=>sent[1]).toEqual({name:'topic_chosen',version:3,consent:true})
  await page.goto('/app/calendar')
  await page.getByRole('button',{name:'Plan video',exact:true}).click()
  await expect.poll(()=>sent[2]).toEqual({name:'calendar_form_opened',version:3,consent:true})
  await page.goto('/app/queue')
  await page.getByRole('button',{name:/^Add Topic$/i}).first().click()
  await expect.poll(()=>sent[3]).toEqual({name:'queue_form_opened',version:3,consent:true})
  await page.goto('/app/kids')
  await page.locator('#kids-video-title').fill('secret project')
  await expect.poll(()=>sent[4]).toEqual({name:'kids_title_edited',version:3,consent:true})
  await page.goto('/app/cinematic')
  const other = await page.context().newPage()
  await other.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({json:user}))
  await other.goto('/cookies')
  await other.getByRole('button',{name:'Turn off product usage'}).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.vidora_consent).product)).toBe('denied')
  await page.getByLabel('Story idea',{exact:true}).fill('after withdrawal in another tab')
  await other.close()
  await page.goto('/cookies')
  expect(sent).toHaveLength(5)
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Delete usage history'}).click()
  await expect(page.getByText('Usage history deleted.')).toBeVisible()
  expect(deletes).toBe(1)
  await page.goto('/app/cinematic')
  await page.getByLabel('Story idea',{exact:true}).fill('secret after withdrawal')
  expect(sent).toHaveLength(5)
})

test('returning customers can decline or enable usage without changing other choices', async ({page}) => {
  const user = {id:'returning',user_id:'returning',role:'user',plan:'studio',email:'returning@example.invalid'}
  await page.addInitScript(account => {
    localStorage.setItem('vidora_access_token','test-token')
    localStorage.setItem('vidora_refresh_token','test-refresh')
    localStorage.setItem('vidora_user', JSON.stringify(account))
  },user)
  let attempts = 0
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/product-activity')) {
      attempts++
      if (attempts === 1) return route.fulfill({status:503})
      if (attempts === 2) return route.abort()
      if (attempts === 3) return route.fulfill({status:409,json:{detail:{epoch:2}}})
      expect(route.request().postDataJSON().epoch).toBe(2)
      return route.fulfill({status:204})
    }
    if (path.endsWith('/auth/me')) return route.fulfill({json:user})
    if (path.endsWith('/billing/usage')) return route.fulfill({json:{plan:'studio', used:0,limit:100,pct:0}})
    if (path.endsWith('/channels')) return route.fulfill({json:{channels:[]}})
    if (path.endsWith('/generations')) return route.fulfill({json:{generations:[]}})
    if (path.endsWith('/queue/pending')) return route.fulfill({json:{items:[],total:0}})
    return route.fulfill({json:{ok:true,channels:[],jobs:[],recent:[]}})
  })
  await page.goto('/app')
  const invitation = page.getByRole('complementary',{name:'Optional product usage'})
  await expect(invitation).toBeVisible()
  await invitation.getByRole('button',{name:'No thanks'}).click()
  await expect(invitation).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('main')).toBeVisible()
  await expect(invitation).toHaveCount(0)
  expect(await page.evaluate(()=>JSON.parse(localStorage.vidora_consent))).toMatchObject({product:'denied',analytics:'denied',replay:'denied'})
  await page.evaluate(()=>localStorage.setItem('vidora_consent',JSON.stringify({version:2,replay:'denied',analytics:'denied'})))
  await page.reload()
  await invitation.getByRole('button',{name:'Allow usage counts'}).click()
  expect(await page.evaluate(()=>JSON.parse(localStorage.vidora_consent))).toMatchObject({product:'granted',analytics:'denied',replay:'denied'})
  expect(attempts).toBe(0)
  const time = Date.UTC(2026, 10, 2, 12)
  await page.clock.setFixedTime(time)
  await page.goto('/app/kids')
  const title = page.locator('#kids-video-title')
  const failed = page.waitForResponse(r => r.url().endsWith('/product-activity') && r.status() === 503)
  await title.fill('first')
  await failed
  await title.fill('during cooldown')
  expect(attempts).toBe(1)
  await page.clock.setFixedTime(time + 3000)
  const offline = page.waitForEvent('requestfailed', r => r.url().endsWith('/product-activity'))
  await title.fill('second')
  await offline
  await page.clock.setFixedTime(time + 8000)
  const stale = page.waitForResponse(r => r.url().endsWith('/product-activity') && r.status() === 409)
  await title.fill('delayed before deletion')
  await stale
  await page.waitForTimeout(100)
  expect(attempts).toBe(3)
  const success = page.waitForResponse(r => r.url().endsWith('/product-activity') && r.status() === 204)
  await title.fill('new action after deletion')
  await success
  await page.clock.setFixedTime(time + 60000)
  await title.fill('already confirmed')
  await page.goto('/app')
  await expect(page.getByRole('main')).toBeVisible()
  expect(attempts).toBe(4)
})
