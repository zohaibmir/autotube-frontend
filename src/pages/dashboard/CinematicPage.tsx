import { milestone } from '@lib/productActivity'
import {FilmVoices,useFilmVoices} from './FilmVoices'
import CameraControls, {type Blocking} from './CameraControls'
import CinematicProps from './CinematicProps'
import CharacterContinuity from './CharacterContinuity'
import {SeriesCover} from './SeriesCover'
import SeriesExport from './SeriesExport'
import {ReviewPage} from './CinematicReviewLinks'
import ShotDialogue, {slowVoice} from './ShotDialogue'
import ShotSuggestion from './ShotSuggestion'
import { FilmGuide, GuideContext, useFilmGuide } from './FilmGuide'
import FilmTimeline from './FilmTimeline'
import FilmReview from './FilmReview'
import SampleFilms from './SampleFilms'
import AnimationPanel, { useCinematicAccess, useCinematicDurations, useCinematicFilmLimit } from './AnimationPanel'
import VisualBoard from './VisualBoard'
import StoryGrid from './StoryGrid'
import { Checkpoints, Director, FilmBible, AccountDraft } from './FilmTools'
import {needsTimingAdjustment,resizeShot} from './shotTiming'
import {sameFilmContent,filmContentKey} from './filmInputs'
import { LocationLibrary, ShotLocation } from './CinematicLocations'
import CinematicCast, { useLibrary, type FilmCast } from './CinematicCast'
import { useState, useRef, useEffect } from 'react'
import { z } from 'zod'
import { Link,useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Clapperboard, Plus, Trash2 } from 'lucide-react'
import apiClient from '@api/client'
import { PLAN_NAMES, upgradeHref } from '@lib/planBlock'
import { useAuthStore } from '@store/auth'
import {download} from './FilmHandoff'
import {cinematicSessionKey,cinematicLegacyKey} from '@lib/cinematicDraftStorage'

const demo = [
  ['An amber eye opens. A tiny mage appears in its reflection.', 'Extreme close-up', 'Slow push in', 'A single low breath'],
  ['Reveal the ruined temple, mage on the left and dragon on the right.', 'Wide', 'Crane up', 'Wind and distant bells'],
  ['The mage steps forward and raises the crescent staff.', 'Medium', 'Track forward', 'Rising strings'],
  ['The dragon lifts its horned head above the broken pillars.', 'Low angle', 'Tilt up', 'Stone crumbles'],
  ['A silver shield blooms between the mage and the dragon.', 'Over the shoulder', 'Hold', 'Music drops before impact'],
  ['The dragon bows as the shield fades into sparks.', 'Wide', 'Pull back', 'Resolve the orchestral theme'],
]
export type AudioEdit={start:number;trim:number;length?:number|null}
function shot([action='', framing='Wide', movement='Hold', sound='']:string[] = []) {
  return {scene:'', start_state:'', end_state:'', relationship_state:'', prop_ids:[] as string[], prop_states:{} as Record<string,string>, blocking:{} as Record<number,Blocking>, lens:'', lighting:'', focus:'', action, framing, movement, sound, motion:'', seconds:5, trim_start:0, trim_end:0, reframe_x:50, reframe_y:50, captions:null as {start:number;end:number;text:string}[]|null, effects:[] as (AudioEdit & {asset:string;db:number})[], recording_edit:{start:0,trim:0} as AudioEdit, lines:[] as {speaker:number;text:string;delivery:string;speed:number;start?:number|null}[], audio_driven:false, kling_refs:false, recording:'', transition:'cut', take:"", frame:"", location:"", castIds:[] as number[], outfits:{} as Record<number,string>}
}
const starters = [
  {
    genre:'Mythic adventure', title:'The Sea That Stood Still', style:'live_action',
    idea:'A lighthouse keeper has one breath to return a stolen star before a wave swallows her island.',
    look:'Bronze-age stone, deep turquoise water, glowing amber light. Cinematic realism at dusk.',
    continuity:'The keeper wears a rust-red cloak. The star fits her palm. The lighthouse stays on the left, the sea god on the right.',
    scenes:[
      ['A towering wave freezes inches above the keeper. A fish hangs motionless over her head.', 'Low angle', 'Tilt up', 'A roar cuts to silence'],
      ['Inside the wave, a sea god opens one enormous eye.', 'Extreme close-up', 'Hold', 'A deep heartbeat'],
      ['The keeper opens her hand. The stolen star pulses in time with the eye.', 'Insert', 'Push in', 'Two glassy notes'],
      ['She throws the star into the dark lantern of the lighthouse.', 'Over the shoulder', 'Follow the arc', 'A sharp rising whistle'],
      ['A beam crosses the wave. The god bows and the wall of water folds away from the village.', 'Wide', 'Pull back', 'Brass opens into strings'],
      ['The fish drops into a tide pool at her feet. It flicks a single drop onto her nose.', 'Close-up', 'Tilt down', 'A soft plop, then surf'],
    ],
  },
  {
    genre:'Heroic action', title:'The Gravity Runner', style:'graphic_novel',
    idea:'When gravity reverses above a city, a courier must catch the last train before it falls into the sky.',
    look:'Electric violet skyline, rain-slick rooftops, bold graphic animation.',
    continuity:'Courier in a yellow flight suit with magnetic boots. One silver elevated train. Keep movement left to right.',
    scenes:[
      ['Rain streaks upward past a pair of yellow boots.', 'Insert', 'Tilt up', 'Rain in reverse'],
      ['A silver train peels away from the elevated track.', 'Wide', 'Crane up', 'Steel groans'],
      ['The courier sprints across the underside of a bridge.', 'Side profile', 'Track right', 'Magnetic clicks'],
      ['She leaps and fires a tether into the train.', 'Low angle', 'Whip pan', 'Cable snaps taut'],
      ['Both boots clamp onto the bridge. The train stops rising.', 'Close-up', 'Hold', 'Bass impact'],
      ['Rain falls normally again. A child waves from the train.', 'Medium', 'Pull back', 'Rain and a bright bell'],
    ],
  },
  {
    genre:'Dragon fantasy', title:'The Last Dragon Mage', style:'live_action',
    idea:'A lone mage earns the trust of a guardian dragon.',
    look:'Epic fantasy · cold moonlight, amber fire and drifting ash',
    continuity:'Blue cloak, silver crescent staff. Black dragon with amber eyes and two swept horns. Keep the mage on screen left.',
    scenes:demo,
  },
]

