import { expect, test, type Route } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const draftId=(route:Route)=>new URL(route.request().url()).pathname.split('/').pop()
const user = { id: 'studio-fixture', user_id: 'studio-fixture', plan: 'studio', role: 'user', email: 'tester@example.invalid' }
test.beforeEach(async ({ page }) => {
  await page.addInitScript(account => {
    localStorage.setItem('vidora_access_token', 'fixture-token')
    localStorage.setItem('vidora_refresh_token', 'fixture-refresh')
    localStorage.setItem('vidora_user', JSON.stringify(account))
  }, user)
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if(path.includes('/cinematic/films/drafts/')&&route.request().method()==='PUT'){
      return route.fulfill({json:{id:draftId(route),revision:route.request().postDataJSON().revision+1}})
    }
    if(path.endsWith('/cinematic/films/drafts'))return route.fulfill({json:[]})
    if (path.endsWith('/cinematic/animation/progress')) return route.fulfill({json:{
      shots:route.request().postDataJSON().shots.map((s:{take:string;frame:string})=>({approved:!!s.frame,selected:!!s.take,available:!!s.take,active:false,failed:false}))
    }})
    if (path.endsWith('/cinematic/animation/takes')) return route.fulfill({
      json:route.request().postDataJSON().shots.map(()=>[]),
    })
    if (path.endsWith('/cinematic/animation/preferences')) return route.fulfill({json:{
      model:'current',default:'MiniMax-H3',models:{},frame_options:{},
      access:{studio:true,hosted:true,admin:false,plan:'studio'},
    }})
    if (path.endsWith('/billing/usage')) return route.fulfill({json:{plan:'studio',used:0,limit:100,pct:0}})
    if (path.endsWith('/cinematic/locations')) return route.fulfill({ json: [] })
    if (path.endsWith('/auth/me')) return route.fulfill({ json: user })
    if (path.endsWith('/channels')) return route.fulfill({ json: { channels: [] } })
    if (path.endsWith('/generations')) return route.fulfill({ json: { generations: [] } })
    if (path.endsWith('/readiness')) return route.fulfill({ json: { ready: true, provider: 'kling', model: 'kling-4.0', resolution: '720p' } })
    return route.fulfill({ json: { ok: true } })
  })
})

test('cinematic drafts retain shot order, duration and format',async ({page})=>{
  await page.goto('/app/cinematic')
  await expect(page.getByText('Storyboard · 6 shots · 00:30')).toBeVisible({timeout:8000})
  await expect(page.getByLabel('Film title')).toHaveValue('The Sea That Stood Still')
  await page.getByRole('button',{name:/Dragon fantasy/}).click()
  await page.getByLabel('Action',{exact:true}).fill('Dragon rises')
  await page.getByLabel('Move later').click()
  await page.getByLabel('Shot length').selectOption('10')
  await page.getByLabel('Format',{exact:true}).selectOption('16:9')
  await page.getByText('+ New film').click()
  await page.getByLabel('Film title').fill('Moon')
  await page.getByText('Add shot').click()
  await page.getByLabel('Open draft').selectOption({label:'The Last Dragon Mage'})
  await page.reload()
  await expect(page.getByText('Storyboard · 6 shots · 00:35')).toBeVisible()
  await page.getByRole('button',{name:/Shot 2/}).click()
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue('Dragon rises')
  await expect(page.getByLabel('Format',{exact:true})).toHaveValue('16:9')
})

test('sample film list errors are visible and recover without changing a draft',async({page})=>{
  let requests=0
  await page.route('**/api/cinematic/showcase',route=>{
    requests++
    return requests===1?route.fulfill({status:500,json:{detail:'Unavailable'}}):
      route.fulfill({json:[{id:'sample',title:'Sample sunrise',summary:'Approved example',format:'9:16',seconds:30,shots:6}]})
  })
  await page.route('**/api/cinematic/showcase/sample/poster',route=>route.fulfill({status:404}))
  await page.goto('/app/cinematic')
  await expect(page.getByText('Could not load sample films. Your current draft is unchanged.')).toBeVisible()
  await page.getByLabel('Film title').fill('My private draft')
  await page.getByRole('button',{name:'Retry sample films',exact:true}).click()
  await page.locator('summary').filter({hasText:'Sample films'}).click()
  await expect(page.getByRole('button',{name:'Watch Sample sunrise'})).toBeVisible()
  await expect(page.getByText('Could not load sample films. Your current draft is unchanged.')).toHaveCount(0)
  await expect(page.getByLabel('Film title')).toHaveValue('My private draft')
  expect(requests).toBe(2)
})

const filmEstimate={model:'wan2.6-i2v-flash',native_audio:true,seconds:30,render_limit_seconds:180,
  credits:42,platform_estimate_usd:1.5,personal_key_estimate_usd:0,issues:[],
  components:[{kind:'Remaining animation',count:6,credits:42,usd:1.5,byok:false}],
  exclusions:['Planning is not an invoice or a reservation.']}
const projectSpend={actions:2,credits:17,platform_cost_estimate:.45,personal_key_actions:0,unpriced_actions:0,
  coverage:'Completed attributed actions only; previous work and invoices are not included.'}

for(const width of [390,1440]){
  test(`approved planning budget persists and alerts while collapsed at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:900})
    let spent=17
    const saved:number[]=[]
    await page.route('**/api/cinematic/animation/projects/*/costs',r=>r.fulfill({json:{...projectSpend,credits:spent}}))
    await page.route('**/api/cinematic/animation/budget',r=>r.fulfill({json:filmEstimate}))
    await page.route('**/api/cinematic/films/drafts/*',r=>{
      const body=r.request().postDataJSON()
      if(body.film.budget)saved.push(body.film.budget.credits)
      return r.fulfill({json:{id:draftId(r),revision:body.revision+1}})
    })
    await page.goto('/app/cinematic')
    await page.getByRole('button',{name:'Plan whole-film budget'}).click()
    await expect(page.getByLabel('Recorded project spend')).toContainText('17 recorded credits')
    const input=page.getByLabel('Total project budget (credits)')
    await input.fill('1.5')
    await expect(page.getByRole('button',{name:'Approve total credit budget'})).toBeDisabled()
    await input.fill('40')
    await page.getByRole('button',{name:'Approve total credit budget'}).click()
    const baseline=page.getByLabel('Approved planning budget')
    await expect(baseline).toContainText('40 approved total project credits')
    await expect(baseline).toContainText('23 credits remaining')
    await page.getByRole('button',{name:'Calculate film estimate'}).click()
    await expect(baseline).toContainText('19 credits above your planning budget')
    await expect(page.getByLabel('Whole-film estimate')).toContainText('42 estimated credits')
    await expect.poll(()=>saved.includes(40)).toBe(true)
    await page.getByRole('button',{name:'Plan whole-film budget'}).click()
    spent=45
    await expect(baseline).toContainText('exceeds your approved planning budget by 5 credits',{timeout:10000})
    await page.reload()
    await expect(baseline).toContainText('40 approved total project credits')
    await expect(baseline).toContainText('0 credits remaining')
    if(width===1440){
      const original=await page.getByLabel('Open draft').inputValue()
      await page.getByRole('button',{name:'Create series from this film',exact:true}).click()
      await page.getByRole('button',{name:'Create alternate cut',exact:true}).click()
      await expect(baseline).toHaveCount(0)
      await page.getByLabel('Open draft').selectOption(original)
      await expect(baseline).toContainText('40 approved total project credits')
      await page.getByRole('button',{name:'Continue as next episode',exact:true}).click()
      await expect(baseline).toHaveCount(0)
      const drafts=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!) as {id:string;budget:{credits:number}|null}[])
      expect(drafts.find(p=>p.id===original)?.budget?.credits).toBe(40)
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
  })
}

test('approved budget does not present stale spending as verified after an outage',async({page})=>{
  let unavailable=false
  await page.route('**/api/cinematic/animation/projects/*/costs',r=>unavailable?
    r.fulfill({status:503,json:{detail:'Spending unavailable'}}):r.fulfill({json:projectSpend}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Plan whole-film budget'}).click()
  await expect(page.getByLabel('Recorded project spend')).toContainText('17 recorded credits')
  await page.getByLabel('Total project budget (credits)').fill('40')
  await page.getByRole('button',{name:'Approve total credit budget'}).click()
  unavailable=true
  await page.getByRole('button',{name:'Refresh recorded spend'}).click()
  const baseline=page.getByLabel('Approved planning budget')
  await expect(baseline).toContainText('Budget status could not be verified')
  await expect(baseline).not.toContainText('credits remaining')
  await expect(page.getByRole('button',{name:'Approve total credit budget'})).toBeDisabled()
})

test('film health treats saved IDs and native dialogue as unverified evidence',async({page})=>{
  await page.addInitScript(()=>{
    const first={action:'Walk',framing:'Wide',movement:'Hold',sound:'Wind',seconds:5,frame:'f1',take:'t1',end_state:'At the bridge'}
    const second={...first,frame:'f2',take:'t2',start_state:'At the tower',castIds:[9]}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'health',title:'Journey',idea:'Return',look:'',continuity:'',format:'16:9',shots:[first,second]}]))
  })
  await page.route('**/api/cinematic/animation/progress',r=>r.fulfill({status:503,json:{detail:'Unavailable'}}))
  await page.goto('/app/cinematic')
  await page.locator('summary').filter({hasText:'Film health'}).click()
  const health=page.getByRole('region',{name:'Film health'})
  await expect(health).toContainText('Saved frame IDs are not verified approvals')
  await expect(health).toContainText('Saved take IDs are not proof')
  await expect(health).toContainText('Shot 2 references a character outside this film cast')
  await expect(health).toContainText('different handoff text')
  await expect(health).toContainText('Dialogue and audio · not checked')
  await expect(health).toContainText('Generator-native audio is planned by default')
  await expect(health).toContainText('No current finished-export scan')
  await health.getByRole('button',{name:'Review selected takes'}).click()
  await expect(page.getByRole('heading',{name:'Animation · Shot 1 · 5s',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Close comparison',exact:true})).toBeVisible()
})

for(const width of [390,1440]){
  test(`free retained boundary comparison shows both shots and rejects stale images at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:900})
    await page.addInitScript(()=>{
      const first={action:'Walk',framing:'Wide',movement:'Hold',sound:'Wind',seconds:5,frame:'f1',take:'t1',trim_end:1}
      const second={...first,frame:'f2',take:'t2',trim_end:0,trim_start:2}
      sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'boundary',title:'Journey',idea:'Return',look:'',continuity:'',format:'16:9',shots:[first,second]}]))
    })
    const jpeg=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2
      return canvas.toDataURL('image/jpeg').split(',')[1]
    })
    let previews=0
    await page.route('**/api/cinematic/animation/boundaries',r=>{
      previews++
      expect(r.request().postDataJSON()).toMatchObject({index:1,film:{shots:[{take:'t1',trim_end:1},{take:'t2',trim_start:2}]}})
      return r.fulfill({json:{previous:{shot:1,seconds:3.9,jpeg},current:{shot:2,seconds:2,jpeg}}})
    })
    await page.goto('/app/cinematic')
    await page.getByRole('button',{name:'Jump to shot 2',exact:true}).click()
    const comparison=page.getByRole('region',{name:'Shot boundary comparison'})
    await comparison.getByRole('button',{name:'Compare retained boundary · free'}).click()
    await expect(comparison.getByRole('img',{name:'Shot 1 retained ending'})).toBeVisible()
    await expect(comparison.getByRole('img',{name:'Shot 2 retained opening'})).toBeVisible()
    expect(await comparison.getByRole('img').evaluateAll(images=>images.every(i=>(i as HTMLImageElement).naturalWidth>0))).toBe(true)
    await page.getByLabel('Action',{exact:true}).fill('Turn back')
    await expect(comparison).toContainText('Compare again before using the old images')
    await expect(comparison.getByRole('img')).toHaveCount(0)
    expect(previews).toBe(1)
    const takes=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0].shots.map((s:{take:string})=>s.take))
    expect(takes).toEqual(['t1','t2'])
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
  })
}

for(const oldStatus of [200,401]){
  test(`same-customer token rotation preserves an in-flight ${oldStatus} request`,async({page})=>{
    let slow:Route|undefined
    let refreshes=0
    await page.route('**/api/test/slow',route=>{
      if(route.request().headers().authorization==='Bearer rotated-token')return route.fulfill({json:{ok:true}})
      slow=route
    })
    await page.route('**/api/auth/refresh',route=>{
      refreshes++
      return route.fulfill({json:{access_token:'rotated-token',refresh_token:'rotated-refresh'}})
    })
    await page.route('**/api/test/rotate',async route=>{
      if(route.request().headers().authorization!=='Bearer rotated-token')return route.fulfill({status:401,json:{detail:'Expired'}})
      await slow!.fulfill({status:oldStatus,json:{ok:true}})
      await route.fulfill({json:{ok:true}})
    })
    await page.goto('/app/cinematic')
    await expect(page.getByLabel('Film title')).toBeVisible()
    const response=await page.evaluate(async()=>{
      const path='/src/api/client.ts'
      const {apiClient}=await import(path)
      const pending=apiClient.post('/api/test/slow',{generation:'already-succeeded'})
      await apiClient.get('/api/test/rotate')
      return (await pending).data
    })
    expect(response).toEqual({ok:true})
    expect(refreshes).toBe(1)
  })
}

