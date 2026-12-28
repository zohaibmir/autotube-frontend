import {useEffect,useRef,useState} from 'react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import apiClient from '@api/client'
import {useAuthStore} from '@store/auth'

type Permission='view'|'comment'
type Comment={id:string;seconds:number;text:string;name:string;resolved:number;created_at:number}
type Review={id:string;permission:Permission;expires_at:number;revoked:number}
const path='/api/cinematic/reviews'
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50'
const field='w-full rounded-lg border bg-white p-2 text-sm'
const time=(seconds:number)=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`

export function ReviewLinks({exportId}:{exportId:string}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const key=['cinematic-review-links',owner,exportId]
  const [open,setOpen]=useState(false)
  const [permission,setPermission]=useState<Permission>('comment')
  const [days,setDays]=useState(3)
  const [selected,setSelected]=useState('')
  const [link,setLink]=useState('')
  const links=useQuery({queryKey:key,enabled:open,retry:false,queryFn:async()=>(await apiClient.get<Review[]>(path,{params:{export_id:exportId}})).data})
  const create=useMutation({mutationFn:async()=>(await apiClient.post<{id:string;token:string}>(path,{export_id:exportId,permission,days})).data,onSuccess:data=>{
    setLink(location.origin+'/app/cinematic#review='+data.token);setSelected(data.id);void cache.invalidateQueries({queryKey:key})
  }})
  const revoke=useMutation({mutationFn:async(id:string)=>apiClient.delete(path+'/'+id),onSuccess:()=>{setLink('');void cache.invalidateQueries({queryKey:key})}})
  const comments=useQuery({queryKey:['cinematic-review-comments',owner,selected],enabled:!!selected&&open,retry:false,queryFn:async()=>(await apiClient.get<Comment[]>(path+'/'+selected+'/comments')).data})
  const resolve=useMutation({mutationFn:async(item:Comment)=>apiClient.put(path+'/'+selected+'/comments/'+item.id,null,{params:{resolved:!item.resolved}}),onSuccess:()=>comments.refetch()})
  return <section className="rounded-lg border p-3 space-y-3" aria-label="Film reviews"><div className="flex justify-between items-center"><strong>Share for review</strong><button className={button} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Close reviews':'Review links'}</button></div>
    {open&&<><p className="text-xs text-neutral-600">Share this finished version with signed-in reviewers. You can revoke links or restrict commenting. Links stop working when the private export expires.</p>
      <div className="grid gap-2 sm:grid-cols-2"><label>Reviewer permission<select className={field} value={permission} onChange={e=>setPermission(e.target.value as Permission)}><option value="comment">View and comment</option><option value="view">View only</option></select></label><label>Link expires<select className={field} value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,3,7].map(n=><option key={n} value={n}>{n} {n===1?'day':'days'}</option>)}</select></label></div>
      <button className={button} disabled={create.isPending} onClick={()=>create.mutate()}>Create review link</button>
      {link&&<div className="space-y-2"><label className="block">Review link<input readOnly className={field} value={link} onFocus={e=>e.target.select()}/></label><button className={button} onClick={()=>void navigator.clipboard?.writeText(link).catch(()=>{})}>Copy review link</button></div>}
      {(create.isError||revoke.isError||links.isError)&&<p role="alert">Could not complete the review request. Check that the export is still available.</p>}
      {(Array.isArray(links.data)?links.data:[]).map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"><span>{r.permission==='comment'?'Comment link':'View link'} · {r.revoked?'Revoked':r.expires_at<Date.now()/1000?'Expired':new Date(r.expires_at*1000).toLocaleDateString()}</span><div className="flex gap-2"><button className={button} onClick={()=>setSelected(r.id)}>Review comments</button><button className={button} disabled={!!r.revoked||revoke.isPending} onClick={()=>revoke.mutate(r.id)}>Revoke link</button></div></div>)}
      {selected&&<div className="space-y-2"><h3 className="font-medium">Timestamped feedback</h3>{comments.isError?<p>Could not load comments.</p>:(Array.isArray(comments.data)?comments.data:[]).map(c=><article className="rounded-lg bg-neutral-50 p-2" key={c.id}><strong>{time(c.seconds)} · {c.name}</strong><p>{c.text}</p><button className={button} disabled={resolve.isPending} onClick={()=>resolve.mutate(c)}>{c.resolved?'Reopen comment':'Mark resolved'}</button></article>)}{comments.data?.length===0&&<p className="text-xs">No feedback yet.</p>}</div>}
    </>}
  </section>
}

export function ReviewPage({token}:{token:string}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const key=['cinematic-review-access',owner,token]
  const query=useQuery({queryKey:key,enabled:!!owner,retry:false,queryFn:async()=>(await apiClient.post<{title:string;seconds:number;permission:Permission;comments:Comment[]}>(path+'/open',{token})).data})
  const [src,setSrc]=useState('')
  const [seconds,setSeconds]=useState(0)
  const [text,setText]=useState('')
  const [name,setName]=useState('Reviewer')
  const player=useRef<HTMLVideoElement>(null)
  const video=useQuery({queryKey:[...key,'video'],enabled:!!query.data,retry:false,queryFn:async()=>(await apiClient.post<Blob>(path+'/video',{token},{responseType:'blob'})).data})
  useEffect(()=>{if(!video.data)return;const url=URL.createObjectURL(video.data);setSrc(url);return()=>URL.revokeObjectURL(url)},[video.data])
  const send=useMutation({mutationFn:async()=>apiClient.post(path+'/comment',{token,seconds,text,name}),onSuccess:()=>{setText('');void cache.invalidateQueries({queryKey:key})}})
  return <div className="app-page max-w-4xl mx-auto space-y-4 text-sm"><a href="/app/cinematic" className="underline">Back to Cinematic Studio</a>
    {query.isError?<div role="alert" className="app-surface p-4">This review link is expired, revoked or unavailable.</div>:query.isLoading||!query.data?<p>Loading review…</p>:<>
      <h1 className="text-xl font-semibold">{query.data.title} · Film review</h1>
      {src?<video ref={player} src={src} controls playsInline className="w-full max-h-[60vh] rounded-xl bg-black"/>:video.isError?<button className={button} onClick={()=>video.refetch()}>Retry video</button>:<p>Loading review video…</p>}
      {query.data.permission==='comment'&&<form className="app-surface p-4 space-y-2" onSubmit={e=>{e.preventDefault();send.mutate()}}><h2 className="font-semibold">Add timestamped feedback</h2><div className="flex gap-2 items-end"><label>Time (seconds)<input type="number" className={field} min={0} max={query.data.seconds} step={0.1} value={seconds} onChange={e=>setSeconds(Number(e.target.value))}/></label><button className={button} type="button" onClick={()=>setSeconds(Math.round((player.current?.currentTime??0)*10)/10)}>Use playhead</button></div><label className="block">Display name<input className={field} maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label><label className="block">Comment<textarea className={field} required maxLength={1000} value={text} onChange={e=>setText(e.target.value)}/></label><button className={button} disabled={!text.trim()||send.isPending}>Add comment</button>{send.isError&&<p role="alert">Comment could not be saved.</p>}</form>}
      <section className="app-surface p-4 space-y-2"><h2 className="font-semibold">Feedback</h2>{query.data.comments.map(c=><article key={c.id} className="rounded border p-2"><button className="underline font-semibold" onClick={()=>{if(player.current)player.current.currentTime=c.seconds}}>{time(c.seconds)}</button> · {c.name}{c.resolved?' · Resolved':''}<p>{c.text}</p></article>)}{!query.data.comments.length&&<p>No feedback yet.</p>}<button className={button} onClick={()=>query.refetch()}>Refresh feedback</button></section>
    </>}
  </div>
}