function Cover({i}:{i:number}) {
  const [sky,light,ink] = [
    ['#086572','#ffd088','#042833'],['#622d83','#ffada4','#200e39'],['#a84428','#ffca73','#32121d'],
  ][i]
  return <svg viewBox="0 0 320 130" aria-hidden="true" className="w-full" style={{background:sky}}>
    <circle cx="200" cy="68" r="52" fill={light}/>
    <path fill={ink} opacity=".42" d="M0 85L42 61 74 78 145 38 186 96 244 55 320 83V130H0Z"/>
    <g fill={ink}>
      {i===0 ? <>
        <path d="M0 109L63 88 104 98 144 130H0M63 96L69 50H85L92 99M60 49L77 34 94 49Z"/>
        <path fill={light} d="M72 54H82V63H72Z"/>
        <path d="M115 130Q238 90 164 56Q245 13 320 90V130Z"/>
        <path fill="none" stroke={light} strokeWidth="2" d="M174 122Q269 65 188 52Q249 32 309 94"/>
      </> : i===1 ? <>
        {Array.from({length:16},(_,n)=><rect key={n} x={n*21} y={45+(n*31)%66} width="19" height="90"/>)}
        <path d="M0 45L320 113V120L0 53Z"/>
        <path transform="rotate(-16 170 46)" d="M111 37H212L230 54H111Z"/>
      </> : <path d="M0 130L47 77 103 110 147 74 197 98 264 50 320 114V130ZM128 64Q92 2 17 10L63 27 48 43 90 42 109 64 148 72 196 55 221 74 241 44 294 24Q209 12 164 48L176 26 148 37 136 23 140 51Z"/>}
    </g>
  </svg>
}

function project(template?:number) {
  const starter = template === undefined ? undefined : starters[template]
  return {
    id: crypto.randomUUID(), title: starter?.title ?? '', idea: starter?.idea ?? '',
    look: starter?.look ?? '', continuity: starter?.continuity ?? '', style: starter?.style ?? '',
    format:'9:16', native_audio:true, shots: starter ? starter.scenes.map(shot) : [shot()],
  }
}
const field = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-neutral-300 bg-white p-2 text-sm text-neutral-900'
export type Project = Omit<ReturnType<typeof project>,'native_audio'|'id'> & {
  id:string
  budget?:{credits:number;approved_at:string}|null
  steady_dialogue?:boolean;opening?:import('./FilmScreens').Screen|null;closing?:import('./FilmScreens').Screen|null;cloud_revision?:number;delivery_format?:""|"9:16"|"16:9";reframe?:"fit"|"fill";burn_captions?:boolean;series_id?:string;series_title?:string;episode_number?:number;previous_episode?:string;reference_version?:string;props?:string;relationships?:string;cast?:FilmCast;location?:string;music?:string;ambience?:string;ambience_db?:number;score_prompt?:string;native_audio?:boolean;music_db?:number;voice_db?:number;grade?:string;letterbox?:boolean;resolution?:'720p'|'1080p';ending?:'cut'|'fade'
}
const button = 'min-h-11 rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 focus-visible:ring-2 disabled:opacity-40'
const time = (s:number) => [Math.floor(s/60),s%60].map(n=>String(n).padStart(2,'0')).join(':')
type Genre={id:string;label:string;idea:string;look:string;continuity:string;style:string}
type RenderStyleOption={id:string;label:string;hint:string}
const SWATCH:Record<string,string>={
  '':'linear-gradient(135deg,#334155,#0f172a)',
  live_action:'linear-gradient(135deg,#0b3a4a,#d08a3a 60%,#1a1a1a)',
  animated_3d:'radial-gradient(circle at 30% 30%,#ffd36e,#ff7aa8 45%,#5b6cff)',
  anime:'linear-gradient(160deg,#7cc7ff,#ffe0f0 55%,#ff8a5c)',
  stop_motion:'repeating-linear-gradient(45deg,#8a5a3b 0 6px,#a8734f 6px 12px)',
  storybook_2d:'radial-gradient(circle at 70% 30%,#fff1c9,#9cc9a3 50%,#5f8f9f)',
  graphic_novel:'radial-gradient(circle,#111 1.3px,transparent 1.8px) 0 0/6px 6px,linear-gradient(135deg,#f5d000,#e0482f)',
}

function useStarters(){
  const owner=useAuthStore(s=>s.user?.id)
  return useQuery({queryKey:['cinematic-starters',owner],staleTime:Infinity,
    queryFn:async()=>(await apiClient.get<{genres:Genre[];styles:RenderStyleOption[]}>('/api/cinematic/films/genres')).data})
}

function GenreLook({film,edit}:{film:Project;edit:(patch:Partial<Project>)=>void}){
  const genres=useStarters().data?.genres
  if(!genres?.length)return null
  return <label className="block">Cinematic look
    <select className={field} value="" onChange={e=>{
      const g=genres.find(x=>x.id===e.target.value)
      if(!g||(film.look.trim()&&!confirm('Replace the render style, visual style and continuity notes with “'+g.label+'”?')))return
      edit({look:g.look,continuity:g.continuity,style:g.style,idea:film.idea.trim()?film.idea:g.idea})
    }}>
      <option value="">Apply a proven look: render style, lenses, light, palette and continuity…</option>
      {genres.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}
    </select>
  </label>
}

function RenderStyle({film,edit}:{film:Project;edit:(patch:Partial<Project>)=>void}){
  const styles=useStarters().data?.styles
  if(!styles?.length)return null
  const value=film.style??''
  const pick=(id:string)=>{
    if(id===value||(film.shots.some(s=>s.frame)&&!confirm('A new render style needs new storyboard stills. Continue?')))return
    edit({style:id})
  }
  return <fieldset>
    <legend>Render style</legend>
    <div role="radiogroup" aria-label="Render style" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
      {[{id:'',label:'Custom',hint:'Your look notes only'},...styles].map(s=>
        <button key={s.id||'custom'} type="button" role="radio" aria-checked={value===s.id} onClick={()=>pick(s.id)}
          className={`flex flex-col justify-start overflow-hidden rounded-xl border text-left transition ${value===s.id?'border-amber-300 ring-2 ring-amber-300':'border-slate-700 hover:border-slate-500'}`}>
          <div aria-hidden="true" className="h-10 w-full shrink-0" style={{background:SWATCH[s.id]??SWATCH['']}}/>
          <div className="p-2"><div className="text-sm font-medium">{s.label}</div><div className="text-xs text-slate-400">{s.hint}</div></div>
        </button>)}
    </div>
    {value&&<p className="mt-2 text-xs text-slate-400">Stills and clips render in this style. Character and location references are restyled to match while keeping each identity.</p>}
  </fieldset>
}

