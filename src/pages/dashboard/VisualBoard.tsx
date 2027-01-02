import { useGuidePanel } from './FilmGuide'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import apiClient from '@api/client'
import { useAuthStore } from '@store/auth'
import type {Project} from './CinematicPage'
import {filmCreativeKey} from './filmInputs'
import {plannedBoundaryChanges} from './FilmHealth'

const path='/api/cinematic/frames'
const btn='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50 hover:bg-neutral-100'
const main='rounded-lg bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50'
type Reference={label:string;position:number|null}
type Row={signature:string; takes:string[]; labels:string[]; references?:Reference[]; approved:boolean; error?:string}
type Review={credits:number;byok:boolean;shots:Row[]}

function ReferencePreview({film,index,signature,reference,close}:{film:Project;index:number;signature:string;reference:Reference;close:()=>void}){
  const owner=useAuthStore(s=>s.user?.id)
  const [url,setUrl]=useState('')
  const [badImage,setBadImage]=useState(false)
  const image=useQuery({queryKey:['cinematic-reference',owner,signature,index,reference.position],retry:false,gcTime:0,
    refetchOnWindowFocus:false,
    queryFn:async({signal})=>(await apiClient.post<Blob>(path+'/references/preview',
      {film,index,signature,position:reference.position},{responseType:'blob',signal})).data})
  useEffect(()=>{
    if(!image.data)return
    const src=URL.createObjectURL(image.data)
    setUrl(src)
    setBadImage(false)
    return ()=>URL.revokeObjectURL(src)
  },[image.data])
  return <div className="space-y-2 rounded-lg border p-2">
    <div className="flex items-center justify-between gap-2"><strong className="break-words">{reference.label}</strong>
      <button className={btn} onClick={close}>Close reference</button></div>
    {image.isError||badImage?<p role="alert">Could not load this reference. Refresh artwork review and try again.</p>:
      url?<img className="max-h-64 w-full object-contain" src={url} alt={reference.label+' reference image'} onError={()=>setBadImage(true)}/>:<p role="status">Loading reference…</p>}
    {(image.isError||badImage)&&<button className={btn} onClick={()=>{setBadImage(false);void image.refetch()}}>Retry reference</button>}
  </div>
}

function ReferenceList({film,index,row}:{film:Project;index:number;row:Row}){
  const [selected,setSelected]=useState<Reference>()
  if(!row.references)return <p className="text-xs">Detailed reference review requires an API update.</p>
  return <div className="space-y-2 rounded-lg bg-neutral-50 p-3 text-xs">
    <h4 className="font-semibold">Images for this shot</h4>
    <p>These are the current inputs for a new still, not proof of what an older frame used. Missing images are optional; text guidance may still apply.</p>
    {row.references.length?<ul className="space-y-1">
      {row.references.map((reference,i)=><li key={i} className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-words">{reference.label} · {reference.position===null?'Not attached':'Image '+(reference.position+1)}</span>
        {reference.position!==null&&<button className={btn} onClick={()=>setSelected(reference)}>View {reference.label}</button>}
      </li>)}
    </ul>:<p>No character or location images are selected.</p>}
    {selected&&<ReferencePreview key={selected.position} film={film} index={index} signature={row.signature} reference={selected} close={()=>setSelected(undefined)}/>}
    <p>Inspect references for crop and quality. Reuse helps guide the model but does not guarantee consistency.</p>
  </div>
}

export function Picture({id,label,priority=true,retryable=false}:{id:string;label:string;priority?:boolean;retryable?:boolean}){
  const owner=useAuthStore(s=>s.user?.id)
  const host=useRef<HTMLSpanElement>(null)
  const [visible,setVisible]=useState(priority)
  const [preview,setPreview]=useState<{blob:Blob;url:string}>()
  const [badImage,setBadImage]=useState(false)
  useEffect(()=>{
    if(priority){setVisible(true);return}
    const element=host.current
    if(!element)return
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect()}
    },{rootMargin:'200px'})
    observer.observe(element)
    return ()=>observer.disconnect()
  },[id,priority])
  const image=useQuery({queryKey:['frame',owner,id],enabled:visible,retry:false,staleTime:Infinity,
    refetchOnWindowFocus:false,
    queryFn:async({signal})=>(await apiClient.get<Blob>(path+'/'+id,{responseType:'blob',signal})).data})
  useEffect(()=>{
    if(!image.data)return
    const src=URL.createObjectURL(image.data)
    setPreview({blob:image.data,url:src})
    setBadImage(false)
    return ()=>URL.revokeObjectURL(src)
  },[image.data])
  const url=preview?.blob===image.data?preview?.url:undefined
  return <span ref={host} className="relative block h-full w-full">
    {image.isError||badImage?<span role="alert" className="grid h-full place-items-center text-xs">
      Could not load {label}.
      {retryable&&<button type="button" className="underline" onClick={event=>{event.stopPropagation();setBadImage(false);void image.refetch()}}>Retry {label}</button>}
    </span>:url?<img className="absolute inset-0 h-full w-full object-contain" src={url} alt={label} onError={()=>setBadImage(true)}/>:<span role="status">Loading artwork…</span>}
  </span>
}

