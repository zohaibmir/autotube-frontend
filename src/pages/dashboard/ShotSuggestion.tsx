import {useMutation} from '@tanstack/react-query'
import apiClient from '@api/client'
import type {Project} from './CinematicPage'
import {sameFilmCreativeContent} from './filmInputs'

type Shot=Project['shots'][number]
type Props={film:Project;index:number;mode:'next'|'motion';apply:(patch:Partial<Shot>)=>void}
const button='rounded-lg border px-3 py-2 text-sm disabled:opacity-50'

export default function ShotSuggestion({film,index,mode,apply}:Props){
  const next=mode==='next'
  const suggestion=useMutation({
    mutationFn:async(snapshot:{film:Project;index:number;mode:Props['mode']})=>{
      const {data}=await apiClient.post<{shots?:Shot[];motion?:string}>('/api/cinematic/films/director',snapshot)
      if(snapshot.mode==='next'&&data.shots?.length===1)return data.shots[0]
      if(snapshot.mode==='motion'&&data.motion)return {motion:data.motion} as Partial<Shot>
      throw new Error('Missing direction')
    }
  })
  const item=sameFilmCreativeContent(suggestion.variables?.film,film)&&suggestion.variables?.index===index&&suggestion.variables?.mode===mode&&suggestion.data
  const error=(suggestion.error as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail
  return <div className="space-y-2 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <button className={button} disabled={suggestion.isPending||(next?film.shots.length>=180:!film.shots[index].action.trim())}
        onClick={()=>suggestion.mutate({film,index,mode})}>{suggestion.isPending?'Writing…':next?'Suggest next shot with AI':'Suggest motion notes with AI'}</button>
      <span className="text-xs text-neutral-600">Uses writing credits · Review before applying</span>
    </div>
    {suggestion.isError&&<p role="alert">{typeof error==='string'?error:'Could not get a suggestion. Your draft is unchanged.'}</p>}
    {item&&<div className="space-y-2 rounded-xl border bg-slate-50 p-3">
      <strong>{next?'Shot '+(film.shots.length+1)+' · 5s':'Shot '+(index+1)+' · Motion suggestion'}</strong>
      {next?<><p>{item.action}</p><p>{item.framing} · {item.movement}</p><p>Sound · {item.sound}</p></>:<p>{item.motion}</p>}
      <div className="flex gap-2">
        <button className={button+' bg-slate-900 text-white'} onClick={()=>{apply(item);suggestion.reset()}}>{next?'Append shot':'Use motion notes'}</button>
        <button className={button} onClick={()=>suggestion.reset()}>Dismiss</button>
      </div>
    </div>}
  </div>
}
