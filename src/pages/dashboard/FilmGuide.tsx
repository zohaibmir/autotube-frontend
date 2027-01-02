import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import apiClient from '@api/client'
import { useAuthStore } from '@store/auth'
import type { Project } from './CinematicPage'
import {filmCreativeKey,filmExportKey} from './filmInputs'
import {FilmBudget} from './FilmBudget'
import {FilmHealth,type ReviewEvidence,type InspectionEvidence,type ExportIdentity} from './FilmHealth'

type Step='story'|'cast'|'board'|'animation'|'audio'|'export'|'action'
type Status={approved:boolean;selected:boolean;available:boolean;active:boolean;failed:boolean}
export type GuideState={
  request?:{step:Step}
  go:(step:Step,index?:number)=>void
  rows?:Status[]
  pilot:boolean
  reviews?:ReviewEvidence[]
  inspection?:InspectionEvidence
  recordReview?:(review:ReviewEvidence)=>void
  recordInspection?:(inspection:InspectionEvidence)=>void
  recordExport?:(identity:ExportIdentity)=>void
}
export const GuideContext=createContext<GuideState>({go:()=>{},pilot:false})

export function useGuidePanel(step:Step){
  const {request}=useContext(GuideContext)
  const [open,setOpen]=useState(false)
  useLayoutEffect(()=>{
    if(request?.step===step||(step==='audio'&&request?.step==='export'))setOpen(true)
  },[request,step])
  return [open,setOpen] as const
}

export function useFilmGuide(film:Project,select:(i:number)=>void,pilot:boolean,locked=false){
  const owner=useAuthStore(s=>s.user?.id)
  const [request,jump]=useState<{step:Step;draft:string}>()
  const [ready,setReady]=useState('')
  const [reviews,setReviews]=useState<ReviewEvidence[]>([])
  const [inspection,setInspection]=useState<InspectionEvidence>()
  const [readyExport,recordExport]=useState<ExportIdentity>()
  const exportContent=filmExportKey(film)
  const currentExport=readyExport?.fingerprint===exportContent?readyExport:undefined
  const inspectionTarget=useRef(currentExport)
  inspectionTarget.current=currentExport
  const recordReview=useCallback((review:ReviewEvidence)=>setReviews(old=>[
    ...old.filter(r=>r.kind!==review.kind||r.index!==review.index),review,
  ]),[])
  const recordInspection=useCallback((evidence:InspectionEvidence)=>{
    const target=inspectionTarget.current
    if(target&&evidence.fingerprint===target.fingerprint&&evidence.exportId===target.exportId)setInspection(evidence)
  },[])
  const content=filmCreativeKey(film)
  const hasFrames=film.shots.some(s=>s.frame||s.take)
  useEffect(()=>{
    if(!pilot||!hasFrames)return
    const timer=setTimeout(()=>setReady(content),400)
    return ()=>clearTimeout(timer)
  },[content,pilot,hasFrames])
  const progress=useQuery({
    queryKey:['cinematic-animation',owner,'progress',content],
    enabled:pilot&&hasFrames&&ready===content,retry:false,
    queryFn:async()=>{
      const {data}=await apiClient.post<{shots:Status[]}>('/api/cinematic/animation/progress',film)
      if(!Array.isArray(data.shots)||data.shots.length!==film.shots.length)throw Error()
      return data.shots
    },
    refetchInterval:q=>q.state.data?.some(row=>row.active)?6000:false,
  })
  function go(step:Step,index?:number){
    if(index!==undefined&&index>=0)select(index)
    jump({step,draft:film.id})
  }
  useEffect(()=>{
    if(!request||request.draft!==film.id)return
    const frame=requestAnimationFrame(()=>{
      const target=document.getElementById('film-'+request.step)
      target?.focus({preventScroll:true})
      target?.scrollIntoView({block:'start'})
    })
    return ()=>cancelAnimationFrame(frame)
  },[request,film.id])
  return {request:request?.draft===film.id?request:undefined,go,pilot,locked,rows:progress.data,
    checking:pilot&&hasFrames&&!progress.data&&!progress.isError,error:progress.isError,retry:progress.refetch,
    reviews:reviews.filter(r=>r.fingerprint===content),
    inspection:inspection?.fingerprint===exportContent&&inspection.exportId===currentExport?.exportId?inspection:undefined,
    recordReview,recordInspection,recordExport}
}

