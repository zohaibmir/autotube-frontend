import {test, expect, type Page} from '@playwright/test'

async function observe(page:Page) {
  const events:string[] = []
  const loads:string[] = []
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'www.googletagmanager.com') {
      loads.push(url.href)
      return route.fulfill({contentType:'application/javascript',body:`
        function record(item) { console.log('TAG:' + JSON.stringify(Array.from(item))) }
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
  expect(events.join('')).toContain('"send_page_view":false')
  expect(await page.evaluate(()=>JSON.parse(localStorage.vidora_consent).replay)).toBe('denied')
  await page.locator('a[href="/pricing"]:visible').first().click()
  await expect.poll(views).toHaveLength(2)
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
