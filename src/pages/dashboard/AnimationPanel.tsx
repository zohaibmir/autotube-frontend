import ShotSuggestion from './ShotSuggestion'
import RetakeControls,{ExtendControls} from './RetakeControls'
import {filmCreativeKey} from './filmInputs'
import { exportFilm } from './filmExport'
import { useGuidePanel } from './FilmGuide'
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import apiClient from '@api/client'
import { apiErrorMessage } from '@lib/apiError'
import { useAuthStore } from '@store/auth'
import type { Project } from './CinematicPage'
import {sameFilmCreativeContent} from './filmInputs'

const path='/api/cinematic/animation'
const root='cinematic-animation'
const button='rounded-lg border border-neutral-300 px-3 py-2 hover:bg-neutral-100 disabled:opacity-50'
type Model={native_audio?:boolean;audio_driven?:boolean;visual_refs?:boolean;reference_conflicts?:number[];resolution_supported:boolean;label:string;durations:number[];usd:number;total:number;conflicts:number[]}
type Quote={visual_refs?:{name:string;role:string}[];voice_refs?:{name:string;kling_voice_id:string}[];voice_binding?:string;voice_unbound?:string[];frame_estimate?:{missing:number;credits:number;byok:boolean};model:string;models:Record<string,Model>;disabled?:string[];signature:string;credits:number;byok:boolean;issues:string[];approved:number;prompt:string}
export type CinematicAccess={plan:string;admin:boolean;studio:boolean;hosted:boolean}
type Choice={label:string;provider:string;durations:number[];rate:number;own_key:boolean;credits_5s:number;native_audio:boolean}
type Preferences={model:string;default:string;models:Record<string,Choice>;frame_quality:string;
  max_film_seconds?:number;frame_options:Record<string,{credits:number;byok:boolean;usd:number}>;access:CinematicAccess}
const PROVIDERS:Record<string,string>={kling:'Kling',minimax:'MiniMax',ltx:'LTX',wan:'Wan'}
// Capabilities verified against each provider's API docs (see docs/CINEMATIC_STUDIO_PLAN.md).
const BEST_FOR:Record<string,string>={
  'kling-4.0':'Premium hero shots · longest takes',
  'kling-4.0-flash':'Kling look for less · fast',
  'MiniMax-H3':'Mid-price · native sound and dialogue',
  'ltx-2-3-fast':'Cheapest drafts · test ideas first',
  'ltx-2-3-pro':'Seamless transitions into the next frame',
  'wan2.7-i2v':'Native audio · optional linked ending frame',
  'wan2.6-i2v':'Single opening frame · native audio',
  'wan2.6-i2v-flash':'Lowest-cost dialogue · half price silent',
}
const STILLS:[string,string,string][]=[['low','Draft','fast layout checks'],['medium','Standard','recommended'],['high','High detail','hero shots and thumbnails']]

export function useCinematicPreferences(){
  const owner=useAuthStore(s=>s.user?.id)
  return useQuery({queryKey:[root,owner,'preferences'],staleTime:60_000,
    queryFn:async()=>(await apiClient.get<Preferences>(path+'/preferences')).data})
}

/** What this account may do in Cinematic Studio, from the server's plan check. Undefined while loading. */
export function useCinematicAccess(){
  return useCinematicPreferences().data?.access
}

export function useCinematicDurations(){
  const {data}=useCinematicPreferences()
  if(!data)return undefined
  return data.models[data.model==='current'?data.default:data.model]?.durations
}

export function useCinematicFilmLimit(){
  return useCinematicPreferences().data?.max_film_seconds??180
}

function span(d:number[]){return d.length>3?d[0]+'–'+d[d.length-1]+'s':d.join(', ')+'s'}