for(const width of [375,1440]){
  test(`film budget refreshes completed spend without draft edits at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:900})
    let completed=false
    await page.route('**/api/cinematic/animation/budget',route=>route.fulfill({json:filmEstimate}))
    await page.route('**/api/cinematic/animation/projects/*/costs',route=>route.fulfill({json:
      completed?{...projectSpend,actions:3,credits:24}:projectSpend}))
    await page.goto('/app/cinematic')
    await page.getByRole('button',{name:'Plan whole-film budget'}).click()
    await expect(page.getByLabel('Recorded project spend')).toContainText('17 recorded credits')
    await page.getByRole('button',{name:'Calculate film estimate'}).click()
    await expect(page.getByLabel('Whole-film estimate')).toContainText('42 estimated credits')
    const title=await page.getByLabel('Film title').inputValue()
    completed=true
    await expect(page.getByLabel('Recorded project spend')).toContainText('24 recorded credits',{timeout:10000})
    await expect(page.getByLabel('Whole-film estimate')).toHaveCount(0)
    await expect(page.getByLabel('Film title')).toHaveValue(title)
    const panel=page.getByRole('region',{name:'Film budget'})
    const bounds=await panel.boundingBox()
    expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width)
    const calculate=await page.getByRole('button',{name:'Calculate film estimate'}).boundingBox()
    expect(calculate!.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
  })
}

test('free creators can inspect film costs without requesting paid generation',async({page})=>{
  await page.route('**/api/auth/me',route=>route.fulfill({json:{...user,plan:'free'}}))
  await page.route('**/api/cinematic/animation/preferences',route=>route.fulfill({json:{
    model:'current',default:'MiniMax-H3',models:{},frame_options:{},
    access:{studio:false,hosted:false,admin:false,plan:'free'},
  }}))
  let paid=0
  await page.route('**/api/cinematic/animation/sample',route=>{paid++;return route.fulfill({status:403})})
  await page.route('**/api/cinematic/animation/budget',route=>route.fulfill({json:{...filmEstimate,model:'MiniMax-H3'}}))
  await page.route('**/api/cinematic/animation/projects/*/costs',route=>route.fulfill({json:projectSpend}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Plan whole-film budget'}).click()
  await page.getByRole('button',{name:'Calculate film estimate'}).click()
  await expect(page.getByLabel('Whole-film estimate')).toContainText('42 estimated credits')
  expect(paid).toBe(0)
})

test('whole-film budget defaults to generator audio and invalidates changed assumptions',async({page})=>{
  let request:Record<string,unknown>|undefined
  await page.route('**/api/cinematic/animation/preferences',route=>route.fulfill({json:{
    model:'current',default:'wan2.6-i2v-flash',models:{'wan2.6-i2v-flash':{label:'WAN'},'MiniMax-H3':{label:'MiniMax'}},
    frame_options:{},access:{studio:true,hosted:true,admin:false,plan:'studio'},
  }}))
  await page.route('**/api/cinematic/animation/budget',route=>{
    request=route.request().postDataJSON()
    return route.fulfill({json:{...filmEstimate,model:request?.model==='MiniMax-H3'?'MiniMax-H3':filmEstimate.model}})
  })
  await page.route('**/api/cinematic/animation/projects/*/costs',route=>route.fulfill({json:projectSpend}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Plan whole-film budget'}).click()
  await expect(page.getByText('Generator-native audio is included by default.')).toBeVisible()
  await expect(page.getByLabel('Estimate additional ElevenLabs dialogue')).not.toBeChecked()
  await page.getByRole('button',{name:'Calculate film estimate'}).click()
  await expect(page.getByLabel('Whole-film estimate')).toContainText('42 estimated credits')
  await expect(page.getByLabel('Recorded project spend')).toContainText('17 recorded credits')
  expect(request).toMatchObject({film:{native_audio:true},additional_dialogue:false,animation_retries:0,frame_retries:0})
  const id=(request?.film as {id:string}).id
  await page.getByLabel('Estimate additional ElevenLabs dialogue').check()
  await expect(page.getByLabel('Whole-film estimate')).toHaveCount(0)
  await page.getByRole('button',{name:'Calculate film estimate'}).click()
  await expect(page.getByLabel('Whole-film estimate')).toBeVisible()
  expect(request).toMatchObject({film:{id,native_audio:true},additional_dialogue:true})
  await page.getByLabel('Budget video model').selectOption('MiniMax-H3')
  await expect(page.getByLabel('Whole-film estimate')).toHaveCount(0)
  await page.getByRole('button',{name:'Calculate film estimate'}).click()
  await expect(page.getByLabel('Whole-film estimate')).toContainText('MiniMax-H3')
  expect(request).toMatchObject({model:'MiniMax-H3',film:{id,native_audio:true}})
  await page.getByLabel('Film title').fill('Changed budget draft')
  await expect(page.getByLabel('Whole-film estimate')).toHaveCount(0)
  await expect(page.getByText('Draft, model or assumptions changed. Calculate a fresh estimate.')).toBeVisible()
})

test('budget failures and unverified spending never display a zero-cost success',async({page})=>{
  let costRequests=0
  let planRequests=0
  await page.route('**/api/cinematic/animation/budget',route=>{
    planRequests++
    return planRequests===1?route.fulfill({json:{ok:true}}):route.fulfill({json:filmEstimate})
  })
  await page.route('**/api/cinematic/animation/projects/*/costs',route=>{
    costRequests++
    return costRequests===1?route.fulfill({status:503,json:{detail:'Unavailable'}}):route.fulfill({json:projectSpend})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Plan whole-film budget'}).click()
  await expect(page.getByLabel('Recorded project spend').getByRole('alert')).toBeVisible()
  await page.getByRole('button',{name:'Refresh recorded spend'}).click()
  await expect(page.getByLabel('Recorded project spend')).toContainText('17 recorded credits')
  await page.getByRole('button',{name:'Calculate film estimate'}).click()
  await expect(page.getByRole('alert').filter({hasText:'Costs could not be verified.'})).toBeVisible()
  await expect(page.getByLabel('Whole-film estimate')).toHaveCount(0)
  await page.getByRole('button',{name:'Calculate film estimate'}).click()
  await expect(page.getByLabel('Whole-film estimate')).toContainText('42 estimated credits')
})

test('a delayed budget cannot describe an intervening private draft edit',async({page})=>{
  let pending:Route|undefined
  await page.route('**/api/cinematic/animation/budget',route=>{pending=route})
  await page.route('**/api/cinematic/animation/projects/*/costs',route=>route.fulfill({json:projectSpend}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Plan whole-film budget'}).click()
  await page.getByRole('button',{name:'Calculate film estimate'}).click()
  await expect.poll(()=>!!pending).toBe(true)
  await page.getByLabel('Film title').fill('New private story')
  await pending!.fulfill({json:filmEstimate})
  await expect(page.getByText('Draft, model or assumptions changed. Calculate a fresh estimate.')).toBeVisible()
  await expect(page.getByLabel('Whole-film estimate')).toHaveCount(0)
})

test('Film Bible saves references and Director plans an exact two minute cut',async({page})=>{
  let requested:Record<string,unknown>|undefined
  await page.route('**/api/cinematic/frames/references/save',route=>route.fulfill({json:{id:'saved-version',characters:[],locations:[]}}))
  await page.route('**/api/cinematic/films/director',route=>{
    requested=route.request().postDataJSON()
    return route.fulfill({json:{shots:Array.from({length:15},(_,i)=>({
      action:`Action ${i+1}`,framing:'Wide',movement:'Hold',sound:'Wind',seconds:8,scene:'Journey',
      start_state:'Standing',end_state:'Standing',castIds:[],lines:[],frame:'',take:'',motion:'',
    }))}})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Save reference version'}).click()
  await expect(page.getByText('Reference version saved')).toBeVisible()
  await page.getByText('AI Director · Plan or refine shots',{exact:true}).click()
  await page.getByLabel('Director mode').selectOption('new')
  await page.getByLabel('Target film length').selectOption('120')
  await page.getByRole('button',{name:'Request AI preview'}).click()
  await expect(page.getByText('Review 15 shots · 120 seconds')).toBeVisible()
  expect(requested).toMatchObject({target_seconds:120,film:{reference_version:'saved-version'}})
  await page.getByRole('button',{name:'Use in new draft'}).click()
  await expect(page.getByText('Storyboard · 15 shots · 02:00')).toBeVisible()
  await page.getByRole('button',{name:'Story grid',exact:true}).click()
  await expect(page.getByRole('region',{name:'Story grid'}).getByLabel('Opening state')).toHaveValue('Standing')
})

test('Director preview survives budget-only edits but rejects creative edits',async({page})=>{
  let pending:Route|undefined
  let requests=0
  let board:unknown
  await page.route('**/api/cinematic/films/director',route=>{
    requests++;pending=route;board=route.request().postDataJSON().film.shots
  })
  await page.route('**/api/cinematic/animation/projects/*/costs',r=>r.fulfill({json:projectSpend}))
  await page.route('**/api/cinematic/animation/budget',r=>r.fulfill({json:filmEstimate}))
  await page.goto('/app/cinematic')
  const original=await page.getByLabel('Action',{exact:true}).inputValue()
  await page.getByText('AI Director · Plan or refine shots',{exact:true}).click()
  await page.getByRole('button',{name:'Request AI preview',exact:true}).click()
  await expect.poll(()=>!!pending).toBe(true)
  await page.getByRole('button',{name:'Plan whole-film budget'}).click()
  await page.getByLabel('Total project budget (credits)').fill('40')
  await page.getByRole('button',{name:'Approve total credit budget'}).click()
  await pending!.fulfill({json:{shots:board}})
  const apply=page.getByRole('button',{name:'Use in new draft',exact:true})
  await expect(apply).toBeEnabled()
  await page.getByLabel('Total project budget (credits)').fill('50')
  await page.getByRole('button',{name:'Approve total credit budget'}).click()
  await expect(apply).toBeEnabled()
  await expect(page.getByText('Your draft changed. Discard this preview to plan again.')).toHaveCount(0)
  await page.getByLabel('Action',{exact:true}).fill('A genuinely different action')
  await expect(apply).toBeDisabled()
  await page.getByLabel('Action',{exact:true}).fill(original)
  await expect(apply).toBeEnabled()
  expect(requests).toBe(1)
})

test('account autosave preserves revisions and shows conflicts',async({page})=>{
  const writes:{revision:number;film:{title:string}}[]=[]
  await page.route('**/api/cinematic/films/drafts/*',route=>{
    const request=route.request().postDataJSON()
    writes.push(request)
    if(writes.length>2)return route.fulfill({status:409,json:{detail:'This account draft changed on another device.'}})
    return route.fulfill({json:{id:draftId(route),revision:writes.length}})
  })
  await page.goto('/app/cinematic')
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await page.getByLabel('Film title').fill('Revised film')
  await expect.poll(()=>writes.length).toBe(2)
  expect(writes[1]).toMatchObject({revision:1,film:{title:'Revised film'}})
  await page.getByLabel('Film title').fill('Local edits')
  await expect(page.getByText('This account draft changed on another device.')).toBeVisible()
  await expect(page.getByLabel('Film title')).toHaveValue('Local edits')
})

test('unverified access and free accounts never automatically write account drafts',async({page})=>{
  let writes=0
  let release:()=>void=()=>{}
  const verification=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/api/cinematic/animation/preferences',async route=>{
    await verification
    await route.fulfill({json:{models:{},access:{studio:false,hosted:false,admin:false,plan:'free'}}})
  })
  await page.route('**/api/cinematic/films/drafts/*',route=>{
    writes++
    return route.fulfill({json:{id:draftId(route),revision:1}})
  })
  await page.goto('/app/cinematic')
  await page.getByLabel('Film title').fill('Free local film')
  await page.waitForTimeout(1200)
  expect(writes).toBe(0)
  release()
  await expect(page.getByRole('region',{name:'Account draft'})).toHaveCount(0)
  await page.waitForTimeout(1200)
  expect(writes).toBe(0)
  await expect(page.getByLabel('Film title')).toHaveValue('Free local film')
})

test('cached identity cannot open or autosave another authenticated account draft',async({page})=>{
  let release:()=>void=()=>{}
  const checking=new Promise<void>(resolve=>{release=resolve})
  const other={...user,id:'other-owner',user_id:'other-owner'}
  const titles:string[]=[]
  await page.addInitScript(()=>{
    const shot={action:'Private story',framing:'Wide',movement:'Hold',sound:'',seconds:5}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'private-film',title:'Private account A',idea:'Private',look:'',continuity:'',format:'9:16',shots:[shot]}]))
  })
  await page.route('**/api/auth/me',async route=>{
    await checking
    return route.fulfill({json:other})
  })
  await page.route('**/api/cinematic/films/drafts/*',route=>{
    titles.push(route.request().postDataJSON().film.title)
    return route.fulfill({json:{id:draftId(route),revision:1}})
  })
  await page.goto('/app/cinematic')
  await expect(page.getByText(/Verifying your account before opening private drafts/)).toBeVisible()
  await expect(page.getByLabel('Film title')).toHaveCount(0)
  await page.waitForTimeout(1200)
  expect(titles).toEqual([])
  release()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await expect(page.getByLabel('Film title')).toHaveValue('The Sea That Stood Still')
  expect(titles).not.toContain('Private account A')
  expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toBeNull()
  expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:other-owner'))).not.toBeNull()
})

for(const change of ['account','tokens before identity','late plan error']){
test(`cross-tab ${change} changes do not retry old drafts under new credentials`,async({page,context})=>{
  let active=user
  let release:()=>void=()=>{}
  const oldSave=new Promise<void>(resolve=>{release=resolve})
  let changing=false
  let releaseIdentity:()=>void=()=>{}
  const checking=new Promise<void>(resolve=>{releaseIdentity=resolve})
  const requests:{title:string;authorization:string|undefined}[]=[]
  let refreshes=0
  await page.route('**/api/auth/me',async route=>{
    if(changing&&change==='tokens before identity')await checking
    return route.fulfill({json:active})
  })
  await page.route('**/api/auth/refresh',route=>{
    refreshes++
    return route.fulfill({status:500,json:{detail:'Unexpected refresh'}})
  })
  await page.route('**/api/cinematic/films/drafts/*',async route=>{
    const request=route.request().postDataJSON()
    requests.push({title:request.film.title,authorization:route.request().headers().authorization})
    if(request.film.title==='Private account A'){
      await oldSave
      return change==='late plan error'?route.fulfill({status:402,json:{detail:{code:'insufficient_credits',message:'Private account A balance',upgrade_to:'pro'}}}):
        route.fulfill({status:401,json:{detail:'Old session expired'}})
    }
    return route.fulfill({json:{id:draftId(route),revision:request.revision+1}})
  })
  await page.goto('/app/cinematic')
  await page.getByLabel('Film title').fill('Private account A')
  await expect.poll(()=>requests.filter(r=>r.title==='Private account A').length).toBe(1)
  active={...user,id:'other-owner',user_id:'other-owner'}
  changing=true
  const other=await context.newPage()
  await other.route('**/session-change-fixture',route=>route.fulfill({contentType:'text/html',body:'<title>Other tab</title>'}))
  await other.goto('/session-change-fixture')
  await other.evaluate(({account,identity})=>{
    localStorage.setItem('vidora_access_token','other-token')
    localStorage.setItem('vidora_refresh_token','other-refresh')
    if(identity)localStorage.setItem('vidora_user',JSON.stringify(account))
  },{account:active,identity:change!=='tokens before identity'})
  if(change==='tokens before identity'){
    await expect(page.getByLabel('Film title')).toHaveCount(0)
    release()
    await page.waitForTimeout(100)
    expect(refreshes).toBe(0)
    releaseIdentity()
  }
  await expect(page.getByLabel('Film title')).toHaveValue('The Sea That Stood Still')
  expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toBeNull()
  release()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await expect(page.getByText('Private account A balance')).toHaveCount(0)
  expect(refreshes).toBe(0)
  expect(requests.filter(r=>r.title==='Private account A')).toEqual([{title:'Private account A',authorization:'Bearer fixture-token'}])
  expect(requests.some(r=>r.authorization==='Bearer other-token')).toBeTruthy()
  await other.close()
})
}

test('sign-out warns before discarding unsaved session drafts and clears only Cinematic copies',async({page})=>{
  await page.route('**/api/cinematic/films/drafts/*',route=>route.fulfill({status:503,json:{detail:'Saving temporarily unavailable.'}}))
  await page.goto('/app/cinematic')
  await page.getByLabel('Film title').fill('Private offline draft')
  await expect(page.getByText('Saving temporarily unavailable.')).toBeVisible()
  await page.evaluate(()=>{
    localStorage.setItem('cinematic:v1:studio-fixture','old-private-data')
    sessionStorage.setItem('cinematic:session:v1:other-owner','other-private-data')
    sessionStorage.setItem('unrelated-test-value','keep-me')
  })
  page.once('dialog',dialog=>dialog.dismiss())
  await page.getByRole('button',{name:'Sign out',exact:true}).click()
  await expect(page.getByLabel('Film title')).toHaveValue('Private offline draft')
  const downloaded=page.waitForEvent('download')
  await page.getByRole('button',{name:'Download draft recovery copy'}).click()
  expect((await downloaded).suggestedFilename()).toBe('cinematic-draft-recovery.json')
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Sign out',exact:true}).click()
  await expect(page).toHaveURL(/\/login/)
  const remaining=await page.evaluate(()=>({
    own:sessionStorage.getItem('cinematic:session:v1:studio-fixture'),
    other:sessionStorage.getItem('cinematic:session:v1:other-owner'),
    legacy:localStorage.getItem('cinematic:v1:studio-fixture'),
    unrelated:sessionStorage.getItem('unrelated-test-value'),
    consent:localStorage.getItem('vidora_consent'),
  }))
  expect(remaining).toMatchObject({own:null,other:null,legacy:null,unrelated:'keep-me'})
  expect(remaining.consent).not.toBeNull()
})

test('legacy persistent drafts migrate only after owner verification and leave no persistent copy',async({page})=>{
  await page.addInitScript(()=>{
    const shot={action:'Legacy action',framing:'Wide',movement:'Hold',seconds:5}
    if(!sessionStorage.getItem('cinematic:session:v1:studio-fixture')){
      localStorage.setItem('cinematic:v1:studio-fixture',JSON.stringify([{id:'legacy-film',title:'Original legacy film',idea:'Private story',look:'',continuity:'',format:'9:16',shots:[shot]}]))
    }
  })
  await page.goto('/app/cinematic')
  await expect(page.getByLabel('Film title')).toHaveValue('Original legacy film')
  const migrated=await page.evaluate(()=>({
    legacy:localStorage.getItem('cinematic:v1:studio-fixture'),
    session:JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!),
  }))
  expect(migrated.legacy).toBeNull()
  expect(migrated.session[0]).toMatchObject({title:'Original legacy film',shots:[expect.objectContaining({action:'Legacy action',sound:''})]})
  await page.reload()
  await expect(page.getByLabel('Film title')).toHaveValue('Original legacy film')
})

for(const acknowledgement of ['wrong film','unchanged revision','missing response']){
  test(`account autosave rejects ${acknowledgement} acknowledgements and can retry`,async({page})=>{
    let valid=false
    const writes:{revision:number;film:{title:string}}[]=[]
    await page.route('**/api/cinematic/films/drafts/*',route=>{
      writes.push(route.request().postDataJSON())
      return route.fulfill({json:valid?{id:draftId(route),revision:1}:
        acknowledgement==='missing response'?null:
        {id:acknowledgement==='wrong film'?'another-film':draftId(route),revision:acknowledgement==='unchanged revision'?0:1}})
    })
    await page.goto('/app/cinematic')
    await page.getByLabel('Film title').fill('Keep my newest edit')
    await expect(page.getByText(/The account save could not be confirmed/)).toBeVisible()
    await expect(page.getByText('All changes saved · account autosave')).toHaveCount(0)
    const local=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0])
    expect(local).toMatchObject({title:'Keep my newest edit'})
    expect(local.cloud_revision).toBeUndefined()
    valid=true
    await page.getByRole('button',{name:'Save account draft',exact:true}).click()
    await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
    expect(writes[writes.length-1]).toMatchObject({revision:0,film:{title:'Keep my newest edit'}})
  })
}

for(const failure of ['offline','server error']){
  test(`account autosave keeps a downloadable recovery copy after ${failure}`,async({page})=>{
    let retry=false
    let writes=0
    await page.route('**/api/cinematic/films/drafts/*',route=>{
      writes++
      if(retry)return route.fulfill({json:{id:draftId(route),revision:1}})
      return failure==='offline'?route.abort('internetdisconnected'):route.fulfill({status:503,json:{detail:'Saving temporarily unavailable.'}})
    })
    await page.goto('/app/cinematic')
    await page.getByLabel('Film title').fill('Offline customer draft')
    await expect(page.getByRole('region',{name:'Account draft'}).getByRole('alert')).toBeVisible()
    await page.waitForTimeout(1200)
    expect(writes).toBe(1)
    const downloaded=page.waitForEvent('download')
    await page.getByRole('button',{name:'Download draft recovery copy'}).click()
    const file=await (await downloaded).path()
    if(!file)throw new Error('Recovery download was not available')
    expect(JSON.parse(await readFile(file,'utf8'))).toMatchObject({title:'Offline customer draft',shots:expect.any(Array)})
    retry=true
    await page.getByRole('button',{name:'Save account draft',exact:true}).click()
    await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Film title')).toHaveValue('Offline customer draft')
  })
}

test('a delayed account restore cannot overwrite edits made while loading',async({page})=>{
  let id=''
  let remote:Record<string,unknown>={}
  let reads=0
  let release:()=>void=()=>{}
  const opening=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/api/cinematic/films/drafts',route=>route.fulfill({json:[{id,title:'Remote film',revision:1,updated_at:'2026-01-01T00:00:00Z'}]}))
  await page.route('**/api/cinematic/films/drafts/*',async route=>{
    if(route.request().method()==='PUT'){
      const request=route.request().postDataJSON()
      id=draftId(route)??''
      remote=request.film
      return route.fulfill({json:{id,revision:request.revision+1}})
    }
    const snapshot={...remote,title:'Older account title'}
    reads++
    await opening
    return route.fulfill({json:{id,revision:1,film:snapshot}})
  })
  await page.goto('/app/cinematic')
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await page.getByRole('button',{name:'Account drafts',exact:true}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Open account draft',exact:true}).click()
  await expect.poll(()=>reads).toBe(1)
  await page.getByLabel('Film title').fill('Newer local edit')
  release()
  await expect(page.getByText(/Your draft changed while opening/)).toBeVisible()
  await expect(page.getByLabel('Film title')).toHaveValue('Newer local edit')
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  expect(remote.title).toBe('Newer local edit')
})

for(const original of ['{broken customer data','{"unexpected":"shape"}',JSON.stringify([{
  id:'invalid-budget',title:'Protected',idea:'Return',look:'',continuity:'',format:'16:9',
  budget:{credits:{amount:40},approved_at:'2027-01-01T00:00:00Z'},
  shots:[{action:'Walk',framing:'Wide',movement:'Hold',seconds:5}],
}]),...[
  {cast:{channel:'',members:{id:1}}},
  {cast:{channel:'',members:[null]}},
  {cast:{channel:'',members:[{id:1,outfit:{name:'armor'}}]}},
  {shots:[{action:'Walk',framing:'Wide',movement:'Hold',seconds:5,lines:{text:'Stay'}}]},
  {shots:[{action:'Walk',framing:'Wide',movement:'Hold',seconds:5,lines:[{speaker:1,text:null}]}]},
  {shots:[{action:'Walk',framing:'Wide',movement:'Hold',seconds:5,castIds:'one'}]},
].map(extra=>JSON.stringify([{id:'malformed-nested',title:'Protected',idea:'Return',look:'',continuity:'',
  format:'16:9',shots:[{action:'Walk',framing:'Wide',movement:'Hold',seconds:5}],...extra}]))]){
  test(`unreadable browser data is protected and downloadable: ${original}`,async({page})=>{
    await page.addInitScript(raw=>{
      if(!sessionStorage.getItem('cinematic:session:v1:studio-fixture'))sessionStorage.setItem('cinematic:session:v1:studio-fixture',raw)
    },original)
    await page.goto('/app/cinematic')
    await expect(page.getByRole('region',{name:'Browser draft recovery'})).toBeVisible()
    await page.getByLabel('Film title').fill('Recovered working draft')
    expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toBe(original)
    const downloaded=page.waitForEvent('download')
    await page.getByRole('button',{name:'Download unreadable browser data'}).click()
    const file=await (await downloaded).path()
    if(!file)throw new Error('Original browser data download was not available')
    expect(await readFile(file,'utf8')).toBe(original)
    page.once('dialog',dialog=>dialog.dismiss())
    await page.getByRole('button',{name:'Retry browser save'}).click()
    expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toBe(original)
    page.once('dialog',dialog=>dialog.accept())
    await page.getByRole('button',{name:'Retry browser save'}).click()
    await expect(page.getByRole('region',{name:'Browser draft recovery'})).toHaveCount(0)
    await page.reload()
    await expect(page.getByLabel('Film title')).toHaveValue('Recovered working draft')
  })
}

test('valid legacy browser cast and dialogue recover with safe defaults',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>{
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{
      id:'legacy-cast-film',title:'Legacy dialogue',idea:'A handoff',look:'',continuity:'',format:'16:9',
      cast:{members:[{id:1}]},legacy_note:'Preserve this',
      shots:[{action:'Walk',framing:'Wide',movement:'Hold',seconds:5,lines:[{speaker:1,text:'Stay.'}]}],
    }]))
  })
  await page.goto('/app/cinematic')
  await expect(page.getByLabel('Film title')).toHaveValue('Legacy dialogue')
  await expect(page.getByLabel('Line 1',{exact:true})).toHaveValue('Stay.')
  await expect(page.getByLabel('Delivery 1',{exact:true})).toHaveValue('natural')
  await expect(page.getByRole('region',{name:'Browser draft recovery'})).toHaveCount(0)
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0])
  expect(saved).toMatchObject({legacy_note:'Preserve this',cast:{channel:'',members:[{id:1,outfit:''}]},
    shots:[{lines:[{speaker:1,text:'Stay.',speed:1,delivery:'natural'}]}]})
  expect(errors).toEqual([])
})

for(const error of ['QuotaExceededError','SecurityError']){
  test(`browser ${error} preserves edits with export and retry`,async({page})=>{
    await page.addInitScript(name=>{
      const write=Storage.prototype.setItem
      Storage.prototype.setItem=function(key,value){
        if(key.startsWith('cinematic:session:v1:')&&!localStorage.getItem('allow-cinematic-test-write'))throw new DOMException('Storage blocked',name)
        return write.call(this,key,value)
      }
    },error)
    await page.goto('/app/cinematic')
    await page.getByLabel('Film title').fill('Browser recovery customer draft')
    await expect(page.getByRole('region',{name:'Browser draft recovery'})).toBeVisible()
    const downloaded=page.waitForEvent('download')
    await page.getByRole('button',{name:'Download browser recovery copy'}).click()
    const file=await (await downloaded).path()
    if(!file)throw new Error('Browser recovery download was not available')
    expect(JSON.parse(await readFile(file,'utf8'))[0]).toMatchObject({title:'Browser recovery customer draft'})
    await page.evaluate(()=>localStorage.setItem('allow-cinematic-test-write','true'))
    await page.getByRole('button',{name:'Retry browser save'}).click()
    await expect(page.getByRole('region',{name:'Browser draft recovery'})).toHaveCount(0)
    await page.reload()
    await expect(page.getByLabel('Film title')).toHaveValue('Browser recovery customer draft')
  })
}

test('unreadable session storage does not crash or silently replace a recovery draft',async({page})=>{
  await page.addInitScript(()=>{
    sessionStorage.setItem('cinematic:session:v1:studio-fixture','private unreadable draft')
    const read=Storage.prototype.getItem
    Storage.prototype.getItem=function(key){
      if(this===sessionStorage&&key==='cinematic:session:v1:studio-fixture'&&!localStorage.getItem('allow-cinematic-test-read'))throw new DOMException('Storage blocked','SecurityError')
      return read.call(this,key)
    }
  })
  await page.goto('/app/cinematic')
  await expect(page.getByRole('region',{name:'Browser draft recovery'})).toBeVisible()
  await page.getByLabel('Film title').fill('Current recoverable edits')
  await page.evaluate(()=>localStorage.setItem('allow-cinematic-test-read','true'))
  expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toBe('private unreadable draft')
  page.once('dialog',dialog=>dialog.dismiss())
  await page.getByRole('button',{name:'Retry browser save'}).click()
  expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toBe('private unreadable draft')
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Retry browser save'}).click()
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0].title)).toBe('Current recoverable edits')
})

test('phone starter cards and timeline preserve the original',async ({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:/Mythic adventure/}).click()
  await expect(page.getByLabel('Film title')).toHaveValue('The Sea That Stood Still (2)')
  await page.getByRole('button',{name:'Jump to shot 6'}).click()
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue(/fish drops/)
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await page.getByLabel('Action',{exact:true}).evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16)
    for(const name of ['Move earlier','Move later','Delete shot']){
      const box=await page.getByRole('button',{name,exact:true}).boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(44)
      expect(box?.height).toBeGreaterThanOrEqual(44)
    }
  }
})

for(const width of [390,1280]){
  test(`story grid inserts and reorders a bridge without losing neighboring assets at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:844})
    await page.addInitScript(()=>{
      const shots=Array.from({length:9},(_,i)=>({
        action:`Action ${i+1}`,framing:'Wide',movement:'Hold',sound:'',motion:'',seconds:5,
        effects:[],recording_edit:{start:0,trim:0},lines:[],recording:'',transition:'cut',
        take:`take-${i+1}`,frame:`frame-${i+1}`,location:i===1?'forest':'',castIds:i===1?[42]:[],outfits:i===1?{42:'Red scarf'}:{},
      }))
      if(!sessionStorage.getItem('cinematic:session:v1:studio-fixture')){
        sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'grid',title:'Nine shots',idea:'A journey',look:'',continuity:'',style:'',format:'9:16',cast:{channel:'fox',members:[{id:42,outfit:''}]},shots}]))
      }
    })
    await page.route('**/api/character-profiles?**',route=>route.fulfill({json:{profiles:[{id:42,profile_name:'Fox'}]}}))
    await page.route('**/api/cinematic/locations',route=>route.fulfill({json:[{id:'forest',world:'',name:'Forest',archived:false,has_artwork:false}]}))
    await page.route('**/api/cinematic/frames/review',route=>route.fulfill({json:{
      credits:2,byok:false,shots:route.request().postDataJSON().shots.map((s:{frame:string})=>({
        signature:'test',labels:[],takes:s.frame?[s.frame]:[],approved:!!s.frame,
      })),
    }}))
    await page.route('**/api/cinematic/animation/progress',route=>{
      const shots=route.request().postDataJSON().shots as {frame:string;take:string}[]
      return route.fulfill({json:{shots:shots.map((s,i)=>({
        approved:!!s.frame,selected:!!s.take&&(s.take!=='take-2'||shots[i+1]?.frame==='frame-3'),
        available:!!s.take,active:false,failed:false,
      }))}})
    })
    let paidRequests=0
    page.on('request',request=>{if(/\/api\/cinematic\/(frames\/generate|animation\/sample)/.test(request.url()))paidRequests++})
    await page.goto('/app/cinematic')
    await page.getByRole('button',{name:'Story grid',exact:true}).click()
    const grid=page.getByRole('region',{name:'Story grid'})
    await expect(grid.getByRole('article')).toHaveCount(9)
    await expect(grid.getByRole('article',{name:'Story grid shot 2'})).toContainText('Action 2')
    await expect(grid.getByRole('article',{name:'Story grid shot 2'})).toContainText('Fox · Location: Forest')
    await grid.getByRole('button',{name:'Insert bridge between shots 2 and 3'}).focus()
    await page.keyboard.press('Enter')
    await expect(grid.getByRole('article')).toHaveCount(10)
    await expect(grid.getByLabel('Grid action for shot 3')).toHaveValue('')
    await expect(grid.getByRole('article',{name:'Story grid shot 2'})).toContainText('Take needs review')
    await grid.getByRole('button',{name:'Undo last grid change'}).click()
    await expect(grid.getByRole('article')).toHaveCount(9)
    await grid.getByRole('button',{name:'Insert bridge between shots 2 and 3'}).click()
    await grid.getByLabel('Grid action for shot 3').fill('Cross the stream')
    await grid.getByLabel('Grid framing for shot 3').fill('Close-up')
    await expect(grid.getByRole('button',{name:'Undo last grid change'})).toBeDisabled()
    await grid.getByRole('button',{name:'Move shot 3 later'}).click()
    await expect(grid.getByLabel('Grid action for shot 4')).toHaveValue('Cross the stream')
    await grid.getByRole('button',{name:'Undo last grid change'}).click()
    await expect(grid.getByLabel('Grid action for shot 3')).toHaveValue('Cross the stream')
    const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0].shots)
    expect(saved).toHaveLength(10)
    expect(saved[1]).toMatchObject({action:'Action 2',frame:'frame-2',take:'take-2',location:'forest',castIds:[42],outfits:{42:'Red scarf'}})
    expect(saved[2]).toMatchObject({action:'Cross the stream',framing:'Close-up',frame:'',take:''})
    expect(saved[3]).toMatchObject({action:'Action 3',frame:'frame-3',take:'take-3'})
    await page.reload()
    await page.getByRole('button',{name:'Story grid',exact:true}).click()
    await expect(page.getByRole('article',{name:'Story grid shot 3'})).toContainText('Cross the stream')
    await grid.getByRole('button',{name:'Duplicate shot 3'}).click()
    await expect(grid.getByRole('article')).toHaveCount(11)
    await expect(grid.getByLabel('Grid action for shot 4')).toHaveValue('Cross the stream')
    page.once('dialog',dialog=>dialog.dismiss())
    await grid.getByRole('button',{name:'Delete shot 4'}).click()
    await expect(grid.getByRole('article')).toHaveCount(11)
    page.once('dialog',dialog=>dialog.accept())
    await grid.getByRole('button',{name:'Delete shot 4'}).click()
    await expect(grid.getByRole('article')).toHaveCount(10)
    await grid.getByRole('button',{name:'Undo last grid change'}).click()
    await expect(grid.getByRole('article')).toHaveCount(11)
    await grid.getByRole('article',{name:'Story grid shot 2'}).getByRole('button',{name:'Review artwork'}).click()
    await expect(page.locator('#film-board').getByRole('heading',{name:'Shot 2 · 5s · 9:16'})).toBeVisible()
    await expect(page.getByText('Detailed reference review requires an API update.')).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(paidRequests).toBe(0)
  })
}

