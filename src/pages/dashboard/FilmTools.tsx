import { useState, useRef, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '@api/client'
import { useAuthStore } from '@store/auth'
import { useLibrary } from './CinematicCast'
import type { Project } from './CinematicPage'

type Version = {id:string;title:string;created_at:string;channel_slug:string}
type Board = Project['shots']
const path='/api/cinematic/films'
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50'
const primary='rounded-lg bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50'
function message(e:unknown){
  const detail=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
  return typeof detail==='string'?detail:'Unable to complete the request. Your local draft is unchanged.'
}

export function Checkpoints({film,open}:{film:Project;open:(p:Project)=>void}){
  const owner=useAuthStore(s=>s.user?.id)
  const key=['cinematic-films',owner]
  const cache=useQueryClient()
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const [visible,show]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [saved,setSaved]=useState<Project>()
  const [search,filter]=useState('')
  const history=useQuery({queryKey:key,enabled:visible,retry:false,
    queryFn:async()=>(await apiClient.get<Version[]>(path)).data})
  async function request(version?:Version){
    setBusy(true);setError('')
    try {
      if(version){
        const {data}=await apiClient.get<Project>(path+'/'+version.id)
        if(!data.shots?.length)throw Error()
        if(mounted.current)open({...data,title:version.title+' · restored'})
      } else {
        const {data}=await apiClient.post<Version>(path,film)
        if(!data.id)throw Error()
        setSaved(film)
        void cache.invalidateQueries({queryKey:key})
      }
    } catch(e){setError(message(e))}
    finally {setBusy(false)}
  }
  return <section className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <button className={primary} disabled={busy||saved===film} onClick={()=>request()}>{saved===film?'Saved to account':'Save to account'}</button>
      <button className={button} aria-expanded={visible} onClick={()=>show(!visible)}>Saved versions</button>
      <span className="text-xs text-neutral-600">Each save keeps a separate copy of the storyboard.</span>
    </div>
    {error&&<p role="alert">{error}</p>}
    {visible&&<div className="app-surface space-y-3 p-4">
      <input className={button+' w-full'} aria-label="Find saved film" placeholder="Find by film or channel" value={search} onChange={e=>filter(e.target.value)}/>
      {history.isError?<button onClick={()=>history.refetch()}>Retry loading saved versions</button>:history.isLoading?<p>Loading versions…</p>:
        <div className="max-h-60 overflow-auto">
          {!history.data?.length&&<p>Save your first version to reopen it on another device.</p>}
          {history.data?.filter(v=>(v.title+' '+v.channel_slug).toLowerCase().includes(search.trim().toLowerCase())).map(v=>
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
              <div><strong>{v.title}</strong><p className="text-xs">{v.channel_slug||'Personal'} · {new Date(v.created_at).toLocaleString()}</p></div>
              <button className={button} disabled={busy} onClick={()=>request(v)}>Open as copy</button>
            </div>)}
        </div>}
    </div>}
  </section>
}

export function Director({film,open}:{film:Project;open:(p:Project)=>void}){
  const [mode,setMode]=useState(film.shots.some(s=>s.action.trim())?'refine':'new')
  const [count,setCount]=useState(6)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [preview,setPreview]=useState<{base:Project;shots:Board;refine:boolean}>()
  const [skip,setSkip]=useState<number[]>([])
  const library=useLibrary(film.cast?.channel??'')
  const refine=mode!=='new'
  const stale=preview&&preview.base!==film
  async function direct(){
    setBusy(true);setError('')
    try {
      const {data}=await apiClient.post<{shots:Board}>(path+'/director',{film,mode,count},{timeout:120000})
      if(!data.shots?.length)throw Error()
      setPreview({base:film,shots:data.shots,refine});setSkip([])
    } catch(e){setError(message(e))}
    finally {setBusy(false)}
  }
  return <details className="rounded-xl border border-amber-200 bg-amber-50 p-4">
    <summary className="cursor-pointer font-semibold">AI Director · Plan or refine shots</summary>
    {!preview?<fieldset disabled={busy} className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        <select className={button+' bg-white'} aria-label="Director mode" value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="refine">Refine existing shots</option><option value="camera">AI Cinematographer · Camera only</option><option value="new">New sequence from idea</option>
        </select>
        {!refine&&<select className={button+' bg-white'} aria-label="Sequence length" value={count} onChange={e=>setCount(Number(e.target.value))}>
          {[3,6,12].map(n=><option key={n} value={n}>{n} shots</option>)}
        </select>}
      </div>
      <p>{mode==='camera'?'Review angles, camera movement and continuity across cuts. Visual changes require fresh frame approval.':refine?'Keep timing, cast, locations and outfits. Review changes shot by shot.':'Use the story idea, film cast, default outfits and location to plan a new sequence.'}</p>
      <p className="text-xs">Uses your AI writing model and may cost credits. No images or videos will be generated.</p>
      {!film.idea.trim()&&<p>Add a story idea above to begin.</p>}
      {refine&&film.shots.length>12&&<p>Refinement supports up to 12 shots.</p>}
      <button disabled={!film.idea.trim()||(refine&&film.shots.length>12)} className={primary} onClick={direct}>{busy?'Planning shots…':'Request AI preview'}</button>
    </fieldset>:<>
      <p className="my-3 font-medium">Review {preview.shots.length} shots · {preview.shots.reduce((sum,s)=>sum+s.seconds,0)} seconds</p>
      {stale&&<p role="alert">Your draft changed. Discard this preview to plan again.</p>}
      <div className="max-h-96 space-y-2 overflow-auto">
        {preview.shots.map((s,i)=><div key={i} className="space-y-1 rounded-lg bg-white p-3">
          <label className="font-medium">{preview.refine&&<input type="checkbox" className="mr-2" checked={!skip.includes(i)} onChange={e=>setSkip(e.target.checked?skip.filter(n=>n!==i):[...skip,i])}/>}Shot {i+1} · {s.seconds}s</label>
          {preview.refine&&<p className="text-xs text-neutral-600">Current · {mode==='camera'?[preview.base.shots[i].framing,preview.base.shots[i].movement].join(' · '):preview.base.shots[i].action}</p>}
          <p>{s.action}</p><p className="text-xs">{s.framing} · {s.movement} · {s.sound}</p>
          {s.castIds?.length>0&&<p className="text-xs">Cast · {s.castIds.map(id=>library.data?.find(p=>p.id===id)?.profile_name||'Unknown').join(', ')}</p>}
          {s.lines?.map((l,n)=><p key={n} className="text-xs italic">{library.data?.find(p=>p.id===l.speaker)?.profile_name||'Speaker'}: “{l.text}”</p>)}
        </div>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={primary} disabled={stale||skip.length===preview.shots.length} onClick={()=>open({...film,title:(film.title||'Untitled film')+' · director cut',
          shots:preview.shots.map((s,i)=>skip.includes(i)?film.shots[i]:s)})}>Use in new draft</button>
        <button className={button} onClick={()=>setPreview(undefined)}>Discard preview</button>
      </div>
    </>}
    {error&&<p role="alert">{error}</p>}
  </details>
}