function PlanCard(){
  return <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
    <h2 className="font-semibold">Plan your film free. Bring it to life on a paid plan.</h2>
    <p className="mt-1">Story, characters, shots and timing save in this tab for this session. Download a storyboard before closing the tab or signing out. Upgrade to save account drafts, create storyboard stills, use the AI Director and render video.</p>
    <ul className="mt-2 list-disc space-y-1 pl-5">
      <li><strong>{PLAN_NAMES.starter}</strong>: AI Director, storyboard stills, timeline, export and publishing. Render with your own Kling or MiniMax key.</li>
      <li><strong>{PLAN_NAMES.pro}</strong> and above: rendering on our video models is included, paid from your credits.</li>
    </ul>
    <Link to={upgradeHref('starter')} className="mt-3 inline-block rounded-lg bg-slate-900 px-4 py-2 text-white">Compare plans</Link>
  </section>
}

const finite=z.number().finite()
const identifier=finite.int().safe().nonnegative()
const audioEdit=z.object({start:finite.nonnegative(),trim:finite.nonnegative(),length:finite.positive().nullable().optional()}).passthrough()
const savedShot=z.object({
  action:z.string(),framing:z.string(),movement:z.string(),seconds:finite.int().min(1).max(30),
  scene:z.string().default(''),start_state:z.string().default(''),end_state:z.string().default(''),
  relationship_state:z.string().default(''),motion:z.string().default(''),sound:z.string().default(''),
  lens:z.string().default(''),lighting:z.string().default(''),focus:z.string().default(''),
  frame:z.string().default(''),take:z.string().default(''),location:z.string().default(''),
  recording:z.string().default(''),transition:z.string().default('cut'),
  audio_driven:z.boolean().default(false),kling_refs:z.boolean().default(false),
  castIds:z.array(identifier).default([]),outfits:z.record(z.string()).default({}),
  prop_ids:z.array(z.string()).default([]),prop_states:z.record(z.string()).default({}),
  blocking:z.record(z.object({position:z.enum(['left','center','right']),
    depth:z.enum(['foreground','middle','background']),gaze:z.enum(['left','right','camera','away',''])}).passthrough()).default({}),
  lines:z.array(z.object({speaker:identifier,text:z.string(),delivery:z.string().default('natural'),
    speed:finite.positive().default(1),start:finite.nonnegative().nullable().optional()}).passthrough()).default([]),
  captions:z.array(z.object({start:finite.nonnegative(),end:finite.nonnegative(),text:z.string()}).passthrough())
    .nullable().default(null),
  effects:z.array(audioEdit.extend({asset:z.string(),db:finite})).default([]),
  recording_edit:audioEdit.default({start:0,trim:0}),
  trim_start:finite.nonnegative().default(0),trim_end:finite.nonnegative().default(0),
  reframe_x:finite.min(0).max(100).default(50),reframe_y:finite.min(0).max(100).default(50),
}).passthrough()
const savedScreen=z.object({kind:z.enum(['card','library','plotfinch']),seconds:finite.int().min(1).max(30),
  title:z.string().default(''),line:z.string().default(''),asset:z.string().default(''),
  theme:z.enum(['cinematic','anime','fantasy','kids','minimal']).default('cinematic')}).passthrough()
const savedProjects=z.array(z.object({
  id:z.string().min(1),title:z.string(),idea:z.string(),look:z.string(),continuity:z.string(),
  style:z.string().default(''),format:z.enum(['9:16','16:9']),shots:z.array(savedShot).min(1),
  cast:z.object({channel:z.string().default(''),members:z.array(z.object({
    id:identifier,outfit:z.string().default(''),voice_direction:z.string().optional(),
  }).passthrough())}).passthrough().optional(),
  budget:z.object({credits:identifier.max(1_000_000_000),
    approved_at:z.string().refine(value=>Number.isFinite(Date.parse(value)))}).passthrough().nullable().optional(),
  opening:savedScreen.nullable().optional(),closing:savedScreen.nullable().optional(),
  cloud_revision:identifier.optional(),episode_number:identifier.optional(),
  delivery_format:z.enum(['','9:16','16:9']).optional(),reframe:z.enum(['fit','fill']).optional(),
  resolution:z.enum(['720p','1080p']).optional(),ending:z.enum(['cut','fade']).optional(),
  native_audio:z.boolean().optional(),steady_dialogue:z.boolean().optional(),
  burn_captions:z.boolean().optional(),letterbox:z.boolean().optional(),
  series_id:z.string().optional(),series_title:z.string().optional(),previous_episode:z.string().optional(),
  reference_version:z.string().optional(),props:z.string().optional(),relationships:z.string().optional(),
  location:z.string().optional(),music:z.string().optional(),ambience:z.string().optional(),
  score_prompt:z.string().optional(),grade:z.string().optional(),
  music_db:finite.optional(),voice_db:finite.optional(),ambience_db:finite.optional(),
}).passthrough())