test('scene labels group adjacent shots and reveal planned continuity changes',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.addInitScript(()=>{
    const shots=Array.from({length:3},(_,i)=>({
      action:`Action ${i+1}`,framing:'Wide',movement:'Hold',sound:'',motion:'',seconds:5,
      effects:[],recording_edit:{start:0,trim:0},lines:[],recording:'',transition:'cut',
      take:`take-${i}`,frame:`frame-${i}`,location:i===1?'cave':'forest',
      castIds:i===2?[]:[42],outfits:{42:i===1?'Blue scarf':'Red scarf'},
    }))
    if(!sessionStorage.getItem('cinematic:session:v1:studio-fixture')){
      sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'scenes',title:'Scenes',idea:'Return',look:'',continuity:'',style:'',format:'9:16',cast:{channel:'fox',members:[{id:42,outfit:''}]},shots}]))
    }
  })
  await page.route('**/api/character-profiles?**',route=>route.fulfill({json:{profiles:[{id:42,profile_name:'Fox'}]}}))
  await page.route('**/api/cinematic/locations',route=>route.fulfill({json:[
    {id:'forest',world:'',name:'Forest',archived:false,has_artwork:false},
    {id:'cave',world:'',name:'Cave',archived:false,has_artwork:false},
  ]}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Story grid',exact:true}).click()
  const grid=page.getByRole('region',{name:'Story grid'})
  await expect(grid.getByRole('heading',{name:'Unlabeled shots'})).toHaveCount(1)
  await grid.getByLabel('Scene for shot 1').pressSequentially('Opening')
  await expect(grid.getByLabel('Scene for shot 1')).toHaveValue('Opening')
  await grid.getByRole('article',{name:'Story grid shot 2'}).getByRole('button').first().click()
  await expect(grid.getByText(/From shot 1: Action 1/)).toContainText('Wardrobe: Fox (Red scarf → Blue scarf) · Location: Forest → Cave')
  await expect(grid.getByText(/To shot 3: Action 3/)).toContainText('Cast: Fox → None')
  await expect(grid.getByText('Compares planned details only, not the generated images or action continuity.')).toBeVisible()
  await grid.getByRole('button',{name:'Copy previous scene'}).click()
  await grid.getByRole('article',{name:'Story grid shot 3'}).getByRole('button').first().click()
  await grid.getByLabel('Scene for shot 3').fill('Ending')
  await expect(grid.getByRole('heading',{name:'Scene: Opening'})).toHaveCount(1)
  await expect(grid.getByRole('heading',{name:'Scene: Ending'})).toHaveCount(1)
  await grid.getByRole('button',{name:'Move shot 3 earlier'}).click()
  await expect(grid.getByRole('heading',{name:'Scene: Opening'})).toHaveCount(2)
  await grid.getByRole('button',{name:'Insert bridge between shots 1 and 2'}).click()
  await expect(grid.getByLabel('Scene for shot 2')).toHaveValue('Opening')
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0].shots)
  expect(saved.map((s:{scene?:string})=>s.scene)).toEqual(['Opening','Opening','Ending','Opening'])
  expect(saved[0]).toMatchObject({frame:'frame-0',take:'take-0'})
  expect(saved[1]).toMatchObject({frame:'',take:''})
  await page.reload()
  await page.getByRole('button',{name:'Story grid',exact:true}).click()
  await expect(grid.getByRole('heading',{name:'Scene: Opening'})).toHaveCount(2)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('create a reusable character without activating it and cast individual shots',async ({page})=>{
  const profiles: Record<string,unknown>[]=[]
  await page.route('**/api/character-profiles**',route=>{
    const req=route.request()
    if(req.url().includes('kling-voices')) return route.fulfill({json:{voices:[{voice_id:'sea',name:'Ocean'}]}})
    if(req.method()==='POST'){
      const profile={...req.postDataJSON(),id:9}
      profiles.push(profile)
      return route.fulfill({json:{ok:true,profile}})
    }
    return route.fulfill({json:{profiles}})
  })
  await page.goto('/app/cinematic')
  await page.getByText('Character library',{exact:true}).click()
  await page.getByText('+ New character').click()
  await page.getByLabel('Character name').fill('Guardian')
  await page.getByLabel('Appearance').fill('Emerald dragon')
  await page.getByText('4 · Voice').click()
  await page.getByLabel('Voice direction').fill('Warm and low')
  await page.getByLabel('Dialogue voice ID').fill('speech42')
  await page.getByText('Optional native voice',{exact:false}).click()
  await page.getByLabel('Kling voice').selectOption('sea')
  await page.getByText('1 · Identity').click()
  await page.getByLabel('Reference artwork').setInputFiles({name:'portrait.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')})
  await expect(page.getByAltText('Artwork preview')).toBeVisible()
  await page.getByText('Save character').click()
  await page.getByText('Add to film').click()
  expect(profiles[0]).toMatchObject({set_active:false,voice_assignments:{Guardian:'speech42'},continuity_notes:'Voice direction: Warm and low',kling_voice_id:'sea',image_data_url:expect.stringMatching(/^data:image/)})
  await page.getByLabel('Film outfit').fill('Silver armor')
  const cast=page.getByRole('checkbox',{name:'Guardian'})
  await cast.check()
  await page.getByLabel('Jump to shot 2').click()
  await expect(cast).not.toBeChecked()
  await page.getByText('Copy previous shot’s cast').click()
  await page.reload()
  await expect(page.getByLabel('Film outfit')).toHaveValue('Silver armor')
  await page.getByLabel('Jump to shot 2').click()
  await expect(cast).toBeChecked()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByText('Remove from film').click()
  await expect(cast).toHaveCount(0)
  await page.getByText('Character library',{exact:true}).click()
  await expect(page.getByText('Add to film')).toBeVisible()
})