export function AnimationPreference(){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const {data,isError}=useCinematicPreferences()
  const save=useMutation({mutationFn:async(patch:{model?:string;frame_quality?:string})=>(await apiClient.put<Preferences>(path+'/preferences',patch)).data,
    onSuccess(next){
      cache.setQueryData([root,owner,'preferences'],next)
      cache.invalidateQueries({queryKey:[root,owner,'quote']})
      cache.invalidateQueries({queryKey:['frame-review',owner]})
    }})
  const access=data?.access
  const locked=!access?.studio
  const credits=(n:number)=>n+(n===1?' credit':' credits')
  const funding=(m:Choice)=>m.own_key?'Your '+(PROVIDERS[m.provider]??m.provider)+' key · '+(m.credits_5s?credits(m.credits_5s)+' fee per shot':'no extra credits')
    :access?.hosted?'Included · about '+credits(m.credits_5s)+' per 5s shot'
    :m.provider==='kling'||m.provider==='minimax'?'Pro plan, or add your '+PROVIDERS[m.provider]+' key in API Keys':'Pro plan or your own key'
  return <div className="mb-5 overflow-hidden rounded-md border border-[#E5E5E5] bg-white">
    <div className="flex items-center justify-between border-b border-[#E5E5E5] bg-[#FAFAFA] px-5 py-2.5">
      <p className="text-[12px] font-semibold text-[#0A0A0A]">Cinematic Studio models</p>
      {access&&!access.hosted&&<Link to="/pricing" className="text-[11px] font-medium text-[#1D4ED8] hover:underline">
        {access.studio?'Hosted rendering from Pro — upgrade':'Paid plans only — upgrade'}</Link>}
    </div>
    <div className="space-y-4 px-5 py-4 text-[12px] text-[#525252]">
      <p>Choose the AI that animates your approved storyboard frames, and how detailed storyboard stills are.
        The AI Director that writes and refines shots uses your <strong>Script model</strong> above.</p>
      {access&&locked&&<p className="rounded-md bg-amber-50 p-3 text-amber-900">Free lets you plan and edit films.
        Storyboard stills and video start on Starter (with your own Kling or MiniMax key). Rendering on our video models is included from Pro.</p>}
      <fieldset disabled={!data||locked||save.isPending} className={locked?'opacity-60':''}>
        <legend className="mb-1 text-[12px] font-semibold text-[#0A0A0A]">Video model</legend>
        <label className="flex cursor-pointer items-start gap-2.5 py-1.5">
          <input type="radio" name="cinematic-model" className="mt-0.5" checked={(data?.model??'current')==='current'} onChange={()=>save.mutate({model:'current'})}/>
          <span className="text-[13px] text-[#0A0A0A]">Studio default <span className="text-[#A3A3A3]">— {data?.models[data.default]?.label??'unavailable'}</span></span>
        </label>
        {data?.model&&data.model!=='current'&&!data.models[data.model]&&<p className="text-[11px] text-[#B45309]">Your saved model is no longer available. Choose another.</p>}
        {Object.entries(data?.models??{}).map(([id,m])=><label key={id} className="flex cursor-pointer items-start gap-2.5 py-1.5">
          <input type="radio" name="cinematic-model" className="mt-0.5" checked={data?.model===id} onChange={()=>save.mutate({model:id})}/>
          <span className="text-[13px] text-[#0A0A0A]">{m.label}
            {m.native_audio&&<span className="ml-1.5 rounded border border-[#E5E5E5] px-1 text-[10px] uppercase tracking-wide text-[#737373]">sound</span>}
            {BEST_FOR[id]&&<span className="block text-[11px] text-[#525252]">{BEST_FOR[id]}</span>}
            <span className="block text-[11px] text-[#737373]">${m.rate.toFixed(3)}/s · {span(m.durations)} shots · {funding(m)}</span>
          </span>
        </label>)}
      </fieldset>
      <label className="block">
        <span className="text-[12px] font-semibold text-[#0A0A0A]">Storyboard stills</span>
        <select className="mt-1 block w-full rounded-md border bg-white p-2 text-[13px]" disabled={!data||locked||save.isPending}
          value={data?.frame_quality??'medium'} onChange={e=>save.mutate({frame_quality:e.target.value})}>
          {STILLS.map(([id,label,note])=>{const o=data?.frame_options?.[id]
            return <option key={id} value={id}>{label} · {o?(o.byok?'your OpenAI key':credits(o.credits)):'…'} · {note}</option>})}
        </select>
        <span className="mt-1 block text-[11px] text-[#A3A3A3]">Changing quality never unapproves frames; regenerate a shot to get a sharper take.</span>
      </label>
      <p role="status" className="text-[11px] text-[#737373]">{isError?'Could not load Cinematic Studio models.':save.isError?'Could not save. Check your plan and try again.':save.isSuccess?'Saved. New quotes use this choice.':'You can still compare and override the model per shot.'}</p>
    </div>
  </div>
}

