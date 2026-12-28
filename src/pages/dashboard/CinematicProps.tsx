import {useEffect,useRef,useState} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {Box} from 'lucide-react'
import apiClient from '@api/client'
import {useAuthStore} from '@store/auth'
import type {Project} from './CinematicPage'

type Prop={id:string;name:string;design:string;has_artwork:boolean;archived:boolean}
type Shot=Project['shots'][number]
const path='/api/cinematic/props'
const btn='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50'
const field='mt-1 w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm'
function Art({prop}:{prop:Prop}){
  const owner=useAuthStore(s=>s.user?.id)
  const image=useQuery({queryKey:['cinematic-prop-art',owner,prop.id],enabled:prop.has_artwork,staleTime:Infinity,retry:false,
    queryFn:async()=>(await apiClient.get<{artwork:string}>(path+'/'+prop.id+'/artwork')).data.artwork})
  return image.data?<img src={image.data} alt={prop.name} className="w-full h-full object-contain"/>:<div className="grid h-full place-items-center bg-slate-100"><Box className="text-slate-500"/></div>
}

export default function CinematicProps({film,index,update}:{film:Project;index:number;update:(patch:Partial<Shot>)=>void}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const key=['cinematic-props',owner]
  const lib=useQuery({queryKey:key,retry:false,enabled:!!owner,queryFn:async()=>(await apiClient.get<Prop[]>(path)).data})
  const props=Array.isArray(lib.data)?lib.data:[]
  const shot=film.shots[index]
  const ids=shot.prop_ids??[]
  const [open,setOpen]=useState(false)
  const [search,setSearch]=useState('')
  const [archived,setArchived]=useState(false)
  const [draft,setDraft]=useState<{name:string;design:string;artwork:string}>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  const latest=useRef({ids,update})
  latest.current={ids,update}
  async function run(action:()=>Promise<void>){
    setBusy(true);setError('')
    try{await action()}catch(e){const detail=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail;setError(typeof detail==='string'?detail:'Unable to finish. Check the image or connection.')}
    finally{setBusy(false)}
  }
  function toggle(id:string){
    if(ids.includes(id)){
      const states={...shot.prop_states};delete states[id]
      update({prop_ids:ids.filter(p=>p!==id),prop_states:states})
    }else if(ids.length<12)update({prop_ids:[...ids,id]})
  }
  async function save(){
    const {data}=await apiClient.post<Prop>(path,draft)
    cache.setQueryData<Prop[]>(key,(old=[])=>[data,...(Array.isArray(old)?old:[])])
    if(draft?.artwork)cache.setQueryData(['cinematic-prop-art',owner,data.id],draft.artwork)
    if(mounted.current){
      setDraft(undefined)
      const current=latest.current
      if(current.ids.length<12)current.update({prop_ids:[...current.ids,data.id]})
    }
    void cache.invalidateQueries({queryKey:key})
  }
  return <section className="rounded-xl app-surface p-4 space-y-3" aria-label="Prop library">
    <div className="flex justify-between gap-2 items-center"><div><h2 className="font-semibold">Props & objects</h2><p className="text-xs text-neutral-600">Reusable designs and shot-specific condition or position.</p></div><button className={btn} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Close prop library':'Prop library'}</button></div>
    <div className="flex flex-wrap gap-2">{ids.map(id=><span className="rounded-full bg-slate-100 px-3 py-1 text-xs" key={id}>{props.find(p=>p.id===id)?.name??'Saved prop'}</span>)}</div>
    {ids.map(id=><label key={id} className="block text-xs">{props.find(p=>p.id===id)?.name??'Prop'} · condition and position<input className={field} maxLength={300} placeholder="Held in left hand, intact, glowing…" value={shot.prop_states?.[id]??''} onChange={e=>update({prop_states:{...shot.prop_states,[id]:e.target.value}})}/></label>)}
    {index>0&&<button className={btn} onClick={()=>update({prop_ids:film.shots[index-1].prop_ids??[],prop_states:film.shots[index-1].prop_states??{}})}>Copy previous shot’s props</button>}
    {open&&<div className="space-y-3">
      <p className="text-xs">Select the objects visible in shot {index+1}. Add them to other shots as needed and refresh the Film Bible after adding new references.</p>
      {lib.isError?<button className={btn} onClick={()=>lib.refetch()}>Retry prop library</button>:null}
      {draft?<form className="rounded-lg border p-3 space-y-2" onSubmit={e=>{e.preventDefault();void run(save)}}>
        <label className="block">Prop name<input className={field} disabled={busy} required maxLength={100} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
        <label className="block">Prop design<textarea className={field} disabled={busy} required maxLength={1000} value={draft.design} placeholder="Materials, shape, colour, size and distinguishing marks" onChange={e=>setDraft({...draft,design:e.target.value})}/></label>
        <label className="block">Upload prop reference<input className={field} disabled={busy} type="file" accept="image/png,image/jpeg" onChange={e=>{const file=e.target.files?.[0];if(!file)return;void run(async()=>{if(file.size>2_000_000||!['image/png','image/jpeg'].includes(file.type))throw Error();const reader=new FileReader();const artwork=await new Promise<string>((resolve,reject)=>{reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file)});setDraft(old=>old?{...old,artwork}:old)})}}/></label>
        {draft.artwork&&<img className="max-h-44 rounded" src={draft.artwork} alt="Prop preview"/>}
        <div className="flex flex-wrap gap-2"><button className={btn} type="button" disabled={busy||!draft.name.trim()||!draft.design.trim()} onClick={()=>{if(confirm('Generate one prop reference image? This uses image credits or your own key.'))void run(async()=>{const {data}=await apiClient.post<{artwork:string}>(path+'/artwork',{name:draft.name,design:draft.design,style:film.style,look:film.look});setDraft(old=>old?{...old,artwork:data.artwork}:old)})}}>Generate prop artwork</button><button className={btn+' bg-slate-900 text-white'} disabled={busy||!draft.name.trim()||!draft.design.trim()}>Save prop</button><button type="button" className={btn} disabled={busy} onClick={()=>setDraft(undefined)}>Cancel</button></div>
      </form>:<div className="space-y-2"><div className="flex flex-wrap gap-2"><button className={btn+' bg-slate-900 text-white'} onClick={()=>setDraft({name:'',design:'',artwork:''})}>New prop</button><input className={field+' flex-1 min-w-32'} aria-label="Search props" value={search} onChange={e=>setSearch(e.target.value)}/><label className="flex gap-2 items-center"><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>Archived</label></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{props.filter(p=>(p.archived===archived||ids.includes(p.id))&&(p.name+' '+p.design).toLowerCase().includes(search.toLowerCase())).map(p=><article key={p.id} className="rounded-lg border p-2 space-y-2"><div className="h-28 overflow-hidden rounded"><Art prop={p}/></div><strong>{p.name}</strong><p className="text-xs">{p.design}</p><label className="flex gap-2 items-center"><input type="checkbox" checked={ids.includes(p.id)} disabled={!ids.includes(p.id)&&(p.archived||ids.length>=12)} onChange={()=>toggle(p.id)}/>Visible in this shot</label><div className="flex gap-2"><button className={btn} disabled={busy} onClick={()=>void run(async()=>{const artwork=p.has_artwork?(await apiClient.get<{artwork:string}>(path+'/'+p.id+'/artwork')).data.artwork:'';setDraft({name:(p.name+' variant').slice(0,100),design:p.design,artwork})})}>Variant</button><button className={btn} disabled={busy} onClick={()=>void run(async()=>{await apiClient.put(path+'/'+p.id+'/archive',null,{params:{archived:!p.archived}});await lib.refetch()})}>{p.archived?'Restore':'Archive'}</button></div></article>)}</div>
      </div>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
    </div>}
  </section>
}
