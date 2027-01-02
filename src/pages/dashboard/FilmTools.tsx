import { useState, useRef, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient, {accountRequest} from '@api/client'
import { useAuthStore } from '@store/auth'
import { useLibrary } from './CinematicCast'
import type { Project } from './CinematicPage'
import {filmContentKey,sameFilmContent,sameFilmCreativeContent} from './filmInputs'
import {download} from './FilmHandoff'
import {useCinematicFilmLimit} from './AnimationPanel'

type Version = {id:string;title:string;created_at:string;channel_slug:string}
type Board = Project['shots']
const path='/api/cinematic/films'
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50'
const primary='rounded-lg bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50'
function message(e:unknown){
  const detail=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
  if(typeof detail==='string')return detail
  if(detail&&typeof detail==='object'&&'message' in detail&&typeof detail.message==='string')return detail.message
  if(e instanceof Error && !('response' in e))return e.message
  return 'Unable to complete the request. Your local draft is unchanged.'
}

function draftConflict(error:unknown){
  const response=(error as {response?:{status?:number;data?:{detail?:unknown}}}).response
  if(response?.status!==409)return false
  const detail=response.data?.detail
  return typeof detail==='string'?detail.startsWith('This account draft changed on another device.'):
    !!detail&&typeof detail==='object'&&'code' in detail&&detail.code==='cinematic_draft_conflict'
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
      <button className={primary} disabled={busy||sameFilmContent(saved,film)} onClick={()=>request()}>{sameFilmContent(saved,film)?'Saved to account':'Save to account'}</button>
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

type LiveDraft = {id:string;title:string;revision:number;updated_at:string;series_id?:string;series_title?:string;episode_number?:number}

export function AccountDraft({film,autoSave=false,saved,revision,open,duplicate,flushRef}:{film:Project;autoSave?:boolean;saved?:(film:Project)=>void;revision:(value:number)=>void;open:(film:Project)=>void;duplicate:()=>void;flushRef?:React.MutableRefObject<((film:Project)=>Promise<boolean>)|null>}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const key=['cinematic-account-drafts',owner]
  const [visible,show]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [conflict,setConflict]=useState(false)
  const mounted=useRef(true)
  const lastSaved=useRef('')
  const lastRevision=useRef(film.cloud_revision??0)
  const pending=useRef<Promise<boolean>|null>(null)
  const failedContent=useRef('')
  const latest=useRef({film,revision,open})
  latest.current={film,revision,open}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  const currentRevision=film.cloud_revision
  const content=filmContentKey(film)
  const drafts=useQuery({queryKey:key,enabled:visible,retry:false,queryFn:async()=>(await apiClient.get<LiveDraft[]>(path+'/drafts',accountRequest(owner))).data})
  async function write(current:Project):Promise<boolean>{
    const {cloud_revision:_,...snapshot}=current
    setBusy(true);setError('');setConflict(false)
    try{
      const {data}=await apiClient.put<{id:string;revision:number}>(path+'/drafts/'+current.id,{film:snapshot,revision:lastRevision.current},accountRequest(owner))
      if(!data||data.id!==current.id||!Number.isInteger(data.revision)||data.revision!==lastRevision.current+1){
        throw new Error('The account save could not be confirmed. Your edits are kept. Refresh account drafts before retrying.')
      }
      lastRevision.current=data.revision
      if(!mounted.current)return false
      lastSaved.current=filmContentKey(current)
      failedContent.current=''
      latest.current.revision(data.revision)
      saved?.(current)
      void cache.invalidateQueries({queryKey:key})
      return true
    }catch(e){if(mounted.current){failedContent.current=filmContentKey(current);setError(message(e));setConflict(draftConflict(e))}return false}
    finally{if(mounted.current)setBusy(false)}
  }
  function saveAccount(snapshot=latest.current.film){
    if(pending.current)return pending.current
    const request=write(snapshot)
    pending.current=request
    void request.finally(()=>{if(pending.current===request)pending.current=null})
    return request
  }
  useEffect(()=>{
    if(!flushRef)return
    flushRef.current=async(snapshot)=>{
      if(pending.current&&!(await pending.current))return false
      if(!mounted.current||conflict)return false
      if(!autoSave&&lastRevision.current===0&&snapshot.cloud_revision==null)return true
      if(lastSaved.current===filmContentKey(snapshot))return true
      return saveAccount(snapshot)
    }
    return ()=>{flushRef.current=null}
  },[flushRef,conflict,autoSave])
  useEffect(()=>{
    if((!autoSave&&currentRevision==null)||busy||conflict||(error&&failedContent.current===content)||lastSaved.current===content)return
    const timer=setTimeout(()=>void saveAccount(),1000)
    return ()=>clearTimeout(timer)
  },[content,currentRevision,busy,error,conflict,autoSave])
  async function restore(id:string){
    if(!confirm('Open the account version? Save a copy first if you want to keep different local edits.'))return
    const before=latest.current.film
    setBusy(true);setError('')
    try{
      const {data}=await apiClient.get<{id:Project["id"];revision:number;film:Project}>(path+'/drafts/'+id,accountRequest(owner))
      if(!mounted.current)return
      if(!data?.film?.shots?.length||!Number.isInteger(data.revision)||data.revision<1||data.id!==id){
        throw new Error('The account draft could not be verified. Your current edits are kept.')
      }
      if(!sameFilmContent(before,latest.current.film)){
        setError('Your draft changed while opening the account version. Your edits are kept; try again.')
        return
      }
      const restored={...data.film,id:data.id,cloud_revision:data.revision}
      lastRevision.current=data.revision
      lastSaved.current=filmContentKey(restored)
      failedContent.current=''
      setConflict(false)
      latest.current.open(restored)
      saved?.(restored)
    }catch(e){if(mounted.current)setError(message(e))}
    finally{if(mounted.current)setBusy(false)}
  }
  return <section aria-label="Account draft" className="space-y-2">
    <div className="flex flex-wrap gap-2 items-center">
      <button className={button} disabled={busy||conflict} onClick={()=>void saveAccount()}>{busy?'Saving account draft…':autoSave||currentRevision!=null?'Save account draft':'Enable account autosave'}</button>
      <button className={button} aria-expanded={visible} onClick={()=>show(!visible)}>Account drafts</button>
      <span role="status" className="text-xs text-neutral-600">{busy?'Saving changes to your account…':error?'Account save needs attention; your current edits are kept.':autoSave||currentRevision!=null?(lastSaved.current===content?'All changes saved · account autosave':'Account autosave enabled · changes pending'):'Save editable drafts across devices.'}</span>
    </div>
    {error&&<p role="alert" className="text-xs text-amber-900">{error}</p>}
    <button className={button} onClick={()=>download(new Blob([JSON.stringify(film)],{type:'application/json'}),'cinematic-draft-recovery.json')}>Download draft recovery copy</button>
    {error&&<div className="flex gap-2 flex-wrap">{conflict&&<button className={button} disabled={busy} onClick={()=>restore(film.id)}>Open latest account version</button>}<button className={button} onClick={duplicate}>Keep local edits as new film</button></div>}
    {visible&&<div className="app-surface space-y-2 p-3">
      {drafts.isError?<button className={button} onClick={()=>drafts.refetch()}>Retry account drafts</button>:drafts.isLoading?<p>Loading account drafts…</p>:
      (Array.isArray(drafts.data)?[...drafts.data].sort((a,b)=>(a.series_title??'').localeCompare(b.series_title??'')||(a.episode_number??1)-(b.episode_number??1)):[]).map(draft=><div key={draft.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2"><span>{draft.series_id&&<span className="block text-xs text-neutral-600">{draft.series_title} · Episode {draft.episode_number??1}</span>}{draft.title}</span><button className={button} disabled={busy} onClick={()=>restore(draft.id)}>Open account draft</button></div>)}
      {drafts.data?.length===0&&<p className="text-xs">No account drafts saved yet.</p>}
    </div>}
  </section>
}

export function FilmBible({film,apply}:{film:Project;apply:(version:string)=>void}){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [summary,setSummary]=useState<{characters:string[];locations:string[];props?:string[]}>()
  const selection=JSON.stringify([film.cast,film.location,...film.shots.map(s=>[s.location,s.prop_ids??[]])])
  const latest=useRef(selection)
  latest.current=selection
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  async function capture(){
    if(film.reference_version&&!confirm('Refresh the Film Bible from the current library? Changed references may require new artwork approval.'))return
    const before=latest.current
    setBusy(true);setError('')
    try{
      const {data}=await apiClient.post<{id:string;characters:string[];locations:string[];props?:string[]}>('/api/cinematic/frames/references/save',film)
      if(!mounted.current)return
      if(before!==latest.current){setError('The cast, locations or props changed while saving. Review the current selection and save again.');return}
      setSummary(data);apply(data.id)
    }catch(e){if(mounted.current)setError(message(e))}
    finally{if(mounted.current)setBusy(false)}
  }
  return <section className="app-surface rounded-xl p-4 space-y-3" aria-label="Film Bible">
    <div className="flex flex-wrap justify-between items-center gap-2">
      <div><h2 className="font-semibold">Film Bible</h2><p className="text-xs text-neutral-600">{film.reference_version?'Reference version saved':'Freeze the cast, wardrobe, locations, props and dialogue voices for this film.'}</p></div>
      <button className={primary} disabled={busy} onClick={capture}>{busy?'Saving references…':film.reference_version?'Refresh references':'Save reference version'}</button>
    </div>
    {summary&&<p className="text-xs text-neutral-600">Cast: {summary.characters.join(', ')||'None'} · Locations: {summary.locations.join(', ')||'None'}{summary.props?.length?' · Props: '+summary.props.join(', '):''}</p>}
    {film.reference_version&&<p className="text-xs text-neutral-600">Storyboard and dialogue use this saved version. Refresh deliberately after changing library assets or adding cast, locations or props. Existing approvals are checked against the selected reference version.</p>}
    {error&&<p role="alert">{error}</p>}
  </section>
}

export function Director({film,open}:{film:Project;open:(p:Project)=>void}){
  const chapterLimit=useCinematicFilmLimit()
  const [mode,setMode]=useState(film.shots.some(s=>s.action.trim())?'refine':'new')
  const [count,setCount]=useState(6)
  const [target,setTarget]=useState<number|undefined>()
  const [pacing,setPacing]=useState<"balanced"|"long_takes"|"quick_cuts">("balanced")
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [preview,setPreview]=useState<{base:Project;shots:Board;refine:boolean;warnings?:string[]}>()
  const [skip,setSkip]=useState<number[]>([])
  const library=useLibrary(film.cast?.channel??'')
  const refine=mode!=='new'
  const stale=preview&&!sameFilmCreativeContent(preview.base,film)
  async function direct(){
    setBusy(true);setError('')
    try {
      const {data}=await apiClient.post<{shots:Board;warnings?:string[]}>(path+'/director',{film,mode,count,target_seconds:target,pacing},{timeout:120000})
      if(!data.shots?.length)throw Error()
      setPreview({base:film,shots:data.shots,refine,warnings:data.warnings});setSkip([])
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
        {!refine&&<>
          <select className={button+' bg-white'} aria-label="Target film length" value={target??''} onChange={e=>setTarget(e.target.value?Number(e.target.value):undefined)}>
            <option value="">Choose shot count</option>
            {[30,60,90,120,180,300,600,900].filter(n=>n<=chapterLimit).map(n=><option key={n} value={n}>{n<60?`${n} seconds`:`${n/60} min film`}</option>)}
          </select>
          <select className={button+' bg-white'} aria-label="Shot pacing" value={pacing} onChange={e=>setPacing(e.target.value as typeof pacing)}><option value="balanced">Balanced pacing</option><option value="long_takes">Long cinematic takes</option><option value="quick_cuts">Quick action cuts</option></select>
          {target==null&&<select className={button+' bg-white'} aria-label="Sequence length" value={count} onChange={e=>setCount(Number(e.target.value))}>
            {[3,6,12].map(n=><option key={n} value={n}>{n} shots</option>)}
          </select>}
        </>}
      </div>
      <p>{mode==='camera'?'Review angles, camera movement and continuity across cuts. Visual changes require fresh frame approval.':refine?'Keep timing, cast, locations and outfits. Review changes shot by shot.':'Use the story idea, film cast, default outfits and location to plan a new sequence.'}</p>
      <p className="text-xs">Uses your AI writing model and may cost credits. No images or videos will be generated.</p>
      {!film.idea.trim()&&<p>Add a story idea above to begin.</p>}
      {refine&&film.shots.length>30&&<p>Refinement supports up to 30 shots.</p>}
      <button disabled={!film.idea.trim()||(refine&&film.shots.length>30)} className={primary} onClick={direct}>{busy?'Planning shots…':'Request AI preview'}</button>
    </fieldset>:<>
      <p className="my-3 font-medium">Review {preview.shots.length} shots · {preview.shots.reduce((sum,s)=>sum+s.seconds,0)} seconds</p>
      {!!preview.warnings?.length&&<div role="status" className="rounded-lg border border-amber-300 bg-white p-3 text-xs">{preview.warnings.map(w=><p key={w}>{w}</p>)}</div>}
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
