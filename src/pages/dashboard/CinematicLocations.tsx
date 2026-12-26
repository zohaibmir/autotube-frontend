import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin } from 'lucide-react'
import apiClient from '@api/client'
import { useAuthStore } from '@store/auth'

const path='/api/cinematic/locations'
const blank={world:'', name:'', landmarks:'', light:'', sound:''}
type Draft=typeof blank
type Place=Draft & {id:string; archived:boolean; has_artwork:boolean}
const presets:Draft[]=[
  {world:'Tidebound',name:'Beacon island',landmarks:'Lighthouse on the left, steps down to a tide pool on the right. A blue iron door faces the sea.',light:'Dusk, amber lantern and turquoise spray',sound:'Surf, distant buoy bell'},
  {world:'High city',name:'Skyrail bridge',landmarks:'Silver track runs left to right above a violet skyline. Yellow warning lamps line the rails.',light:'Night, neon reflected on wet steel',sound:'Train hum and wind'},
  {world:'Dragon pass',name:'Temple ruins',landmarks:'Broken arch on the left, three black pillars on the right, a crescent carved in the floor.',light:'Cold moonlight and drifting embers',sound:'Low wind through stone'},
]
const btn='rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50'
const field='mt-1 w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm'
const primary='rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50'
const title=(p:Place)=>[p.world,p.name].filter(Boolean).join(' / ')

export function useLocations(){
  const owner=useAuthStore(s=>s.user?.id)
  return useQuery({queryKey:['locations',owner],enabled:!!owner,retry:false,
    queryFn:async ()=>(await apiClient.get<Place[]>(path)).data})
}

function Art({place}:{place:Place}) {
  const owner=useAuthStore(s=>s.user?.id)
  const art=useQuery({queryKey:['location-art',owner,place.id],enabled:place.has_artwork,
    queryFn:()=>loadArt(place.id),staleTime:Infinity,retry:false})
  if(art.isError)return <button className={btn} onClick={()=>art.refetch()}>Retry artwork</button>
  return art.data?<img src={art.data} alt={place.name} className="h-full w-full object-contain"/>:
    <div className="grid h-full place-items-center bg-gradient-to-br from-slate-800 to-teal-800 text-white"><MapPin aria-hidden/></div>
}
async function loadArt(id:string){
  return (await apiClient.get<{artwork:string}>(path+'/'+id+'/artwork')).data.artwork
}