function Preview({id}:{id:string}){
  const owner=useAuthStore(s=>s.user?.id)
  const url=path+'/sample/'+id
  const [src,setSrc]=useState('')
  const [badVideo,setBadVideo]=useState(false)
  const status=useQuery({queryKey:[root,owner,id],queryFn:async()=>(await apiClient.get(url)).data.status as string,
    refetchInterval:q=>['waiting','preparing','reserving','queued','submitting','rendering','saving','releasing'].includes(q.state.data??'')?4000:false})
  const video=useQuery({queryKey:[root,owner,id,'video'],enabled:status.data==='ready',
    queryFn:async({signal})=>(await apiClient.get<Blob>(url+'/video',{responseType:'blob',signal})).data,
    staleTime:Infinity,refetchOnWindowFocus:false})
  useEffect(()=>{
    if(!video.data)return
    const object=URL.createObjectURL(video.data)
    setSrc(object)
    setBadVideo(false)
    return ()=>URL.revokeObjectURL(object)
  },[video.data])
  if(status.isError||video.isError||badVideo)return <div role="alert"><p>Could not load this saved take. Retrying only reloads the video; it does not generate another take.</p><button className={button} onClick={()=>{setBadVideo(false);void(status.isError?status.refetch():video.refetch())}}>Retry loading test</button></div>
  if(status.data==='failed')return <p>Test failed. Check provider status before trying again.</p>
  return src?<video controls className="max-h-96 w-full bg-black" src={src} onError={()=>setBadVideo(true)}/>:<p role="status">Test shot · {status.data??'checking'}…</p>
}

