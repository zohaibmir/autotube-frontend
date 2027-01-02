import {useState} from 'react'
import {useMutation,useQueryClient} from '@tanstack/react-query'
import apiClient from '@api/client'
import {useAuthStore} from '@store/auth'
import {filmCreativeKey} from './filmInputs'
import type {Project} from './CinematicPage'
import {useCinematicFilmLimit} from './AnimationPanel'

const path='/api/cinematic/animation/retake'
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50'
const field='w-full rounded-lg border p-2 text-sm'
type Mode='replace_video'|'replace_audio'|'replace_audio_and_video'
export default function RetakeControls({film,index,onCreated}:{film:Project;index:number;onCreated?:(id:string)=>void}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const lengthMax=film.shots[index].seconds
  const [start,setStart]=useState(0)
  const [length,setLength]=useState(Math.min(4,lengthMax))
  const [mode,setMode]=useState<Mode>('replace_video')
  const [prompt,setPrompt]=useState('')
  const [rights,setRights]=useState(false)
  const body={film,index,start,length,mode,prompt}
  const fingerprint=JSON.stringify({...body,film:filmCreativeKey(film)})
  const quote=useMutation({mutationFn:async(value:{body:typeof body;fingerprint:string})=>(await apiClient.post<{credits:number;usd:number;byok:boolean;signature:string}>(path+'/quote',value.body)).data})
  const current=quote.variables?.fingerprint===fingerprint?quote.data:undefined
  const generate=useMutation({mutationFn:async(signature:string)=>apiClient.post<{id:string}>(path,{...body,signature,attempt:crypto.randomUUID(),rights_confirmed:true}),onSuccess:response=>{
    onCreated?.(response.data.id)
    quote.reset();void cache.invalidateQueries({queryKey:['cinematic-animation',owner,'takes']});void cache.invalidateQueries({queryKey:['cinematic-animation',owner,'progress']})
  }})
  const valid=start>=0&&length>=2&&length<=21&&start+length<=lengthMax&&!!prompt.trim()
  const error=generate.error||quote.error
  const detail=(error as {response?:{data?:{detail?:unknown}}}|null)?.response?.data?.detail
  return <details className="space-y-2 rounded-lg border p-3"><summary className="cursor-pointer font-medium">Repair selected take · LTX Pro</summary>
    <p className="text-xs text-neutral-600">Regenerate a particular interval while retaining the original take. LTX bills the entire source clip and returns a 1080p repair candidate.</p>
    <div className="grid gap-2 sm:grid-cols-3"><label>Start (seconds)<input className={field} type="number" min={0} max={lengthMax-2} step={0.25} value={start} onChange={e=>setStart(Number(e.target.value))}/></label><label>Repair duration<input className={field} type="number" min={2} max={Math.min(21,lengthMax-start)} step={0.25} value={length} onChange={e=>setLength(Number(e.target.value))}/></label><label>Replace<select className={field} value={mode} onChange={e=>setMode(e.target.value as Mode)}><option value="replace_video">Picture only</option><option value="replace_audio">Sound only</option><option value="replace_audio_and_video">Picture and sound</option></select></label></div>
    <label className="block">Repair instructions<textarea className={field} maxLength={1000} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Describe the specific moment to correct"/></label>
    <button className={button} disabled={!valid||quote.isPending||generate.isPending} onClick={()=>quote.mutate({body,fingerprint})}>Review repair cost</button>
    {current&&<div className="rounded border p-2 space-y-2"><p>{current.credits} credits · estimated ${current.usd.toFixed(2)}{current.byok?' on your personal key':''}</p><label className="flex gap-2 items-center"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I have permission to send this source video and its audio to LTX.</label><button className={button+' bg-slate-900 text-white'} disabled={!rights||generate.isPending} onClick={()=>generate.mutate(current.signature)}>Approve repair · {current.credits} credits</button></div>}
    {error&&<p role="alert" className="text-red-700">{typeof detail==='string'?detail:'Unable to prepare the repair.'}</p>}
    {generate.isSuccess&&<p role="status">Repair queued. Review the new take when it is ready.</p>}
  </details>
}

export function ExtendControls({film,index,onCreated}:{film:Project;index:number;onCreated?:(id:string)=>void}){
  const chapterLimit=useCinematicFilmLimit()
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const max=Math.min(19,30-film.shots[index].seconds,chapterLimit-film.shots.reduce((sum,s)=>sum+s.seconds,0))
  const [length,setLength]=useState(Math.min(4,Math.max(2,max)))
  const [prompt,setPrompt]=useState('')
  const [rights,setRights]=useState(false)
  const body={film,index,length,prompt}
  const fingerprint=JSON.stringify({...body,film:filmCreativeKey(film)})
  const quote=useMutation({mutationFn:async(value:{body:typeof body;fingerprint:string})=>(await apiClient.post<{credits:number;usd:number;byok:boolean;signature:string;extension:{context:number;length:number}}>('/api/cinematic/animation/extend/quote',value.body)).data})
  const current=quote.variables?.fingerprint===fingerprint?quote.data:undefined
  const generate=useMutation({mutationFn:async(signature:string)=>apiClient.post<{id:string}>('/api/cinematic/animation/extend',{...body,signature,attempt:crypto.randomUUID(),rights_confirmed:true}),onSuccess:response=>{
    onCreated?.(response.data.id)
    quote.reset();void cache.invalidateQueries({queryKey:['cinematic-animation',owner,'takes']});void cache.invalidateQueries({queryKey:['cinematic-animation',owner,'progress']})
  }})
  if(max<2)return null
  const error=generate.error||quote.error
  const detail=(error as {response?:{data?:{detail?:unknown}}}|null)?.response?.data?.detail
  return <details className="space-y-2 rounded-lg border p-3"><summary className="cursor-pointer font-medium">Extend selected take · LTX Pro</summary>
    <p className="text-xs text-neutral-600">Continue the untrimmed source using its final frames as context. The new take will be longer; your existing take and cut stay available.</p>
    <label className="block">Additional seconds<input className={field} type="number" min={2} max={max} step={1} value={length} onChange={e=>setLength(Math.trunc(Number(e.target.value)))}/></label>
    <label className="block">Continuation instructions<textarea className={field} maxLength={1000} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Describe the next action and ending pose"/></label>
    <button className={button} disabled={!prompt.trim()||length<2||length>max||quote.isPending||generate.isPending} onClick={()=>quote.mutate({body,fingerprint})}>Review extension cost</button>
    {current&&<div className="rounded border p-2 space-y-2"><p>{current.credits} credits · estimated ${current.usd.toFixed(2)}{current.byok?' on your personal key':''} · {current.extension.context}s context + {current.extension.length}s new motion</p><label className="flex gap-2 items-center"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I have permission to send this source video and its audio to LTX.</label><button className={button+' bg-slate-900 text-white'} disabled={!rights||generate.isPending} onClick={()=>generate.mutate(current.signature)}>Approve extension · {current.credits} credits</button></div>}
    {error&&<p role="alert" className="text-red-700">{typeof detail==='string'?detail:'Unable to prepare the extension.'}</p>}
    {generate.isSuccess&&<p role="status">Extension queued. Choose the longer take when it is ready.</p>}
  </details>
}