export function LocationLibrary({value,choose,style='',look=''}:{value:string;choose:(id:string)=>void;style?:string;look?:string}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const key=['locations',owner]
  const {data=[],isError,isLoading,refetch}=useLocations()
  const [open,setOpen]=useState(false)
  const [draft,setDraft]=useState<Draft>()
  const [art,setArt]=useState('')
  const [busy,setBusy]=useState(false)
  const [painting,setPainting]=useState(false)
  const [error,setError]=useState('')
  const [search,setSearch]=useState('')
  const [world,setWorld]=useState('')
  const [archive,setArchive]=useState(false)
  const selected=data.find(p=>p.id===value)
  const visible=data.filter(p=>p.archived===archive&&(!world||world===p.world)&&title(p).toLowerCase().includes(search.trim().toLowerCase()))
  async function run(action:()=>Promise<void>){
    setBusy(true);setError('')
    try {await action()} catch(e){
      const detail=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
      setError(typeof detail==='string'?detail:'Could not complete the change. Check the connection and try again.')
    } finally {setBusy(false)}
  }
  function create(p:Draft=blank,image=''){
    setDraft({...p});setArt(image);setError('')
  }
  async function save(){
    const {data:place}=await apiClient.post<Place>(path,{...draft,artwork:art})
    cache.setQueryData<Place[]>(key,(old=[])=>[place,...old])
    if(art)cache.setQueryData(['location-art',owner,place.id],art)
    setDraft(undefined);setSearch('');setWorld('');setArchive(false)
    void cache.invalidateQueries({queryKey:key})
  }
  async function upload(file:File){
    if(!['image/jpeg','image/png'].includes(file.type)||file.size>2_000_000){
      setError('Use a JPEG or PNG under 2 MB.');return
    }
    const reader=new FileReader()
    const url=await new Promise<string>((resolve,reject)=>{
      reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file)
    })
    const test=new Image();test.src=url;await test.decode()
    setArt(url)
  }
  async function paint(){
    if(!draft||!confirm('This requests one AI image and may use credits. Continue?'))return
    const {name,world,landmarks,light}=draft
    setPainting(true)
    try {setArt((await apiClient.post<{artwork:string}>(path+'/artwork',{name,world,landmarks,light,style,look})).data.artwork)}
    finally {setPainting(false)}
  }
  return <section className="app-surface space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">World &amp; locations</h2>
      <button className={btn} disabled={busy||!!draft} onClick={()=>setOpen(!open)}>{open?'Close locations':'Location library'}</button>
    </div>
    {selected?<div className="flex flex-wrap items-center gap-3">
      <div className="h-16 w-24 overflow-hidden rounded-lg"><Art place={selected}/></div>
      <div className="min-w-40 flex-1"><small>Film default</small><p className="font-medium">{title(selected)}</p>{selected.light}</div>
      <button className={btn} onClick={()=>choose('')}>Clear default</button>
    </div>:<p className="text-neutral-600">{value?'Checking saved location…':'Set the film location once. Change it only in shots that move elsewhere.'}</p>}
    {isError?<button className={btn} onClick={()=>refetch()}>Retry loading locations</button>:isLoading?<p>Loading locations…</p>:open&&
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {draft?<form className="space-y-3 rounded-xl bg-neutral-50 p-4" onSubmit={e=>{e.preventDefault();void run(save)}}>
          <p>Save a new place or variation. Existing shots will keep their original setting.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>World or series<input className={field} list="worlds" maxLength={100} value={draft.world} onChange={e=>setDraft({...draft,world:e.target.value})}/></label>
            <label>Location name<input className={field} required maxLength={100} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
            <label className="sm:col-span-2">Fixed landmarks<textarea className={field} required maxLength={1600} placeholder="What stays in the same position across camera angles?" value={draft.landmarks} onChange={e=>setDraft({...draft,landmarks:e.target.value})}/></label>
            <label>Light and weather<input className={field} maxLength={300} value={draft.light} onChange={e=>setDraft({...draft,light:e.target.value})}/></label>
            <label>Ambient sound<input className={field} maxLength={300} value={draft.sound} onChange={e=>setDraft({...draft,sound:e.target.value})}/></label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <button type="button" className={btn} disabled={!draft.name.trim()||!draft.landmarks.trim()} onClick={()=>void run(paint)}>{painting?'Generating…':art?'Generate again':'Generate artwork'}</button>
            <label className="min-w-0 flex-1">Or upload a reference · JPEG or PNG under 2 MB<input type="file" className={field} accept="image/jpeg,image/png" onChange={e=>{const f=e.target.files?.[0];if(f)void run(()=>upload(f));e.target.value=''}}/></label>
          </div>
          <p className="text-xs text-neutral-600">Generated artwork is an empty wide plate in the film's render style, so every shot shares the same landmarks.</p>
          {art&&<><img className="max-h-44" alt="Location preview" src={art}/><button type="button" className={btn} onClick={()=>setArt('')}>Remove image</button></>}
          <div className="flex gap-2"><button className={primary} disabled={!draft.name.trim()||!draft.landmarks.trim()}>Save location</button>
            <button type="button" className={btn} onClick={()=>{setDraft(undefined);setError('')}}>Cancel</button></div>
        </form>:<>
          <div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>create()}>+ New location</button>
            {presets.map(p=><button key={p.name} className={btn} onClick={()=>create(p)}>{p.name}</button>)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Search locations" placeholder="Search locations" className={btn+' min-w-0 flex-1'} value={search} onChange={e=>setSearch(e.target.value)}/>
            <select aria-label="Filter by world" className={btn+' max-w-full'} value={world} onChange={e=>setWorld(e.target.value)}>
              <option value="">All worlds</option>{[...new Set(data.map(p=>p.world).filter(Boolean))].map(w=><option key={w}>{w}</option>)}
            </select>
            <label><input type="checkbox" checked={archive} onChange={e=>setArchive(e.target.checked)}/> Archived</label>
          </div>
          {!visible.length&&<p>{data.length?'No matching locations.':'Choose a starting place above or build your own.'}</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map(p=><article key={p.id} className="min-w-0 space-y-2 overflow-hidden rounded-xl border p-3 break-words">
              <div className="h-32 overflow-hidden rounded-lg bg-neutral-100"><Art place={p}/></div>
              <small>{p.world||'Standalone'}</small><h3 className="font-semibold">{p.name}</h3>
              <p>{p.landmarks}</p><p className="text-neutral-600">{[p.light,p.sound].filter(Boolean).join(' · ')}</p>
              <div className="flex flex-wrap gap-2">
                {!archive&&<button className={primary} disabled={value===p.id} onClick={()=>{choose(p.id);setOpen(false)}}>{value===p.id?'Film default':'Use for film'}</button>}
                <button className={btn} onClick={()=>run(async()=>create({world:p.world,name:p.name+' · variation',landmarks:p.landmarks,light:p.light,sound:p.sound},p.has_artwork?await loadArt(p.id):''))}>Make variation</button>
                <button className={btn} onClick={()=>run(async()=>{
                  await apiClient.put(path+'/'+p.id+'/archive',null,{params:{archived:!archive}})
                  await refetch()
                })}>{archive?'Restore':'Archive'}</button>
              </div>
            </article>)}
          </div>
        </>}
        <datalist id="worlds">{[...new Set(data.map(p=>p.world))].map(w=><option key={w}>{w}</option>)}</datalist>
        {error&&<p role="alert">{error}</p>}
      </fieldset>}
  </section>
}

export function ShotLocation({film,value,change}:{film:string;value:string;change:(id:string)=>void}){
  const {data=[]}=useLocations()
  const id=value||film
  const p=data.find(item=>item.id===id)
  if(!data.length&&!id)return null
  return <div className="space-y-2">
    <label className="block">Shot location<select className={field} value={value} onChange={e=>change(e.target.value)}>
      <option value="">Film default · {data.find(item=>item.id===film)?.name||'Unset'}</option>
      <option value="none">No location reference</option>
      {data.filter(item=>!item.archived||item.id===value).map(item=><option key={item.id} value={item.id}>{title(item)}</option>)}
    </select></label>
    {p?<div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
      {p.has_artwork&&<div className="h-28"><Art place={p}/></div>}
      <p>{p.landmarks}</p><p>{[p.light,p.sound].filter(Boolean).join(' · ')}</p>
    </div>:id&&id!=='none'?<p>Saved location unavailable.</p>:null}
  </div>
}
