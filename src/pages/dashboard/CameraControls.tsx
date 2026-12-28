import {useId, useRef, useState} from 'react'
import {Check, ChevronDown, Search} from 'lucide-react'

type Kind = 'framing' | 'movement'
type Preset = {name:string; hint:string; scale?:number; path?:string; tilt?:number; horizon?:number}
const presets:Record<Kind,Preset[]>={
  framing:[
    {name:'Extreme wide',hint:'Show the scale of a vast setting',scale:0.38},
    {name:'Wide',hint:'Place the subject in the scene',scale:0.72},
    {name:'Full body',hint:'Keep movement visible head to toe',scale:0.94},
    {name:'Medium',hint:'Frame gestures from the waist up',scale:1.75},
    {name:'Medium close-up',hint:'Show expression and shoulders',scale:2.55},
    {name:'Close-up',hint:'Focus on a face or reaction',scale:3.9},
    {name:'Extreme close-up',hint:'Isolate the eyes or a tiny detail',scale:8},
    {name:'Two-shot',hint:'Keep two people in the frame',scale:1.7},
    {name:'Over the shoulder',hint:'Frame dialogue past a listener',scale:2},
    {name:'Low angle',hint:'Look up to suggest power',scale:1.6,horizon:48},
    {name:'High angle',hint:'Look down to suggest vulnerability',scale:1.1,horizon:9},
    {name:'Aerial',hint:'Reveal geography from above',scale:0.32,horizon:-4},
    {name:'Dutch angle',hint:'Tilt the horizon to create unease',scale:1.45,tilt:-16},
  ],
  movement:[
    {name:'Hold',hint:'Keep the camera still for a reaction',path:'M42 24h5v16h-5z M55 24h5v16h-5z'},
    {name:'Slow push in',hint:'Move closer to build tension',path:'M12 32H41l-8 -8m8 8 -8 8M88 32H59l8 -8m-8 8 8 8'},
    {name:'Pull back',hint:'Reveal more of the surroundings',path:'M42 32H12l8 -8m-8 8 8 8M58 32H88l-8 -8m8 8 -8 8'},
    {name:'Track forward',hint:'Follow the subject into the scene',path:'M24 50L60 16H46m14 0v14'},
    {name:'Track left',hint:'Travel alongside action to the left',path:'M86 32H14l9 -9m-9 9 9 9'},
    {name:'Track right',hint:'Travel alongside action to the right',path:'M14 32H86l-9 -9m9 9 -9 9'},
    {name:'Pan left',hint:'Turn left from a fixed position',path:'M86 40Q50 9 14 40l3 -13m-3 13 14 1'},
    {name:'Pan right',hint:'Turn right from a fixed position',path:'M14 40Q50 9 86 40l-3 -13m3 13 -14 1'},
    {name:'Tilt up',hint:'Look up from a fixed position',path:'M43 52Q66 32 43 12l-2 12m2 -12 12 1'},
    {name:'Tilt down',hint:'Look down from a fixed position',path:'M43 12Q66 32 43 52l-2 -12m2 12 12 -1'},
    {name:'Orbit',hint:'Circle the subject for a reveal',path:'M66 20C115 32 66 54 28 44S18 14 52 18l-9 -7m9 7 -10 7'},
    {name:'Crane up',hint:'Rise above the action',path:'M50 52V12l-9 9m9 -9 9 9'},
    {name:'Crane down',hint:'Descend into the scene',path:'M50 12V52l-9 -9m9 9 9 -9'},
    {name:'Dolly zoom',hint:'Hold subject size as perspective shifts',path:'M10 22H42l-7 -7m7 7 -7 7M90 42H58l7 -7m-7 7 7 7'},
    {name:'Handheld',hint:'Add subtle human movement',path:'M12 33l12 -7 11 13 13 -18 13 17 10 -7 16 2 -6 -8m6 8 -8 6'},
    {name:'Fly-through',hint:'Glide through a space in one take',path:'M12 50C82 52 13 14 86 14l-9 -7m9 7 -9 8'},
  ]
}
function Example({preset:p}:{preset:Preset}){
  const scale=p.scale??1.4
  const horizon=p.horizon??34
  function person(x:number,size:number,color:string){
    return <g transform={`translate(${x} ${32-Math.min(23,size*22)}) scale(${size})`} fill={color}>
      <circle cy="5" r="5"/>
      <path d="M-8 26L-7 14Q0 6 7 14L8 26H5V49H1L0 29L-1 49H-5V26Z"/>
      <path d="M-3 5h1.5m3 0H3" stroke="#1e293b" strokeWidth="0.8"/>
    </g>
  }
  return <svg viewBox="0 0 100 60" aria-hidden="true" className="w-16 shrink-0 rounded-md bg-slate-800">
    <g transform={`rotate(${p.tilt??0} 50 30)`}>
      <path d={`M-20 ${horizon}h140v90H-20Z`} fill="#475569"/>
      <path d={`M-10 ${horizon}l34 -18 28 18 24 -12 34 12`} fill="#64748b"/>
      {person(p.name==='Two-shot'?32:p.name==='Over the shoulder'?67:50,scale,p.path?'#94a3b8':'#fcd9a0')}
      {p.name==='Two-shot'&&person(68,scale,'#99f6e4')}
      {p.name==='Over the shoulder'&&person(12,4,'#0f172a')}
    </g>
    {p.path&&<path d={p.path} stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none"/>}
  </svg>
}

export type Blocking={position:'left'|'center'|'right';depth:'foreground'|'middle'|'background';gaze:'left'|'right'|'camera'|'away'|''}
type Values=Record<Kind,string> & {lens?:string;lighting?:string;focus?:string;blocking?:Record<number,Blocking>}
type Actor={id:number;name:string}
export default function CameraControls({shot,update,actors=[]}:{shot:Values;update:(value:Partial<Values>)=>void;actors?:Actor[]}){
  const [open,setOpen]=useState<Kind|null>(null)
  const [query,setQuery]=useState('')
  const panel=useId()
  const triggers=useRef<Partial<Record<Kind,HTMLButtonElement|null>>>({})
  const labels={framing:'Framing',movement:'Camera movement'}
  function close(){
    if(open)triggers.current[open]?.focus()
    setOpen(null)
    setQuery('')
  }
  const matches=open?presets[open].filter(p=>(p.name+' '+p.hint).toLowerCase().includes(query.trim().toLowerCase())):[]
  return <div className="space-y-2" onKeyDown={e=>{if(open&&e.key==='Escape')close()}}>
    <div className="grid gap-3 sm:grid-cols-2">
      {(['framing','movement'] as const).map(kind=><div key={kind} className="min-w-0">
        <div className="flex items-center justify-between gap-1">
          <label htmlFor={panel+kind}>{labels[kind]}</label>
          <button type="button" ref={el=>{triggers.current[kind]=el}} aria-expanded={open===kind}
            aria-controls={open===kind?panel:undefined} aria-label={'Browse '+labels[kind].toLowerCase()+' presets'}
            className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1.5 text-xs font-medium"
            onClick={()=>{setQuery('');setOpen(open===kind?null:kind)}}>Presets <ChevronDown size={14}/></button>
        </div>
        <input id={panel+kind} className="mt-1 w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm"
          placeholder="Write custom instructions" maxLength={500} value={shot[kind]} onChange={e=>update({[kind]:e.target.value})}/>
        {presets[kind].find(p=>p.name===shot[kind])&&<div className="mt-1 flex items-center gap-2 text-xs text-neutral-600"><Example preset={presets[kind].find(p=>p.name===shot[kind])!}/>{presets[kind].find(p=>p.name===shot[kind])?.hint}</div>}
      </div>)}
    </div>
    <details className="rounded-lg border border-neutral-200 p-3">
      <summary className="cursor-pointer font-medium">Lens, lighting and focus</summary>
      <p className="mt-2 text-xs text-neutral-600">These settings guide the artwork and video prompts.</p>
      <div className="grid gap-2 sm:grid-cols-3 mt-2">
        {([
          ['lens','Lens feel',['Wide 24mm · expansive geometry','35mm · cinematic natural perspective','50mm · natural portrait','85mm · compressed portrait','Anamorphic · oval bokeh']],
          ['lighting','Lighting',['Soft window light','Golden hour backlight','Moonlight and practical lights','High contrast silhouettes','Overcast diffuse light','Warm candlelight']],
          ['focus','Focus',['Deep focus · scene and subject clear','Shallow focus · isolate subject','Rack focus · foreground to background']],
        ] as const).map(([field,label,options])=><label key={field} className="block min-w-0 text-xs">{label}
          <select className="mt-1 w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm" value={shot[field]??''} onChange={e=>update({[field]:e.target.value})}>
            <option value="">Follow film look</option>
            {shot[field]&&!options.some(option=>option===shot[field])&&<option value={shot[field]}>{shot[field]}</option>}
            {options.map(option=><option key={option} value={option}>{option}</option>)}
          </select>
        </label>)}
      </div>
    </details>
    {actors.length>0&&<details className="rounded-lg border p-3 space-y-3"><summary className="cursor-pointer font-medium">Character blocking & screen direction</summary>
      <p className="text-xs text-neutral-600">Plan where visible characters stand and look. The composition is sent as prompt direction.</p>
      <div className="grid grid-cols-3 gap-1 rounded-xl border-2 border-slate-700 bg-slate-50 p-2" aria-label="Composition diagram">
        {(['background','middle','foreground'] as const).flatMap(depth=>(['left','center','right'] as const).map(position=><div key={depth+position} className="min-h-14 rounded border border-dashed flex flex-col gap-1 p-1"><span className="text-[10px] text-neutral-500">{depth} · {position}</span>{actors.filter(a=>shot.blocking?.[a.id]?.position===position&&shot.blocking?.[a.id]?.depth===depth).map(a=><span key={a.id} className="rounded bg-indigo-100 px-1 text-xs">{a.name} {shot.blocking?.[a.id]?.gaze==='left'?'←':shot.blocking?.[a.id]?.gaze==='right'?'→':''}</span>)}</div>))}
      </div>
      {actors.map(actor=>{const value=shot.blocking?.[actor.id];return <div key={actor.id} className="rounded border p-2 space-y-2"><div className="flex justify-between"><strong>{actor.name}</strong>{value?<button className="underline text-xs" onClick={()=>{const next={...shot.blocking};delete next[actor.id];update({blocking:next})}}>Clear blocking</button>:<button className="underline" onClick={()=>update({blocking:{...shot.blocking,[actor.id]:{position:'center',depth:'middle',gaze:''}}})}>Place character</button>}</div>{value&&<div className="grid gap-2 sm:grid-cols-3">{([['position','Screen position',['left','center','right']],['depth','Depth',['foreground','middle','background']],['gaze','Gaze',['','left','right','camera','away']]] as const).map(([field,label,choices])=><label key={field} className="text-xs">{actor.name} · {label}<select className="block w-full rounded border p-1" value={value[field]} onChange={e=>update({blocking:{...shot.blocking,[actor.id]:{...value,[field]:e.target.value}}})}>{choices.map(choice=><option key={choice} value={choice}>{choice||'Natural'}</option>)}</select></label>)}</div>}</div>})}
    </details>}
    {open&&<div id={panel} key={open} className="space-y-2 rounded-xl border bg-slate-50 p-3">
      <div className="flex items-center gap-2">
        <Search size={16} aria-hidden="true"/>
        <input autoFocus type="search" aria-label="Search camera presets" placeholder="Search by name or purpose"
          className="min-w-0 flex-1 rounded-md border bg-white p-2 text-sm" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button type="button" className="text-sm underline" onClick={close}>Close</button>
      </div>
      <div className="grid max-h-80 gap-2 overflow-auto sm:grid-cols-2">
        {matches.map(p=><button type="button" key={p.name} aria-pressed={p.name===shot[open]} aria-label={p.name}
          className="flex min-w-0 items-center gap-2 rounded-lg border bg-white p-2 text-left hover:border-slate-500 aria-pressed:border-teal-700 aria-pressed:bg-teal-50"
          onClick={()=>{update({[open]:p.name});close()}}>
          <Example preset={p}/>
          <span className="min-w-0 text-sm font-medium">{p.name}<span className="block text-xs font-normal text-slate-600">{p.hint}</span></span>
          {p.name===shot[open]&&<Check size={16} className="ml-auto shrink-0 text-teal-700"/>}
        </button>)}
      </div>
      {!matches.length&&<p className="text-sm">No matches. Enter your own direction in the field above.</p>}
    </div>}
  </div>
}
