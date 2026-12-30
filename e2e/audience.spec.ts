import {test, expect, type Page} from '@playwright/test'

async function observe(page:Page) {
  const events:string[] = []
  const loads:string[] = []
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/public/config') {
      return route.fulfill({json:{ga4MeasurementId:'G-TEST123456'}})
    }
    if (url.hostname === 'www.googletagmanager.com') {
      loads.push(url.href)
      return route.fulfill({contentType:'application/javascript',body:`
        function record(item) {
          // Google can ignore a config object constructed in the parent window.
          if (item[2] && Object.getPrototypeOf(item[2]) !== Object.prototype) {
            throw new Error('Tag options must belong to the measurement frame')
          }
          console.log('TAG:' + JSON.stringify(Array.from(item)))
        }
        window.dataLayer.forEach(record)
        window.dataLayer.push = record
        document.cookie='pf_ga=fixture; Path=/'
        document.cookie='pf_ga_TEST123456=fixture; Path=/'
      `})
    }
    if (url.hostname !== '127.0.0.1') return route.abort()
    return route.continue()
  })
  page.on('console', message => {
    if (message.text().startsWith('TAG:')) events.push(message.text().slice(4))
  })
  return {events,loads,views:()=>events.filter(row => row.includes('"page_view"'))}
}

test('opt-in sends only public labels, strips URL data and disposes the tag on signup',async({page})=>{
  const {events,loads,views}=await observe(page)
  await page.setViewportSize({width:390,height:844})
  await page.goto('/?utm_source=youtube&utm_medium=video&utm_campaign=private-123&email=alice@example.org#secret')
  await page.getByRole('button',{name:'Customize'}).click()
  expect(loads).toEqual([])
  await page.getByLabel(/Audience measurement/).check()
  await page.getByRole('button',{name:'Save choices'}).click()
  await expect.poll(views).toHaveLength(1)
  expect(loads).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-TEST123456'])
  expect(events.join('')).not.toMatch(/secret|alice|private-123|utm_|@example/)
  expect(JSON.parse(views()[0])[2]).toMatchObject({campaign_source:'youtube', campaign_medium:'video',campaign_name:'other',page_title:'Home'})
  expect(JSON.parse(events[0])[2]).toMatchObject({ad_storage:'denied',ad_personalization:'denied',ad_user_data:'denied'})
  const commands=events.map(row=>JSON.parse(row))
  expect(commands.slice(0,4).map(command=>command[0])).toEqual(['consent','set','js','config'])
  expect(commands[1][1]).toMatchObject({send_page_view:false,page_title:'Home',allow_google_signals:false})
  expect(commands[3][2]).toMatchObject({send_page_view:false})
  expect(await page.evaluate(()=>JSON.parse(localStorage.vidora_consent).replay)).toBe('denied')
  await page.locator('a[href="/pricing"]:visible').first().click()
  await expect.poll(views).toHaveLength(2)
  expect(events.filter(row => row.includes('"pricing_click"'))).toHaveLength(1)
  await page.goBack()
  await expect.poll(views).toHaveLength(3)
  await page.locator('a[href="/signup"]:visible').first().click()
  await expect(page).toHaveURL(/\/signup/)
  await expect(page.locator('iframe[title="Audience measurement"]')).toHaveCount(0)
  expect(events.filter(row=>row.includes('"signup_click"'))).toHaveLength(1)
  expect(views()).toHaveLength(3)
})

test('old replay grants never authorize analytics, and refusal persists',async({page})=>{
  const {loads}=await observe(page)
  await page.goto('/cookies')
  await page.evaluate(()=>localStorage.setItem('vidora_consent',JSON.stringify({version:1,replay:'granted',analytics:'granted'})))
  await page.goto('/')
  await page.getByRole('button',{name:'Customize'}).click()
  await expect(page.getByLabel(/Error replays/)).toBeChecked()
  await expect(page.getByLabel(/Audience measurement/)).not.toBeChecked()
  await page.getByRole('button',{name:'Save choices'}).click()
  await page.reload()
  await expect(page.locator('[data-consent-banner]')).toHaveCount(0)
  expect(loads).toEqual([])
})

