import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Play, Trash2 } from 'lucide-react'
import apiClient from '@api/client'
import { upgradeHref } from '@lib/planBlock'
import { useAuthStore } from '@store/auth'
import type { Project } from './CinematicPage'

type Sample={id:string;title:string;summary:string;format:string;seconds:number;shots:number}
const path='/api/cinematic/showcase'
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-40'

function useMedia(url:string,enabled=true){
  const owner=useAuthStore(s=>s.user?.id)
  const media=useQuery({queryKey:['showcase-media',owner,url],enabled,staleTime:Infinity,retry:1,
    queryFn:async()=>(await apiClient.get<Blob>(url,{responseType:'blob'})).data})
  const [src,setSrc]=useState('')
  useEffect(()=>{
    if(!media.data){setSrc('');return}
    const next=URL.createObjectURL(media.data)
    setSrc(next)
    return ()=>URL.revokeObjectURL(next)
  },[media.data])
  return {src,failed:media.isError,retry:media.refetch}
}

function clock(seconds:number){return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')}

function reason(error:unknown){
  const msg=(error as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail
  return typeof msg==='string'?msg:'Could not open the template. Try again in a moment.'
}

export default function SampleFilms({open,studio,locked,first}:{open:(p:Project)=>void;studio:boolean;locked:boolean;first:boolean}){
  const owner=useAuthStore(s=>s.user?.id)
  const admin=useAuthStore(s=>['admin','super_admin'].includes(s.user?.role??''))
  const cache=useQueryClient()
  const [watching,watch]=useState<Sample>()
  const list=useQuery({queryKey:['showcase',owner],enabled:!!owner,retry:false,
    queryFn:async()=>(await apiClient.get<Sample[]>(path)).data})
  const copy=useMutation({mutationFn:async(id:string)=>(await apiClient.post<Project>(path+'/'+id+'/template')).data,
    onSuccess:film=>{
      void cache.invalidateQueries({queryKey:['cinematic-library']})
      void cache.invalidateQueries({queryKey:['locations']})
      open(film)
      document.getElementById('film-story')?.scrollIntoView({behavior:'smooth'})
    }})
  const remove=useMutation({mutationFn:async(id:string)=>apiClient.delete(path+'/'+id),
    onSuccess:(_,id)=>{if(watching?.id===id)watch(undefined);void cache.invalidateQueries({queryKey:['showcase']})}})
  if(list.isError)return <section className="rounded-lg border p-3 space-y-2" aria-label="Sample films">
    <p role="alert">Could not load sample films. Your current draft is unchanged.</p>
    <button className={button} disabled={list.isFetching} onClick={()=>list.refetch()}>Retry sample films</button>
  </section>
  if(!list.data?.length)return null
  return <details open={first||undefined}>
    <summary className="cursor-pointer font-semibold">Sample films <span className="ml-2 text-xs font-normal text-neutral-600">Made with Cinematic Studio · Watch one, then open it as your template</span></summary>
    <div className="mt-3 space-y-3">
      <div className="flex gap-3 overflow-x-auto sm:grid sm:grid-cols-2 lg:grid-cols-3">
        {list.data.map(sample=><Card key={sample.id} sample={sample} playing={watching?.id===sample.id} watch={()=>watch(sample)}>
          {studio?<button className={button} disabled={copy.isPending} onClick={()=>copy.mutate(sample.id)}>
            {copy.isPending&&copy.variables===sample.id?'Copying cast and frames…':'Open as template'}</button>:
            locked?<Link className="text-sm font-semibold underline" to={upgradeHref('starter')}>Upgrade to open as a template</Link>:
            <button className={button} disabled>Checking plan…</button>}
          {admin&&<button className={button} aria-label={'Remove sample '+sample.title} disabled={remove.isPending}
            onClick={()=>{if(confirm('Remove “'+sample.title+'” from sample films for every creator?'))remove.mutate(sample.id)}}><Trash2 size={16}/></button>}
        </Card>)}
      </div>
      {copy.isError&&<p role="alert">{reason(copy.error)}</p>}
      {remove.isError&&<p role="alert">Could not remove the sample film.</p>}
      {watching&&<Player key={watching.id} sample={watching}/>}
    </div>
  </details>
}

function Card({sample,playing,watch,children}:{sample:Sample;playing:boolean;watch:()=>void;children:React.ReactNode}){
  const poster=useMedia(path+'/'+sample.id+'/poster')
  const portrait=sample.format==='9:16'
  return <div className={'flex min-w-[85%] gap-3 rounded-xl border bg-white p-2 sm:min-w-0 '+(playing?'border-neutral-900':'border-neutral-200')}>
    <button aria-label={'Watch '+sample.title} onClick={watch}
      className={'relative shrink-0 overflow-hidden rounded-lg bg-slate-900 focus-visible:ring-2 '+(portrait?'w-24 aspect-[9/16]':'w-40 aspect-video')}>
      {poster.src&&<img src={poster.src} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
      <Play className="absolute inset-0 m-auto rounded-full bg-black/60 p-2 text-white" size={36}/>
    </button>
    <div className="min-w-0 flex-1 space-y-1">
      <div className="font-semibold">{sample.title}</div>
      <p className="text-xs text-neutral-600">{clock(sample.seconds)} · {sample.shots} shots · {sample.format}</p>
      <p className="line-clamp-3 text-xs text-neutral-700">{sample.summary}</p>
      <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>
    </div>
  </div>
}

function Player({sample}:{sample:Sample}){
  const video=useMedia(path+'/'+sample.id+'/video')
  if(video.failed)return <button className={button} onClick={()=>video.retry()}>Retry loading {sample.title}</button>
  if(!video.src)return <p role="status" className="rounded-lg bg-slate-950 p-6 text-center text-slate-200">Loading {sample.title}…</p>
  return <video src={video.src} controls autoPlay playsInline aria-label={sample.title}
    className={'mx-auto rounded-lg bg-black '+(sample.format==='9:16'?'h-[28rem] max-w-full':'aspect-video w-full')}/>
}
