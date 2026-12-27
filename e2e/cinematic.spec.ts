import { expect, test } from '@playwright/test'
const user = { id: 'studio-fixture', user_id: 'studio-fixture', plan: 'studio', role: 'user', email: 'tester@example.invalid' }
test.beforeEach(async ({ page }) => {
  await page.addInitScript(account => {
    localStorage.setItem('vidora_access_token', 'fixture-token')
    localStorage.setItem('vidora_refresh_token', 'fixture-refresh')
    localStorage.setItem('vidora_user', JSON.stringify(account))
  }, user)
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/cinematic/animation/progress')) return route.fulfill({json:{
      shots:route.request().postDataJSON().shots.map((s:{take:string;frame:string})=>({approved:!!s.frame,selected:!!s.take,available:!!s.take,active:false,failed:false}))
    }})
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
  await page.evaluate(()=>localStorage.removeItem('cinematic:v1:studio-fixture'))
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
  await page.route('**/api/cinematic/frames/**',route=>{
    const req=route.request()
    if(req.url().endsWith('/review')){
      const shots=req.postDataJSON().shots.map((s:{frame:string},i:number)=>({
        signature:'sig',labels:['Guardian identity'],takes:i===0?takes:[],approved:takes.includes(s.frame),
      }))
      return route.fulfill({json:{shots,credits:2,byok:false}})
    }
    if(req.url().endsWith('/generate')){
      const id='take'+takes.length
      takes.unshift(id)
      return route.fulfill({json:{id}})
    }
    return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')})
  })
  await page.goto('/app/cinematic')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('Review artwork')
  await expect(page.getByText('Reference images · Guardian identity')).toBeVisible()
  expect(takes).toHaveLength(0)
  page.on('dialog',d=>d.accept())
  await click('Generate frame · 2 credits')
  await expect(page.getByAltText('Selected frame')).toBeVisible()
  await click('Approve frame')
  await expect(page.getByText('1 of 6 approved')).toBeVisible()
  await click('Generate another · 2 credits')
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
  const models={'MiniMax-H3':{label:'MiniMax H3 · 768p',usd:0.4,total:2.4,conflicts:[],durations:[5]},
    'ltx-2-3-pro':{label:'LTX Pro',durations:[6,8,10],conflicts:[1,2,3,4,5,6]}}
  await page.route('**/api/cinematic/animation/preferences',route=>{
    if(route.request().method()==='PUT')model=route.request().postDataJSON().model
    return route.fulfill({json:{model,models,default:'MiniMax-H3'}})
  })
  await page.route('**/api/settings/script-model',route=>route.fulfill({json:{choices:[],allowed:false}}))
  await page.goto('/app/settings')
  await page.getByRole('tab',{name:'Preferences',exact:true}).click()
  await page.getByLabel('Cinematic Studio default').selectOption('MiniMax-H3')
  await expect(page.getByText('Default saved.')).toBeVisible()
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
  page.once('dialog',dialog=>dialog.dismiss())
  await page.getByText('Test shot 1 · 4 credits').click()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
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
    localStorage.setItem('cinematic:v1:studio-fixture', JSON.stringify([{
      id:'film', title:'A little light', idea:'A fox and a light', look:'', continuity:'', format:'16:9', shots:[shot],
    }]))
  })
  await page.route('**/api/channels', r => r.fulfill({json:{channels:[{slug:'film-channel',name:'Film channel'}]}}))
  await page.route('**/api/cinematic/animation/exports', r => r.fulfill({json:{id:'job',status:'ready',progress:100}}))
  await page.route('**/api/cinematic/animation/exports/job/video', r => r.fulfill({contentType:'video/mp4',body:media}))
  await page.route('**/api/cinematic/animation/exports/job/library', r => r.fulfill({json:{asset:{public_id:'film-asset'},existing:false}}))
  let cover = ''
  let coverSaves = 0
  let artRequests = 0
  const publications: Record<string, unknown>[] = []
  let published = false
  const asset = {public_id:'film-asset',title:'A little light',description:'Original',tags:[],status:'ready',
    channel_slug:'film-channel',updated_at:'2026-01-01',created_at:'2026-01-01',kind:'video'}
  await page.route('**/api/studio/assets/film-asset**', r => {
    const path = new URL(r.request().url()).pathname
    const method = r.request().method()
    const headers = {'access-control-allow-origin':'*'}
    if (path.endsWith('/preview-url')) return r.fulfill({json:{url:'/api/studio/assets/film-asset/file?token=test',
      ...(cover ? {thumbnail_url:'/api/studio/assets/film-asset/thumbnail?token=test'} : {})}, headers})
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
    return r.fulfill({json:{ok:true,asset,publications:published ? [{
      status:'published',external_id:'video-id',last_error:'Video uploaded, but YouTube did not confirm the thumbnail.',
    }] : []},headers})
  })
  await page.route('**/api/cinematic/frames/thumbnail/review', r =>
    r.fulfill({json:{signature:'art-quote',credits:2,byok:false,quality:'high',takes:[]}}))
  await page.route('**/api/cinematic/frames/thumbnail/generate', r => {
    artRequests++
    expect(r.request().postDataJSON()).toMatchObject({signature:'art-quote',direction:'Warm forest'})
    return r.fulfill({json:{id:'art'}})
  })
  await page.route('**/api/cinematic/frames/art', r =>
    r.fulfill({body:Buffer.from(cover.split(',')[1], 'base64'),contentType:'image/jpeg'}))

  await page.goto('/app/cinematic')
  await page.getByText('Edit timeline').click()
  await page.getByRole('button',{name:'Preview film · No credits'}).click()
  await page.getByText('Publish this film to YouTube or social').click()
  await page.getByRole('checkbox',{name:/I hold the rights/}).check()
  await page.getByRole('button',{name:'Add to library'}).click()
  await page.getByRole('button',{name:'Create cover and review YouTube upload'}).click()
  const drawer = page.getByRole('dialog')
  await drawer.getByLabel('Description').fill('A fox follows a little light.')
  await drawer.getByText('Create cover',{exact:true}).click()
  await expect.poll(() => drawer.locator('video').evaluate((node:HTMLVideoElement) => node.readyState)).toBeGreaterThanOrEqual(2)
  await drawer.getByRole('button',{name:'Use current frame'}).click()
  await drawer.getByRole('button',{name:'Save cover for upload'}).click()
  await expect(drawer.getByRole('button',{name:'Cover saved'})).toBeVisible()
  expect(cover).toMatch(/^data:image\/jpeg;base64,/)
  await drawer.getByLabel('Artwork direction (optional)').fill('Warm forest')
  await drawer.getByRole('button',{name:'Review AI artwork cost'}).click()
  await expect(drawer.getByText('One high-quality image · 2 credits.')).toBeVisible()
  expect(artRequests).toBe(0)
  await drawer.getByRole('button',{name:'Generate AI artwork · 2 credits'}).click()
  await expect(drawer.getByRole('button',{name:'AI artwork',exact:true})).toBeVisible()
  expect(coverSaves).toBe(1)
  await drawer.getByRole('button',{name:'Save cover for upload'}).click()
  await expect.poll(() => coverSaves).toBe(2)
  await drawer.getByLabel('Upload your own cover (JPEG or PNG)').setInputFiles({
    name:'cover.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),
  })
  await expect(page.getByText('Cover saved for upload',{exact:true})).toBeVisible()
  await expect(drawer.getByLabel('Description')).toHaveValue('A fox follows a little light.')
  await drawer.getByLabel('YouTube audience').selectOption('not-kids')
  expect(publications).toHaveLength(0)
  await drawer.getByRole('button',{name:'Publish now'}).click()
  await expect.poll(() => publications.length).toBe(1)
  expect(publications[0]).toMatchObject({description:'A fox follows a little light.',made_for_kids:false,channel_slug:'film-channel'})
  await expect(drawer.getByText('Video uploaded, but YouTube did not confirm the thumbnail.')).toBeVisible()
})