test('withdrawal removes analytics cookies and stops other tabs without changing replay',async({page,context})=>{
  const {views,loads}=await observe(page)
  await page.goto('/')
  await page.getByRole('button',{name:'Accept all'}).click()
  await expect.poll(views).toHaveLength(1)
  const settings=await context.newPage()
  await settings.goto('/cookies')
  await settings.getByRole('button',{name:'Turn off audience measurement'}).click()
  await expect(settings.getByText('Audience measurement is off. Error replays are on.')).toBeVisible()
  await expect(page.locator('iframe[title="Audience measurement"]')).toHaveCount(0)
  expect((await context.cookies()).filter(c=>c.name.startsWith('pf_ga'))).toEqual([])
  await page.goto('/pricing')
  await expect(page.locator('h1')).toBeVisible()
  expect(loads).toHaveLength(1)
})

test('private and unknown paths never start a tag even after an opt-in', async({page})=>{
  const {loads}=await observe(page)
  await page.goto('/cookies')
  await page.getByRole('button',{name:'Accept all'}).click()
  for (const path of ['/login?next=secret','/signup','/app/cinematic','/blog/private-slug']) {
    await page.goto(path)
    await expect(page.locator('body')).toBeVisible()
  }
  expect(loads).toEqual([])
})

test('essential only and blocked storage both prevent loading Google',async({page})=>{
  const {loads}=await observe(page)
  await page.goto('/')
  await page.getByRole('button',{name:'Essential only'}).click()
  await page.goto('/pricing')
  await expect(page.getByRole('button',{name:'Accept all'})).toHaveCount(0)
  await page.addInitScript(()=>{
    const get=Storage.prototype.getItem
    Storage.prototype.getItem=function(key) {
      if (key==='vidora_consent') throw new DOMException('Blocked','SecurityError')
      return get.call(this,key)
    }
  })
  await page.reload()
  await page.getByRole('button',{name:'Accept all'}).click()
  await expect(page.getByRole('button',{name:'Essential only'})).toBeVisible()
  expect(loads).toEqual([])
})

test('an unavailable tag does not block navigation',async({page})=>{
  await observe(page)
  await page.route('https://www.googletagmanager.com/**',r=>r.abort())
  await page.goto('/')
  const request = page.waitForRequest('https://www.googletagmanager.com/**')
  await page.getByRole('button',{name:'Accept all'}).click()
  await request
  await page.locator('a[href="/pricing"]:visible').first().click()
  await expect(page).toHaveURL(/\/pricing/)
  await expect(page.locator('h1')).toBeVisible()
})

test('public guides and catalog articles use safe page groups without slugs', async ({page}) => {
  const {events,views,loads}=await observe(page)
  await page.goto('/guides/api-keys?utm_source=youtube&utm_medium=video&utm_campaign=cinematic')
  await page.getByRole('button',{name:'Accept all'}).click()
  await expect.poll(views).toHaveLength(1)
  expect(JSON.parse(views()[0])[2]).toMatchObject({page_title:'API key guide',campaign_name:'cinematic'})
  const slug='create-your-first-video-with-plotfinch'
  await page.goto('/blog/'+slug+'?email=private@example.com')
  await expect.poll(views).toHaveLength(2)
  expect(JSON.parse(views()[1])[2]).toMatchObject({page_title:'Blog article',page_location:new URL('/blog/article',page.url()).href})
  expect(events.join('')).not.toContain(slug)
  expect(events.join('')).not.toContain('private@example.com')
  for (const path of ['/contact','/tools/seo-analyzer','/terms','/privacy','/extension/privacy','/cookies']) {
    await page.goto(path)
    await expect(page.locator('iframe[title="Audience measurement"]')).toHaveCount(0)
  }
  expect(loads).toHaveLength(2)
})

test('withdrawal removes an old grant even when storage writes fail',async({page})=>{
  const {loads}=await observe(page)
  await page.goto('/')
  await page.getByRole('button',{name:'Accept all'}).click()
  await expect.poll(()=>loads.length).toBe(1)
  await page.goto('/cookies')
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key === 'vidora_consent') throw new DOMException('Full','QuotaExceededError')
      set.call(this, key, value)
    }
  })
  await page.getByRole('button',{name:'Turn off audience measurement'}).click()
  expect(await page.evaluate(() => localStorage.getItem('vidora_consent'))).toBeNull()
  await page.goto('/')
  await expect(page.getByRole('button',{name:'Essential only'})).toBeVisible()
  expect(loads).toHaveLength(1)
})