test('approve reference art and reuse wardrobe on mobile',async ({page})=>{
  await page.setViewportSize({width:390,height:844})
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const profiles:Record<string,unknown>[]=[]
  const views:string[]=[]
  await page.route('**/api/character-profiles**',route=>{
    const req=route.request()
    if(req.url().includes('generate-with-claude'))return route.fulfill({json:{locks:{character_lock:'Amber dragon',style_lock:'Ink',continuity_notes:'Slow wings'}}})
    if(req.url().includes('generate-image')){
      views.push(req.postDataJSON().cinematic_view)
      return route.fulfill({json:{image_data_url:image}})
    }
    if(req.method()==='POST'){
      const profile={...req.postDataJSON(),id:8}
      profiles.push(profile)
      return route.fulfill({json:{ok:true,profile}})
    }
    return route.fulfill({json:{profiles}})
  })
  page.on('dialog',d=>d.accept())
  await page.goto('/app/cinematic')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('Character library')
  await click('+ New character')
  await click('Template')
  await click('Dragon')
  await page.getByLabel('Character name').fill('Gold')
  await click('Draft with AI')
  await click('Apply suggestion')
  await click('Generate artwork')
  await click('Use artwork')
  await click('2 · Reference sheet')
  await page.getByRole('button',{name:'Generate view'}).nth(1).click()
  await click('Use artwork')
  await click('3 · Wardrobe')
  await click('+ Add outfit')
  await page.getByLabel('Outfit name').fill('Guard')
  await page.getByLabel('Clothes and equipment').fill('Helmet')
  await click('Generate view')
  await click('Use artwork')
  await page.getByLabel('Favourite character').check()
  await click('Save character')
  await click('Add to film')
  expect(views).toEqual(['full-body front view','side profile','full-body front view'])
  expect(profiles[0]).toMatchObject({design:{favorite:true,views:{Profile:image},outfits:[{name:'Guard',image}]}})
  await page.getByLabel('Saved wardrobe').selectOption({label:'Guard'})
  await expect(page.getByLabel('Film outfit')).toHaveValue('Guard — Helmet')
  await page.getByRole('checkbox',{name:'Gold'}).check()
  await page.getByLabel('Gold · shot outfit').selectOption({label:'Guard'})
  await page.reload()
  await expect(page.getByLabel('Gold · shot outfit')).toHaveValue('Guard — Helmet')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('film location and shot variations survive reorder and reload on a phone',async ({page})=>{
  await page.setViewportSize({width:390,height:844})
  const locations:Record<string,unknown>[]=[]
  await page.route('**/api/cinematic/locations',route=>{
    const req=route.request()
    if(req.method()==='POST'){
      const place={...req.postDataJSON(),id:String(locations.length+1),archived:false,has_artwork:false}
      locations.unshift(place)
      return route.fulfill({json:place})
    }
    return route.fulfill({json:locations})
  })
  await page.goto('/app/cinematic')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('Location library')
  await click('Beacon island')
  await click('Save location')
  await click('Use for film')
  await click('Location library')
  await click('Make variation')
  await page.getByLabel('Location name').fill('Storm')
  await page.getByLabel('Light and weather').fill('Lightning')
  await click('Save location')
  await expect(page.getByRole('heading',{name:'Storm'})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await click('Close locations')
  await page.getByLabel('Shot location').selectOption('2')
  await click('Move later')
  await page.reload()
  await expect(page.getByLabel('Shot location')).toHaveValue('')
  await expect(page.getByText('Film default · Beacon island')).toHaveCount(1)
  await click('Jump to shot 2')
  await expect(page.getByLabel('Shot location')).toHaveValue('2')
  await expect(page.getByText(/Lightning · Surf/)).toBeVisible()
})

test('restore a checkpoint after clearing browser drafts and review direction safely',async ({page})=>{
  const version={id:'copy',title:'Saved film',channel_slug:'',created_at:'2026-12-18T10:00:00Z'}
  let film:Record<string,unknown>={}
  await page.route('**/api/cinematic/films**',route=>{
    const req=route.request()
    if(req.url().endsWith('/copy'))return route.fulfill({json:film})
    if(req.url().endsWith('/director')){
      const {film:source,mode,count}=req.postDataJSON()
      return route.fulfill({json:{shots:Array.from({length:mode==='new'?count:source.shots.length},(_,i)=>({
        ...source.shots[i]||source.shots[0], action:'Suggested '+(i+1), seconds:5
      }))}})
    }
    if(req.method()==='POST'){
      film=req.postDataJSON()
      return route.fulfill({json:version})
    }
    return route.fulfill({json:[version]})
  })
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await page.goto('/app/cinematic')
  await page.getByLabel('Film title').fill('Saved film')
  await page.getByLabel('Action',{exact:true}).fill('Keep this shot')
  await click('Save to account')
  await expect(page.getByText('Saved to account',{exact:true})).toBeVisible()
  await page.evaluate(()=>sessionStorage.removeItem('cinematic:session:v1:studio-fixture'))
  await page.reload()
  await click('Saved versions')
  await click('Open as copy')
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue('Keep this shot')
  await page.getByText('AI Director · Plan or refine shots').click()
  await click('Request AI preview')
  await page.getByRole('checkbox',{name:/Shot 1 ·/}).uncheck()
  await click('Use in new draft')
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue('Keep this shot')
  await click('Jump to shot 2')
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue('Suggested 2')
  await page.getByText('AI Director · Plan or refine shots').click()
  await page.getByLabel('Director mode').selectOption('new')
  await page.getByLabel('Sequence length').selectOption('3')
  await click('Request AI preview')
  await expect(page.getByText('Review 3 shots · 15 seconds')).toBeVisible()
  await page.getByLabel('Film title').fill('Edited again')
  await expect(page.getByRole('button',{name:'Use in new draft'})).toBeDisabled()
  await click('Discard preview')
  await click('Request AI preview')
  await click('Use in new draft')
  await expect(page.getByText('Storyboard · 3 shots · 00:15')).toBeVisible()
})

test('visual board reviews takes and preserves an approved frame',async ({page})=>{
  const takes:string[]=[]
  const previews:number[]=[]
  let previewFails=false
  await page.route('**/api/cinematic/frames/**',route=>{
    const req=route.request()
    if(req.url().endsWith('/review')){
      const shots=req.postDataJSON().shots.map((s:{frame:string},i:number)=>({
        signature:'sig',labels:['Guardian identity'],takes:i===0?takes:[],approved:takes.includes(s.frame),
        references:[{label:'Guardian identity',position:0},{label:'Guardian Full body',position:null},{label:'Location and layout',position:1}],
      }))
      return route.fulfill({json:{shots,credits:2,byok:false}})
    }
    if(req.url().endsWith('/generate')){
      const id='take'+takes.length
      takes.unshift(id)
      return route.fulfill({json:{id}})
    }
    if(req.url().endsWith('/references/preview')){
      previews.push(req.postDataJSON().position)
      if(previewFails)return route.fulfill({status:409,json:{detail:'References changed'}})
    }
    return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')})
  })
  await page.goto('/app/cinematic')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('Review artwork')
  await expect(page.getByText('Reference images · Guardian identity')).toBeVisible()
  await expect(page.getByText('Guardian Full body · Not attached')).toBeVisible()
  expect(previews).toHaveLength(0)
  await click('View Guardian identity')
  await expect(page.getByAltText('Guardian identity reference image')).toBeVisible()
  expect(previews).toEqual([0])
  await click('Close reference')
  previewFails=true
  await click('View Location and layout')
  await expect(page.getByRole('alert')).toContainText('Could not load this reference')
  previewFails=false
  await click('Retry reference')
  await expect(page.getByAltText('Location and layout reference image')).toBeVisible()
  await click('Close reference')
  expect(takes).toHaveLength(0)
  await click('Generate frame · 2 credits')
  await expect(page.getByRole('group',{name:'Confirm frame generation'})).toBeVisible()
  expect(takes).toHaveLength(0)
  await click('Cancel frame generation')
  expect(takes).toHaveLength(0)
  await click('Generate frame · 2 credits')
  await click('Confirm frame generation')
  await expect(page.getByAltText('Selected frame')).toBeVisible()
  await click('Approve frame')
  await expect(page.getByText('1 of 6 approved')).toBeVisible()
  await click('Generate another · 2 credits')
  await click('Confirm frame generation')
  await expect(page.getByLabel('Artwork take')).toHaveValue('take1')
  await page.reload()
  await click('Review artwork')
  await expect(page.getByLabel('Artwork take')).toHaveValue('take0')
  await click('Jump to shot 2')
  await expect(page.getByAltText('Previous shot reference')).toBeVisible()
  await click('Play timed preview')
  await click('Stop preview')
  await click('Undo approval')
  await expect(page.getByText('0 of 6 approved')).toBeVisible()
})

test('Cinematic Studio default and shot comparison on mobile',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  let model='current'
  const models={'MiniMax-H3':{label:'MiniMax H3 · 768p',usd:0.4,total:2.4,conflicts:[],durations:[5],resolution_supported:true},
    'ltx-2-3-pro':{label:'LTX Pro',usd:0.4,total:2.4,durations:[6,8,10],conflicts:[1,2,3,4,5,6],resolution_supported:true}}
  const choices={'MiniMax-H3':{label:'MiniMax H3 · 768p',provider:'minimax',durations:[5],rate:0.08,own_key:false,credits_5s:4,native_audio:true}}
  await page.route('**/api/cinematic/animation/preferences',route=>{
    if(route.request().method()==='PUT')model=route.request().postDataJSON().model
    return route.fulfill({json:{model,models:choices,default:'MiniMax-H3',frame_options:{},
      access:{studio:true,hosted:true,admin:false,plan:'studio'}}})
  })
  await page.route('**/api/settings/script-model',route=>route.fulfill({json:{choices:[],allowed:false}}))
  await page.goto('/app/settings')
  await page.getByRole('tab',{name:'Preferences',exact:true}).click()
  await page.getByRole('radio',{name:/^MiniMax H3 · 768p/}).click()
  await expect(page.getByRole('radio',{name:/^MiniMax H3 · 768p/})).toBeChecked()
  await expect(page.getByText('Saved. New quotes use this choice.')).toBeVisible()
  expect(model).toBe('MiniMax-H3')
  await page.route('**/api/cinematic/animation/quote',route=>{
    const body=route.request().postDataJSON()
    return route.fulfill({json:{model:body.model==='current'?model:body.model,models,approved:1,issues:[],credits:4,signature:'test',prompt:body.direction}})
  })
  await page.goto('/app/cinematic')
  await page.getByText('Compare models').click()
  await expect(page.getByText('$0.40 this shot')).toBeVisible()
  await expect(page.getByText('Choose 6, 8, 10s')).toBeVisible()
  await page.getByLabel('Motion notes for this shot').fill('Slow push in')
  await page.getByText('Review motion instructions').click()
  await expect(page.locator('details p').getByText('Slow push in')).toBeVisible()
  await page.getByText('Generate shot 1 · 4 credits').click()
  await page.getByRole('group',{name:'Confirm shot generation'}).getByRole('button',{name:'Cancel shot generation',exact:true}).click()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
})

test('LTX Pro recording-driven animation requires explicit recording confirmation',async({page})=>{
  const model='ltx-2-3-pro'
  let submitted:Record<string,unknown>|undefined
  await page.route('**/api/cinematic/animation/quote',route=>{
    const request=route.request().postDataJSON()
    const driven=!!request.film.shots[request.index].audio_driven
    return route.fulfill({json:{model,models:{[model]:{label:'LTX Pro',audio_driven:true,native_audio:!driven,
      resolution_supported:true,durations:[6,8,10],usd:driven ? .48 : .32,total:4,conflicts:[]}},approved:1,issues:[],credits:driven?9:6,signature:'test',prompt:'Motion'}})
  })
  await page.route('**/api/cinematic/animation/sample',route=>{
    submitted=route.request().postDataJSON()
    return route.fulfill({json:{id:'fixture-take'}})
  })
  await page.addInitScript(()=>{
    const shot={action:'Speak',framing:'Medium',movement:'Hold',sound:'Quiet',seconds:8,recording:'upload:voice',recording_edit:{start:0,trim:0},lines:[],effects:[],frame:'approved',take:'',motion:'',castIds:[],outfits:{}}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'audio-driven',title:'Voice test',idea:'Speaking',look:'',continuity:'',style:'',format:'9:16',shots:[shot]}]))
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Compare models',exact:true}).click()
  await page.getByLabel('Animate to selected recording · LTX Pro').check()
  await expect(page.getByText('$0.48 this shot')).toBeVisible()
  await page.getByRole('button',{name:'Generate shot 1 · 9 credits'}).click()
  const confirmation=page.getByRole('group',{name:'Confirm shot generation'})
  await expect(confirmation).toContainText('permission')
  await confirmation.getByRole('button',{name:'Cancel shot generation',exact:true}).click()
  expect(submitted).toBeUndefined()
  await page.getByRole('button',{name:'Generate shot 1 · 9 credits'}).click()
  await confirmation.getByRole('button',{name:'Confirm generate shot 1',exact:true}).click()
  await expect.poll(()=>submitted).toMatchObject({audio_rights_confirmed:true,film:{shots:[{audio_driven:true,recording:'upload:voice'}]}})
  await expect(page.getByText(/Shot 1 submitted.*fixture-take/)).toBeVisible()
})