test('mobile timeline saves audio and transitions and invalidates a changed mix',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/auth/me',r=>r.fulfill({json:{...user,role:'admin'}}))
  await page.addInitScript(()=>{
    const key='cinematic:v1:studio-fixture'
    const shot={action:'Walk',framing:'Wide',movement:'Hold',seconds:5,sound:'Wind',take:'selected',castIds:[],outfits:{}}
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify([{id:'mix',title:'Wind',idea:'',look:'',continuity:'',format:'9:16',shots:[shot,shot]}]))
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
  await page.getByLabel('Keep original take audio').uncheck()
  await expect(page.getByRole('link',{name:'Download final mix'})).toHaveCount(0)
  await page.getByText('Preview film · No credits').click()
  await expect(page.getByRole('link',{name:'Download final mix'})).toBeVisible()
  expect(modes).toEqual([true,false])
  expect(uploads).toBe(1)
  await page.getByLabel('Music level').press('ArrowRight')
  await expect(page.getByRole('link',{name:'Download final mix'})).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
})

test('cinematic specialist previews, dialogue and batch approvals',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/auth/me',r=>r.fulfill({json:{...user,role:'admin'}}))
  await page.addInitScript(()=>{
    const shot={action:'Walk',framing:'Wide',movement:'Hold',seconds:5,sound:'Wind',take:'',castIds:[1],outfits:{}}
    localStorage.setItem('cinematic:v1:studio-fixture',JSON.stringify([{id:'mix',title:'Wind',idea:'Walk home',look:'',continuity:'',format:'9:16',cast:{channel:'',members:[{id:1,outfit:''}]},shots:[shot]}]))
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
  await page.getByLabel('Line 1',{exact:true}).fill('Hello')
  await page.getByRole('combobox',{name:'Delivery'}).selectOption('dramatic')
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
    localStorage.setItem('cinematic:v1:studio-fixture',JSON.stringify([{id:'guide',title:'Wind',idea:'Walk home',look:'',continuity:'',format:'9:16',shots:[shot,shot]}]))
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
  await guide.getByText(/Review opening frame/).click()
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
    {id:'job',status:'waiting',model:'MiniMax',seconds:5,created:'2026-12-18T10:00:00Z'}])}))
  await page.route(base+'sample/job/cancel',r=>{cancelled=true;return r.fulfill({json:{status:'cancelled'}})})
  await page.goto('/app/cinematic')
  await page.getByText('Compare models').click()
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