test('campaign attribution requires a separate signup choice',async({page})=>{
  const {events}=await observe(page)
  const bodies: Record<string,unknown>[] = []
  await page.route('**/api/auth/signup',route=>{
    bodies.push(route.request().postDataJSON())
    return route.fulfill({json:{ok:true,confirm_email:true}})
  })
  await page.goto('/?utm_campaign=kids&utm_source=youtube&private=secret')
  await page.getByRole('button',{name:'Accept all'}).click()
  await page.locator('a[href="/signup"]:visible').first().click()
  const consent = page.getByLabel(/Let Plotfinch link/)
  await expect(consent).not.toBeChecked()
  await consent.check()
  async function submit() {
    await page.locator('#signup-email').fill('creator@example.invalid')
    await page.locator('#signup-password').fill('Example-test-1234')
    await page.locator('button[type="submit"]').click()
    await expect(page.getByText('Check your email')).toBeVisible()
  }
  await submit()
  expect(bodies[0]).toMatchObject({campaign:'kids',campaign_consent:true})
  expect(JSON.stringify(bodies[0])).not.toContain('secret')
  expect(events.join('')).not.toContain('creator@example.invalid')
  await page.goto('/signup?utm_campaign=kids')
  await expect(consent).not.toBeChecked()
  await submit()
  expect(bodies[1]).not.toHaveProperty('campaign')
  await page.goto('/signup?utm_campaign=unknown')
  await expect(page.locator('#signup-email')).toBeVisible()
  await expect(consent).toHaveCount(0)
})

test('runtime settings disable an active tag and allow a new ID without reloading', async ({page,context})=>{
  const {loads,views}=await observe(page)
  let id='G-TEST123456'
  await page.route('**/api/public/config',route=>route.fulfill({json:{ga4MeasurementId:id}}))
  await page.goto('/')
  await page.getByRole('button',{name:'Accept all'}).click()
  await expect.poll(views).toHaveLength(1)
  id=''
  const refresh=()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await refresh()
  await expect(page.locator('iframe[title="Audience measurement"]')).toHaveCount(0)
  expect((await context.cookies()).filter(c=>c.name.startsWith('pf_ga'))).toEqual([])
  id='G-NEW1234567'
  await refresh()
  await expect.poll(views).toHaveLength(2)
  expect(loads[1]).toContain('G-NEW1234567')
  await refresh()
  expect(loads).toHaveLength(2)
})

test('invalid or unavailable settings keep Google off without blocking the website',async({page})=>{
  const {loads}=await observe(page)
  for(const status of [200,503]) {
    await page.route('**/api/public/config',route=>route.fulfill({status,json:{
      ga4MeasurementId:status===200?'G-TEST123456&extra=bad':'G-TEST123456',
    }}))
    await page.goto('/')
    await page.getByRole('button',{name:'Customize'}).click()
    await expect(page.getByLabel(/Audience measurement/)).toHaveCount(0)
    await expect(page.locator('h1')).toBeVisible()
  }
  expect(loads).toEqual([])
})

test('contact, SEO and extension store clicks send only the approved event and source page',async({page})=>{
  const {events,views}=await observe(page)
  await page.goto('/pricing')
  await page.getByRole('button',{name:'Customize'}).click()
  await page.getByLabel(/Audience measurement/).check()
  await page.getByRole('button',{name:'Save choices'}).click()
  await expect.poll(views).toHaveLength(1)
  await page.locator('a[href="/contact"]:visible').first().click()
  await expect(page).toHaveURL(/\/contact$/)
  await page.goto('/extension')
  await expect.poll(views).toHaveLength(2)
  // The listing is unpublished. Exercise the future link without opening a store.
  await page.evaluate(()=>{
    const link=document.createElement('a')
    link.href='https://example.invalid/listing?private=hidden'
    link.dataset.extensionStore=''
    link.onclick=event=>event.preventDefault()
    document.body.appendChild(link)
    link.click()
    link.remove()
  })
  await page.locator('a[href="/tools/seo-analyzer"]:visible').first().click()
  await expect(page).toHaveURL(/\/tools\/seo-analyzer$/)
  const clicks=events.map(row=>JSON.parse(row)).filter(([kind,name])=>kind==='event' && name!=='page_view')
  expect(clicks.map(([,name,params])=>[name,params.page_title])).toEqual([
    ['contact_click','Pricing'],['extension_store_click','Extension'],['seo_tool_click','Extension'],
  ])
  expect(JSON.stringify(clicks)).not.toMatch(/example.invalid|private|hidden/)
})
