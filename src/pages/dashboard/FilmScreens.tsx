import {useLayoutEffect,useRef,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import apiClient from '@api/client'
import {studioApi} from '@api/services'
import {useAuthStore} from '@store/auth'
import type {AssetsResponse} from '@hooks/useStudioAssets'
import type {Project} from './CinematicPage'

const colors={cinematic:['#091629','#efc881'],anime:['#27184c','#efabff'],fantasy:['#062e34','#83f4d0'],kids:['#4338a3','#fde047'],minimal:['#151515','#eee']}
export type Screen={kind:'card'|'library'|'plotfinch';title:string;line:string;theme:keyof typeof colors;seconds:number;asset:string}
type Pair={opening?:Screen|null;closing?:Screen|null}
type Props={film:Project;edit:(patch:Partial<Project>)=>void}
const field='w-full min-w-0 rounded-lg border border-neutral-300 bg-white p-2 text-sm text-neutral-900'
const button='rounded-lg border bg-white px-3 py-2 text-sm font-medium disabled:opacity-50'
export const card=(line=''):Screen=>({kind:'card',title:'',line,theme:'cinematic',seconds:5,asset:''})
export const extraTime=(film:Pair)=>(film.opening?.seconds??0)+(film.closing?.seconds??0)

function ScreenEditor({film,edit,side}:Props & {side:keyof Pair}){
  const owner=useAuthStore(s=>s.user?.id)
  const screen=film[side]
  const label=side==='opening'?'Opening':'Closing'
  const [choosing,setChoosing]=useState(false)
  const clips=useQuery({queryKey:['film-clips',owner],enabled:!!owner&&(choosing||screen?.kind==='library'),
    queryFn:()=>studioApi.assets({limit:100}) as Promise<AssetsResponse>})
  function put(value:Screen|null){edit({[side]:value})}
  function choose(kind:string){
    setChoosing(kind==='library')
    if(kind==='library')return
    if(!kind)return put(null)
    if(kind==='plotfinch')return put({...card(),kind,seconds:10})
    if(kind==='series')return put({...card(film.series_title),title:'To be continued'})
    if(kind==='subscribe')return put({...card('Subscribe for the next story'),title:film.series_title||''})
    put(card())
  }
  const vertical=(film.delivery_format||film.format)==='9:16'
  const options=clips.data?.assets?.filter(a=>a.user_id===owner&&a.duration_s&&a.duration_s>=1&&a.width&&a.height)??[]
  const selected=options.find(a=>a.public_id===screen?.asset)
  return <section className="min-w-0 space-y-2 rounded-xl border bg-neutral-50 p-3">
    <label className="block font-medium">{label} screen
      <select className={field} value={choosing?'library':screen?.kind??''} onChange={e=>choose(e.target.value)}>
        <option value="">None</option><option value="card">{side==='opening'?'Film title':'Title & credits'}</option>
        {side==='closing'&&<><option value="series">To be continued</option><option value="subscribe">Subscribe</option><option value="plotfinch">Plotfinch · {screen?.kind==='plotfinch'?screen.seconds:10}s</option></>}
        <option value="library">Studio video</option>
      </select>
    </label>
    {(choosing||screen?.kind==='library')&&<>
      <select className={field} aria-label={label+' library video'} value={screen?.asset||''} onChange={e=>{
        const item=options.find(a=>a.public_id===e.target.value)
        if(item){put({...card(),kind:'library',asset:item.public_id,seconds:Math.min(30,Math.floor(item.duration_s!))});setChoosing(false)}
      }}>
        <option value="" disabled>Choose an uploaded video</option>
        {options.map(a=><option key={a.public_id} value={a.public_id}>{a.title||a.public_id} · {Math.floor(a.duration_s!)}s</option>)}
      </select>
      <p className="text-xs">{clips.isError?'Could not load videos.':choosing?'Upload in Studio first. Your selection changes only after you choose a video.':'Uses the first '+screen?.seconds+' seconds, including the clip’s own audio.'}</p>
      {screen?.kind==='library'&&selected&&<label className="block text-xs">Clip length · {screen.seconds}s
        <input aria-label={label+' clip length'} className="w-full" type="range" min={1} max={Math.min(30,Math.floor(selected.duration_s!))}
          value={screen.seconds} onChange={event=>put({...screen,seconds:Number(event.target.value)})}/>
      </label>}
      {choosing&&<button className={button} onClick={()=>setChoosing(false)}>Cancel selection</button>}
    </>}
    {!choosing&&screen?.kind==='plotfinch'&&<><p>Animated logo and plotfinch.com · {vertical?'Vertical':'Widescreen'} · Includes sound</p><label className="block text-xs">Company outro length<select className={field} aria-label="Closing company outro duration" value={screen.seconds} onChange={event=>put({...screen,seconds:Number(event.target.value)})}><option value={5}>5 seconds · final logo and website</option><option value={10}>10 seconds · full animation</option></select></label></>}
    {!choosing&&screen?.kind==='card'&&<>
      <div className="mx-auto flex w-full flex-col items-center justify-center gap-2 rounded-lg px-3 text-center text-white [overflow-wrap:anywhere]" style={{background:colors[screen.theme][0],aspectRatio:vertical?'9/16':'16/9',maxWidth:vertical?160:360}}>
        <strong>{screen.title.trim()||film.title||'Untitled'}</strong>
        <span className="w-9 border-t" style={{borderColor:colors[screen.theme][1]}}/>
        <span className="text-xs" style={{color:colors[screen.theme][1]}}>{screen.line}</span>
      </div>
      <input className={field} aria-label={label+' title'} placeholder="Use film title" maxLength={140} value={screen.title} onChange={e=>put({...screen,title:e.target.value})}/>
      <textarea className={field} aria-label={label+' line'} placeholder={side==='opening'?'One line to set the scene':'Credits or invitation'} maxLength={200} value={screen.line} onChange={e=>put({...screen,line:e.target.value})}/>
      <div className="flex gap-2">
        <select aria-label={label+' style'} className={field+' capitalize'} value={screen.theme} onChange={e=>put({...screen,theme:e.target.value as Screen['theme']})}>{Object.keys(colors).map(k=><option key={k}>{k}</option>)}</select>
        <select aria-label={label+' duration'} className={field} value={screen.seconds} onChange={e=>put({...screen,seconds:Number(e.target.value)})}>{[2,3,5,8].map(n=><option key={n} value={n}>{n}s</option>)}</select>
      </div>
    </>}
  </section>
}

export function FilmScreens({film,edit}:Props){
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const channel=film.cast?.channel||''
  const active=useRef<Props|null>(null)
  useLayoutEffect(()=>{
    active.current={film,edit}
    return ()=>{active.current=null}
  },[film,edit])
  async function preset(save:boolean){
    setBusy(true)
    const path='/api/cinematic/films/screens/preset?channel='+encodeURIComponent(channel)
    try{
      if(save){
        await apiClient.put(path,{opening:film.opening??null,closing:film.closing??null})
        setStatus('Preset saved. Use it on another film in this channel.')
      }else{
        const {data}=await apiClient.get<Pair|null>(path)
        const now=active.current
        if(!now||now.film.id!==film.id)return
        if(now.film.opening!==film.opening||now.film.closing!==film.closing){
          setStatus('Screens changed while loading. Your edits were kept.')
          return
        }
        if(data&&'opening' in data&&'closing' in data){
          now.edit({opening:data.opening,closing:data.closing})
          setStatus('Preset applied. Check the text before export.')
        }
        else setStatus('No saved preset yet.')
      }
    }catch{setStatus('Could not access the preset. Try again.')}
    finally{setBusy(false)}
  }
  return <details className="rounded-xl border p-3 space-y-3">
    <summary className="cursor-pointer font-semibold">Opening &amp; closing screens · {extraTime(film)}s</summary>
    <p className="text-xs">Optional. Cards fade in and out. Preview the full cut below without generation credits.</p>
    <div className="grid gap-3 md:grid-cols-2">{(['opening','closing'] as const).map(side=><ScreenEditor key={side} side={side} film={film} edit={edit}/>)}</div>
    <div className="flex flex-wrap gap-2 items-center"><span className="text-xs">{channel||'Personal'} preset</span>
      <button className={button} disabled={busy} onClick={()=>preset(false)}>Apply preset</button>
      <button className={button} disabled={busy} onClick={()=>preset(true)}>Save as preset</button>
    </div>
    <p role="status" className="text-xs">{status}</p>
  </details>
}
