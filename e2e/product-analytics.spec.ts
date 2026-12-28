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
    if (path.endsWith('/analytics/product-health')) {
      const days = Number(url.searchParams.get('days'))
      if (days === 90) return route.fulfill({status:503,json:{detail:'Unavailable'}})
      const row = {successful:8,failed:2,cancelled:1,unresolved:1,rate:.2,previous:{rate:.1}}
      return route.fulfill({json:{
        days, start:'2026-03-01', through:'2026-03-07', minimum:5,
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
  await page.getByRole('button',{name:'Product health'}).click()
  const health = page.getByRole('region',{name:'Product health'})
  await expect(health.getByText('Review Cinematic takes first.')).toBeVisible()
  await expect(health.getByText('2 of 8 signups', {exact:false})).toBeVisible()
  await expect(health.getByText('+10 percentage points').first()).toBeVisible()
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
  await page.goto('/cookies')
  await page.getByRole('button',{name:'Turn off product usage'}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Delete usage history'}).click()
  await expect(page.getByText('Usage history deleted.')).toBeVisible()
  expect(deletes).toBe(1)
  await page.goto('/app/cinematic')
  await page.getByLabel('Story idea',{exact:true}).fill('secret after withdrawal')
  expect(sent).toHaveLength(2)
})