export function FilmGuide({film,guide,edit}:{film:Project;guide:ReturnType<typeof useFilmGuide>;edit:(patch:Partial<Project>)=>void}){
  const owner=useAuthStore(s=>s.user?.id)
  const {rows,go,pilot}=guide
  const shots=film.shots
  const blank=shots.findIndex(s=>!s.action.trim())
  const artwork=shots.findIndex((s,i)=>!s.frame||(rows&&!rows[i].approved))
  const selection=shots.findIndex((s,i)=>!s.take||(rows&&!rows[i].selected))
  const approved=shots.filter((s,i)=>rows?rows[i].approved:s.frame).length
  const picked=shots.filter((s,i)=>rows?rows[i].selected:s.take).length
  const working=new Set(shots.filter((_,i)=>rows?.[i].active).map(s=>s.frame)).size
  const review=rows?.findIndex(r=>r.approved&&!r.selected&&r.available)??-1
  const cast=film.cast?.members.length??0
  const story=!!film.idea.trim()
  const audio=!!film.music||!!film.ambience||shots.some(s=>s.recording||s.effects?.length)
  const next=(!story?'story':blank>=0?'action':artwork>=0?'board':!pilot||selection>=0?'animation':'export') as Step
  const target=next==='action'?blank:next==='board'?artwork:next==='animation'?(review>=0?review:selection):-1
  const prompt=!story?'Describe your story':blank>=0?'Write the action':artwork>=0?'Review opening frame':
    !pilot?'Compare models':review>=0?'Choose a take':selection<0?'Preview your film':
    rows?.[selection]?.active?'View render progress':rows?.[selection]?.failed?'Review failed test':'Plan animation'
  const steps:[Step,string,string][]=[
    ['story','Story',story?'Brief added':'Start here'],
    ['cast','Characters',cast?cast+' in cast':'Optional'],
    ['board','Storyboard',approved+'/'+shots.length+' frames'],
    ['animation','Animation',pilot?picked+'/'+shots.length+' takes':'Compare'],
  ]
  if(pilot)steps.push(['audio','Audio',audio?'Mix added':film.native_audio===false?'Muted':'Take audio'],['export','Export',film.delivery_format||film.format])
  return <nav aria-label="Film workflow" className="app-surface space-y-3 p-3">
    <div className={'grid grid-cols-2 gap-2 '+(pilot?'sm:grid-cols-3 lg:grid-cols-6':'sm:grid-cols-4')}>
      {steps.map(([step,name,status],i)=>{
        const current=next===step||(next==='action'&&step==='board')
        return <button key={step} aria-current={current?'step':undefined}
          onClick={()=>step==='board'&&blank>=0?go('action',blank):go(step,step==='board'?artwork:step==='animation'?selection:undefined)}
          className={'min-h-11 rounded-lg border p-2 text-left focus-visible:ring-2 '+(current?'border-slate-900 bg-slate-900 text-white':'border-neutral-200 hover:bg-neutral-50')}>
          <span className="block font-medium">{i+1} · {name}</span>
          <span className={'text-xs '+(current?'text-amber-200':'text-neutral-600')}>{status}</span>
        </button>
      })}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-neutral-600" role="status">{guide.checking?'Checking saved approvals…':guide.error?'Showing local selections. Could not verify approvals.':
        working?working+(working===1?' render in progress':' renders in progress'):guide.locked?'Storyboard stills, video and export are on paid plans.':!pilot?'Checking your plan…':'Choose any step. Audio is optional.'}</span>
      {guide.error?<button className="underline" onClick={()=>guide.retry()}>Retry checks</button>:
        <button className="font-semibold underline underline-offset-4" onClick={()=>go(next,target)}>{prompt}{target>=0?' · Shot '+(target+1):''} →</button>}
    </div>
    <FilmBudget key={owner+':'+film.id} film={film} edit={edit} enabled={!!owner} activity={JSON.stringify(rows)}/>
    <FilmHealth film={film} guide={guide}/>
  </nav>
}