type Props={update:(patch:Partial<Project['shots'][number]>)=>void;edit:(patch:Partial<Project>)=>void;film:Project;index:number;select:(index:number)=>void;choose:(id:string,seconds?:number)=>void;fit?:(durations:number[])=>void}
export default function AnimationPanel({film,index,select,choose,update,edit,fit}:Props){
  const owner=useAuthStore(s=>s.user?.id)
  const studio=!!useCinematicAccess()?.studio
  const cache=useQueryClient()
  const [open,setOpen]=useGuidePanel('animation')
  const [model,setModel]=useState('current')
  const [endOnNext,setEndOnNext]=useState(false)
  useEffect(()=>{setEndOnNext(false)},[index])
  const direction=film.shots[index].motion??''
  const driven=!!film.shots[index].audio_driven
  const spoken=(film.shots[index].lines??[]).filter(l=>l.text.trim()).length
  const [ready,setReady]=useState('')
  const storage='cinematic-test:'+owner+':'+film.id
  const [legacy]=useState(()=>localStorage.getItem(storage)??'')
  const [test,setTest]=useState('')
  const [showLegacy,setShowLegacy]=useState(false)
  const request={film,index,model,direction,end_on_next:endOnNext}
  const fingerprint=JSON.stringify({...request,film:filmCreativeKey(film)})
  useEffect(()=>{
    if(!open)return
    const timer=setTimeout(()=>setReady(fingerprint),350)
    return ()=>clearTimeout(timer)
  },[open,fingerprint])
  const quote=useQuery({queryKey:[root,owner,'quote',fingerprint],enabled:open&&ready===fingerprint,retry:false,
    queryFn:async()=>(await apiClient.post<Quote>(path+'/quote',request)).data})
  const data=quote.data
  const selected=data?.models?.[data.model]
  const [confirmation,setConfirmation]=useState<string>()
  const confirmationPanel=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    confirmationPanel.current?.scrollIntoView({block:'nearest'})
    confirmationPanel.current?.focus({preventScroll:true})
  },[confirmation])
  const submit=useMutation({mutationFn:async(snapshot:{signature:string;request:typeof request})=>{
    const {data:result}=await apiClient.post<{id:string}>(path+'/sample',{...snapshot.request,signature:snapshot.signature,attempt:crypto.randomUUID(),audio_rights_confirmed:!!snapshot.request.film.shots[snapshot.request.index].audio_driven})
    if(typeof result.id!=='string'||!result.id)throw new Error('Submission did not return a job ID. Check take history before retrying.')
    return result.id
  },
    onSuccess(id){
      setTest(id)
      cache.invalidateQueries({queryKey:[root,owner,'takes']});cache.invalidateQueries({queryKey:[root,owner,'progress']})
    }})
  return <section id="film-animation" tabIndex={-1} className="scroll-mt-24 app-surface space-y-3 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Animation · Shot {index+1} · {film.shots[index].seconds}s</h2>
      <button className={button} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Close comparison':'Compare models'}</button>
    </div>
    {!open&&studio&&<p className="text-neutral-600">Open the comparison to review takes and download your cut.</p>}
    {open&&<>
      <p>Estimate the film or test just this shot from its approved frame.</p>
      <label className="block">Render quality
        <select className="ml-2 rounded-lg border p-2" value={film.resolution??'720p'} onChange={e=>edit({resolution:e.target.value as '720p'|'1080p'})}>
          <option value="720p">720p · standard</option>
          <option value="1080p">1080p · LTX or Wan</option>
        </select>
        <span className="block text-xs text-neutral-600">1080p uses new LTX or Wan takes and costs more; estimates update below.</span>
      </label>
      <label className="block">Motion notes for this shot
        <textarea className="mt-1 block w-full rounded-lg border p-2" maxLength={400} rows={2} placeholder="Follow the camera plan, then settle on the final pose" value={direction} onChange={e=>update({motion:e.target.value})}/>
      </label>
      <ShotSuggestion key={index} film={film} mode="motion" index={index} apply={update}/>
      {quote.isError?<button className={button} onClick={()=>quote.refetch()}>Retry comparison</button>:!data?.models?<p>Checking frames and costs…</p>:<>
        <div className="flex flex-wrap justify-between gap-2"><span>{data.approved} of {film.shots.length} frames approved · {film.resolution??'720p'} selected</span>
          <button className="underline" onClick={()=>{setEndOnNext(false);setModel('current')}}>{model==='current'?'Using my default':'Use my default'}</button></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(data.models).map(([id,m])=><button key={id} aria-pressed={id===data.model} onClick={()=>{setEndOnNext(false);setModel(id)}}
            className={'rounded-lg border p-3 text-left '+(id===data.model?'border-slate-900 bg-slate-900 text-white':'hover:bg-neutral-50')}>
            <strong>{m.label}</strong>
            {BEST_FOR[id]&&<span className={'block text-xs '+(id===data.model?'text-slate-300':'text-neutral-500')}>{BEST_FOR[id]}</span>}
            <span className="mt-1 block">{!m.resolution_supported?'Choose 720p for this model':m.conflicts.includes(index+1)?'Choose '+(m.durations.length>8?m.durations[0]+'–'+m.durations[m.durations.length-1]:m.durations.join(', '))+'s':'$'+m.usd.toFixed(2)+' this shot'}</span>
            {m.resolution_supported&&<span className="block text-xs">{m.conflicts.length?m.conflicts.length+' incompatible shot lengths':'$'+m.total.toFixed(2)+' full film'}</span>}
          </button>)}
        </div>
        {selected?.resolution_supported&&selected.conflicts.length===0&&!selected.reference_conflicts?.length&&<div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 space-y-2">
          <h3 className="font-semibold">Film generation estimate</h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div><p className="text-neutral-600">One take per shot</p><p className="text-base font-semibold">${selected.total.toFixed(2)}</p></div>
            <div><p className="text-neutral-600">With 50% retry allowance</p><p className="text-base font-semibold">${(selected.total*1.5).toFixed(2)}</p></div>
          </div>
          {data.frame_estimate&&<p className="text-xs">{data.frame_estimate.missing} opening frames remaining · {data.frame_estimate.credits} credits{data.frame_estimate.byok?' plus your OpenAI provider costs':''}</p>}
          <p className="text-xs text-neutral-600">Estimated provider video cost for the full film. Artwork, sound and platform credits are quoted separately before generation; the retry allowance is a planning estimate.</p>
        </div>}
        {data.disabled?.length?<p className="text-xs text-neutral-600">{data.disabled.join(', ')} disabled. Enable Admin pilot in Admin → Video generation and configure the provider key.</p>:null}
        {selected&&fit&&selected.conflicts.length>0&&<p className="rounded-lg bg-amber-50 p-3">{selected.conflicts.length} shot lengths don’t fit {selected.label}.
          <button className="ml-2 underline" onClick={()=>fit(selected.durations)}>Fit all shots to {span(selected.durations)}</button></p>}
        {(selected?.audio_driven||driven)&&<div className="rounded-lg border border-neutral-200 p-3 space-y-1">
          <label className="flex gap-2 items-start"><input type="checkbox" checked={driven} onChange={e=>update({audio_driven:e.target.checked})}/> Animate to selected recording · LTX Pro</label>
          <p className="text-xs text-neutral-600">Uses the edited shot recording to guide mouth movement and action timing. Choose or generate a recording in Timeline & audio first. Quoted separately from native audio.</p>
        </div>}
        {selected&&<p className="rounded-lg bg-neutral-50 p-3">{driven?'Recording-driven video · the selected voice recording will be sent to LTX.':film.native_audio===false
          ?'Original audio muted for export. Change this in Timeline & audio.'
          :selected.native_audio===false?'This model uses separate audio. Add recordings, music or effects in Timeline & audio.'
          :selected.native_audio?'Native audio requested · '+(film.shots[index].sound||'Natural scene sounds')+(spoken?' · '+spoken+' spoken line'+(spoken>1?'s':'')+' with lip sync':''):'Check audio support before generating.'}</p>}
        {!!data.voice_refs?.length&&<p className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs">Native Kling voice profiles will be sent for {data.voice_refs.map(v=>v.name).join(', ')}.</p>}
        {!!data.voice_unbound?.length&&<p className="text-xs text-amber-800">No Kling profile assigned for {data.voice_unbound.join(', ')}. Their spoken voice follows prompt direction.</p>}
        {spoken>0&&selected?.native_audio&&!data.voice_refs?.length&&<p className="text-xs text-neutral-600">Voice direction guides native speech. For a fixed voice use assigned Kling profiles or an approved recording with LTX Pro.</p>}
        {(selected?.visual_refs||film.shots[index].kling_refs)&&<div className="space-y-2 rounded-lg border p-3"><label className="flex gap-2"><input type="checkbox" checked={!!film.shots[index].kling_refs} onChange={e=>update({kling_refs:e.target.checked})}/> Use Film Bible motion references · Kling 4.0</label><p className="text-xs text-neutral-600">Send the selected cast, prop and location images alongside the approved opening frame. Requires a saved Film Bible version.</p>{!!data.visual_refs?.length&&<p className="text-xs">References: {data.visual_refs.map(ref=>ref.name+' ('+ref.role+')').join(', ')}</p>}</div>}
        {selected?.reference_conflicts?.length?<p className="text-xs text-amber-900">{selected.reference_conflicts.length} shots use Kling motion references. Select Kling 4.0 or review those shots individually.</p>:null}
        {(endOnNext||((data.model.startsWith('ltx-')||data.model==='wan2.7-i2v'||data.model==='kling-4.0')&&index+1<film.shots.length))&&
          <label className="block"><input type="checkbox" checked={endOnNext} onChange={e=>setEndOnNext(e.target.checked)}/> End on shot {index+2}’s approved frame · use for continuous action</label>}
        <details><summary className="cursor-pointer">Review motion instructions</summary><p className="mt-2 whitespace-pre-wrap break-words">{data.prompt}</p></details>
        {data.issues.map(issue=><p key={issue} className="text-amber-900">{issue}</p>)}
        {selected&&<button className="rounded-lg bg-black px-4 py-2 text-white disabled:opacity-50" disabled={!!data.issues.length||quote.isFetching||submit.isPending||ready!==fingerprint}
          onClick={()=>setConfirmation(fingerprint+':'+data.signature)}>
          Generate shot {index+1} · {data.credits} credits{data.byok?' + personal key':''}</button>}
        <p className="text-xs text-neutral-600">For a full-shot retake, generate again or use “Retake shot” below. Older takes are kept. Personal-provider costs still apply even when platform credits are zero.</p>
        {selected&&confirmation===fingerprint+':'+data.signature&&<div ref={confirmationPanel} tabIndex={-1} role="group" aria-label="Confirm shot generation" className="space-y-2 rounded-lg border p-3">
          <p>Generate only shot {index+1} with {selected.label} for {data.credits} credits{data.byok?' plus personal provider costs':''}?{driven?' Confirm that you have permission to send the edited recording to LTX.':''}{data.visual_refs?.length||data.voice_refs?.length?' The selected Film Bible images or voice profiles will be sent to Kling.':''}</p>
          <button className={button+' bg-slate-900 text-white'} disabled={!!data.issues.length||quote.isFetching||submit.isPending||ready!==fingerprint}
            onClick={()=>{setConfirmation(undefined);submit.mutate({signature:data.signature,request})}}>Confirm generate shot {index+1}</button>
          <button className={button} disabled={submit.isPending} onClick={()=>setConfirmation(undefined)}>Cancel shot generation</button>
        </div>}
        {submit.isError&&<p role="alert">{apiErrorMessage(submit.error,'Could not confirm submission. Check provider history before retrying.')}</p>}
      </>}
      {submit.isSuccess&&<p role="status">Shot {(submit.variables?.request.index??index)+1} submitted · Job {submit.data}. Follow the take status below; submission does not mean the video is finished.</p>}
      {studio&&<BatchReview film={film} model={model}/>}
      {studio&&ready===fingerprint&&
        <TakeReview key={test} film={film} index={index} select={select} choose={choose} latest={test}
          retake={data?.signature&&selected&&!data.issues.length&&!quote.isFetching&&!submit.isPending
            ?()=>setConfirmation(fingerprint+':'+data.signature):undefined}/>}
      {legacy&&<details onToggle={e=>setShowLegacy(e.currentTarget.open)}>
        <summary className="cursor-pointer">Earlier draft preview · no shot assignment</summary>
        {showLegacy&&<Preview id={legacy}/>}
      </details>}
    </>}
  </section>
}