test('worker outage explains why a shot cannot be started',async({page})=>{
  const detail='The Cinematic worker is unavailable. No new work was started; please try again later.'
  await page.route('**/api/cinematic/animation/quote',route=>route.fulfill({json:{
    model:'MiniMax-H3',models:{'MiniMax-H3':{label:'MiniMax',usd:.4,total:2.4,conflicts:[],durations:[5],resolution_supported:true}},
    approved:1,issues:[],credits:4,signature:'test',prompt:'Motion',
  }}))
  await page.route('**/api/cinematic/animation/sample',route=>route.fulfill({status:503,json:{detail}}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Compare models',exact:true}).click()
  await page.getByRole('button',{name:'Generate shot 1 · 4 credits'}).click()
  await page.getByRole('group',{name:'Confirm shot generation'}).getByRole('button',{name:'Confirm generate shot 1',exact:true}).click()
  await expect(page.getByRole('alert').getByText(detail)).toBeVisible()
})

test('action and sound AI help applies only the reviewed field',async({page})=>{
  const requests:string[]=[]
  await page.route('**/api/cinematic/films/director',route=>{
    const mode=route.request().postDataJSON().mode
    requests.push(mode)
    return route.fulfill({json:mode==='action'?{action:'They pause together at the doorway.'}:{sound:'Quiet hum below clear voices; no score.'}})
  })
  await page.goto('/app/cinematic')
  const beforeAction=await page.getByLabel('Action',{exact:true}).inputValue()
  const movement=await page.getByLabel('Camera movement',{exact:true}).inputValue()
  await page.getByRole('button',{name:'Suggest action with AI',exact:true}).click()
  await expect(page.getByText('They pause together at the doorway.')).toBeVisible()
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue(beforeAction)
  await page.getByRole('button',{name:'Use action',exact:true}).click()
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue('They pause together at the doorway.')
  await page.getByRole('button',{name:'Suggest sound direction with AI',exact:true}).click()
  await page.getByRole('button',{name:'Use sound direction',exact:true}).click()
  await expect(page.getByLabel('Sound direction',{exact:true})).toHaveValue('Quiet hum below clear voices; no score.')
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue('They pause together at the doorway.')
  await expect(page.getByLabel('Camera movement',{exact:true})).toHaveValue(movement)
  expect(requests).toEqual(['action','sound'])
})

test('longer draft remains editable without forcing another chapter',async({page})=>{
  await page.addInitScript(()=>{
    const shots=Array.from({length:37},(_,i)=>({action:'Action '+i,framing:'Wide',movement:'Hold',sound:'Quiet',seconds:5,lines:[],effects:[],frame:'',take:'',castIds:[],outfits:{}}))
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'long-draft',title:'One chapter',idea:'A journey',look:'',continuity:'',style:'',format:'16:9',shots}]))
  })
  await page.goto('/app/cinematic')
  await expect(page.getByText('Storyboard · 37 shots · 03:05')).toBeVisible()
  await expect(page.getByRole('alert').filter({hasText:'chapter render/export limit'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Add shot',exact:true})).toBeEnabled()
  await page.getByRole('button',{name:'Add shot',exact:true}).click()
  await expect(page.getByText('Storyboard · 38 shots · 03:10')).toBeVisible()
})

test('multiple artwork copies recover together without generating',async({page})=>{
  let imageRequests=0
  let generated=0
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
  await page.addInitScript(()=>{
    const shot={action:'Wait together',framing:'Wide',movement:'Hold',sound:'Quiet',seconds:5,lines:[],effects:[],frame:'saved-frame',take:'',castIds:[],outfits:{}}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'media-draft',title:'Artwork',idea:'A journey',look:'',continuity:'',style:'',format:'16:9',shots:[shot]}]))
  })
  await page.route('**/api/cinematic/frames/**',route=>{
    if(route.request().url().endsWith('/review'))return route.fulfill({json:{credits:2,byok:false,shots:[{signature:'sig',labels:[],takes:['saved-frame'],approved:true,references:[]}]}})
    if(route.request().url().endsWith('/generate')){generated++;return route.fulfill({json:{id:'unexpected'}})}
    imageRequests++
    return imageRequests===1?route.fulfill({status:503,json:{detail:'Storage temporarily unavailable'}}):route.fulfill({contentType:'image/png',body:png})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Review artwork',exact:true}).click()
  await expect(page.getByRole('button',{name:'Retry Selected frame',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Retry Selected frame',exact:true}).click()
  await expect(page.getByAltText('Selected frame',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Story grid',exact:true}).click()
  await expect(page.getByAltText('Shot 1 selected artwork',{exact:true})).toBeVisible()
  const images=page.locator('img[alt="Selected frame"], img[alt="Shot 1 selected artwork"]')
  await expect.poll(()=>images.evaluateAll(items=>items.every(item=>item instanceof HTMLImageElement&&item.complete&&item.naturalWidth>0))).toBe(true)
  expect(imageRequests).toBe(2)
  expect(generated).toBe(0)
})

test('choose an earlier take and download without generation',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/auth/me',r=>r.fulfill({json:{...user,role:'admin'}}))
  const base='**/api/cinematic/animation/'
  await page.route(base+'quote',r=>r.fulfill({json:{model:'current',models:{},issues:[],approved:1}}))
  await page.route(base+'takes',r=>r.fulfill({json:r.request().postDataJSON().shots.map(()=>['new','old'].map(id=>({
    id,model:'MiniMax',created:'2026-12-18T10:00:00Z',seconds:5,status:'ready',usable:true
  })))}))
  await page.route(base+'sample/*',r=>r.fulfill({json:{status:'ready'}}))
  await page.route(base+'sample/*/video',r=>r.fulfill({contentType:'video/mp4',body:'sample'}))
  let submissions=0
  await page.route(base+'sample',r=>{submissions++;return r.abort()})
  await page.route(base+'exports',r=>{
    expect(r.request().postDataJSON().shots[0].take).toBe('old')
    expect(r.request().postDataJSON().native_audio).toBe(false)
    return r.fulfill({json:{id:'job',status:'working',progress:45}})
  })
  await page.route('**/api/cinematic/animation/exports/job',r=>r.fulfill({json:{id:'job',status:'ready',progress:100}}))
  await page.route('**/api/cinematic/animation/exports/job/video',r=>{
    return r.fulfill({contentType:'video/mp4',body:'cut'})
  })
  await page.goto('/app/cinematic')
  await page.getByText('+ New film').click()
  await page.getByText('Compare models').click()
  await page.getByText('Take 1 · MiniMax').click()
  await page.getByText('Use this take').click()
  await expect(page.getByText('Download film',{exact:true})).toBeVisible()
  await page.getByText('Edit timeline').click()
  await page.getByLabel('Keep original take audio').uncheck()
  await expect(page.getByText('Download silent cut')).toBeVisible()
  await page.reload()
  await page.getByText('Compare models').click()
  const download=page.waitForEvent('download')
  await page.getByText('Download silent cut').click()
  await expect(page.getByText('Assembling · 45%')).toBeVisible()
  expect((await download).suggestedFilename()).toContain('silent cut.mp4')
  expect(submissions).toBe(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
})

test('waiting export reports a missing worker and stays reconnectable',async({page})=>{
  const base='**/api/cinematic/animation/'
  await page.route(base+'quote',r=>r.fulfill({json:{model:'current',models:{},issues:[],approved:1}}))
  await page.route(base+'takes',r=>r.fulfill({json:r.request().postDataJSON().shots.map(()=>[{
    id:'take',model:'MiniMax',created:'2026-12-18T10:00:00Z',seconds:5,status:'ready',usable:true,
  }])}))
  await page.route(base+'sample/*',r=>r.fulfill({json:{status:'ready'}}))
  await page.route(base+'sample/*/video',r=>r.fulfill({contentType:'video/mp4',body:'sample'}))
  let submissions=0
  await page.route(base+'exports',r=>{submissions++;return r.fulfill({json:{id:'job',status:'waiting',progress:0,worker_available:false}})})
  await page.goto('/app/cinematic')
  await page.getByText('+ New film').click()
  await page.getByText('Compare models').click()
  await page.getByText('Take 1 · MiniMax').click()
  await page.getByText('Use this take').click()
  await page.getByText('Download film',{exact:true}).click()
  await expect(page.getByRole('alert').getByText('The export worker is unavailable. Your export is still queued; try again later to reconnect.')).toBeVisible()
  expect(submissions).toBe(1)
})

test('review a cinematic cover and explicitly publish the selected audience', async ({page}, testInfo) => {
  const {execFileSync} = await import('node:child_process')
  const {readFileSync} = await import('node:fs')
  const fixture = testInfo.outputPath('cover-source.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-c:v', 'libx264', '-an', fixture])
  const media = readFileSync(fixture)
  await page.route('**/api/auth/me', r => r.fulfill({json:{...user,role:'admin'}}))
  await page.route('**/api/cinematic/animation/preferences', r => r.fulfill({json:{
    access:{studio:true,hosted:true,admin:true,plan:'studio'},models:{},frame_options:{},
  }}))
  await page.addInitScript(() => {
    const shot = {action:'Walk', framing:'Wide', movement:'Hold', seconds:5, take:'take', frame:'frame', castIds:[], outfits:{}}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture', JSON.stringify([{
      id:'film', title:'A little light', idea:'A fox and a light', look:'', continuity:'', format:'16:9', shots:[shot],
    }]))
  })
  await page.route('**/api/channels', r => r.fulfill({json:{channels:[{slug:'film-channel',name:'Film channel'}]}}))
  await page.route('**/api/cinematic/animation/exports', r => r.fulfill({json:{id:'job',status:'ready',progress:100}}))
  await page.route('**/api/cinematic/animation/exports/job/video', r => r.fulfill({contentType:'video/mp4',body:media}))
  await page.route('**/api/cinematic/animation/exports/job/library', r => r.fulfill({json:{asset:{public_id:'film-asset'},existing:false,job_id:'cine-job'}}))
  let cover = ''
  let coverSaves = 0
  let artRequests = 0
  let previewAttempts = 0
  const publications: Record<string, unknown>[] = []
  const socialPosts: Record<string, unknown>[] = []
  let published = false
  let channelSaved = false
  let socialReads = 0
  let analyticsReads = 0
  await page.route('**/api/pipeline/jobs/cine-job', r => r.fulfill({json:{ok:true,job:{
    job_id:'cine-job',job_kind:'cinematic',asset_public_id:'film-asset',topic:'A little light',status:'done',progress:100,
  }}}))
  await page.route('**/api/social/jobs/cine-job/share', r => {
    if (r.request().method() === 'POST') {
      socialPosts.push(r.request().postDataJSON())
      return r.fulfill({json:{ok:true,queued:['telegram'],duplicates:[],scheduled_at:null}})
    }
    socialReads++
    return r.fulfill({json:{ok:true,ready:true,channel_slug:channelSaved ? 'film-channel' : null,videos:[{
      key:'main',label:'Film',kind:'link',title:'A little light',available:published,
      youtube_url:published ? 'https://youtu.be/video-id' : '',reason:published ? null : 'Upload to YouTube first',
      youtube_upload_privacy: published ? 'private' : null,
    }],platforms:[{platform:'telegram',label:'Telegram',formats:['link'],connected:true,active:true,
      plan_allowed:true,enabled:true}],posts:[],caption_limits:{}}})
  })
  await page.route('**/api/social/jobs/cine-job/captions', r =>
    r.fulfill({json:{ok:true,ai:false,captions:{telegram:'A little light'}}}))
  await page.route('**/api/studio/publications/7/analytics', r => {
    analyticsReads++
    return r.fulfill({status:503,json:{detail:'Analytics unavailable'}})
  })
  const asset = {public_id:'film-asset',title:'A little light',description:'Original',tags:[],status:'ready',
    channel_slug:'',updated_at:'2026-01-01',created_at:'2026-01-01',kind:'video'}
  await page.route('**/api/studio/assets/film-asset**', r => {
    const path = new URL(r.request().url()).pathname
    const method = r.request().method()
    const headers = {'access-control-allow-origin':'*'}
    if (path.endsWith('/preview-url')) {
      previewAttempts++
      if (previewAttempts <= 2) return r.fulfill({status:503,json:{detail:'Preview temporarily unavailable'},headers})
      return r.fulfill({json:{url:'/api/studio/assets/film-asset/file?token=test',
        ...(cover ? {thumbnail_url:'/api/studio/assets/film-asset/thumbnail?token=test'} : {})}, headers})
    }
    if (path.endsWith('/file')) return r.fulfill({body:media,contentType:'video/mp4',headers})
    if (path.endsWith('/thumbnail') && method === 'PUT') {
      cover = r.request().postDataJSON().image
      coverSaves++
      return r.fulfill({json:{ok:true,asset},headers})
    }
    if (path.endsWith('/thumbnail')) return r.fulfill({body:Buffer.from(cover.split(',')[1], 'base64'),contentType:'image/jpeg',headers})
    if (path.endsWith('/publications')) {
      publications.push(r.request().postDataJSON())
      published = true
      return r.fulfill({json:{ok:true,publication:{status:'publishing'}},headers})
    }
    if (method === 'PATCH') {
      Object.assign(asset, r.request().postDataJSON())
      channelSaved = asset.channel_slug === 'film-channel'
      return r.fulfill({json:{ok:true,asset},headers})
    }
    return r.fulfill({json:{ok:true,asset,publications:published ? [{
      id:7,status:'published',external_id:'video-id',last_error:'Video uploaded, but YouTube did not confirm the thumbnail.',
    }] : []},headers})
  })
  await page.route('**/api/cinematic/frames/thumbnail/review', r =>
    r.fulfill({json:{signature:'art-quote',credits:2,byok:false,quality:'high',takes:[]}}))
  await page.route('**/api/cinematic/frames/thumbnail/generate', r => {
    artRequests++
    expect(r.request().postDataJSON()).toMatchObject({signature:'art-quote',poster:true,poster_title:'A little light',
      style_reference:expect.stringMatching(/^data:image\/jpeg;base64,/),
      direction:expect.stringContaining('dramatic film-poster composition')})
    return r.fulfill({json:{id:'art'}})
  })
  await page.route('**/api/cinematic/frames/art', r =>
    r.fulfill({body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),contentType:'image/png'}))

  await page.goto('/app/cinematic')
  await page.getByText('Edit timeline').click()
  await page.getByRole('button',{name:'Preview film · No credits'}).click()
  await page.getByText('Finish & publish').click()
  await page.getByRole('checkbox',{name:/I hold the rights/}).check()
  await page.getByRole('button',{name:'Continue to cover & YouTube'}).click()
  const drawer = page.getByRole('dialog')
  await expect(drawer.getByRole('alert')).toContainText('Preview temporarily unavailable')
  const readsBeforeSave = socialReads
  await drawer.getByLabel('Channel', {exact:true}).selectOption('film-channel')
  await drawer.getByRole('button',{name:'Save',exact:true}).click()
  await expect.poll(() => socialReads).toBeGreaterThan(readsBeforeSave)
  await expect(page.getByRole('region',{name:'Share to social'})).not.toContainText('Choose and save a channel')
  await drawer.getByRole('button',{name:'Retry preview'}).click()
  const publishButton = drawer.getByRole('button',{name:'Publish now'})
  await drawer.getByLabel('Description').fill('狐'.repeat(1667))
  await expect(drawer.getByText(/at most 5,000 UTF-8 bytes/)).toBeVisible()
  await expect(publishButton).toBeDisabled()
  await drawer.getByLabel('Description').fill('  A fox follows a little light.  ')
  await drawer.getByLabel('Tags').fill(Array.from({length:31},(_,i)=>`tag${i}`).join(', '))
  await expect(drawer.getByText('Use no more than 30 tags.')).toBeVisible()
  await expect(publishButton).toBeDisabled()
  await drawer.getByLabel('Tags').fill('two words ' + 'x'.repeat(490))
  await expect(drawer.getByText(/shorten tags to 500 characters/)).toBeVisible()
  await expect(publishButton).toBeDisabled()
  await drawer.getByLabel('Tags').fill('fox film, firefly')
  await drawer.getByText('Create cover',{exact:true}).click()
  await expect.poll(() => drawer.locator('video').evaluate((node:HTMLVideoElement) => node.readyState)).toBeGreaterThanOrEqual(2)
  await drawer.getByRole('button',{name:'Use current frame'}).click()
  await drawer.getByRole('button',{name:'Save cover for upload'}).click()
  await expect(drawer.getByRole('button',{name:'Cover saved'})).toBeVisible()
  expect(cover).toMatch(/^data:image\/jpeg;base64,/)
  await drawer.getByRole('button',{name:'Use cinematic poster style'}).click()
  await expect(drawer.getByLabel('Optional cover text')).toHaveValue('A little light')
  await expect(drawer.getByLabel('Artwork direction (optional)')).toHaveValue(/dramatic film-poster composition/)
  await expect(drawer.getByLabel('Generate a cinematic poster with the title in the artwork')).toBeChecked()
  await drawer.getByLabel('Style reference (optional, JPEG or PNG)').setInputFiles({
    name:'style.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),
  })
  await expect(drawer.getByAltText('Style reference')).toBeVisible()
  await drawer.getByRole('button',{name:'Review AI artwork cost'}).click()
  await expect(drawer.getByText('One high-quality image · 2 credits.')).toBeVisible()
  expect(artRequests).toBe(0)
  await drawer.getByLabel('Optional cover text').fill('Different title')
  await expect(drawer.getByRole('button',{name:'Generate AI artwork · 2 credits'})).toHaveCount(0)
  await drawer.getByLabel('Optional cover text').fill('A little light')
  await drawer.getByLabel('Artwork direction (optional)').fill('A different composition')
  await expect(drawer.getByRole('button',{name:'Generate AI artwork · 2 credits'})).toHaveCount(0)
  page.once('dialog', dialog => dialog.accept())
  await drawer.getByRole('button',{name:'Use cinematic poster style'}).click()
  await drawer.getByRole('button',{name:'Review AI artwork cost'}).click()
  await drawer.getByRole('button',{name:'Generate AI artwork · 2 credits'}).click()
  await expect(drawer.getByRole('button',{name:'AI artwork',exact:true})).toBeVisible()
  const colors = await drawer.getByRole('button',{name:'AI artwork',exact:true}).locator('img').evaluate(async image => {
    const source = image as HTMLImageElement
    await source.decode()
    const canvas = document.createElement('canvas')
    canvas.width = source.naturalWidth
    canvas.height = source.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(source, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    const unique = new Set<string>()
    for (let i = 0; i < pixels.length; i += 64) unique.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`)
    return unique.size
  })
  expect(colors).toBe(1) // The generated poster must not receive a second title overlay.
  expect(coverSaves).toBe(1)
  await drawer.getByRole('button',{name:'Save cover for upload'}).click()
  await expect.poll(() => coverSaves).toBe(2)
  await drawer.getByLabel('Upload your own cover (JPEG or PNG)').setInputFiles({
    name:'cover.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),
  })
  await expect(page.getByText('Cover saved for upload',{exact:true})).toBeVisible()
  await expect(drawer.getByLabel('Description')).toHaveValue('  A fox follows a little light.  ')
  await drawer.getByLabel('YouTube audience').selectOption('not-kids')
  expect(publications).toHaveLength(0)
  const readsBeforePublish = socialReads
  await publishButton.click()
  await expect.poll(() => publications.length).toBe(1)
  expect(publications[0]).toMatchObject({description:'  A fox follows a little light.  ',tags:['fox film','firefly'],
    made_for_kids:false,channel_slug:'film-channel'})
  await expect(drawer.getByText('Video uploaded, but YouTube did not confirm the thumbnail.')).toBeVisible()
  await expect(drawer.getByText(/Analytics unavailable/)).toBeVisible()
  await expect.poll(() => socialReads).toBeGreaterThan(readsBeforePublish)
  await expect(page.getByRole('region',{name:'Share to social'})).toContainText('uploaded as private')
  await page.waitForTimeout(500)
  expect(analyticsReads).toBe(1)
  await drawer.getByRole('button',{name:'Close',exact:true}).click()
  if (await drawer.getByRole('button',{name:'Close anyway'}).isVisible()) {
    await drawer.getByRole('button',{name:'Close anyway'}).click()
  }
  const sharing = page.getByRole('region',{name:'Share to social'})
  await expect(sharing.getByRole('button',{name:'Post to 1 platform'})).toBeVisible()
  expect(socialPosts).toHaveLength(0)
  await sharing.getByRole('button',{name:'Post to 1 platform'}).click()
  await expect.poll(() => socialPosts.length).toBe(1)
  expect(socialPosts[0]).toMatchObject({video_key:'main',platforms:['telegram']})
  await page.getByRole('link',{name:'View film in Jobs'}).click()
  await expect(page.getByText('Cinematic film',{exact:true})).toBeVisible()
  await expect(page.getByRole('region',{name:'Share to social'})).toBeVisible()
  await page.getByRole('button',{name:'Open cover and YouTube settings'}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(publications).toHaveLength(1)
})

test.describe('cinematic scheduling timezone', () => {
  test.use({timezoneId:'America/New_York'})
  test('sends the chosen local time as UTC', async ({page}) => {
    let scheduled: Record<string, unknown> | undefined
    await page.route('**/api/pipeline/jobs/cine-schedule', r => r.fulfill({json:{ok:true,job:{
      job_id:'cine-schedule',job_kind:'cinematic',asset_public_id:'schedule-asset',topic:'Film',status:'done',progress:100,
    }}}))
    await page.route('**/api/social/jobs/cine-schedule/share', r => r.fulfill({json:{
      ok:true,ready:true,channel_slug:'film-channel',videos:[],platforms:[],posts:[],caption_limits:{},
    }}))
    await page.route('**/api/channels', r => r.fulfill({json:{channels:[{slug:'film-channel',name:'Film channel'}]}}))
    await page.route('**/api/studio/assets/schedule-asset**', r => {
      const path = new URL(r.request().url()).pathname
      if (path.endsWith('/preview-url')) return r.fulfill({status:503,json:{detail:'Preview unavailable'}})
      if (path.endsWith('/publications')) {
        scheduled = r.request().postDataJSON()
        return r.fulfill({json:{ok:true,publication:{status:'scheduled'}}})
      }
      return r.fulfill({json:{ok:true,asset:{public_id:'schedule-asset',title:'Film',description:'',tags:[],
        status:'ready',channel_slug:'film-channel',kind:'video'},publications:[]}})
    })
    await page.goto('/app/jobs/cine-schedule')
    await page.getByRole('button',{name:'Open cover and YouTube settings'}).click()
    const drawer = page.getByRole('dialog')
    await drawer.getByLabel('Publish at').fill('2030-01-15T12:30')
    await drawer.getByRole('button',{name:'Schedule',exact:true}).click()
    await expect.poll(() => scheduled?.scheduled_at).toBe('2030-01-15T17:30:00.000Z')
  })
})

test('mobile timeline saves audio and transitions and invalidates a changed mix',async({page})=>{
  test.setTimeout(60_000)
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/auth/me',r=>r.fulfill({json:{...user,role:'admin'}}))
  await page.addInitScript(()=>{
    const key='cinematic:session:v1:studio-fixture'
    const shot={action:'Walk',framing:'Wide',movement:'Hold',seconds:5,sound:'Wind',take:'selected',lines:[{speaker:1,text:'Hello',delivery:'natural',speed:1}],castIds:[1],outfits:{}}
    if(!sessionStorage.getItem(key))sessionStorage.setItem(key,JSON.stringify([{id:'mix',title:'Wind',idea:'',look:'',continuity:'',format:'9:16',shots:[shot,shot]}]))
  })
  await page.route('**/api/music/platform',r=>r.fulfill({json:{enabled:true,uploads_enabled:true,tracks:[{id:'m',title:'Blue sky',preview_url:'/api/music/platform/m/preview'}]}}))
  const wav=Buffer.alloc(44+96000)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length-8,4)
  wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16)
  wav.writeUInt16LE(1,20)
  wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(8000,24)
  wav.writeUInt32LE(16000,28)
  wav.writeUInt16LE(2,32)
  wav.writeUInt16LE(16,34)
  wav.write('data',36)
  wav.writeUInt32LE(96000,40)
  for(let i=44;i<wav.length;i+=2)wav.writeInt16LE(Math.round(1000*Math.sin(i/8)),i)
  await page.route('**/api/music/uploads/v/preview',r=>r.fulfill({contentType:'audio/wav',body:wav}))
  await page.route('**/api/music/uploads',r=>r.fulfill({json:{assets:[{id:'v',title:'Welcome',duration_seconds:6,preview_url:'/api/music/uploads/v/preview'}]}}))
  const modes:boolean[]=[]
  await page.route('**/api/cinematic/animation/exports',r=>{
    const film=r.request().postDataJSON()
    modes.push(film.native_audio??true)
    expect(film.music).toBe('platform:m')
    expect(film.shots[1].recording).toBe('upload:v')
    expect(film.shots[1].transition).toBe('black')
    expect(film.shots[1].effects[0]).toMatchObject({asset:'upload:v',start:0.01})
    expect(film.shots[1].recording_edit.trim).toBe(0.01)
    return r.fulfill({json:{id:'job',status:'working',progress:45}})
  })
  await page.route('**/api/cinematic/animation/exports/job',r=>r.fulfill({json:{id:'job',status:'ready',progress:100}}))
  await page.route('**/api/cinematic/animation/exports/job/video',r=>{
    return r.fulfill({contentType:'video/mp4',body:'preview'})
  })
  await page.route('**/api/cinematic/films/drafts/*',r=>r.fulfill({json:{id:draftId(r),revision:r.request().postDataJSON().revision+1}}))
  await page.goto('/app/cinematic')
  await page.getByText('Edit timeline').click()
  await page.route('**/api/music/platform/m/preview',r=>r.fulfill({contentType:'audio/mpeg',body:'test'}))
  await page.getByLabel('Film soundtrack').selectOption('platform:m')
  await page.getByText('Listen to soundtrack').click()
  await expect(page.locator('audio[aria-label="soundtrack"]')).toBeVisible()
  await page.getByLabel('Edit timeline shot 2').click()
  await page.getByLabel('Shot 2 recording').selectOption('upload:v')
  await page.getByLabel('Transition into shot 2').selectOption('black')
  await expect(page.getByText('Only the first 5 seconds will play.')).toBeVisible()
  await page.getByText('Show waveform').click()
  await expect(page.getByRole('img',{name:'Recording waveform'})).toBeVisible()
  await page.getByLabel('Recording Trim from source').press('ArrowRight')
  await page.getByText('Shot 2 sound effects · 0/3').click()
  await page.getByLabel('Add sound effect').selectOption('upload:v')
  await page.getByLabel('Effect 1 Start in shot').press('ArrowRight')
  await page.route('**/api/cinematic/animation/sync/quote',r=>r.fulfill({json:{signature:'abc',credits:2,usd:.25}}))
  let uploads=0
  await page.route('**/api/cinematic/animation/sync',r=>{uploads++;return r.fulfill({json:{id:'synced'}})})
  await page.getByText('Shot 2 lip sync · Optional').click()
  const sync=page.getByText('Check lip sync cost')
  await expect(sync).toBeDisabled()
  await page.getByLabel(/permission to send this face/).check()
  page.once('dialog',d=>d.dismiss())
  await sync.click()
  await expect(sync).toBeEnabled()
  expect(uploads).toBe(0)
  page.once('dialog',d=>d.accept())
  await sync.click()
  await expect(page.getByText(/Submitted. Open Compare/)).toBeVisible()
  expect(uploads).toBe(1)
  await page.reload()
  await page.getByText('Edit timeline').click()
  await expect(page.getByLabel('Film soundtrack')).toHaveValue('platform:m')
  await page.getByText('Preview film · No credits').click()
  await expect(page.getByRole('link',{name:'Download final mix'})).toBeVisible()
  expect(modes).toEqual([true])
  await page.route('**/api/cinematic/animation/exports/job/inspect',r=>r.fulfill({json:{
    duration:10,width:1080,height:1920,has_audio:true,issues:[{kind:'quiet_audio',start:4,end:6,message:'Quiet audio interval.'}],
  }}))
  await page.getByText('Scan finished film').click()
  await expect(page.getByText('Shot 1 – Shot 2 · 0:04.0–0:06.0')).toBeVisible()
  await expect(page.getByText('A quiet ending may be intentional.',{exact:false})).toHaveCount(0)
  await page.route('**/api/cinematic/animation/exports/job/inspect',r=>r.fulfill({json:{
    duration:10,width:1080,height:1920,has_audio:true,issues:[{kind:'quiet_audio',start:8.5,end:10,message:'Quiet audio interval.'}],
  }}))
  await page.getByRole('button',{name:'Check again',exact:true}).click()
  await expect(page.getByText('A quiet ending may be intentional.',{exact:false})).toBeVisible()
  await page.locator('summary').filter({hasText:'Film health'}).click()
  await expect(page.getByRole('region',{name:'Film health'})).toContainText('1080 × 1920; audio present; 1 technical findings')
  await page.getByText('Compare voices across shots').click()
  await expect(page.getByText('Play shot 2 · 0:05.0')).toBeVisible()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await expect(page.getByRole('link',{name:'Download final mix'})).toBeVisible()
  await page.getByRole('button',{name:'Story grid',exact:true}).click()
  await page.getByLabel('Scene for shot 1').fill('Opening')
  await expect(page.getByRole('link',{name:'Download final mix'})).toBeVisible()
  await expect(page.getByRole('region',{name:'Film health'})).toContainText('1080 × 1920; audio present; 1 technical findings')
  await expect(page.getByText('Shot 2 · 0:08.5–0:10.0')).toBeVisible()
  await page.getByLabel('Keep original take audio').uncheck()
  await expect(page.getByRole('link',{name:'Download final mix'})).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Film health'})).toContainText('No current finished-export scan')
  await page.getByText('Preview film · No credits').click()
  await expect(page.getByRole('link',{name:'Download final mix'})).toBeVisible()
  expect(modes).toEqual([true,false])
  expect(uploads).toBe(1)
  await page.getByLabel('Music level').press('ArrowRight')
  await expect(page.getByRole('link',{name:'Download final mix'})).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
})

test('inspection identity survives budget edits and rejects late reports for another export',async({page})=>{
  let exports=0
  let scans=0
  let delayed:Route|undefined
  await page.addInitScript(()=>{
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{
      id:'inspection-film',title:'Inspection',idea:'A handoff',look:'',continuity:'',format:'16:9',
      shots:[{action:'Walk',framing:'Wide',movement:'Hold',seconds:5,frame:'frame',take:'take'}],
    }]))
  })
  await page.route('**/api/cinematic/animation/exports',r=>r.fulfill({json:{id:'export-'+(++exports),status:'ready',progress:100}}))
  await page.route('**/api/cinematic/animation/exports/*/video',r=>r.fulfill({contentType:'video/mp4',body:'preview'}))
  const first={duration:5,width:1920,height:1080,has_audio:true,issues:[]}
  const second={...first,width:1280,height:720}
  await page.route('**/api/cinematic/animation/exports/export-1/inspect',r=>{
    scans++
    if(scans===1)return r.fulfill({json:first})
    delayed=r
  })
  await page.route('**/api/cinematic/animation/exports/export-2/inspect',r=>r.fulfill({json:second}))
  await page.route('**/api/cinematic/animation/projects/*/costs',r=>r.fulfill({json:projectSpend}))
  await page.route('**/api/cinematic/animation/budget',r=>r.fulfill({json:filmEstimate}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Edit timeline',exact:true}).click()
  await page.getByRole('button',{name:'Preview film · No credits',exact:true}).click()
  await page.getByRole('button',{name:'Scan finished film',exact:true}).click()
  await page.locator('summary').filter({hasText:'Film health'}).click()
  const health=page.getByRole('region',{name:'Film health'})
  await expect(health).toContainText('1920 × 1080; audio present; 0 technical findings')
  await page.getByRole('button',{name:'Plan whole-film budget'}).click()
  await page.getByLabel('Total project budget (credits)').fill('40')
  await page.getByRole('button',{name:'Approve total credit budget'}).click()
  await expect(health).toContainText('1920 × 1080; audio present; 0 technical findings')
  await expect(page.getByRole('button',{name:'Check again',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Check again',exact:true}).click()
  await expect.poll(()=>!!delayed).toBe(true)
  await page.getByRole('button',{name:'Preview film · No credits',exact:true}).click()
  await expect(page.getByRole('button',{name:'Scan finished film',exact:true})).toBeVisible()
  await expect(health).toContainText('No current finished-export scan')
  await page.getByRole('button',{name:'Scan finished film',exact:true}).click()
  await expect(health).toContainText('1280 × 720; audio present; 0 technical findings')
  const returned=page.waitForResponse(r=>r.url().endsWith('/exports/export-1/inspect'))
  await delayed!.fulfill({json:{...first,width:640,height:360}})
  await (await returned).finished()
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  await expect(health).toContainText('1280 × 720; audio present; 0 technical findings')
  expect(exports).toBe(2)
  expect(scans).toBe(2)
})

test('cinematic specialist previews, dialogue and batch approvals',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/auth/me',r=>r.fulfill({json:{...user,role:'admin'}}))
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',seconds:5,sound:'Wind',take:'',castIds:[1],outfits:{}}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'mix',title:'Wind',idea:'Walk home',look:'',continuity:'',format:'9:16',cast:{channel:'',members:[{id:1,outfit:''}]},shots:[shot]}]))
  })
  await page.route('**/api/character-profiles**',r=>r.fulfill({json:{profiles:[{id:1,profile_name:'Mage',voice_assignments:{Mage:'voice1'}}]}}))
  await page.route('**/api/music/platform',r=>r.fulfill({json:{enabled:true,uploads_enabled:true,tracks:[]}}))
  await page.route('**/api/music/uploads',r=>r.fulfill({json:{assets:[]}}))
  await page.route('**/api/cinematic/films/director',r=>{
    const {film,mode}=r.request().postDataJSON()
    return r.fulfill({json:mode==='score'?{score_prompt:'Soft brass at sunrise'}:{shots:[{...film.shots[0],movement:'Slow crane up'}]}})
  })
  await page.route('**/api/music/generated/quote',r=>r.fulfill({json:{credits:3}}))
  await page.route('**/api/music/generated',r=>r.fulfill({json:{candidate:{id:'score',preview_url:'/api/music/uploads/score/preview'}}}))
  await page.route('**/api/music/generated/score/approve',r=>r.fulfill({json:{asset:{id:'score'}}}))
  const base='**/api/cinematic/animation/'
  await page.route(base+'sample/one',r=>r.fulfill({json:{status:'ready'}}))
  await page.route(base+'quote',r=>r.fulfill({json:{models:{},model:'current',issues:[],approved:1}}))
  await page.route(base+'takes',r=>r.fulfill({json:[[]]}))
  await page.route(base+'dialogue/quote',r=>{
    expect(r.request().postDataJSON().film.shots[0].lines[0].start).toBe(1.25)
    return r.fulfill({json:{credits:2,signature:'voice'}})
  })
  await page.route(base+'dialogue',r=>r.fulfill({json:{asset:{id:'out',preview_url:'/api/music/uploads/out/preview'}}}))
  await page.route(base+'batch/quote',r=>r.fulfill({json:{items:[{shot:1,model:'MiniMax-H3',credits:4}],skipped:[],credits:4,usd:.4,signature:'batch'}}))
  let batches=0
  await page.route(base+'batch',r=>{batches++;return r.fulfill({json:{ids:['one']}})})
  await page.goto('/app/cinematic')
  const click=(name:string)=>page.getByText(name,{exact:true}).click()
  await click('AI Director · Plan or refine shots')
  await page.getByLabel('Director mode').selectOption('camera')
  await click('Request AI preview')
  await expect(page.getByText(/Slow crane up/).first()).toBeVisible()
  await click('Discard preview')
  await click('Edit timeline')
  await click('AI Sound Director')
  await click('Suggest music instructions')
  await click('Use suggestion')
  await expect(page.getByLabel('Music instructions')).toHaveValue('Soft brass at sunrise')
  page.once('dialog',d=>d.accept())
  await click('Check ElevenLabs cost · 30s')
  await click('Approve for my library')
  await click('Use as soundtrack')
  await click('Shot 1 dialogue · 0 lines')
  await click('Add line')
  await page.locator('#film-audio').getByLabel('Line 1',{exact:true}).fill('Hello')
  await page.locator('#film-audio').getByRole('combobox',{name:'Delivery',exact:true}).selectOption('dramatic')
  await page.getByLabel(/permission to use these voices/).check()
  const cue=page.getByLabel('Line 1 start (seconds)')
  await cue.fill('30')
  await expect(page.getByText('Check dialogue cost')).toBeDisabled()
  await cue.fill('1.25')
  await expect(page.getByText('Check dialogue cost')).toBeEnabled()
  page.once('dialog',d=>d.accept())
  await click('Check dialogue cost')
  await click('Use recording for this shot')
  await click('Compare models')
  await click('Generate remaining shots')
  await click('Review batch cost')
  await expect(page.getByText(/Animation estimate only, not a whole-film invoice/)).toBeVisible()
  page.once('dialog',d=>d.dismiss())
  await click('Approve batch · 4 credits')
  expect(batches).toBe(0)
  page.once('dialog',d=>d.accept())
  await click('Approve batch · 4 credits')
  await expect(page.getByText(/shot queued · 1 ready/)).toBeVisible()
  expect(batches).toBe(1)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
})

test('film workflow restores progress and sends outdated shots to review',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/auth/me',r=>r.fulfill({json:{...user,role:'admin'}}))
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',seconds:5,sound:'Wind',frame:'frame',take:'take',castIds:[],outfits:{}}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'guide',title:'Wind',idea:'Walk home',look:'',continuity:'',format:'9:16',shots:[shot,shot]}]))
  })
  const ready={approved:true,selected:true,active:false,failed:false,available:true}
  let second={...ready,selected:false,active:true,available:false}
  await page.route('**/api/cinematic/animation/progress',r=>r.fulfill({json:{shots:[ready,second]}}))
  await page.route('**/api/cinematic/animation/quote',r=>r.fulfill({json:{model:'current',models:{},issues:[],approved:2}}))
  await page.route('**/api/cinematic/animation/takes',r=>r.fulfill({json:[[],[]]}))
  await page.route('**/api/music/platform',r=>r.fulfill({json:{enabled:false,tracks:[]}}))
  await page.route('**/api/music/uploads',r=>r.fulfill({json:{assets:[]}}))
  await page.goto('/app/cinematic')
  const guide=page.getByRole('navigation',{name:'Film workflow'})
  await guide.getByText(/View render progress/).click()
  await expect(page.getByText('Close comparison')).toBeVisible()
  await expect(page.getByLabel('Jump to shot 2')).toHaveAttribute('aria-pressed','true')
  await page.reload()
  await expect(guide.getByText(/View render progress/)).toBeVisible()
  await guide.getByText(/6 · Export/).click()
  await expect(page.getByText('Review shot 2 before export')).toBeVisible()
  await expect(page.locator('#film-export')).toBeFocused()
  second={...ready,approved:false,selected:false,available:false}
  await page.reload()
  await guide.getByRole('button',{name:/Review opening frame/}).click()
  await expect(page.getByText('Close artwork')).toBeVisible()
  await guide.getByText(/2 · Characters/).click()
  await expect(page.getByText('Close library')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
})

test('cancel a waiting take without starting another render',async({page})=>{
  await page.route('**/api/auth/me',r=>r.fulfill({json:{...user,role:'admin'}}))
  const base='**/api/cinematic/animation/'
  let cancelled=false
  await page.route(base+'quote',r=>r.fulfill({json:{model:'current',models:{},issues:[],approved:1}}))
  await page.route(base+'takes',r=>r.fulfill({json:r.request().postDataJSON().shots.map(()=>cancelled?[]:[
    {id:'job',status:'waiting',worker_available:false,model:'MiniMax',seconds:5,created:'2026-12-18T10:00:00Z'}])}))
  await page.route(base+'sample/job/cancel',r=>{cancelled=true;return r.fulfill({json:{status:'cancelled'}})})
  await page.goto('/app/cinematic')
  await page.getByText('Compare models').click()
  await expect(page.getByText(/The worker is unavailable. You can cancel/)).toBeVisible()
  const button=page.getByRole('button',{name:'Cancel waiting take'})
  page.once('dialog',d=>d.dismiss())
  await button.click()
  expect(cancelled).toBe(false)
  page.once('dialog',d=>d.accept())
  await button.click()
  await expect(page.getByText(/Waiting take cancelled/)).toBeVisible()
  await expect(button).toHaveCount(0)
})

test('review an AI continuation and keep motion notes on the right shot',async({page})=>{
  await page.route('**/api/cinematic/films/director',r=>{
    const {mode,index}=r.request().postDataJSON()
    if(mode==='motion')expect(index).toBe(6)
    return r.fulfill({json:mode==='motion'?{motion:'Follow the fish.'}:{shots:[{action:'The fish returns.',framing:'Wide',movement:'Pan',sound:'Surf',seconds:5}]}})
  })
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await page.goto('/app/cinematic')
  await click('Suggest next shot with AI')
  await expect(page.getByText('The fish returns.',{exact:true})).toBeVisible()
  await expect(page.getByLabel('Jump to shot 7')).toHaveCount(0)
  await click('Append shot')
  await expect(page.getByLabel('Action',{exact:true})).toHaveValue('The fish returns.')
  await click('Compare models')
  await click('Suggest motion notes with AI')
  await click('Use motion notes')
  await click('Jump to shot 6')
  await expect(page.getByLabel('Motion notes for this shot')).toHaveValue('')
  await click('Jump to shot 7')
  await expect(page.getByLabel('Motion notes for this shot')).toHaveValue('Follow the fish.')
})

test('camera presets show every choice and preserve custom shot instructions on mobile',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('/app/cinematic')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const framing=page.getByLabel('Framing',{exact:true})
  const movement=page.getByLabel('Camera movement',{exact:true})
  const search=page.getByLabel('Search camera presets')
  await framing.fill('Custom angle')
  await button('Browse framing presets').click()
  await expect(button('Wide')).toBeVisible()
  await expect(button('Extreme close-up')).toBeVisible()
  await search.fill('dialogue')
  await expect(button('Wide')).toHaveCount(0)
  await button('Over the shoulder').click()
  await expect(framing).toHaveValue('Over the shoulder')
  await button('Browse camera movement presets').click()
  await expect(search).toHaveValue('')
  await expect(button('Dolly zoom')).toBeVisible()
  await expect(button('Fly-through')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
  await button('Dolly zoom').click()
  await expect(movement).toHaveValue('Dolly zoom')
  await movement.fill('Dolly zoom, then hold for one second')
  await button('Browse camera movement presets').click()
  await search.press('Escape')
  await expect(button('Browse camera movement presets')).toBeFocused()
  await button('Jump to shot 2').click()
  await expect(movement).not.toHaveValue('Dolly zoom, then hold for one second')
  await page.reload()
  await expect(framing).toHaveValue('Over the shoulder')
  await expect(movement).toHaveValue('Dolly zoom, then hold for one second')
})

test('service key settings collect a paired Wan credential',async({page})=>{
  let saved: {service:string;key:string} | undefined
  await page.route('**/api/user/api-keys*',route=>{
    if(route.request().method()==='POST') saved=route.request().postDataJSON()
    return route.fulfill({json:{keys:{anthropic:true,openai:true,kling:true,minimax:true,elevenlabs:true,suno:true,wan:!!saved}}})
  })
  await page.route('**/api/settings/script-model',r=>r.fulfill({json:{choices:[],allowed:false}}))
  await page.goto('/app/settings')
  await expect(page.getByText('6 of 13 connected.')).toBeVisible()
  await expect(page.getByRole('button',{name:/LTX.*Fast and Pro/})).toBeVisible()
  await expect(page.getByRole('button',{name:/Sync.*Optional lip sync/})).toBeVisible()
  await page.getByRole('button',{name:/Wan .*Flash/}).click()
  await page.getByPlaceholder('DashScope API key').fill('fake-key')
  const save=page.getByRole('button',{name:'Save',exact:true})
  await expect(save).toBeDisabled()
  await page.getByLabel('Singapore workspace ID').fill('workspace-1')
  await save.click()
  await expect(page.getByText('7 of 13 connected.')).toBeVisible()
  expect(saved).toEqual({service:'wan',key:JSON.stringify({secret:'fake-key',workspace:'workspace-1'})})
})

test('AI story review is advisory and series continuation preserves the original',async({page})=>{
  await page.route('**/api/cinematic/films/story-review',route=>route.fulfill({json:{summary:'Review the ending',findings:[{shot:6,category:'Ending',severity:'review',observation:'Missing payoff',suggestion:'Show the island safely'}]}}))
  await page.goto('/app/cinematic')
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Review story',exact:true}).click()
  await expect(page.getByText('Missing payoff')).toBeVisible()
  await page.getByRole('button',{name:'Dismiss',exact:true}).click()
  await expect(page.getByText('Missing payoff')).toHaveCount(0)
  await page.getByRole('button',{name:'Create series from this film'}).click()
  await page.getByRole('button',{name:'Continue as next episode'}).click()
  await expect(page.getByLabel('Episode number')).toHaveValue('2')
  await expect(page.getByText('Storyboard · 1 shot · 00:05')).toBeVisible()
  await page.getByRole('button',{name:/Episode 1 · The Sea That Stood Still/}).click()
  await expect(page.getByText('Storyboard · 6 shots · 00:30')).toBeVisible()
})

test('timeline trim and independent delivery format preserve generation length',async({page})=>{
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Edit timeline'}).click()
  const trim=page.getByLabel(/Trim opening/)
  await trim.fill('2')
  await expect(page.getByText('3s in final cut')).toBeVisible()
  await expect(page.getByText('Timeline & audio · 0:28')).toBeVisible()
  await page.getByRole('button',{name:'Preview storyboard timing'}).click()
  await page.getByLabel('Animatic playhead').fill('4')
  await expect(page.getByText('No artwork for shot 2')).toBeVisible()
  await page.getByText('Shot 1 captions',{exact:true}).click()
  await page.getByRole('button',{name:'Create custom captions'}).click()
  await page.getByRole('button',{name:'Add caption',exact:true}).click()
  await page.getByLabel('Caption 1',{exact:true}).fill('The sky opens')
  await page.getByLabel('Burn reviewed captions into the exported video').check()
  await expect(page.getByRole('button',{name:'Download draft SRT'})).toBeVisible()
  await page.getByLabel('Delivery format').selectOption('16:9')
  await expect(page.getByLabel('Format',{exact:true})).toHaveValue('9:16')
  await expect(page.getByLabel('Shot length')).toHaveValue('5')
  await page.getByRole('button',{name:'Reset picture trim'}).click()
  await expect(page.getByText('Timeline & audio · 0:30')).toBeVisible()
})

test('visual review requests only the chosen shot and reports sampled evidence',async({page})=>{
  await page.addInitScript(()=>{
    const shot={action:'Dragon wakes',framing:'Wide',movement:'Hold',sound:'Wind',seconds:8,frame:'f1',take:'t1',castIds:[],outfits:{},lines:[],effects:[],recording_edit:{start:0,trim:0},recording:''}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'visual-review',title:'Sky guardian',idea:'Save the city',look:'Anime',continuity:'',style:'anime',format:'16:9',shots:[shot]}]))
  })
  await page.route('**/api/cinematic/frames/consistency/review',route=>{
    expect(route.request().postDataJSON()).toMatchObject({index:0,film:{shots:[{frame:'f1',take:'t1'}]}})
    return route.fulfill({json:{summary:'Possible change in outfit',images:['Selected opening frame','Take middle'],findings:[{shot:1,category:'Wardrobe',severity:'review',observation:'Scarf colour changes',suggestion:'Compare the original reference'}]}})
  })
  await page.goto('/app/cinematic')
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Review selected shot'}).click()
  await expect(page.getByText('Scarf colour changes')).toBeVisible()
  await expect(page.getByText('Reviewed Selected opening frame · Take middle')).toBeVisible()
  await expect(page.getByText('Verify this observation in the retained boundary and playback first')).toBeVisible()
  await page.locator('summary').filter({hasText:'Film health'}).click()
  const health=page.getByRole('region',{name:'Film health'})
  await expect(health).toContainText('1 shots visually reviewed; 1 suggestions reported')
  await page.getByLabel('Action',{exact:true}).fill('Dragon sleeps')
  await expect(health).toContainText('No current AI review evidence')
})

test('saved series opens an account episode and supports alternate cuts',async({page})=>{
  const id='00000000-0000-4000-8000-000000000001'
  const film={id,title:'Sky guardian',idea:'Save the city',look:'Anime',continuity:'',style:'anime',format:'16:9',series_id:'sky-series',series_title:'Sky series',episode_number:2,shots:[{action:'Dragon wakes',framing:'Wide',movement:'Hold',sound:'Wind',seconds:8,frame:'f1',take:'t1',castIds:[],outfits:{},lines:[],effects:[],recording_edit:{start:0,trim:0},recording:''}]}
  await page.route('**/api/cinematic/films/drafts',route=>route.fulfill({json:[{id,title:film.title,series_id:film.series_id,series_title:film.series_title,episode_number:2,revision:1}]}))
  await page.route('**/api/cinematic/films/drafts/'+id,route=>route.request().method()==='GET'?route.fulfill({json:{id,film,revision:1}}):route.fulfill({json:{id,revision:2}}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Saved series',exact:true}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Open saved episode 2 · Sky guardian'}).click()
  await expect(page.getByLabel('Film title')).toHaveValue('Sky guardian')
  await page.getByRole('button',{name:'Create alternate cut'}).click()
  await expect(page.getByLabel('Film title')).toHaveValue('Sky guardian · Alternate cut')
  await expect(page.getByLabel('Episode number')).toHaveValue('2')
  await expect(page.getByRole('region',{name:'Series library'}).getByRole('button',{name:/Episode 2 · Sky guardian.*Account draft/})).toHaveCount(1)
  await page.getByRole('button',{name:'Move this draft to a new series',exact:true}).click()
  await expect(page.getByLabel('Episode number')).toHaveValue('1')
  await expect(page.getByLabel('Film title')).toHaveValue('Sky guardian · Alternate cut')
  const drafts=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!) as {
    title:string;series_id:string;shots:{frame:string;take:string}[]}[])
  expect(drafts.find(draft=>draft.title==='Sky guardian')?.series_id).toBe('sky-series')
  const moved=drafts.find(draft=>draft.title==='Sky guardian · Alternate cut')!
  expect(moved.series_id).not.toBe('sky-series')
  expect(moved.shots[0]).toMatchObject({frame:'f1',take:'t1'})
})

test('full movie requires saved review and explicit confirmation, then reconnects and downloads',async({page})=>{
  let queued=0,reviewed=0,statusRequests=0
  const options:Record<string,unknown>[]=[]
  const job={id:'movie-job',status:'working',progress:60}
  await page.route('**/api/cinematic/series/*/exports',route=>{
    if(route.request().method()==='POST'){
      queued++
      options.push(route.request().postDataJSON())
      return route.fulfill({status:202,json:job})
    }
    return route.fulfill({json:queued?[{...job,title:'One movie',seconds:37}]:[]})
  })
  await page.route('**/api/cinematic/series/*/exports/preview',async route=>{
    reviewed++
    const request=route.request().postDataJSON()
    await new Promise(resolve=>setTimeout(resolve,500))
    return route.fulfill({json:{signature:'review-'+reviewed,title:request.title,seconds:37,max_seconds:900,
      chapter_limit_seconds:180,note:'Only saved chapters',issues:[],chapters:[
        {id:'chapter-1',title:'First chapter',episode_number:1,shots:6,seconds:30,issue:null,accepted_shots:[],alternatives:[]}]}})
  })
  await page.route('**/api/cinematic/animation/exports/movie-job',route=>{
    statusRequests++
    if(statusRequests===1)return route.fulfill({status:503,json:{detail:'Status temporarily unavailable'}})
    return route.fulfill({json:{...job,status:'ready',progress:100}})
  })
  await page.route('**/api/cinematic/animation/exports/movie-job/video',route=>route.fulfill({
    body:Buffer.from('existing private movie'),contentType:'video/mp4'}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Create series from this film',exact:true}).click()
  await page.locator('summary').filter({hasText:'Export full movie'}).click()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await page.getByLabel('Full movie title',{exact:true}).fill('One movie')
  await page.getByRole('button',{name:'Review full movie',exact:true}).click()
  const confirm=page.getByRole('button',{name:'Confirm full movie export',exact:true})
  await expect(confirm).toBeVisible()
  expect(queued).toBe(0)
  await page.getByLabel('Full movie title',{exact:true}).fill('Reviewed movie')
  await expect(confirm).toHaveCount(0)
  await page.getByRole('button',{name:'Review full movie',exact:true}).click()
  await expect(confirm).toHaveCount(0)
  await expect(confirm).toBeVisible()
  await confirm.click()
  expect(queued).toBe(1)
  expect(options[0]).toMatchObject({title:'Reviewed movie',title_seconds:2,outro_seconds:5,signature:'review-2'})
  await page.getByRole('button',{name:'Reconnect to export status',exact:true}).click()
  const downloading=page.waitForEvent('download')
  await page.getByRole('button',{name:'Download full movie',exact:true}).click()
  const download=await downloading
  expect(download.suggestedFilename()).toBe('One movie.mp4')
  await page.reload()
  await page.locator('summary').filter({hasText:'Export full movie'}).click()
  await page.getByRole('button',{name:'Open One movie · 0:37 · working',exact:true}).click()
  await expect(page.getByRole('button',{name:'Download full movie',exact:true})).toBeVisible()
  expect(queued).toBe(1)
})

test('full movie older footage acceptance leaves source draft warnings unchanged',async({page})=>{
  let queued=0
  await page.route('**/api/cinematic/series/*/exports',route=>route.request().method()==='POST'?
    (queued++,route.fulfill({status:202,json:{id:'accepted-movie',status:'waiting',progress:0}})):route.fulfill({json:[]}))
  await page.route('**/api/cinematic/series/*/exports/preview',route=>{
    const request=route.request().postDataJSON()
    const accepted=!!request.takes[0]?.accept_changed
    return route.fulfill({json:{signature:accepted?'accepted':'blocked',title:'Movie',seconds:37,max_seconds:900,
      chapter_limit_seconds:180,note:'Saved chapters only',issues:accepted?[]:['Review older footage'],chapters:[
        {id:'chapter-1',title:'Chapter',episode_number:1,shots:6,seconds:30,issue:accepted?null:'Review older footage',
          accepted_shots:accepted?[1]:[],alternatives:[{index:0,selected:'',takes:[
            {id:'older-take',model:'Wan',created:'2027-01-02T09:00:00Z',usable:false,issues:['The saved frame no longer matches.']}]}]}]}})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Create series from this film',exact:true}).click()
  await page.locator('summary').filter({hasText:'Export full movie'}).click()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  const original=await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))
  await page.getByRole('button',{name:'Review full movie',exact:true}).click()
  await page.getByLabel('Chapter 1 shot 1 export take').selectOption('older-take')
  await page.getByRole('button',{name:'Review full movie',exact:true}).click()
  await expect(page.getByRole('button',{name:'Confirm full movie export',exact:true})).toHaveCount(0)
  await page.getByRole('checkbox',{name:/I reviewed this older footage/}).check()
  await page.getByRole('button',{name:'Review full movie',exact:true}).click()
  await expect(page.getByRole('note').getByText(/Older footage accepted for this export only/)).toBeVisible()
  expect(queued).toBe(0)
  expect(await page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toBe(original)
  await page.getByRole('button',{name:'Confirm full movie export',exact:true}).click()
  expect(queued).toBe(1)
})

test('full movie blocks unsaved chapters rather than exporting browser changes',async({page})=>{
  let previews=0
  await page.route('**/api/cinematic/films/drafts/*',route=>route.fulfill({status:503,json:{detail:'Account save unavailable'}}))
  await page.route('**/api/cinematic/series/*/exports/preview',route=>{
    previews++
    return route.fulfill({status:503})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Create series from this film',exact:true}).click()
  await page.locator('summary').filter({hasText:'Export full movie'}).click()
  await expect(page.getByRole('button',{name:'Review full movie',exact:true})).toBeDisabled()
  await expect(page.getByText('Save the current chapter to your account first. Unsaved browser changes are not included.')).toBeVisible()
  expect(previews).toBe(0)
})

test('retake opens the current cost confirmation without submitting another paid take',async({page})=>{
  let submissions=0
  await page.route('**/api/cinematic/animation/quote',route=>route.fulfill({json:{
    model:'wan2.7-i2v',models:{'wan2.7-i2v':{label:'Wan',usd:.5,total:3,conflicts:[],durations:[5],resolution_supported:true}},
    approved:1,issues:[],credits:0,byok:true,signature:'current-shot',prompt:'Hold'}}))
  await page.route('**/api/cinematic/animation/takes',route=>route.fulfill({json:
    route.request().postDataJSON().shots.map((_:unknown,index:number)=>index?[]:[{
      id:'failed-take',model:'Wan',created:'2027-01-02T09:00:00Z',seconds:5,status:'failed',usable:false,direction:'',end:'',
      failure:{message:'Provider balance needs attention',phase:'render',provider_code:'Arrearage'}}])}))
  await page.route('**/api/cinematic/animation/sample',route=>{
    submissions++
    return route.fulfill({json:{id:'new-take'}})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Compare models',exact:true}).click()
  await page.getByRole('button',{name:'Retake shot 1 · review cost',exact:true}).click()
  const confirmation=page.getByRole('group',{name:'Confirm shot generation'})
  await expect(confirmation).toBeInViewport()
  await expect(confirmation).toContainText('plus personal provider costs')
  expect(submissions).toBe(0)
  await confirmation.getByRole('button',{name:'Cancel shot generation',exact:true}).click()
  await page.getByRole('button',{name:'Retake shot 1 · review cost',exact:true}).click()
  await confirmation.getByRole('button',{name:'Confirm generate shot 1',exact:true}).click()
  await expect.poll(()=>submissions).toBe(1)
  await expect(page.getByText(/Shot 1 submitted.*new-take/)).toBeVisible()
})

test('account revision updates preserve a paid Director preview but creative edits invalidate it',async({page})=>{
  let revision=0
  let plans=0
  await page.route('**/api/cinematic/films/drafts/*',route=>route.fulfill({json:{id:draftId(route),revision:++revision}}))
  await page.route('**/api/cinematic/films/director',route=>{
    plans++
    const {film}=route.request().postDataJSON()
    return route.fulfill({json:{shots:film.shots.map((shot:Record<string,unknown>)=>({...shot,action:'Refined action'}))}})
  })
  await page.goto('/app/cinematic')
  await page.getByText('AI Director · Plan or refine shots',{exact:true}).click()
  await page.getByRole('button',{name:'Request AI preview'}).click()
  const usePreview=page.getByRole('button',{name:'Use in new draft'})
  await expect(usePreview).toBeEnabled()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await expect(usePreview).toBeEnabled()
  expect(plans).toBe(1)
  await page.getByLabel('Film title').fill('Actual creative change')
  await expect(usePreview).toBeDisabled()
  await expect(page.getByText('Your draft changed. Discard this preview to plan again.')).toBeVisible()
})

test('a reference refresh recovers autosave from a non-revision conflict',async({page})=>{
  let revision=0
  let writes=0
  let version=0
  await page.route('**/api/cinematic/films/drafts/*',route=>{
    writes++
    if(writes===2)return route.fulfill({status:409,json:{detail:'New characters or locations need a refreshed Film Bible version.'}})
    return route.fulfill({json:{id:draftId(route),revision:++revision}})
  })
  await page.route('**/api/cinematic/frames/references/save',route=>route.fulfill({json:{id:'version-'+(++version),characters:[],locations:[]}}))
  await page.goto('/app/cinematic')
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await page.getByLabel('Film title').fill('New reference needed')
  await expect(page.getByText('New characters or locations need a refreshed Film Bible version.')).toBeVisible()
  await expect(page.getByRole('button',{name:'Open latest account version'})).toHaveCount(0)
  await page.getByRole('button',{name:'Save reference version'}).click()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  expect(writes).toBe(3)
})

test('prop library, wardrobe timeline and illustrated blocking persist in a film draft',async({page})=>{
  const character={id:1,profile_name:'Mage',character_lock:'Silver hair',design:{outfits:[{name:'School coat',details:'Blue'},{name:'Travel cloak',details:'Red'}]}}
  const prop={id:'staff',name:'Crescent staff',design:'Silver and blue gem',archived:false,has_artwork:false}
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',sound:'Wind',seconds:8,frame:'',take:'',castIds:[1],outfits:{},lines:[],effects:[],recording_edit:{start:0,trim:0},recording:''}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'props-wardrobe',title:'Mage',idea:'Return home',look:'Anime',continuity:'',style:'anime',format:'16:9',cast:{channel:'',members:[{id:1,outfit:''}]},shots:[shot,shot]}]))
  })
  await page.route('**/api/character-profiles?**',route=>route.fulfill({json:{profiles:[character]}}))
  await page.route('**/api/cinematic/props',route=>route.fulfill({json:[prop]}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Prop library',exact:true}).click()
  await page.getByLabel('Visible in this shot').check()
  await page.getByLabel('Crescent staff · condition and position').fill('Held in left hand')
  await page.getByText('Character relationships & wardrobe timeline',{exact:true}).click()
  const continuity=page.locator('[aria-label="Character continuity timeline"]')
  await continuity.getByLabel('Relationship baseline').fill('Mage protects the village')
  await continuity.getByRole('combobox',{name:'Mage outfit',exact:true}).selectOption('School coat — Blue')
  await continuity.getByLabel('Relationship state in shot 1').fill('Trust grows')
  await page.getByText('Character blocking & screen direction',{exact:true}).click()
  await page.getByRole('button',{name:'Place character'}).click()
  await page.getByLabel('Mage · Screen position').selectOption('left')
  await page.getByLabel('Mage · Depth').selectOption('foreground')
  await page.getByLabel('Mage · Gaze').selectOption('right')
  await expect(page.getByLabel('Composition diagram')).toContainText('Mage →')
  await page.getByRole('button',{name:'Jump to shot 2'}).click()
  await page.getByRole('button',{name:'Copy previous shot’s props'}).click()
  await expect(page.getByLabel('Crescent staff · condition and position')).toHaveValue('Held in left hand')
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0])
  expect(saved).toMatchObject({relationships:'Mage protects the village',shots:[{prop_ids:['staff'],prop_states:{staff:'Held in left hand'},outfits:{1:'School coat — Blue'},relationship_state:'Trust grows',blocking:{1:{position:'left',depth:'foreground',gaze:'right'}}},{prop_ids:['staff']}]})
})

test('changing shot length preserves trims and caption text, with explicit confirmation when timing must fit',async({page})=>{
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',sound:'Wind',seconds:10,trim_start:2,trim_end:2,captions:[{start:1,end:3,text:'Stay close'},{start:7,end:9,text:'Look up'}],castIds:[],outfits:{},lines:[],effects:[],recording_edit:{start:0,trim:0},recording:''}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'edit-length',title:'Timing',idea:'Walk home',look:'',continuity:'',style:'anime',format:'16:9',shots:[shot]}]))
  })
  await page.goto('/app/cinematic')
  const snapshot=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0].shots[0])
  await page.getByLabel('Shot length').selectOption('12')
  expect(await snapshot()).toMatchObject({seconds:12,trim_start:2,trim_end:2,captions:[{start:1,end:3,text:'Stay close'},{start:7,end:9,text:'Look up'}]})
  page.once('dialog',dialog=>dialog.dismiss())
  await page.getByLabel('Shot length').selectOption('5')
  expect((await snapshot()).seconds).toBe(12)
  page.once('dialog',dialog=>dialog.accept())
  await page.getByLabel('Shot length').selectOption('5')
  const shortened=await snapshot()
  expect(shortened.seconds).toBe(5)
  expect(shortened.captions.map((cue:{text:string})=>cue.text)).toEqual(['Stay close','Look up'])
  expect(shortened.captions[1].end).toBeLessThanOrEqual(5)
  expect(shortened.trim_start+shortened.trim_end).toBeLessThan(5)
})

test('continuing from an account draft persists source series details before opening the next episode',async({page})=>{
  const writes:{revision:number;film:{title:string;series_id?:string;episode_number?:number}}[]=[]
  await page.route('**/api/cinematic/films/drafts/*',async route=>{
    const body=route.request().postDataJSON()
    writes.push(body)
    return route.fulfill({json:{id:draftId(route),revision:writes.length}})
  })
  await page.goto('/app/cinematic')
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await page.getByRole('button',{name:'Continue as next episode'}).click()
  await expect(page.getByLabel('Episode number')).toHaveValue('2')
  expect(writes.length).toBeGreaterThanOrEqual(2)
  expect(writes[1]).toMatchObject({revision:1,film:{title:'The Sea That Stood Still',episode_number:1}})
  expect(writes[1].film.series_id).toBeTruthy()
  const projects=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!))
  expect(projects[0].series_id).toBe(writes[1].film.series_id)
  expect(projects[1].cloud_revision).toBe(2)
})

test('shared series cover uses selected frame and preserves its revision',async({page})=>{
  const artwork='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFWQAAAAASUVORK5CYII='
  let saved:{revision:number;artwork:string}={revision:0,artwork:''}
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',sound:'Wind',seconds:8,frame:'f1',take:'',castIds:[],outfits:{},lines:[],effects:[],recording_edit:{start:0,trim:0},recording:''}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'series-cover',title:'Episode',series_id:'sky-series',series_title:'Sky series',idea:'Walk home',look:'',continuity:'',style:'anime',format:'16:9',shots:[shot]}]))
  })
  await page.route('**/api/cinematic/series/sky-series/cover',route=>{
    if(route.request().method()==='PUT'){
      expect(route.request().postDataJSON()).toMatchObject({revision:0,frame_id:'f1'})
      saved={revision:1,artwork}
    }
    return route.fulfill({json:saved})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Edit series cover'}).click()
  await page.getByRole('button',{name:'Use selected storyboard frame'}).click()
  await expect(page.getByText('Series cover saved.')).toBeVisible()
  await expect(page.getByAltText('Shared series cover',{exact:true})).toBeVisible()
  await page.reload()
  await expect(page.getByAltText('Shared series cover',{exact:true})).toBeVisible()
})

test('authenticated review link opens feedback and supports timestamped comments',async({page})=>{
  const token='a'.repeat(43)
  const comments:{id:string;seconds:number;text:string;name:string;resolved:number;created_at:number}[]=[]
  await page.route('**/api/cinematic/reviews/open',route=>{
    expect(route.request().postDataJSON()).toEqual({token})
    return route.fulfill({json:{title:'Sky guardian',seconds:12,permission:'comment',comments}})
  })
  await page.route('**/api/cinematic/reviews/video',route=>route.fulfill({body:'mock video',contentType:'video/mp4'}))
  await page.route('**/api/cinematic/reviews/comment',route=>{
    const b=route.request().postDataJSON()
    expect(b).toMatchObject({token,seconds:4,text:'Review this handoff'})
    comments.push({id:'c',seconds:b.seconds,text:b.text,name:b.name,resolved:0,created_at:1})
    return route.fulfill({json:comments})
  })
  await page.goto('/app/cinematic#review='+token)
  await expect(page.getByRole('heading',{name:'Sky guardian · Film review'})).toBeVisible()
  await page.getByLabel('Time (seconds)').fill('4')
  await page.getByLabel('Comment',{exact:true}).fill('Review this handoff')
  await page.getByRole('button',{name:'Add comment'}).click()
  await expect(page.getByText('Review this handoff',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'0:04'})).toBeVisible()
})

test('LTX extension quote preserves original shot until an extended take is chosen',async({page})=>{
  let extended=false
  let approved=false
  let saving=false
  let releaseSave:()=>void=()=>{}
  const firstSave=new Promise<void>(resolve=>{releaseSave=resolve})
  await page.route('**/api/cinematic/films/drafts/*',async route=>{
    saving=true
    await firstSave
    return route.fulfill({json:{id:draftId(route),revision:route.request().postDataJSON().revision+1}})
  })
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',sound:'Wind',seconds:6,frame:'f1',take:'source',trim_start:1,trim_end:1,captions:[{start:1,end:3,text:'Stay'}],castIds:[],outfits:{},lines:[],effects:[],recording_edit:{start:0,trim:0},recording:''}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'extension',title:'Extend',idea:'Walk home',look:'',continuity:'',style:'anime',format:'16:9',shots:[shot]}]))
  })
  await page.route('**/api/cinematic/animation/quote',route=>route.fulfill({json:{model:'ltx-2-3-pro',approved:1,models:{'ltx-2-3-pro':{label:'LTX Pro',resolution_supported:true,conflicts:[],durations:[6,8,10],usd:.24,total:.24,native_audio:true}},signature:'quote',credits:5,byok:false,issues:[],prompt:'Walk'}}))
  await page.route('**/api/cinematic/animation/takes',route=>route.fulfill({json:[[
    ...(extended?[{id:'extended',model:'LTX Pro · Extension',created:'2026-12-27',seconds:10,status:'ready',usable:false,can_extend:true,direction:'Continue',end:''}]:[]),
    {id:'source',model:'LTX Pro',created:'2026-12-27',seconds:6,status:'ready',usable:true,direction:'Walk',end:''}]]}))
  await page.route('**/api/cinematic/animation/sample/*',route=>route.fulfill({json:{status:'ready'}}))
  await page.route('**/api/cinematic/animation/sample/*/video',route=>route.fulfill({body:'mock video',contentType:'video/mp4'}))
  await page.route('**/api/cinematic/animation/extend/quote',route=>route.fulfill({json:{signature:'extend-quote',usd:1,credits:20,byok:false,extension:{context:6,length:4}}}))
  await page.route('**/api/cinematic/animation/extend',route=>{
    expect(route.request().postDataJSON()).toMatchObject({signature:'extend-quote',rights_confirmed:true,length:4})
    extended=true;approved=true;return route.fulfill({json:{id:'extended'}})
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Compare models',exact:true}).click()
  await page.getByText('Extend selected take · LTX Pro',{exact:true}).click()
  await page.getByLabel('Continuation instructions').fill('Continue the walk')
  await page.getByRole('button',{name:'Review extension cost'}).click()
  await expect(page.getByLabel('I have permission to send this source video and its audio to LTX.')).toBeVisible()
  await expect.poll(()=>saving).toBeTruthy()
  releaseSave()
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await page.getByLabel('I have permission to send this source video and its audio to LTX.').check()
  await page.getByRole('button',{name:'Approve extension · 20 credits'}).click()
  await expect(page.getByRole('button',{name:'Use extended take · 10s'})).toBeVisible()
  expect(approved).toBeTruthy()
  await expect(page.getByLabel('Shot length')).toHaveValue('6')
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Use extended take · 10s'}).click()
  await expect(page.getByLabel('Shot length')).toHaveValue('10')
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0].shots[0])
  expect(saved).toMatchObject({take:'extended',seconds:10,trim_start:1,trim_end:1,captions:[{start:1,end:3,text:'Stay'}]})
})

test('episode continuation waits for an in-flight first account save',async({page})=>{
  const writes:{revision:number;film:{series_id?:string;episode_number?:number}}[]=[]
  let releaseFirst:()=>void=()=>{}
  const first=new Promise<void>(resolve=>{releaseFirst=resolve})
  await page.route('**/api/cinematic/films/drafts/*',async route=>{
    writes.push(route.request().postDataJSON())
    const revision=writes.length
    if(revision===1)await first
    await route.fulfill({json:{id:draftId(route),revision}})
  })
  await page.goto('/app/cinematic')
  await expect.poll(()=>writes.length).toBe(1)
  await page.getByRole('button',{name:'Continue as next episode'}).click()
  await expect(page.getByRole('button',{name:'Saving previous episode…'})).toBeDisabled()
  releaseFirst()
  await expect(page.getByLabel('Episode number')).toHaveValue('2')
  expect(writes.length).toBeGreaterThanOrEqual(2)
  expect(writes[1].revision).toBe(1)
  expect(writes[1].film.episode_number).toBe(1)
  expect(writes[1].film.series_id).toBeTruthy()
})

test('a rejected source save keeps the original episode open',async({page})=>{
  let writes=0
  await page.route('**/api/cinematic/films/drafts/*',route=>{
    writes++
    if(writes===2)return route.fulfill({status:409,json:{detail:{code:'cinematic_draft_conflict',message:'This account draft changed on another device.'}}})
    return route.fulfill({json:{id:draftId(route),revision:1}})
  })
  await page.goto('/app/cinematic')
  await expect(page.getByText('All changes saved · account autosave')).toBeVisible()
  await page.getByRole('button',{name:'Continue as next episode'}).click()
  await expect(page.getByText('The original episode could not be saved to your account. Resolve the save error and continue again.')).toBeVisible()
  await expect(page.getByLabel('Episode number')).toHaveValue('1')
  await expect(page.getByLabel('Film title')).toHaveValue('The Sea That Stood Still')
  await expect(page.getByRole('button',{name:'Open latest account version'})).toBeVisible()
})

test('bulk duration fitting preserves custom captions after an explicit timing review',async({page})=>{
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',sound:'Wind',seconds:12,trim_start:2,trim_end:2,captions:[{start:9,end:11,text:'Keep this line'}],frame:'',take:'',castIds:[],outfits:{},lines:[],effects:[],recording_edit:{start:0,trim:0},recording:''}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'bulk-fit',title:'Timing',idea:'Walk home',look:'',continuity:'',style:'anime',format:'16:9',shots:[shot,{...shot,seconds:8,captions:[{start:1,end:3,text:'Other line'}]}]}]))
  })
  await page.route('**/api/cinematic/animation/quote',route=>route.fulfill({json:{model:'ltx-2-3-pro',approved:0,models:{'ltx-2-3-pro':{label:'LTX Pro',resolution_supported:true,conflicts:[1],durations:[6,8,10],usd:.4,total:.72,native_audio:true}},signature:'quote',credits:5,byok:false,issues:['Approve a frame'],prompt:'Walk'}}))
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Compare models',exact:true}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:/Fit all shots to/}).click()
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cinematic:session:v1:studio-fixture')!)[0].shots)
  expect(saved[0]).toMatchObject({seconds:10,trim_start:2,trim_end:2})
  expect(saved[0].captions[0].text).toBe('Keep this line')
  expect(saved[0].captions[0].end).toBeLessThanOrEqual(10)
  expect(saved[1].captions[0].text).toBe('Other line')
})

test('AI Director forwards long cinematic pacing and previews the exact runtime',async({page})=>{
  let requested:Record<string,unknown>|undefined
  await page.route('**/api/cinematic/films/director',route=>{
    requested=route.request().postDataJSON()
    return route.fulfill({json:{shots:Array.from({length:8},(_,i)=>({
      action:`Long take ${i+1}`,framing:'Wide',movement:'Slow dolly',sound:'Wind',seconds:15,
      scene:'Journey',start_state:'Standing',end_state:'Standing',castIds:[],lines:[],frame:'',take:'',motion:'',
    }))}})
  })
  await page.goto('/app/cinematic')
  await page.getByText('AI Director · Plan or refine shots',{exact:true}).click()
  await page.getByLabel('Director mode').selectOption('new')
  await page.getByLabel('Target film length').selectOption('120')
  await page.getByLabel('Shot pacing').selectOption('long_takes')
  await page.getByRole('button',{name:'Request AI preview'}).click()
  await expect(page.getByText('Review 8 shots · 120 seconds')).toBeVisible()
  expect(requested).toMatchObject({target_seconds:120,pacing:'long_takes'})
})

test('film screens and editable story suggestions survive reload without rendering', async ({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/cinematic/films/story-review',r=>r.fulfill({json:{
    summary:'Test story',findings:[],opening_line:'A city above the clouds.',
    caption_ideas:[{shot:1,text:'The bell fell silent.'}]
  }}))
  await page.goto('/app/cinematic')
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:'Review story',exact:true}).click()
  await page.getByLabel('Shot 1 caption',{exact:true}).fill('The last bell fell silent.')
  await page.getByText('Apply storytelling suggestions').click()
  await page.getByText('Edit timeline').click()
  await page.getByText('Opening & closing screens · 5s').click()
  await expect(page.getByLabel('Opening line',{exact:true})).toHaveValue('A city above the clouds.')
  await page.getByRole('combobox',{name:'Closing screen',exact:true}).selectOption('plotfinch')
  await expect(page.getByText('Opening & closing screens · 15s')).toBeVisible()
  await page.reload()
  await page.getByText('Edit timeline').click()
  await page.getByText('Opening & closing screens · 15s').click()
  await page.getByText('Shot 1 captions',{exact:true}).click()
  await expect(page.getByRole('textbox',{name:'Caption 1',exact:true})).toHaveValue('The last bell fell silent.')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
})

test('film screens keep newer edits when a delayed preset arrives',async({page})=>{
  let release!:()=>void
  const wait=new Promise<void>(r=>{release=r})
  await page.route('**/api/cinematic/films/screens/preset*',async route=>{
    await wait
    await route.fulfill({json:{opening:null,closing:null}})
  })
  await page.goto('/app/cinematic')
  await page.getByText(/Story pacing ·/).click()
  await expect(page.getByRole('button',{name:'Shots 1–6 · 30s'})).toBeVisible()
  await page.getByText('Edit timeline').click()
  await page.getByText('Opening & closing screens · 0s').click()
  await page.getByRole('combobox',{name:'Opening screen'}).selectOption('card')
  await page.getByRole('button',{name:'Apply preset',exact:true}).click()
  await page.getByLabel('Opening title',{exact:true}).fill('Still writing')
  release()
  await expect(page.getByText('Screens changed while loading. Your edits were kept.')).toBeVisible()
  await expect(page.getByLabel('Opening title',{exact:true})).toHaveValue('Still writing')
})

test('film screens use only owned Studio clips and preserve the chosen length',async({page})=>{
  const clip={width:1280,height:720,duration_s:11.4,public_id:'mine',user_id:user.id,title:'Studio closer'}
  await page.route('**/api/studio/assets?*',r=>r.fulfill({json:{ok:true,assets:[
    clip,{...clip,public_id:'another',user_id:'other',title:'Another account'}
  ]}}))
  await page.goto('/app/cinematic')
  await page.getByText('Edit timeline').click()
  await page.getByText('Opening & closing screens · 0s').click()
  await page.getByRole('combobox',{name:'Closing screen'}).selectOption('library')
  const videos=page.getByLabel('Closing library video')
  await expect(videos.locator('option')).toHaveCount(2)
  await videos.selectOption('mine')
  await expect(page.getByText('Opening & closing screens · 11s')).toBeVisible()
  await page.getByLabel('Closing clip length').fill('6')
  await page.reload()
  await page.getByText('Edit timeline').click()
  await page.getByText('Opening & closing screens · 6s').click()
  await expect(page.getByLabel('Closing clip length')).toHaveValue('6')
})

test('film voices follow saved cast and retain film-specific direction across reloads',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.addInitScript(()=>{
    const key='cinematic:session:v1:studio-fixture'
    if(sessionStorage.getItem(key))return
    const shot={action:'Walk',framing:'Wide',movement:'Hold',seconds:5,sound:'Wind',take:'',castIds:[1],outfits:{},lines:[{speaker:1,text:'Hello',delivery:'calm',speed:1}]}
    sessionStorage.setItem(key,JSON.stringify([{id:'mix',title:'Wind',idea:'Walk home',look:'',continuity:'',format:'9:16',reference_version:'frozen',cast:{channel:'',members:[{id:1,outfit:''}]},shots:[shot,{...shot,recording:'upload:one'}]}]))
  })
  await page.route('**/api/character-profiles**',r=>r.fulfill({json:{profiles:[{id:1,profile_name:'Mage'}]}}))
  await page.route('**/api/cinematic/animation/voice-plan',r=>r.fulfill({json:{speakers:[{id:1,name:'Aster',direction:'Low, calm',kling:true,elevenlabs:true}]}}))
  await page.goto('/app/cinematic')
  const panel=page.getByText(/Character voices · 1 speaking role/)
  await panel.click()
  const direction=page.getByLabel('Aster film voice direction')
  await expect(direction).toHaveAttribute('placeholder','Low, calm')
  await expect(page.getByText(/mixes recordings and native audio/)).toBeVisible()
  await direction.fill('Warm and slow')
  const steady=page.getByLabel(/Steady ElevenLabs delivery/)
  await steady.check()
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('cinematic:session:v1:studio-fixture'))).toContain('"steady_dialogue":true')
  await page.reload()
  await panel.click()
  await expect(direction).toHaveValue('Warm and slow')
  await expect(steady).toBeChecked()
})

test('Wan 2.7 native audio supports linked frames and HD estimates',async({page})=>{
  const model='wan2.7-i2v'
  await page.route('**/api/cinematic/animation/quote',route=>{
    const {film,end_on_next}=route.request().postDataJSON()
    const usd=film.resolution==='1080p'?.75:.50
    return route.fulfill({json:{model,models:{[model]:{label:'Wan 2.7',native_audio:true,
      resolution_supported:true,durations:[5],usd,total:2*usd,conflicts:[]}},approved:2,issues:[],credits:10,
      signature:'fixture',prompt:end_on_next?'Linked ending':'Opening only'}})
  })
  await page.addInitScript(()=>{
    const shot={action:'Fly',framing:'Medium',movement:'Hold',sound:'Wind',seconds:5,lines:[],effects:[],frame:'first',take:'',motion:'',castIds:[],outfits:{}}
    sessionStorage.setItem('cinematic:session:v1:studio-fixture',JSON.stringify([{id:'wan',title:'Flight',idea:'Fly',look:'',continuity:'',style:'',format:'16:9',shots:[shot,{...shot,frame:'last'}]}]))
  })
  await page.goto('/app/cinematic')
  await page.getByRole('button',{name:'Compare models',exact:true}).click()
  await expect(page.getByText('$0.50 this shot')).toBeVisible()
  await page.getByLabel('Render quality').selectOption('1080p')
  await expect(page.getByText('$0.75 this shot')).toBeVisible()
  await page.getByLabel(/End on shot 2/).check()
  await page.getByText('Review motion instructions').click()
  await expect(page.getByText('Linked ending',{exact:true})).toBeVisible()
})
