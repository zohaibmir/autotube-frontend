import {useFilmVoices} from './FilmVoices'
import {useContext,useState} from 'react'
import {useMutation} from '@tanstack/react-query'
import apiClient from '@api/client'
import type {Project} from './CinematicPage'
import {filmContentKey,filmExportKey} from './filmInputs'
import {GuideContext} from './FilmGuide'
import type {TechnicalReport} from './FilmHealth'

const btn='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50'
export function download(data:Blob,name:string){
  const url=URL.createObjectURL(data);const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export function FilmHandoff({film}:{film:Project}){
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  const base=(film.title||'film').replace(/[^a-zA-Z0-9_-]+/g,'-')
  const name=(i:number)=>`shot-${String(i+1).padStart(2,'0')}-${(film.shots[i].take||'missing').replace(/[^a-zA-Z0-9_-]/g,'')}.mp4`
  function csv(){
    const quote=(value:unknown)=>{const s=String(value??'');return '"'+(/^[=+\-@]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"'}
    const rows=[['Shot','Source file','Source in (s)','Source out (s)','Cut start (s)','Cut end (s)','Transition','Scene','Action','Dialogue']]
    let position=film.opening?.seconds??0
    film.shots.forEach((s,i)=>{const start=s.trim_start??0;const end=s.seconds-(s.trim_end??0);const next=position+end-start;rows.push([String(i+1),name(i),String(start),String(end),String(position),String(next),s.transition||'cut',s.scene||'',s.action,(s.lines??[]).map(l=>l.text).join(' / ')]);position=next})
    download(new Blob([rows.map(row=>row.map(quote).join(',')).join('\n')],{type:'text/csv;charset=utf-8'}),base+'-shot-list.csv')
  }
  async function clip(index:number){
    const id=film.shots[index].take;if(!id)return
    setBusy(id);setError('')
    try{const response=await apiClient.get<Blob>('/api/cinematic/animation/sample/'+encodeURIComponent(id)+'/video',{responseType:'blob'});download(response.data,name(index))}catch{setError('The selected source clip could not be downloaded.')}
    finally{setBusy('')}
  }
  return <details className="rounded-lg border p-3 space-y-2"><summary className="font-medium cursor-pointer">Editing handoff</summary><p className="text-xs text-neutral-600">Download the shot timings and original selected clips for editing elsewhere. The shot list uses the retained source in/out points.</p><div className="flex flex-wrap gap-2"><button className={btn} onClick={csv}>Download shot list CSV</button><button className={btn} onClick={()=>download(new Blob([filmContentKey(film)],{type:'application/json'}),base+'-storyboard.json')}>Download storyboard JSON</button></div><div className="flex flex-wrap gap-2">{film.shots.map((s,i)=>s.take&&<button key={i} className={btn} disabled={!!busy} onClick={()=>void clip(i)}>{busy===s.take?'Downloading…':'Source shot '+(i+1)}</button>)}</div>{error&&<p role="alert">{error}</p>}</details>
}

function timecode(seconds:number){
  const tenths=Math.round(seconds*10)
  return Math.floor(tenths/600)+':'+((tenths%600)/10).toFixed(1).padStart(4,'0')
}

export function TechnicalReview({exportId,seek,film,starts,storyEnd}:{
  exportId:string;seek:(seconds:number)=>void;film:Project;starts:number[];storyEnd:number
}){
  const guide=useContext(GuideContext)
  const fingerprint=filmExportKey(film)
  const scan=useMutation({
    mutationFn:async(request:{fingerprint:string;exportId:string})=>{
      const {data}=await apiClient.post<TechnicalReport>('/api/cinematic/animation/exports/'+request.exportId+'/inspect',undefined,{timeout:240000})
      if(typeof data.has_audio!=='boolean'||![data.duration,data.width,data.height].every(n=>Number.isFinite(n)&&n>0)||
        !Array.isArray(data.issues)||data.issues.some(i=>typeof i.message!=='string'||![i.start,i.end].every(Number.isFinite)||i.start<0||i.end<i.start))throw Error('Invalid export inspection')
      return data
    },
    onSuccess:(report,request)=>guide.recordInspection?.({fingerprint:request.fingerprint,exportId:request.exportId,report}),
  })
  const current=scan.variables?.fingerprint===fingerprint&&scan.variables.exportId===exportId
  const report=current?scan.data:undefined
  const {speakers}=useFilmVoices(film)
  const roles=new Map<number,number[]>()
  film.shots.forEach((shot,index)=>{
    for(const id of new Set((shot.lines??[]).filter(l=>l.text.trim()).map(l=>l.speaker))){
      roles.set(id,[...(roles.get(id)??[]),index])
    }
  })
  const repeated=[...roles].filter(([,indices])=>indices.length>1)
  function section(at:number){
    if(film.closing&&at>=storyEnd)return 'Closing screen'
    if(at<starts[0])return 'Opening screen'
    return 'Shot '+starts.filter(start=>start<=at).length
  }
  return <section className="rounded-lg border p-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>Technical quality check</strong>
      <button className={btn} disabled={scan.isPending} onClick={()=>scan.mutate({fingerprint,exportId})}>{scan.isPending?'Checking film…':report?'Check again':'Scan finished film'}</button>
    </div>
    <p className="text-xs text-neutral-600">Check for black or held frames, missing audio and quiet sections. Intentional fades and silence may be flagged. Play from one second before each finding. No credits used.</p>
    {report&&<>
      <p>{report.width} × {report.height} · {Math.round(report.duration)} seconds · {report.has_audio?'Audio present':'Silent'}</p>
      {!report.issues.length&&<p className="text-green-700">No technical concerns detected.</p>}
      {report.issues.map((item,i)=>{
        const first=section(item.start),last=section(Math.max(item.start,item.end-.001))
        return <div className="rounded border p-2" key={i}>
          <button className="underline" onClick={()=>seek(Math.max(0,item.start-1))}>
            {first}{first!==last?' – '+last:''} · {timecode(item.start)}–{timecode(item.end)}
          </button>
          <p>{item.message}</p>
          {item.kind==='quiet_audio'&&item.end>=report.duration-0.25&&item.start<report.duration&&<p className="mt-1 text-xs text-neutral-600">
            A quiet ending may be intentional. Listen first; keep it, trim the last shot, or add an ambience track you have permission to use. A fade lowers existing sound; it cannot fill silence. Preview again without generation credits.
          </p>}
        </div>
      })}
    </>}
    {scan.isError&&current&&<p role="alert">Could not inspect the finished film.</p>}
    {!!repeated.length&&<details className="space-y-2 border-t pt-2">
      <summary className="cursor-pointer font-medium">Compare voices across shots</summary>
      <p className="text-xs">Play each shot with planned dialogue. Listen for changes in accent, pitch and pace. Speaker identity is checked by ear.</p>
      {repeated.map(([id,indices])=><div key={id}>
        <strong>{speakers.find(s=>s.id===id)?.name??'Character '+id}</strong>
        <div className="flex flex-wrap gap-2">{indices.map(i=><button key={i} className={btn} onClick={()=>seek(starts[i])}>Play shot {i+1} · {timecode(starts[i])}</button>)}</div>
      </div>)}
    </details>}
  </section>
}