type Take={failure?:{message:string;phase:string;provider_code?:string;http_status?:number}|null;worker_available?:boolean|null;can_extend?:boolean;extension?:{length:number;source_seconds:number};synced?:boolean;opening_difference?:number|null;issues?:string[];legacy_inputs?:boolean;id:string;model:string;created:string;seconds:number;status:string;usable:boolean;direction:string;end:string;cuts?:number[]|null}

function TakeReview({film,index,select,choose,latest,retake}:Omit<Props,'update'|'edit'> & {latest:string;retake?:()=>void}){
  const owner=useAuthStore(s=>s.user?.id)
  const [watch,setWatch]=useState(latest)
  const cache=useQueryClient()
  const limit=useCinematicFilmLimit()
  const cancel=useMutation({
    mutationFn:(id:string)=>apiClient.post(path+'/sample/'+id+'/cancel'),
    onSettled:()=>cache.invalidateQueries({queryKey:[root,owner]}),
  })
  const resume=useMutation({
    mutationFn:async(id:string)=>(await apiClient.post<{status:string;moved:boolean}>(path+'/sample/'+id+'/resume')).data,
    onSettled:()=>cache.invalidateQueries({queryKey:[root,owner]}),
  })
  const history=useQuery({queryKey:[root,owner,'takes',filmCreativeKey(film)],retry:false,
    queryFn:async()=>(await apiClient.post<Take[][]>(path+'/takes',film)).data,
    refetchInterval:q=>q.state.data?.flat().some(t=>!['failed','ready'].includes(t.status))?5000:false})
  const mixed=!!film.music||!!film.ambience||film.shots.some(s=>s.recording||s.effects?.length)
  const [cutStatus,setCutStatus]=useState('')
  const cut=useMutation({mutationFn:async()=>{
    const result=await exportFilm(film,setCutStatus)
    const url=URL.createObjectURL(result.video)
    const link=document.createElement('a')
    link.href=url
    link.download=(film.title||'Storyboard')+(mixed?' - final mix.mp4':film.native_audio===false?' - silent cut.mp4':'.mp4')
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),60000)
  }})
  if(history.isError)return <button className={button} onClick={()=>history.refetch()}>Retry loading takes</button>
  if(!history.data)return <p>Loading takes…</p>
  const rows=history.data
  const shot=film.shots[index]
  const options=rows[index]??[]
  const missing=film.shots.flatMap((s,i)=>rows[i]?.some(t=>t.id===s.take&&t.usable)?[]:[i])
  const active=options.find(t=>t.id===watch)??options.find(t=>t.id===shot.take)??options.find(t=>t.id===latest)??options[0]
  const tooLong=film.shots.reduce((sum,s)=>sum+s.seconds,0)>limit
  return <section className="space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Shot {index+1} takes · {options.length}</h3>
      <span>{film.shots.length-missing.length} of {film.shots.length} shots selected</span>
      {!!options.length&&<button className={button} disabled={!retake||options.some(take=>!['ready','failed','cancelled'].includes(take.status))} onClick={retake}>Retake shot {index+1} · review cost</button>}
    </div>
    {cancel.isSuccess&&<p role="status">Waiting take cancelled. Its reservation was released.</p>}
    {cancel.isError&&<p role="alert">Could not confirm cancellation. Check the latest status before retrying.</p>}
    {resume.isSuccess&&resume.variables===active?.id&&<p role="status">{resume.data.moved
      ?'The existing take was moved to this local worker queue. No duplicate was created.'
      :'The take is already in this worker queue. If it stays waiting, the worker may be unavailable.'}</p>}
    {resume.isError&&resume.variables===active?.id&&<p role="alert">Could not resume this take safely. Refresh its status; submitted takes must not be retried without checking provider history.</p>}
    {!active?<p>No takes for this opening frame yet.</p>:<>
      <div className="flex gap-2 overflow-auto pb-1">
        {options.map((t,i)=><button key={t.id} aria-pressed={t.id===active.id} onClick={()=>setWatch(t.id)}
          className={button+' shrink-0 text-left '+(t.id===active.id?'border-slate-900 bg-slate-100':'')}>
          <strong>Take {options.length-i} · {t.model}</strong>
          <span className="block text-xs">{t.seconds}s · {t.status!=='ready'?t.status:!t.usable?'Out of date':t.id===shot.take?'Selected':'Ready'}{t.cuts?.length?' · Check jump':''}{(t.opening_difference??0)>0.24?' · Check opening':''}</span>
        </button>)}
      </div>
      {active.legacy_inputs&&active.status==='ready'&&<p className="text-xs text-neutral-600">Older take: motion and dialogue history may be incomplete. Review playback before choosing it.</p>}
      {(active.opening_difference??0)>0.24&&<p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">The take opens with a substantially different image from the approved frame. Review its identity, composition and lighting before choosing it.</p>}
      {!!active.cuts?.length&&<p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
        The picture jumps to a different shot at {active.cuts.map(c=>c.toFixed(1)+' s').join(', ')}. The model may have left your opening frame, so faces or the creature can change. Watch that moment; if it breaks continuity, make another take or choose a different one.</p>}
      <p className="break-words text-xs">{new Date(active.created).toLocaleString()} · {active.direction||'Storyboard motion'}{active.end?' · Linked ending':''}</p>
      {active.status==='waiting'?<div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status">{active.worker_available===false?'The worker is unavailable. You can cancel this waiting take to release its reservation.':'Waiting for the render worker. You can close this page.'}</p>
        <button className={button} disabled={cancel.isPending||resume.isPending} onClick={()=>resume.mutate(active.id)}>
          {resume.isPending?'Checking queue…':'Resume waiting take'}</button>
        <button className={button} disabled={cancel.isPending||resume.isPending} onClick={()=>{
          if(confirm('Cancel the waiting take for shot '+(index+1)+' and release its reservation?'))cancel.mutate(active.id)
        }}>Cancel waiting take</button>
      </div>:active.status==='ready'?<Preview key={active.id} id={active.id}/>:active.status==='failed'?
        <div role="alert"><p>{active.failure?.message??'Check provider history before starting another paid test.'}</p>
          <p className="text-xs">Job {active.id}{active.failure?.http_status?` · HTTP ${active.failure.http_status}`:''}{active.failure?.provider_code?` · ${active.failure.provider_code}`:''}</p>
        </div>:<p role="status">Preparing this take… You can leave and return later.</p>}
      {shot.take===active.id&&active.usable&&!active.synced&&!shot.audio_driven&&!shot.kling_refs&&shot.seconds>=4&&<><RetakeControls key={active.id+":"+index} film={film} index={index} onCreated={setWatch}/>{!shot.recording&&!active.end&&<ExtendControls key={active.id+":extend:"+index} film={film} index={index} onCreated={setWatch}/>}</>}
      {active.can_extend&&<button className={button} onClick={()=>{if(confirm(`Use this ${active.seconds}-second extension and preserve the existing caption and trim edits?`))choose(active.id,active.seconds)}}>Use extended take · {active.seconds}s</button>}
      {active.usable?<button className={button} onClick={()=>choose(active.id===shot.take?'':active.id)}>
        {active.id===shot.take?'Remove from cut':'Use this take'}</button>:active.status==='ready'&&!active.can_extend&&
        <p role="status">{active.issues?.join(" · ") || "Check the approved frame, shot length or linked ending before using this take."} Review the shot before generating a replacement.</p>}
    </>}
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-neutral-50 p-3">
      <p>{mixed?'Mixed':film.native_audio===false?'Silent':'Take audio if available ·'} MP4 · {film.format} · No generation credits</p>
      {missing.length?<button className={button} onClick={()=>select(missing.find(i=>i>index)??missing[0])}>
        Review shot {(missing.find(i=>i>index)??missing[0])+1}</button>:tooLong?<p>Keep this cut within the current {limit}-second chapter limit.</p>:
        <button className={button} disabled={cut.isPending} onClick={()=>cut.mutate()}>{cut.isPending?cutStatus:mixed?'Download final mix':film.native_audio===false?'Download silent cut':'Download film'}</button>}
    </div>
    {cut.isError&&<p role="alert">{apiErrorMessage(cut.error,'Could not assemble the cut. Refresh takes and check your selections.')}</p>}
  </section>
}

