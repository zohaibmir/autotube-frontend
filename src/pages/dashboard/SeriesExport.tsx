import {useState} from 'react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import apiClient,{accountRequest} from '@api/client'
import {apiErrorMessage} from '@lib/apiError'
import {useAuthStore} from '@store/auth'
import type {Project} from './CinematicPage'
import {filmContentKey} from './filmInputs'
import {download} from './FilmHandoff'

type TakeChoice={chapter_id:string;index:number;take_id:string;accept_changed:boolean}
type Options={title:string;format:'16:9'|'9:16';title_seconds:number;outro_seconds:number;takes:TakeChoice[]}
type Preview={signature:string;title:string;seconds:number;max_seconds:number;chapter_limit_seconds:number;issues:string[];note:string;chapters:{
  id:string;title:string;episode_number:number;shots:number;seconds:number;issue:string|null;accepted_shots:number[];
  alternatives:{index:number;selected:string;takes:{id:string;model:string;created:string;usable:boolean;issues:string[]}[]}[];
}[]}
type Job={id:string;status:'waiting'|'working'|'ready'|'failed';progress:number;worker_available?:boolean}
type Recent=Job&{title:string;seconds:number}
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50'
const field='w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm'
const time=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`

export default function SeriesExport({film,saved}:{film:Project;saved:boolean}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const path='/api/cinematic/series/'+encodeURIComponent(film.series_id??'')+'/exports'
  const [title,setTitle]=useState((film.series_title||film.title).slice(0,140))
  const [format,setFormat]=useState<Options['format']>((film.delivery_format||film.format)==='9:16'?'9:16':'16:9')
  const [titleSeconds,setTitleSeconds]=useState(2)
  const [outroSeconds,setOutroSeconds]=useState(5)
  const [takes,setTakes]=useState<TakeChoice[]>([])
  const [jobId,setJobId]=useState('')
  const options:Options={title,format,title_seconds:titleSeconds,outro_seconds:outroSeconds,takes}
  const fingerprint=JSON.stringify(options)
  const content=filmContentKey(film)
  const preview=useMutation({mutationFn:async(value:{options:Options;content:string})=>
    (await apiClient.post<Preview>(path+'/preview',value.options,accountRequest(owner))).data})
  const current=saved&&preview.isSuccess&&preview.variables?.content===content&&JSON.stringify(preview.variables.options)===fingerprint?preview.data:undefined
  const queue=useMutation({mutationFn:async(value:{options:Options;signature:string})=>{
    const {data}=await apiClient.post<Job>(path,{...value.options,signature:value.signature},accountRequest(owner))
    if(typeof data.id!=='string'||!data.id)throw Error('No export ID returned. Refresh recent exports before trying again.')
    return data
  },onSuccess:job=>{
    setJobId(job.id)
    void cache.invalidateQueries({queryKey:['cinematic-series-exports',owner,film.series_id]})
  }})
  const recent=useQuery({queryKey:['cinematic-series-exports',owner,film.series_id],enabled:!!owner,retry:false,
    queryFn:async({signal})=>(await apiClient.get<Recent[]>(path,{...accountRequest(owner),signal})).data})
  const job=useQuery({queryKey:['cinematic-series-export',owner,jobId],enabled:!!jobId&&!!owner,retry:false,
    queryFn:async({signal})=>(await apiClient.get<Job>('/api/cinematic/animation/exports/'+jobId,{...accountRequest(owner),signal})).data,
    refetchInterval:query=>query.state.data&&!['ready','failed'].includes(query.state.data.status)?2000:false})
  const video=useMutation({mutationFn:async()=>{
    const {data}=await apiClient.get<Blob>('/api/cinematic/animation/exports/'+jobId+'/video',
      {...accountRequest(owner),responseType:'blob'})
    return data
  },onSuccess:data=>{
    if(useAuthStore.getState().user?.id!==owner)return
    const name=(recent.data?.find(item=>item.id===jobId)?.title||current?.title||title||'Full movie').replace(/[/\\]/g,'-')
    download(data,name+'.mp4')
  }})
  function choose(chapter_id:string,index:number,take_id:string,accept_changed=false){
    setTakes(previous=>[...previous.filter(choice=>choice.chapter_id!==chapter_id||choice.index!==index),
      ...(take_id?[{chapter_id,index,take_id,accept_changed}]:[])])
  }
  const running=job.data&&!['ready','failed'].includes(job.data.status)
  const error=preview.error||queue.error||video.error
  return <details className="rounded-xl border border-teal-200 bg-teal-50 p-4">
    <summary className="cursor-pointer font-semibold">Export full movie · All saved chapters</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm">Join your account-saved chapters into one MP4. No scripts or new AI footage. Keep source drafts and older takes unchanged.</p>
      {!saved&&<p role="status" className="text-sm">Save the current chapter to your account first. Unsaved browser changes are not included.</p>}
      <fieldset disabled={queue.isPending} className="grid gap-3 sm:grid-cols-2">
        <label>Movie title<input className={field} aria-label="Full movie title" maxLength={140} value={title} onChange={event=>setTitle(event.target.value)}/></label>
        <label>Format<select className={field} aria-label="Full movie format" value={format} onChange={event=>setFormat(event.target.value==='9:16'?'9:16':'16:9')}><option value="16:9">Widescreen · 16:9</option><option value="9:16">Vertical · 9:16</option></select></label>
        <label>Opening title<select className={field} aria-label="Full movie title duration" value={titleSeconds} onChange={event=>setTitleSeconds(Number(event.target.value))}>{[0,2,3,5,8].map(seconds=><option key={seconds} value={seconds}>{seconds?seconds+' seconds':'None'}</option>)}</select></label>
        <label>Company outro<select className={field} aria-label="Full movie outro duration" value={outroSeconds} onChange={event=>setOutroSeconds(Number(event.target.value))}>{[0,5,10].map(seconds=><option key={seconds} value={seconds}>{seconds?'Plotfinch · '+seconds+' seconds':'None'}</option>)}</select></label>
      </fieldset>
      <p className="text-xs text-neutral-600">One title and outro for the whole movie; chapter screens are omitted. The 5-second outro uses the final logo/website section, including its audio.</p>
      <button className={button} disabled={!saved||preview.isPending||queue.isPending} onClick={()=>preview.mutate({options,content})}>{preview.isPending?'Checking saved chapters…':'Review full movie'}</button>
      {preview.data&&<div className="space-y-3 rounded-lg border bg-white p-3">
        <p className="font-medium">{preview.data.title} · {time(preview.data.seconds)} · {preview.data.chapters.length} chapters</p>
        <p className="text-xs">{preview.data.note} Current limits: {time(preview.data.chapter_limit_seconds)} per chapter; {time(preview.data.max_seconds)} per full movie.</p>
        {preview.data.chapters.map(chapter=><div key={chapter.id} className="space-y-2 border-t pt-2">
          <p>Chapter {chapter.episode_number} · {chapter.title} · {chapter.shots} shots · {time(chapter.seconds)}</p>
          {!!chapter.accepted_shots.length&&<p role="note" className="text-xs text-amber-800">Older footage accepted for this export only: shots {chapter.accepted_shots.join(', ')}. Draft frame/take warnings are not cleared.</p>}
          {chapter.alternatives.map(alternative=>{
            const selection=takes.find(choice=>choice.chapter_id===chapter.id&&choice.index===alternative.index)
            const selected=alternative.takes.find(take=>take.id===selection?.take_id)
            return <div key={alternative.index} className="space-y-1 rounded border p-2">
              <label>Shot {alternative.index+1} export take<select className={field} aria-label={`Chapter ${chapter.episode_number} shot ${alternative.index+1} export take`} value={selection?.take_id??''} onChange={event=>choose(chapter.id,alternative.index,event.target.value)}>
                <option value="">Use the draft selection</option>
                {alternative.takes.map(take=><option key={take.id} value={take.id}>{take.model} · {take.usable?'Current':'Older footage — review changes'} · {new Date(take.created).toLocaleString()}</option>)}
              </select></label>
              {selected&&!selected.usable&&<><p className="text-xs text-amber-800">{selected.issues.join(' · ')}</p><label className="flex gap-2 text-xs"><input type="checkbox" checked={!!selection?.accept_changed} onChange={event=>choose(chapter.id,alternative.index,selected.id,event.target.checked)}/> I reviewed this older footage and accept it in this export only. Keep the draft warnings.</label></>}
              {!alternative.takes.length&&<p className="text-xs">No ready matching-duration take. Review this shot in the chapter before exporting.</p>}
            </div>
          })}
        </div>)}
        {preview.data.issues.map(issue=><p key={issue} role="alert" className="text-sm text-amber-900">{issue}</p>)}
        {!current&&<p role="status">The chapter or export choices changed. Review the full movie again.</p>}
        {current&&!current.issues.length&&<div role="group" aria-label="Confirm full movie export" className="space-y-2">
          <p className="text-sm">Confirm {time(current.seconds)} in chapter order. Only existing footage and selected audio are used; the worker continues if you leave.</p>
          <button className={button+' bg-slate-900 text-white'} disabled={queue.isPending||!!running} onClick={()=>queue.mutate({options,signature:current.signature})}>Confirm full movie export</button>
        </div>}
      </div>}
      {error&&<p role="alert">{apiErrorMessage(error,'Could not prepare the full movie. Refresh saved chapters or recent exports before retrying.')}</p>}
      {job.isError&&<button className={button} onClick={()=>job.refetch()}>Reconnect to export status</button>}
      {jobId&&<div className="space-y-2 rounded border bg-white p-3">
        <p role="status">Export {jobId.slice(0,12)} · {job.data?.status??'Checking'}{running?` · ${job.data?.progress??0}%`:''}</p>
        {job.data?.status==='waiting'&&job.data.worker_available===false&&<p role="alert">The worker is unavailable. This export remains queued; reconnect later instead of creating duplicates.</p>}
        {job.data?.status==='failed'&&<p role="alert">Export failed. Check saved takes, audio and screens, then review again before retrying.</p>}
        {job.data?.status==='ready'&&<button className={button+' bg-slate-900 text-white'} disabled={video.isPending} onClick={()=>video.mutate()}>{video.isPending?'Fetching movie…':'Download full movie'}</button>}
      </div>}
      {recent.isError?<button className={button} onClick={()=>recent.refetch()}>Retry recent exports</button>:!!recent.data?.length&&<div className="space-y-1"><p className="text-sm font-medium">Recent full-movie exports</p>{recent.data.map(item=><button key={item.id} className={button+' block w-full text-left'} onClick={()=>{setJobId(item.id);video.reset()}}>Open {item.title} · {time(item.seconds)} · {item.status}</button>)}</div>}
    </div>
  </details>
}