export default function CinematicPage() {
  const {hash}=useLocation()
  const review=new URLSearchParams(hash.replace(/^#/,'')).get('review')
  const owner = useAuthStore(s=>s.user?.id)
  const verified = useAuthStore(s=>s.verifiedUserId)
  if(owner&&verified!==owner)return <section role="status">Verifying your account before opening private drafts. <button onClick={()=>window.location.reload()}>Retry session verification</button></section>
  return owner ? review?<ReviewPage key={owner+':'+review} token={review}/>:<Editor key={owner} storage={cinematicSessionKey(owner)} legacy={cinematicLegacyKey(owner)}/> : null
}

function Editor({storage,legacy}:{storage:string;legacy:string}) {
  const chapterLimit=useCinematicFilmLimit()
  const access=useCinematicAccess()
  const studio=!!access?.studio
  const locked=!!access&&!access.studio
  const [initial] = useState(()=>{
    let raw:string|null=null
    try {
      raw=sessionStorage.getItem(storage)??localStorage.getItem(legacy)
      const saved = JSON.parse(raw || '[]')
      const parsed=savedProjects.safeParse(saved)
      if (parsed.success) {
        return {projects:parsed.data.length?parsed.data:[project(0)],problem:'',raw:null}
      }
      return {projects:[project(0)],problem:'Browser drafts could not be read. Original browser data is protected from replacement.',raw}
    } catch {
      return {projects:[project(0)],problem:'Browser drafts could not be read. Download a recovery copy before closing this tab.',raw}
    }
  })
  const [projects,setProjects] = useState<Project[]>(initial.projects)
  const [index,select] = useState(0)
  const [storyView,setStoryView] = useState<'timeline'|'grid'>('timeline')
  const [gridUndo,setGridUndo] = useState<{draft:string;before:Project['shots'];after:Project['shots'];index:number}>()
  const [failed,setFailed] = useState(!!initial.problem)
  const [storageMessage,setStorageMessage] = useState(initial.problem)
  const [blocked,setBlocked] = useState(!!initial.problem)
  const [originalData,setOriginalData] = useState(initial.raw)
  const confirmed=useRef(new Map<string,string>())
  useEffect(()=>{
    const leaving=(event:Event)=>{
      if(latest.current.some(p=>confirmed.current.get(p.id)!==filmContentKey(p))&&
        !confirm('Sign-out clears browser draft copies. Some changes are not confirmed saved to your account. Cancel to download a recovery copy, or sign out and discard browser copies?'))event.preventDefault()
    }
    window.addEventListener('plotfinch:before-sign-out',leaving)
    return ()=>window.removeEventListener('plotfinch:before-sign-out',leaving)
  },[])
  useEffect(()=>{
    if(!failed)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[failed])
  useEffect(()=>{
    if(!initial.problem)writeBrowser(latest.current)
  },[])
  const [showSavedSeries,setShowSavedSeries]=useState(false)
  const [openingEpisode,setOpeningEpisode]=useState(false)
  const [continuing,setContinuing]=useState(false)
  const saveEpisodeRef=useRef<((film:Project)=>Promise<boolean>)|null>(null)
  const [seriesError,setSeriesError]=useState('')
  const owner=useAuthStore(s=>s.user?.id)
  const accountSeries=useQuery({queryKey:['cinematic-account-drafts',owner],enabled:showSavedSeries&&!locked,retry:false,
    queryFn:async()=>(await apiClient.get<{id:Project['id'];title:string;series_id?:string;series_title?:string;episode_number?:number}[]>('/api/cinematic/films/drafts')).data})
  const latest = useRef(projects)
  const current = projects[0]
  const savedSeries=(Array.isArray(accountSeries.data)?accountSeries.data:[]).filter(p=>p.series_id)
  const seriesGroups=new Map<string,Project[]>()
  for(const item of projects){
    if(item.series_id)seriesGroups.set(item.series_id,[...(seriesGroups.get(item.series_id)??[]),item])
  }
  const cast = current.cast ?? {channel:'',members:[]}
  const library = useLibrary(cast.channel)
  const {speakers:voiceProfiles}=useFilmVoices(current)
  const shots = current.shots
  const active = shots[index]
  const assigned = active.castIds ?? []
  const duration = shots.reduce((n,s)=>n+s.seconds,0)
  const modelDurations=useCinematicDurations()
  const lengths=Array.from(new Set([active.seconds,...[5,6,8,10,12,14,15,16,18,20],...(modelDurations??[])])).sort((a,b)=>a-b)
  function save(next:Project[]) {
    latest.current=next
    setProjects(next)
    writeBrowser(next)
  }
  function writeBrowser(next:Project[],replace=false) {
    if(blocked&&!replace){setFailed(true);return}
    try {
      sessionStorage.setItem(storage, JSON.stringify(next))
    }catch{
      setFailed(true)
      setStorageMessage('Browser recovery copy could not be saved. Keep this tab open until account saving is confirmed, or download a recovery copy.')
      return
    }
    try{
      localStorage.removeItem(legacy)
    }catch{
      setFailed(true)
      setStorageMessage('Session recovery saved, but the old persistent browser draft could not be removed. Clear site data before sharing this browser.')
      return
    }
    setFailed(false);setBlocked(false);setOriginalData(null)
  }
  function edit(changes:Partial<Project>) {
    if (changes.idea?.trim() && changes.idea !== current.idea) milestone('story_edited')
    save([{...current,...changes},...projects.slice(1)])
  }
  function update(changes:Partial<typeof active>) {
    if (changes.action?.trim() && changes.action !== active.action) milestone('story_edited')
    if(changes.seconds!==undefined&&changes.seconds!==active.seconds){
      if(needsTimingAdjustment(active,changes.seconds)&&!confirm('The shorter source needs adjusted trims or caption timings. Fit those timings while keeping all caption text, or cancel?'))return
      edit({shots:shots.map((s,i)=>i===index?{...resizeShot(s,changes.seconds!),...changes}:s)})
    }else edit({shots:shots.map((s,i)=>i===index?{...s,...changes}:s)})
    if (changes.take && changes.take !== active.take) milestone('take_selected')
  }
  function fitShots(durations:number[]){
    const lengths=shots.map(s=>durations.includes(s.seconds)?s.seconds:durations.reduce((a,b)=>Math.abs(b-s.seconds)<Math.abs(a-s.seconds)||(Math.abs(b-s.seconds)===Math.abs(a-s.seconds)&&b>a)?b:a))
    const affected=shots.filter((s,i)=>needsTimingAdjustment(s,lengths[i])).length
    if(affected&&!confirm(`${affected} shot${affected===1?' needs':'s need'} adjusted trims or caption timings. Fit the timings and preserve all caption text?`))return
    edit({shots:shots.map((s,i)=>resizeShot(s,lengths[i]))})
  }
  function move(to:number) {
    const next = shots.slice()
    next.splice(index,1)
    next.splice(to,0,active)
    edit({shots:next})
    select(to)
  }
  function gridChange(next:Project['shots'], selected:number) {
    setGridUndo({draft:current.id,before:shots,after:next,index})
    edit({shots:next})
    select(selected)
  }
  function start(template:number) {
    const next = project(template)
    let copy = 2
    while (projects.some(p=>p.title===next.title)) next.title = starters[template].title+' ('+(copy++)+')'
    save([next,...projects])
    select(0)
  }
  function openCopy(copy:Project) {
    const projects=latest.current
    const next={...copy,id:crypto.randomUUID(),cloud_revision:undefined,budget:null}
    let n=2
    while(projects.some(p=>p.title===next.title))next.title=copy.title+' ('+(n++)+')'
    save([next,...projects]);select(0)
  }
  async function openSavedEpisode(id:Project['id']){
    const before=current
    if(!confirm('Open the saved account episode? Save any local edits you want to keep first.'))return
    setOpeningEpisode(true);setSeriesError('')
    try{
      const {data}=await apiClient.get<{id:Project['id'];film:Project;revision:number}>('/api/cinematic/films/drafts/'+id)
      if(latest.current[0]!==before){setSeriesError('The local draft changed while opening. Save it before opening the account episode.');return}
      const restored={...data.film,id:data.id,cloud_revision:data.revision}
      save([restored,...latest.current.filter(p=>p.id!==data.id)]);select(0)
    }catch{setSeriesError('Could not open this account episode. Try again.')}
    finally{setOpeningEpisode(false)}
  }
  async function continueEpisode(){
    if(continuing)return
    const last=shots[shots.length-1]
    const series_id=current.series_id||crypto.randomUUID()
    const series_title=current.series_title||current.title||'Untitled series'
    const episode_number=Math.max(current.episode_number??1,...(seriesGroups.get(series_id)??[]).map(p=>p.episode_number??1),...savedSeries.filter(p=>p.series_id===series_id).map(p=>p.episode_number??1))+1
    if(episode_number>9999)return
    const source={...current,series_id,series_title,episode_number:current.episode_number??1}
    const suffix=' · Episode '+episode_number
    const ending='\nContinue from the ending: '+(last.end_state||last.action)
    const next={...source,budget:null,previous_episode:current.id,episode_number,title:series_title.slice(0,200-suffix.length)+suffix,
      idea:'Previous story: '+current.idea.slice(0,Math.max(0,6000-16-ending.length))+ending,
      location:last.location||current.location,
      shots:[{...shot(),seconds:last.seconds,scene:'Opening',start_state:last.end_state??'',castIds:last.castIds??[],
        outfits:last.outfits??{},prop_ids:last.prop_ids??[],prop_states:last.prop_states??{},blocking:last.blocking??{},relationship_state:last.relationship_state??'',location:last.location??''}]}
    setSeriesError('')
    if(saveEpisodeRef.current){
      setContinuing(true)
      save([source,...latest.current.slice(1)])
      try{
        const saved=await saveEpisodeRef.current?.(source)
        if(!saved){setSeriesError('The original episode could not be saved to your account. Resolve the save error and continue again.');return}
        if(!sameFilmContent(latest.current[0],source)){setSeriesError('The original episode was edited while saving. Continue again from the latest draft.');return}
      }finally{setContinuing(false)}
    }
    const persisted=latest.current.find(p=>p.id===source.id)
    save([{...next,id:crypto.randomUUID(),cloud_revision:undefined},{...source,cloud_revision:persisted?.cloud_revision??source.cloud_revision},...latest.current.filter(p=>p.id!==source.id)])
    select(0)
  }
  const guide=useFilmGuide(current,select,studio,locked)
  let elapsed=0
  return <GuideContext.Provider value={guide}><div className="app-page space-y-5 text-sm text-neutral-800">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-semibold">Cinematic Studio</h1>
        <p className="text-neutral-600">{studio?'Automatic account drafts + private session recovery':'Session drafts · Account saving on paid plans'}</p>
        <p className="text-xs text-neutral-600">Browser recovery is for this tab only. Sign-out, account changes or closing the tab clear it. Confirm account saving or download a copy first. Downloads are private files; keep them secure.</p></div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Open draft" className={button+' max-w-52'} value={current.id} onChange={e=>{
          const chosen=projects.find(p=>p.id===e.target.value)!
          save([chosen,...projects.filter(p=>p!==chosen)]); select(0)
        }}>{projects.map(p=><option key={p.id} value={p.id}>{p.title || 'Untitled film'}</option>)}</select>
        <button className={button} onClick={()=>{save([project(),...projects]);select(0)}}>+ New film</button>
        <button className={button} disabled={continuing||!shots.some(s=>s.action.trim())||(current.episode_number??1)>=9999} onClick={()=>void continueEpisode()}>{continuing?'Saving previous episode…':'Continue as next episode'}</button>
      </div>
    </header>
    <FilmGuide film={current} guide={guide} edit={edit}/>
    {locked&&<PlanCard/>}
    {!locked&&<>
      <Checkpoints key={"Checkpoints-"+current.id} film={current} open={openCopy}/>
      <section className="app-surface rounded-xl p-3 space-y-2" aria-label="Series library">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Series library</h2>{!current.series_id&&<button className={button} onClick={()=>edit({series_id:crypto.randomUUID(),series_title:current.title||'Untitled series',episode_number:1})}>Create series from this film</button>}</div>
        {current.series_id&&<div className="grid gap-2 sm:grid-cols-2"><label>Series name<input className={field} value={current.series_title??''} maxLength={200} onChange={e=>save(projects.map(p=>p.series_id===current.series_id?{...p,series_title:e.target.value}:p))}/></label><label>Episode number<input className={field} type="number" min={1} max={9999} value={current.episode_number??1} onChange={e=>edit({episode_number:Math.max(1,Math.min(9999,Math.trunc(Number(e.target.value))||1))})}/></label></div>}
        {current.series_id&&<button className={button} onClick={()=>edit({series_id:crypto.randomUUID(),series_title:(current.series_title||current.title||'Untitled series').slice(0,180)+' · New series',episode_number:1})}>Move this draft to a new series</button>}
        {current.series_id&&<SeriesCover key={current.series_id} series={current.series_id} frame={active.frame}/>}
        {studio&&current.series_id&&<SeriesExport key={owner+':'+current.series_id} film={current} saved={confirmed.current.get(current.id)===filmContentKey(current)}/>}
        {[...seriesGroups].map(([id,episodes])=><details key={id} open={id===current.series_id} className="rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">{episodes[0].series_title||'Untitled series'} <span className="text-xs font-normal text-neutral-500">· {episodes.length} {episodes.length===1?'episode':'episodes'}</span></summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">{[...episodes].sort((a,b)=>(a.episode_number??1)-(b.episode_number??1)).map(p=><button key={p.id} className={button+' text-left'} disabled={p.id===current.id} onClick={()=>{save([p,...projects.filter(item=>item.id!==p.id)]);select(0)}}><strong>Episode {p.episode_number??1} · {p.title}</strong><span className="block text-xs text-neutral-500">{p.shots.length} shots · {p.cloud_revision!=null?'Account draft':'Local draft'}</span></button>)}</div>
        </details>)}
        <div className="flex flex-wrap gap-2">{current.series_id&&<button className={button} onClick={()=>openCopy({...current,title:(current.title||'Untitled episode')+' · Alternate cut'})}>Create alternate cut</button>}<button className={button} aria-expanded={showSavedSeries} onClick={()=>setShowSavedSeries(!showSavedSeries)}>Saved series</button></div>
        {showSavedSeries&&<div className="rounded-lg border p-3 space-y-2">
          {accountSeries.isError?<button className={button} onClick={()=>accountSeries.refetch()}>Retry saved series</button>:accountSeries.isLoading?<p>Loading saved series…</p>:savedSeries.length===0?<p className="text-xs">Save an episode to your account to access it here.</p>:[...new Set(savedSeries.map(p=>p.series_id))].map(id=>{
            const episodes=savedSeries.filter(p=>p.series_id===id).sort((a,b)=>(a.episode_number??1)-(b.episode_number??1))
            return <div key={id} className="space-y-1"><h3 className="font-medium">{episodes[0].series_title||'Untitled series'}</h3>{episodes.map(p=><button key={p.id} className={button+' block w-full text-left'} disabled={openingEpisode} onClick={()=>openSavedEpisode(p.id)}>Open saved episode {p.episode_number??1} · {p.title}</button>)}</div>
          })}
          </div>}
        {seriesError&&<p role="alert" className="text-red-700">{seriesError}</p>}
        <p className="text-xs text-neutral-600">Save each episode to your account to reopen the series on other devices.</p>
      </section>
      {studio&&<AccountDraft key={"AccountDraft-"+current.id} film={current} autoSave flushRef={saveEpisodeRef}
        saved={film=>confirmed.current.set(film.id,filmContentKey(film))}
        revision={cloud_revision=>save(latest.current.map(p=>p.id===current.id?{...p,cloud_revision}:p))}
        open={copy=>{save([copy,...latest.current.filter(p=>p.id!==copy.id)]);select(0)}}
        duplicate={()=>openCopy(current)}/>}
    </>}
    {failed && <section className="rounded-lg border border-amber-300 p-3 space-y-2" aria-label="Browser draft recovery">
      <p role="alert">{storageMessage}</p>
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={()=>download(new Blob([JSON.stringify(latest.current)],{type:'application/json'}),'cinematic-browser-recovery.json')}>Download browser recovery copy</button>
        {originalData!==null&&<button className={button} onClick={()=>download(new Blob([originalData],{type:'application/json'}),'cinematic-original-browser-data.json')}>Download unreadable browser data</button>}
        <button className={button} onClick={()=>{
          if(blocked&&!confirm('Replace unreadable browser data with the current films? Download the original data or a recovery copy first.'))return
          writeBrowser(latest.current,true)
        }}>Retry browser save</button>
      </div>
    </section>}
    <SampleFilms open={openCopy} studio={studio} locked={locked} first={projects.length===1 && current.title===starters[0].title}/>
    <details open={projects.length===1 && current.title===starters[0].title}>
      <summary className="cursor-pointer font-semibold">Start from a story <span className="ml-2 text-xs font-normal text-neutral-600">30 seconds · 6 shots · Opens a new draft</span></summary>
      <div className="mt-3 flex gap-3 overflow-x-auto sm:grid sm:grid-cols-3">
        {starters.map((item,i)=><button key={item.title} onClick={()=>start(i)}
          className="min-w-[75%] sm:min-w-0 overflow-hidden rounded-xl border border-neutral-200 bg-white text-left hover:border-neutral-700 focus-visible:ring-2">
          <Cover i={i}/>
          <div className="p-3"><span className="text-xs text-neutral-600">{item.genre}</span>
            <div className="font-semibold">{item.title}</div></div>
        </button>)}
      </div>
    </details>
    <section id="film-story" tabIndex={-1} className="scroll-mt-24 rounded-2xl bg-slate-950 text-white p-5 space-y-4">
      <div className="flex flex-wrap gap-3 items-center">
        <Clapperboard className="text-amber-300"/>
        <input aria-label="Film title" className="min-w-0 flex-1 bg-transparent text-xl font-semibold" placeholder="Untitled film" value={current.title} onChange={e=>edit({title:e.target.value})}/>
        <select className="rounded-lg bg-slate-800 p-2" aria-label="Format" value={current.format} onChange={e=>edit({format:e.target.value})}>
          <option value="9:16">9:16 · Portrait</option><option value="16:9">16:9 · Widescreen</option>
        </select>
      </div>
      <label className="block">Story idea<input className={field} placeholder="What changes between the opening and the final shot?" value={current.idea} onChange={e=>edit({idea:e.target.value})}/></label>
      <GenreLook film={current} edit={edit}/>
      <RenderStyle film={current} edit={edit}/>
      <details><summary className="cursor-pointer text-slate-200">Look notes and continuity</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <label>Look notes<textarea className={field} placeholder="Lenses, lighting and palette" value={current.look} onChange={e=>edit({look:e.target.value})}/></label>
        <label>Recurring props<textarea className={field} maxLength={2000} placeholder="Describe important objects, colours, scale and condition" value={current.props??''} onChange={e=>edit({props:e.target.value})}/></label>
        <label>Keep consistent<textarea className={field} placeholder="Cast, creatures, costumes, locations and props" value={current.continuity} onChange={e=>edit({continuity:e.target.value})}/></label>
      </div></details>
    </section>
    {!locked&&<FilmReview edit={edit} key={"story-review-"+current.id} film={current} index={index} select={i=>guide.go('action',i)}/>}
    {!locked&&<Director key={"Director-"+current.id} film={current} open={openCopy}/>}
    <LocationLibrary key={'places-'+current.id} value={current.location??''} choose={location=>edit({location})} style={current.style??''} look={current.look??''}/>
    <CinematicCast key={"CinematicCast-"+current.id} cast={cast} change={next=>edit({cast:next})} remove={id=>{
      if(shots.some(s=>s.castIds?.includes(id)) && !confirm('Remove this character from the film and all its shots?')) return
      edit({cast:{...cast,members:cast.members.filter(m=>m.id!==id)},
        shots:shots.map(s=>{
          const outfits={...s.outfits}
          const blocking={...s.blocking}
          delete outfits[id]
          delete blocking[id]
          return {...s,outfits,blocking,castIds:(s.castIds??[]).filter(n=>n!==id)}
        })})
    }}/>
    {studio&&<FilmVoices film={current} edit={edit} openShot={i=>guide.go('action',i)}/>}
    {!locked&&<CinematicProps key={current.id+':'+index} film={current} index={index} update={update}/>}
    {!locked&&<CharacterContinuity film={current} index={index} select={select} edit={edit} update={update}/>}
    {!locked&&<FilmBible key={"FilmBible-"+current.id} film={current} apply={reference_version=>save(latest.current.map(p=>p.id===current.id?{...p,reference_version}:p))}/> }
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold">Storyboard · {shots.length} {shots.length===1?'shot':'shots'} · {time(duration)}</h2>
      <button className={button+' flex items-center gap-1'} title="Adds a shot after the selected shot" disabled={shots.length>=180}
        onClick={()=>{edit({shots:[...shots.slice(0,index+1),{...shot(),seconds:active.seconds,scene:active.scene??''},...shots.slice(index+1)]}); select(index+1)}}><Plus size={16}/>Add shot</button>
    </div>
    <p className="text-xs text-neutral-600">One chapter can contain up to 180 shots. Another chapter is optional. Current server render/export limit: {time(chapterLimit)}; longer drafts can be edited and saved for planning.</p>
    {duration>chapterLimit&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">This draft exceeds the current {time(chapterLimit)} chapter render/export limit. You can keep editing; shorten it or move a scene to an optional next chapter before generating video.</p>}
    {!locked&&duration<chapterLimit&&<ShotSuggestion film={current} mode="next" index={shots.length-1}
      apply={next=>{edit({shots:[...shots,{...shot(),...next}]});select(shots.length)}}/>}
    <div role="group" aria-label="Storyboard view" className="flex flex-wrap gap-2">
      <button className={button} aria-pressed={storyView==='timeline'} onClick={()=>setStoryView('timeline')}>Timeline</button>
      <button className={button} aria-pressed={storyView==='grid'} onClick={()=>setStoryView('grid')}>Story grid</button>
    </div>
    {storyView==='grid'&&<StoryGrid film={current} index={index} rows={guide.rows} checking={guide.checking}
      statusError={guide.error} select={select} locked={locked}
      update={(i,changes)=>edit({shots:shots.map((s,n)=>n===i?{...s,...changes}:s)})}
      move={(i,to)=>{const next=shots.slice();const [item]=next.splice(i,1);next.splice(to,0,item);gridChange(next,to)}}
      insert={i=>gridChange([...shots.slice(0,i+1),{...shot(),seconds:shots[i].seconds,scene:shots[i].scene??''},...shots.slice(i+1)],i+1)}
      duplicate={i=>gridChange([...shots.slice(0,i+1),structuredClone(shots[i]),...shots.slice(i+1)],i+1)}
      remove={i=>{if(confirm('Delete shot '+(i+1)+' from this draft? Its saved artwork and takes will not be deleted.'))gridChange(shots.filter((_,n)=>n!==i),Math.min(i,shots.length-2))}}
      review={(step,i)=>guide.go(step,i)}
      canUndo={gridUndo?.draft===current.id&&gridUndo.after===shots}
      undo={()=>{if(gridUndo?.draft===current.id&&gridUndo.after===shots){edit({shots:gridUndo.before});select(gridUndo.index);setGridUndo(undefined)}}}/>}
    {storyView==='timeline'&&
    <div className="flex gap-1 overflow-auto rounded-lg bg-neutral-100 p-1" aria-label="Shot timeline">
      {shots.map((s,i)=><button key={i} style={{flexGrow:s.seconds}} onClick={()=>select(i)}
        aria-label={'Jump to shot '+(i+1)} aria-pressed={i===index}
        className={'min-w-16 basis-0 rounded-md py-2 text-xs '+(i===index?'bg-slate-900 text-white':'bg-white hover:bg-amber-50')}>
        {i+1} · {s.seconds}s</button>)}
    </div>
    }
    {studio&&<FilmReview key={"visual-review-"+current.id} visual film={current} index={index} select={i=>guide.go('action',i)}/>}
    {studio&&<FilmTimeline key={'mix-'+current.id} film={current} index={index} select={select} edit={edit} update={update}/>}
    {!locked&&<VisualBoard key={'visual-'+current.id} film={current} index={index} select={select} approve={frame=>{update({frame}); if(frame) milestone('frame_approved')}}/>}
    {!locked&&<AnimationPanel update={update} edit={edit} key={current.id} film={current} index={index} select={select} choose={(take,seconds)=>update(seconds==null?{take}:{take,seconds})}
      fit={fitShots}/>}
    <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="hidden md:block space-y-2 max-h-96 overflow-auto">
        {shots.map((s,i)=>{
          const start=elapsed
          elapsed+=s.seconds
          return <button key={i} aria-pressed={i===index} onClick={()=>select(i)} className={'block w-full text-left p-3 border rounded-xl '+(i===index?'bg-amber-50 border-amber-600':'bg-white border-neutral-200')}>
            <span className="flex justify-between font-medium">Shot {i+1}<span className="font-mono text-xs">{time(start)} – {time(elapsed)}</span></span>
            <span className="block text-neutral-600 line-clamp-2">{s.action || 'Describe the action'}</span>
          </button>
        })}
      </div>
      <section id="film-action" tabIndex={-1} className="scroll-mt-24 app-surface p-4 space-y-3">
        <div className="flex flex-wrap justify-between items-center"><h3 className="font-semibold">Shot {index+1}</h3>
          <div className="flex gap-1">
            <button className={button} aria-label="Move earlier" disabled={!index} onClick={()=>move(index-1)}><ArrowUp size={16}/></button>
            <button className={button} aria-label="Move later" disabled={index===shots.length-1} onClick={()=>move(index+1)}><ArrowDown size={16}/></button>
            <button className={button} aria-label="Delete shot" disabled={shots.length===1} onClick={()=>{if(confirm('Delete this shot?')){edit({shots:shots.filter((_,i)=>i!==index)});select(Math.min(index,shots.length-2))}}}><Trash2 size={16}/></button>
          </div>
        </div>
        <ShotLocation film={current.location??''} value={active.location??''} change={location=>update({location})}/>
        {cast.members.length>0 && <fieldset className="space-y-2">
          <legend className="font-medium">Appears in this shot</legend>
          <div className="flex flex-wrap gap-2">{cast.members.map(m=>{
            const profile=library.data?.find(p=>p.id===m.id)
            return <label key={m.id} className={button}>
              <input type="checkbox" className="mr-2" disabled={!profile} checked={assigned.includes(m.id)}
                onChange={e=>update({castIds:e.target.checked?[...assigned,m.id]:assigned.filter(id=>id!==m.id)})}/>
              {profile?.profile_name??'Profile unavailable'}
            </label>
          })}</div>
          {cast.members.filter(m=>assigned.includes(m.id)).map(m=>{
            const p=library.data?.find(item=>item.id===m.id)
            const override=active.outfits?.[m.id]
            const options=p?.design?.outfits??[]
            if(!p||(!options.length&&!override))return null
            const value=override||m.outfit
            const outfit=options.find(o=>[o.name,o.details].filter(Boolean).join(' — ')===value)
            return <label className="block" key={m.id}>{p.profile_name} · shot outfit
              <select className={field} value={active.outfits?.[m.id]??''} onChange={e=>update({outfits:{...active.outfits,[m.id]:e.target.value}})}>
                <option value="">Film default · {m.outfit||'Profile'}</option>
                {override&&!outfit&&<option value={override}>Saved draft · {override}</option>}
                {options.map(o=><option key={o.name} value={[o.name,o.details].filter(Boolean).join(' — ')}>{o.name}</option>)}
              </select>
              {outfit?.image&&<img className="mt-2 h-28 rounded-lg object-contain" src={outfit.image} alt={outfit.name}/>}
            </label>
          })}
          {index>0 && <button className="text-xs underline" onClick={()=>update({castIds:shots[index-1].castIds??[],outfits:shots[index-1].outfits??{}})}>Copy previous shot’s cast</button>}
        </fieldset>}
        <label className="block">Action<textarea aria-label="Action" aria-describedby="shot-action-help" className={field} maxLength={3000} placeholder="Who is where, what changes, and where the shot ends" value={active.action} onChange={e=>update({action:e.target.value})}/></label>
        <p id="shot-action-help" className="text-xs text-neutral-600">Describe one filmable action with starting positions and an ending pose. Keep talking characters visible. Put their actual words in Spoken line below, not here.</p>
        {!locked&&<ShotSuggestion key={current.id+':'+index+':action'} film={current} index={index} mode="action" apply={update}/>}
        <details className="rounded-lg border p-3 text-xs text-neutral-600"><summary className="cursor-pointer font-medium">Help writing this shot</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Action: one believable change, no duplicate characters or unexplained entrances.</li>
            <li>Opening / ending state: who stands where, which hand holds a prop, and how the next shot connects.</li>
            <li>Framing: shot size and which side each character occupies. A side-on two-shot can keep both speakers visible.</li>
            <li>Camera movement: one feasible move, or locked-off. Request one continuous take, no cuts when needed.</li>
            <li>Lens / lighting / focus: establish the visual look; keep it consistent with adjacent shots.</li>
            <li>Sound direction: ambience, relative loudness, voice delivery and whether music is wanted. Silence is valid.</li>
            <li>Spoken line: exact dialogue with the correct speaker and a natural reply. Keep lines short enough for the shot length.</li>
            <li>Native voice directions guide delivery but do not guarantee a fixed voice. Review the actual audio before selecting a take.</li>
          </ul>
        </details>
        <details className="rounded-lg border border-neutral-200 p-3"><summary className="cursor-pointer font-medium">Action continuity · start and end</summary>
          <label className="block mt-2">Opening state<textarea className={field} maxLength={400} value={active.start_state??''} onChange={e=>update({start_state:e.target.value})}/></label>
          {index>0&&shots[index-1].end_state&&<button className={button} onClick={()=>update({start_state:shots[index-1].end_state})}>Copy previous ending</button>}
          <label className="block mt-2">Ending state<textarea className={field} maxLength={400} value={active.end_state??''} onChange={e=>update({end_state:e.target.value})}/></label>
        </details>
        <CameraControls key={current.id+':'+index} shot={active} update={update} actors={cast.members.filter(m=>assigned.includes(m.id)).map(m=>({id:m.id,name:library.data?.find(p=>p.id===m.id)?.profile_name??'Character'}))}/>
        <label className="block">Sound direction<textarea aria-label="Sound direction" className={field} aria-describedby="shot-sound-help" maxLength={1500} placeholder="Quiet train hum below clear voices; soft footsteps after the reply. No score." value={active.sound} onChange={e=>update({sound:e.target.value})}/></label>
        <p id="shot-sound-help" className="text-xs text-neutral-600">Add ambience, sound effects, relative volume, pauses and voice delivery. Example: quiet wheels below normal conversational voices; no loud brakes or extra speech. Actual dialogue belongs in Spoken line. Editing sound requires a new native-audio take, not a new visual frame.</p>
        {!locked&&<ShotSuggestion key={current.id+':'+index+':sound'} film={current} index={index} mode="sound" apply={update}/>}
        <ShotDialogue shot={active} preferred={assigned} update={update}
          speakers={cast.members.flatMap(m=>{const p=voiceProfiles.find(v=>v.id===m.id);return p?[{id:p.id,name:p.name,slow:slowVoice('Voice direction: '+(m.voice_direction?.trim()||p.direction))}]:[]})}/>
        <label className="block">Shot length<select className={field} value={active.seconds} onChange={e=>update({seconds:Number(e.target.value)})}>{lengths.map(n=><option key={n} value={n}>{n} seconds{modelDurations&&!modelDurations.includes(n)?" · incompatible with default model":""}</option>)}</select></label>
      </section>
    </div>
    <p className="text-neutral-600">Storyboard editing is free. AI requests may use credits.</p>
  </div></GuideContext.Provider>
}