type BatchQuote={
  signature:string;credits:number;usd:number
  items:{shot:number;model:string;credits:number;byok:boolean;visual_refs?:number;voice_refs?:number}[]
  skipped:{shot:number;reason:string}[]
}

function BatchReview({film,model}:{film:Project;model:string}){
  const cache=useQueryClient()
  const owner=useAuthStore(s=>s.user?.id)
  const quote=useMutation({mutationFn:async(body:{film:Project;model:string})=>
    (await apiClient.post<BatchQuote>(path+'/batch/quote',body)).data})
  const submit=useMutation({mutationFn:async(signature:string)=>
    (await apiClient.post<{ids:string[]}>(path+'/batch',{film,model,signature,attempt:crypto.randomUUID()})).data,
    onSuccess(){quote.reset();cache.invalidateQueries({queryKey:[root,owner,'takes']});cache.invalidateQueries({queryKey:[root,owner,'progress']})}})
  const ids=submit.data?.ids??[]
  const progress=useQuery({queryKey:[root,owner,'batch-status',ids],enabled:ids.length>0,
    queryFn:async()=>Promise.all(ids.map(async id=>(await apiClient.get<{status:string}>(path+'/sample/'+id)).data.status)),
    refetchInterval:q=>q.state.data?.some(s=>!['failed','ready','cancelled'].includes(s))?6000:false})
  const done=progress.data?.filter(s=>s==='ready').length??0
  const failed=progress.data?.filter(s=>s==='failed').length??0
  const cancelled=progress.data?.filter(s=>s==='cancelled').length??0
  const plan=sameFilmCreativeContent(quote.variables?.film,film)&&quote.variables?.model===model?quote.data:undefined
  return <details className="rounded-lg border p-3">
    <summary className="cursor-pointer font-semibold">Generate remaining shots</summary>
    <div className="mt-3 space-y-3">
      <p>Uses approved opening frames, storyboard camera moves and the chosen model. Saved motion notes are included. Linked endings apply only to individual tests. Up to 12 shots per batch.</p>
      <p className="text-xs text-neutral-600">Animation estimate only, not a whole-film invoice. Storyboard stills, AI writing, voice generation, lip sync, repairs, extensions and retries are separate. Review each action's quote before approving it.</p>
      <button className={button} disabled={quote.isPending||submit.isPending} onClick={()=>{submit.reset();quote.mutate({film,model})}}>Review batch cost</button>
      {plan&&<>
        {plan.items.length>0?<p className="font-semibold">{plan.items.length} shots · {plan.items[0].model} · {plan.credits} credits · estimated ${plan.usd.toFixed(2)}{plan.items.some(t=>t.byok)?' on personal key':''}</p>:<p>No eligible shots remaining.</p>}
        <ul className="max-h-48 overflow-auto">{plan.items.map(t=><li key={t.shot}>Shot {t.shot} · {t.credits} credits</li>)}
          {plan.skipped.map(t=><li key={t.shot} className="text-neutral-600">Skip shot {t.shot} · {t.reason}</li>)}</ul>
        {!!plan.items.length&&<button className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={submit.isPending}
          onClick={()=>{if(confirm('Generate '+plan.items.length+' shots for '+plan.credits+' credits'+(plan.items.some(t=>t.byok)?' plus provider charges':'')+'?'+(plan.items.some(t=>t.visual_refs||t.voice_refs)?' The selected Film Bible images or voice profiles will be sent to Kling.':'')))submit.mutate(plan.signature)}}>
          Approve batch · {plan.credits} credits</button>}
      </>}
      {submit.isSuccess&&<div role="status">
        <p>{ids.length} {ids.length===1?'shot':'shots'} queued · {done} ready · {failed} failed{cancelled>0&&' · '+cancelled+' cancelled'}</p>
        <progress className="w-full" aria-label="Batch progress" max={ids.length} value={done+failed+cancelled}/>
        {progress.isError&&<button className={button} onClick={()=>progress.refetch()}>Refresh progress</button>}
        <p>Review and select each take before export.</p>
      </div>}
      {(submit.isError||quote.isError)&&<p role="alert">{apiErrorMessage(submit.error||quote.error,'Check recent takes and refresh the batch cost before retrying.')}</p>}
    </div>
  </details>
}
