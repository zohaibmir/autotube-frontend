import { test, expect } from '@playwright/test'

const user = { id: 'social-test', user_id: 'social-test', plan: 'studio', role: 'user', email: 'tester@example.invalid' }

test.beforeEach(async ({page}) => {
  await page.addInitScript(account => {
    localStorage.setItem('vidora_access_token', 'fixture-token')
    localStorage.setItem('vidora_refresh_token', 'fixture-refresh')
    localStorage.setItem('vidora_user', JSON.stringify(account))
  },user)
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/auth/me')) return route.fulfill({json:user})
    if (path.endsWith('/channels')) return route.fulfill({json:{channels:[]}})
    if (path.endsWith('/billing/usage')) return route.fulfill({json:{plan:'studio',used:0,limit:100,pct:0}})
    if (path.endsWith('/social/posts/stats')) return route.fulfill({json:{
      stats:{facebook:{total_posts:8,published_count:4,failed_count:1}},today:{facebook:{published:2}}
    }})
    if (path.endsWith('/social/posts')) return route.fulfill({json:{posts:[
      {id:1,job_id:'abc',title:'Mira',status:'review',platform:'facebook'},
      {id:2,job_id:'def',title:'Fox',status:'unconfirmed',platform:'threads'},
      {id:3,job_id:'xyz',title:'Lantern',status:'draft',platform:'tiktok'},
    ]}})
    return route.fulfill({json:{ok:true}})
  })
})

test('history distinguishes review, draft and uncertain delivery, with real API count fields',async({page})=>{
  await page.goto('/app/social')
  await expect(page.getByText('Needs review')).toBeVisible()
  await expect(page.getByText('TikTok inbox')).toBeVisible()
  await expect(page.getByText('Check the account before retrying')).toBeVisible()
  await expect(page.getByRole('link',{name:'Review post'})).toHaveAttribute('href','/app/jobs/abc')
  await expect(page.getByText('4 published · 1 failed')).toBeVisible()
  await expect(page.getByText('80% success rate')).toBeVisible()
  await expect(page.getByRole('button',{name:'Retry',exact:true})).toHaveCount(0)
})

test('Facebook Page sharing requires explicit mode selection on mobile',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const config={platform:'facebook',label:'Facebook Page',account_name:'Test page',connected:true,shared_destination:true,
    active:true,available:true,enabled:true,auto_post:false,review_first:false,plan_allowed:true,
    choices:[],method:'oauth',formats:['short','link','story']}
  const changes:unknown[]=[]
  await page.route('**/api/social/status**', r=>r.fulfill({json:{platforms:[config]}}))
  await page.route('**/api/social/platforms/facebook', r=>{
    const patch=r.request().postDataJSON()
    changes.push(patch)
    Object.assign(config,patch)
    return r.fulfill({json:{ok:true,status:config}})
  })
  await page.goto('/app/settings?tab=social')
  await expect(page.getByText(/This destination is linked in more than one place/)).toBeVisible()
  await page.getByRole('button',{name:'Facebook Page settings'}).click({timeout:8000})
  const modes=page.getByRole('combobox',{name:'Facebook Page sharing mode'})
  await expect(modes).toHaveValue('manual')
  for(const mode of ['review','automatic','manual']){
    await modes.selectOption(mode)
    await expect.poll(()=>changes.length).toBe(['review','automatic','manual'].indexOf(mode)+1)
    await expect(modes).toHaveValue(mode)
    await expect(modes).toBeEnabled()
  }
  expect(changes).toMatchObject([{auto_post:true,review_first:true},{auto_post:true,review_first:false},{auto_post:false,review_first:false}])
})

test('TikTok Direct Post requires video-specific privacy and consent', async ({page}) => {
  const submitted: Record<string, unknown>[] = []
  await page.route('**/api/pipeline/jobs/tiktok-demo', route => route.fulfill({json: {ok: true, job: {
    job_id: 'tiktok-demo', job_kind: 'cinematic', asset_public_id: 'demo-asset',
    topic: 'Test film', status: 'done', progress: 100,
  }}}))
  await page.route('**/api/social/jobs/tiktok-demo/share', route => {
    if (route.request().method() === 'POST') {
      submitted.push(route.request().postDataJSON())
      return route.fulfill({json:{ok:true,queued:['tiktok'],duplicates:[],scheduled_at:null,video_key:'main'}})
    }
    return route.fulfill({json:{
      ok:true,ready:true,channel_slug:'film-channel',posts:[],caption_limits:{tiktok:2200},
      videos:[{key:'main',label:'Film',kind:'short',title:'Test film',available:true,youtube_url:''}],
      platforms:[{platform:'tiktok',label:'TikTok',account_name:'Test creator',connected:true,shared_destination:true,
        active:true,enabled:true,available:true,needs_reconnect:false,plan_allowed:true,formats:['short']}],
    }})
  })
  await page.route('**/api/social/jobs/tiktok-demo/captions', route => route.fulfill({json:{
    captions:{tiktok:'Test caption'},ok:true,
  }}))
  await page.route('**/api/social/jobs/tiktok-demo/tiktok-preview?*', route => route.fulfill({json:{
    creator_nickname:'Test creator',creator_username:'test',privacy_level_options:['SELF_ONLY'],
    max_video_post_duration_sec:60,duration_seconds:15,comment_disabled:false,duet_disabled:true,
    stitch_disabled:false,approval_token:'fixture-approval',
  }}))
  await page.route('**/api/social/jobs/tiktok-demo/tiktok-video?*', route =>
    route.fulfill({contentType:'video/mp4',body:Buffer.from('fixture')}))
  await page.goto('/app/jobs/tiktok-demo')
  const share = page.getByRole('region',{name:'Share to social'})
  await expect(share).toBeVisible()
  await expect(share.getByText(/Shared destination/)).toBeVisible()
  const destination = share.getByRole('checkbox', {name:'Post to TikTok'})
  await expect(destination).not.toBeChecked()
  await destination.check()
  await share.getByLabel('TikTok delivery').selectOption('direct')
  const post = share.getByRole('button',{name:'Post to 1 platform'})
  await expect(post).toBeDisabled()
  await expect(share.getByLabel('TikTok privacy')).toHaveValue('')
  await expect(share.getByLabel('Duet',{exact:true})).toBeDisabled()
  await share.getByLabel('TikTok privacy').selectOption('SELF_ONLY')
  await share.getByLabel('Comments',{exact:true}).check()
  await expect(post).toBeDisabled()
  await share.getByLabel('I approve sharing this video and caption', {exact:false}).check()
  await expect(post).toBeEnabled()
  await share.locator('textarea').fill('Revised caption')
  await expect(post).toBeDisabled()
  await share.getByLabel('I approve sharing this video and caption', {exact:false}).check()
  await expect(post).toBeEnabled()
  await post.click()
  await expect.poll(()=>submitted.length).toBe(1)
  expect(submitted[0]).toMatchObject({
    platforms:['tiktok'],tiktok_approval:{privacy_level:'SELF_ONLY',allow_comment:true,allow_duet:false,
      consent:true,approval_token:'fixture-approval'},
  })
})