type Props={film:Project;index:number;select:(i:number)=>void;approve:(frame:string)=>void}
export default function VisualBoard(props:Props){
  const [open,setOpen]=useGuidePanel('board')
  return <section id="film-board" tabIndex={-1} className="scroll-mt-24 app-surface space-y-3 p-4">
    <div className="flex flex-wrap justify-between items-center gap-2">
      <h2 className="font-semibold">Visual storyboard</h2>
      <button className={btn} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Close artwork':'Review artwork'}</button>
    </div>
    {open?<ReviewBoard {...props}/>:<p>Preview one frame at a time. Compare adjacent shots before approving.</p>}
  </section>
}

function ReviewBoard({film,index,select,approve}:Props){
  const owner=useAuthStore(s=>s.user?.id)
  const [take,setTake]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [playing,play]=useState(false)
  const [ready,setReady]=useState('')
  const [confirmation,setConfirmation]=useState<string>()
  const content=filmCreativeKey(film)
  useEffect(()=>{
    play(false)
    const timer=setTimeout(()=>setReady(content),250)
    return ()=>clearTimeout(timer)
  },[content])
  const review=useQuery({queryKey:['frame-review',owner,content],enabled:ready===content,retry:false,
    queryFn:async()=>{
      const {data}=await apiClient.post<Review>(path+'/review',film)
      if(data.shots?.length!==film.shots.length)throw Error()
      return data
    }})
  const data=review.data
  const shot=film.shots[index]
  const row=data?.shots[index]
  const chosen=row?.takes.includes(take)?take:row?.approved?shot.frame:row?.takes[0]
  const approved=data?.shots.filter(r=>r.approved).length??0
  useEffect(()=>{
    if(!playing)return
    const timer=setTimeout(()=>{
      if(index+1===film.shots.length)play(false)
      else select(index+1)
    },shot.seconds*1000)
    return ()=>clearTimeout(timer)
  },[playing,index,film,select,shot.seconds])
  useEffect(()=>{setTake('');setError('')},[index])
  if(review.isError){
    const detail=(review.error as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail
    return <div className="space-y-2"><p role="alert">{typeof detail==='string'?detail:'Artwork review is unavailable.'}</p><button className={btn} onClick={()=>review.refetch()}>Retry artwork review</button></div>
  }
  if(!data||!row||ready!==content)return <p role="status">Checking storyboard references…</p>
  async function generate(){
    if(!data||!row||busy)return
    if(confirmation!==content+':'+index+':'+row.signature)return
    setConfirmation(undefined)
    setBusy(true);setError('')
    try {
      const result=await apiClient.post<{id:string}>(path+'/generate',{
        film,index,signature:row.signature,credits:data.credits,byok:data.byok,attempt:crypto.randomUUID(),
      },{timeout:205000})
      setTake(result.data.id)
      await review.refetch()
    } catch(e){
      const detail=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
      setError(typeof detail==='string'?detail:'Could not confirm generation. Refresh before trying again.')
    } finally {setBusy(false)}
  }
  async function carryOver(){
    if(busy)return
    setBusy(true);setError('')
    try {
      const {data:next}=await apiClient.post<{id:string}>('/api/cinematic/animation/continue',{film,index},{timeout:120000})
      setTake(next.id)
      approve(next.id)
      await review.refetch()
    } catch(e){
      const detail=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
      setError(typeof detail==='string'?detail:'Could not read the previous take. Try again.')
    } finally {setBusy(false)}
  }
  const previous=film.shots[index-1]
  const prior=data.shots[index-1]
  const priorId=prior?.approved?previous?.frame:prior?.takes[0]
  const changes=plannedBoundaryChanges(film,index)
  const jump=(i:number)=>{play(false);select(i)}
  return <>
    <div className="flex flex-wrap gap-3 items-center">
      <strong>{approved} of {film.shots.length} approved</strong>
      <button className={btn} disabled={busy||!data.shots.some(s=>s.takes.length)} onClick={()=>{
        if(!playing)select(0)
        play(!playing)
      }}>{playing?'Stop preview':'Play timed preview'}</button>
      <button className={btn} disabled={busy||review.isFetching} onClick={()=>review.refetch()}>Refresh artwork</button>
    </div>
    <div className="flex gap-2 overflow-auto pb-2">
      {data.shots.map((r,i)=>{
        const id=r.approved?film.shots[i].frame:r.takes[0]
        return <button key={i} aria-pressed={i===index} className={'w-32 shrink-0 rounded-lg border p-1 '+(i===index?'border-amber-600 bg-amber-50':'')} onClick={()=>jump(i)}>
          <div className="grid h-20 place-items-center overflow-hidden rounded bg-slate-900 text-xs text-white">
            {id?<Picture key={id} id={id} label={'Shot '+(i+1)+' artwork'} priority={i===index}/>:<span>{film.shots[i].seconds}s</span>}
          </div>
          <span className="text-xs">{i+1} · {r.approved?'Approved':film.shots[i].frame?'Changed':id?'Review':'No frame'}</span>
        </button>
      })}
    </div>
    {previous&&!playing&&<div className="flex flex-wrap items-center gap-3 rounded-lg bg-neutral-50 p-3">
      {priorId&&<div className="h-28 w-36"><Picture key={priorId} id={priorId} label="Previous shot reference" retryable/></div>}
      <div className="min-w-40 flex-1">
        <p className="font-medium">From shot {index} to {index+1}</p>
        <p className="text-xs">{changes.length?changes.join(' · ')+' changed':'Same planned cast, location and outfit overrides'}</p>
        <p className="text-xs">{previous.framing} → {shot.framing} · Check screen direction and lighting.</p>
      </div>
    </div>}
    <div className="grid gap-4 md:grid-cols-2">
      <div className={'grid place-items-center overflow-hidden rounded-xl bg-slate-950 p-2 text-center text-white '+(film.format==='9:16'?'h-[30rem]':'h-72')}>
        {chosen?<Picture key={chosen} id={chosen} label="Selected frame" retryable/>:<p>{shot.action||'Add a shot description below.'}</p>}
      </div>
      <div className="space-y-3">
        <h3 className="font-semibold">Shot {index+1} · {shot.seconds}s · {film.format}</h3>
        <p>{shot.action}</p>
        <p className="text-xs">{shot.framing} · {shot.movement}</p>
        {row.error?<p role="alert">{row.error}</p>:<>
          <p className="text-xs">{row.labels.length?'Reference images · '+row.labels.join(', '):'Text only · No reference images attached'}</p>
          <ReferenceList key={row.signature+':'+index} film={film} index={index} row={row}/>
          {shot.frame&&!row.approved&&<p className="text-amber-900">The saved frame no longer matches. Review the current references. Generate and review a current frame, or continue from a compatible previous take, before approving and rendering.</p>}
          {row.takes.length>1&&<select aria-label="Artwork take" className={btn} value={chosen} onChange={e=>setTake(e.target.value)}>
            {row.takes.map((id,i)=><option value={id} key={id}>Take {row.takes.length-i}{id===shot.frame?' · approved':''}</option>)}
          </select>}
          <div className="flex flex-wrap gap-2">
            <button className={main} disabled={busy||playing||review.isFetching||!shot.action.trim()} onClick={()=>setConfirmation(content+':'+index+':'+row.signature)}>{busy?'Generating…':(row.takes.length?'Generate another':'Generate frame')+' · '+data.credits+' credits'}</button>
            {chosen&&<button className={btn} disabled={busy||playing||review.isFetching} onClick={()=>approve(chosen===shot.frame?'':chosen)}>{chosen===shot.frame?'Undo approval':'Approve frame'}</button>}
            {previous?.take&&<button className={btn} disabled={busy||playing||review.isFetching} onClick={carryOver}
              title="Seamless continuity: start this shot exactly where the chosen take for the previous shot ends.">Continue from shot {index}’s last frame · free</button>}
          </div>
          {confirmation===content+':'+index+':'+row.signature&&<div role="group" aria-label="Confirm frame generation" className="space-y-2 rounded-lg border p-3">
            <p>Generate one image for {data.credits} credits? {data.byok?'Your OpenAI account will also be billed. ':''}No video will be generated.</p>
            <button className={main} disabled={busy||review.isFetching} onClick={generate}>Confirm frame generation</button>
            <button className={btn} onClick={()=>setConfirmation(undefined)}>Cancel frame generation</button>
          </div>}
          <p className="text-xs text-neutral-600">One OpenAI image per request. {data.byok?'Your provider charges apply separately. ':''}Preview is silent. Save to account to keep your selections across devices.</p>
        </>}
        {error&&<p role="alert">{error}</p>}
      </div>
    </div>
  </>
}
