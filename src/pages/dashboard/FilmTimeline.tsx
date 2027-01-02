import { milestone, observePlayback } from '@lib/productActivity'
import {FilmScreens,extraTime} from './FilmScreens'
import {AudioTrim} from './AudioTrim'
import { exportFilm } from './filmExport'
import { GuideContext, useGuidePanel } from './FilmGuide'
import { useContext, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '@api/client'
import { musicApi } from '@api/services'
import { useAuthStore } from '@store/auth'
import {useFilmVoices} from './FilmVoices'
import { Picture } from './VisualBoard'
import type { Project } from './CinematicPage'
import {sameFilmCreativeContent,filmExportKey} from './filmInputs'
import {ApplySeriesCover} from './SeriesCover'
import {ReviewLinks} from './CinematicReviewLinks'
import {FilmHandoff,TechnicalReview} from './FilmHandoff'
import AssetDrawer from '@components/studio/AssetDrawer'
import { JobSharePanel } from '@components/JobSharePanel'

type Props = {
  film: Project
  index: number
  select: (i:number)=>void
  edit: (patch:Partial<Project>)=>void
  update: (patch:Partial<Project['shots'][number]>)=>void
}
const input='mt-1 block w-full min-w-0 rounded-lg border bg-white p-2 text-sm'
const btn='rounded-lg border border-neutral-300 px-3 py-2 disabled:opacity-50'
const cutSeconds=(shot:Project['shots'][number])=>shot.seconds-(shot.trim_start??0)-(shot.trim_end??0)
const clock=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0')

export default function FilmTimeline(props:Props){
  const [open,setOpen]=useGuidePanel('audio')
  const {shots}=props.film
  return <section id="film-audio" tabIndex={-1} className="scroll-mt-24 app-surface space-y-3 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Timeline & audio · {clock(extraTime(props.film)+shots.reduce((n,s)=>n+cutSeconds(s),0))}</h2>
      <button className={btn} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Close timeline':'Edit timeline'}</button>
    </div>
    {open&&<Mixer {...props}/>}
  </section>
}

function Listen({path,label}:{path:string;label:string}){
  const [src,setSrc]=useState('')
  const [loading,setLoading]=useState(false)
  const [failed,setFailed]=useState(false)
  const mounted=useRef(false)
  useEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false}
  },[])
  useEffect(()=>()=>{if(src)URL.revokeObjectURL(src)},[src])
  async function load(){
    setLoading(true)
    try{
      const url=await musicApi.preview(path)
      if(mounted.current)setSrc(url)
      else URL.revokeObjectURL(url)
    }catch{setFailed(true)}
    finally{setLoading(false)}
  }
  return src?<audio className="w-full" aria-label={label} controls autoPlay src={src}/>:
    <button className="text-xs underline" disabled={loading} onClick={load}>
      {loading?'Loading audio…':failed?'Retry audio preview':'Listen to '+label}</button>
}

function Mixer({film,index,select,edit,update}:Props){
  const owner=useAuthStore(s=>s.user?.id)
  const admin=useAuthStore(s=>['admin','super_admin'].includes(s.user?.role??''))
  const cache=useQueryClient()
  const catalogue=useQuery({queryKey:['film-music',owner],queryFn:musicApi.catalogue})
  const library=useQuery({queryKey:['film-assets',owner],queryFn:musicApi.uploads})
  const [rights,setRights]=useState(false)
  const upload=useMutation({
    mutationFn:(file:File)=>musicApi.upload(file,true),
    onSuccess:()=>{setRights(false);cache.invalidateQueries({queryKey:['film-assets',owner]})}
  })
  const player=useRef<HTMLVideoElement>(null)
  const [playing,setPlaying]=useState(-1)
  const [url,setUrl]=useState('')
  const [previewStatus,setPreviewStatus]=useState('')
  const preview=useMutation({
    mutationFn:async(snapshot:Project)=>{
      try{
        return await exportFilm(snapshot,setPreviewStatus)
      }catch(err:any){
        const body=err.response?.data
        const detail=body instanceof Blob?await body.text().then(t=>JSON.parse(t).detail).catch(()=>null):body?.detail
        throw new Error(typeof detail==='string'?detail:err instanceof Error?err.message:'Could not prepare the film. Check the selected takes and audio.')
      }
    }
  })
  const exportContent=filmExportKey(film)
  const current=!!preview.variables&&(preview.variables===film||filmExportKey(preview.variables)===exportContent)
  useEffect(()=>{
    setPlaying(-1)
    if(!current||!preview.data){setUrl('');return}
    const src=URL.createObjectURL(preview.data.video)
    setUrl(src)
    return ()=>URL.revokeObjectURL(src)
  },[preview.data,current])
  const shot=film.shots[index]
  const starts:number[]=[]
  let seconds=0
  film.shots.forEach(s=>{starts.push(seconds+(film.opening?.seconds??0));seconds+=cutSeconds(s)})
  const total=seconds+extraTime(film)
  const guide=useContext(GuideContext)
  useEffect(()=>{
    if(current&&preview.data)guide.recordExport?.({fingerprint:exportContent,exportId:preview.data.id})
  },[current,preview.data?.id,exportContent,guide.recordExport])
  const missing=film.shots.findIndex((s,i)=>!s.take||(guide.rows&&!guide.rows[i].selected))
  const tracks=catalogue.data?.enabled?catalogue.data.tracks:[]
  const assets=catalogue.data?.enabled&&catalogue.data.uploads_enabled?library.data?.assets??[]:[]
  const music=tracks.find(t=>'platform:'+t.id===film.music)
  const score=music??assets.find(a=>'upload:'+a.id===film.music)
  const effects=shot.effects??[]
  const ambience=assets.find(a=>'upload:'+a.id===film.ambience)
  const recording=assets.find(a=>'upload:'+a.id===shot.recording)
  const audio=!!film.music||!!film.ambience||film.shots.some(s=>s.recording||s.effects?.length)
  const options=assets.map(t=><option key={t.id} value={'upload:'+t.id}>{t.title} · {clock(Math.round(t.duration_seconds))}</option>)
  return <>
    <div className="flex gap-2 overflow-auto pb-2" aria-label="Film timeline">
      {film.shots.map((s,i)=><button key={i} aria-label={'Edit timeline shot '+(i+1)} aria-pressed={i===index}
        onClick={()=>{select(i);if(player.current)player.current.currentTime=starts[i]}}
        style={{width:Math.max(108,cutSeconds(s)*18)}} className={'shrink-0 rounded-lg border-2 p-1 text-left '+(i===index?'border-slate-900':'border-neutral-200')}>
        <div className="flex h-16 items-center justify-center overflow-hidden rounded bg-slate-900 text-xs text-white">
          {s.frame?<Picture key={s.frame} id={s.frame} label={'Opening frame '+(i+1)}/>:s.framing}
        </div>
        <div className="mt-1 flex justify-between text-xs"><strong>{i+1} · {clock(starts[i])}</strong>{cutSeconds(s)}s</div>
        <div className="text-xs">{playing===i?'Playing':guide.rows?.[i].active?'Rendering':guide.rows&&!guide.rows[i].approved?'Needs frame':(guide.rows?guide.rows[i].selected:s.take)?'Selected':'Needs take'}{s.recording?' · Voice':''}</div>
      </button>)}
    </div>
    <StillAnimatic film={film}/>
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 font-semibold">Shot {index+1} · Picture edit</legend>
      <div className="flex justify-between gap-2 text-xs"><span>{shot.seconds}s source</span><strong>{cutSeconds(shot)}s in final cut</strong></div>
      <div className="h-3 rounded bg-neutral-200 overflow-hidden flex"><div className="bg-neutral-400" style={{width:`${(shot.trim_start??0)/shot.seconds*100}%`}}/><div className="bg-indigo-600" style={{width:`${cutSeconds(shot)/shot.seconds*100}%`}}/></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Trim opening · {shot.trim_start??0}s<input className="block w-full" type="range" min={0} max={shot.seconds-1-(shot.trim_end??0)} value={shot.trim_start??0} onChange={e=>update({trim_start:Number(e.target.value)})}/></label>
        <label>Trim ending · {shot.trim_end??0}s<input className="block w-full" type="range" min={0} max={shot.seconds-1-(shot.trim_start??0)} value={shot.trim_end??0} onChange={e=>update({trim_end:Number(e.target.value)})}/></label>
      </div>
      <button className={btn} onClick={()=>update({trim_start:0,trim_end:0})}>Reset picture trim</button>
      <p className="text-xs text-neutral-600">Trim the final cut without regenerating the take. Shot audio and draft captions follow the retained source interval.</p>
    </fieldset>
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 font-semibold">Film audio</legend>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={film.native_audio!==false} onChange={e=>edit({native_audio:e.target.checked})}/>
        Keep original take audio
      </label>
      <p className="text-xs text-neutral-600">{film.native_audio===false
        ?'Only your music, effects and recordings will play. Leave them empty for a silent cut.'
        :'New supported shots use Sound direction. A recording replaces the original sound for that shot. Add music below to play across the film.'}</p>
      {film.native_audio!==false&&<label className="block">Take and recording level · {film.voice_db??0} dB
        <input className="block w-full" type="range" min={-20} max={6} value={film.voice_db??0} onChange={e=>edit({voice_db:Number(e.target.value)})}/>
      </label>}
    </fieldset>
    <div className="grid gap-3 md:grid-cols-2">
      <div className="min-w-0 space-y-2 rounded-lg bg-neutral-50 p-3">
        <label className="block font-medium">Film soundtrack
          <select className={input} value={film.music||''} onChange={e=>edit({music:e.target.value})}>
            <option value="">No music</option>
            {film.music&&!music&&!assets.some(a=>'upload:'+a.id===film.music)&&<option disabled value={film.music}>Check saved track</option>}
            <optgroup label="Platform music">{tracks.map(t=><option key={t.id} value={'platform:'+t.id}>{t.title}</option>)}</optgroup>
            <optgroup label="My audio">{options}</optgroup>
          </select>
        </label>
        {score?.preview_url&&<Listen key={score.preview_url} path={score.preview_url} label="soundtrack"/>}
        {music?.attribution_text&&<p className="break-words text-xs">Credit this track · {music.attribution_text}</p>}
        {film.music&&<label className="block">Music level · {film.music_db??-16} dB
          <input className="block w-full" type="range" min={-40} max={0} value={film.music_db??-16} onChange={e=>edit({music_db:Number(e.target.value)})}/>
        </label>}
        <p className="text-xs text-neutral-600">Music loops across shots, softens under speech and fades out at the end.</p>
      </div>
      <div className="min-w-0 space-y-2 rounded-lg bg-neutral-50 p-3">
        <label className="block font-medium">Shot {index+1} recording
          <select className={input} value={shot.recording||''} onChange={e=>update({recording:e.target.value,recording_edit:{start:0,trim:0}})}>
            <option value="">No recording</option>
            {shot.recording&&!recording&&<option disabled value={shot.recording}>Check saved recording</option>}
            {options}
          </select>
        </label>
        {recording?.preview_url&&<Listen key={recording.preview_url} path={recording.preview_url} label="recording"/>}
        {recording&&<AudioTrim key={index+shot.recording} label="Recording" path={recording.preview_url} duration={recording.duration_seconds} seconds={shot.seconds} edit={shot.recording_edit} change={recording_edit=>update({recording_edit})}/>}
        {recording&&<><p className="text-xs">{!shot.recording_edit?.start&&!shot.recording_edit?.trim&&!shot.recording_edit?.length&&<>{recording.duration_seconds>shot.seconds?'Only the first '+shot.seconds+' seconds will play.':'Starts at '+clock(starts[index])+'.'}</>}</p>
          {film.native_audio===false&&<label className="block">All recordings · {film.voice_db??0} dB
            <input className="block w-full" type="range" min={-20} max={6} value={film.voice_db??0} onChange={e=>edit({voice_db:Number(e.target.value)})}/>
          </label>}</>}
        {index>0&&<label className="block">Transition into shot {index+1}
          <select className={input} value={shot.transition||'cut'} onChange={e=>update({transition:e.target.value})}>
            <option value="cut">Straight cut</option><option value="black">Fade through black · 0.5s</option>
            <option value="dissolve">Dissolve · 0.75s</option>
          </select>
          {shot.transition==='dissolve'&&<span className="mt-1 block text-xs text-neutral-600">Blends the two shots. Use it for time jumps, such as night to sunrise. The film keeps its length.</span>}
        </label>}
      </div>
    </div>
    {catalogue.data?.enabled&&catalogue.data.uploads_enabled&&<>
      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 font-semibold">Continuous ambience</legend>
        <label className="block">Ambience track<select className={input} value={film.ambience??''} onChange={e=>edit({ambience:e.target.value})}>
          <option value="">No ambience bed</option>
          {film.ambience&&!ambience&&<option disabled value={film.ambience}>Check saved ambience</option>}{options}
        </select></label>
        {ambience?.preview_url&&<Listen key={ambience.preview_url} path={ambience.preview_url} label="ambience"/>}
        {film.ambience&&<label className="block">Ambience level · {film.ambience_db??-24} dB<input className="block w-full" type="range" min={-40} max={0} value={film.ambience_db??-24} onChange={e=>edit({ambience_db:Number(e.target.value)})}/></label>}
        <p className="text-xs text-neutral-600">Loop a quiet environmental recording across the cut, with independent volume and fades.</p>
      </fieldset>
      <details className="space-y-3 rounded-lg border p-3">
        <summary className="cursor-pointer font-semibold">Shot {index+1} sound effects · {effects.length}/3</summary>
        <p>Layer sounds from My audio. Each effect ends at the shot boundary.</p>
        {effects.map((effect,i)=>{
          const asset=assets.find(a=>'upload:'+a.id===effect.asset)
          const change=(patch:Partial<typeof effect>)=>update({effects:effects.map((item,n)=>i===n?{...item,...patch}:item)})
          return <div className="space-y-2 rounded-lg bg-neutral-50 p-3" key={index+':'+i+effect.asset}>
            <strong>{asset?.title??'Unavailable effect'}</strong>
            <button className="ml-3 underline" onClick={()=>update({effects:effects.filter((_,n)=>n!==i)})}>Remove effect {i+1}</button>
            {asset&&<AudioTrim label={'Effect '+(i+1)} path={asset.preview_url} duration={asset.duration_seconds} seconds={shot.seconds} edit={effect} change={change}/>}
            <label className="block">Effect {i+1} level · {effect.db} dB
              <input className="block w-full" type="range" min={-40} max={6} value={effect.db} onChange={e=>change({db:Number(e.target.value)})}/>
            </label>
          </div>
        })}
        <select aria-label="Add sound effect" className={input} value="" disabled={effects.length>=3||!assets.length}
          onChange={e=>update({effects:[...effects,{asset:e.target.value,start:0,trim:0,db:-8}]})}>
          <option value="" disabled>{assets.length?'Add sound effect…':'Upload audio below to add effects'}</option>{options}
        </select>
      </details>
      <SoundDirector film={film} edit={edit} seconds={seconds}/>
      <DialogueEditor key={index} film={film} index={index} update={update}/>
      <LipSync key={JSON.stringify([index,shot.take,shot.recording,shot.recording_edit,shot.seconds])} film={film} index={index}/>
    </>}
    {(catalogue.isError||library.isError)&&<button className={btn} onClick={()=>{catalogue.refetch();library.refetch()}}>Retry audio library</button>}
    {catalogue.data&&!catalogue.data.enabled&&<p>Music is disabled in platform settings.</p>}
    {catalogue.data?.enabled&&catalogue.data.uploads_enabled&&<details>
      <summary className="cursor-pointer">Add audio to my library</summary>
      <label className="my-2 block"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I own this audio or have permission to use it.</label>
      <input className="max-w-full" type="file" accept="audio/*" aria-label="Upload audio" disabled={!rights||upload.isPending}
        onChange={e=>{const file=e.target.files?.[0];if(file)upload.mutate(file);e.target.value=''}}/>
      <p role="status">{upload.isPending?'Uploading…':upload.isError?'Upload failed. Check the file format and 25 MB limit.':upload.isSuccess?'Added to My audio. Select it above.':''}</p>
    </details>}
    <div id="film-export" tabIndex={-1} className="scroll-mt-24 space-y-2 border-t pt-3">
    <h3 className="font-semibold">Export · {film.delivery_format||film.format} · 1080p · {clock(total)} · {audio?'Audio mix':film.native_audio===false?'Silent':'Take audio if available'}</h3>
    <div className="flex flex-wrap items-end gap-3">
      <label>Delivery format<select className={input} value={film.delivery_format??''} onChange={e=>edit({delivery_format:e.target.value as Project['delivery_format']})}><option value="">Original ({film.format})</option><option value="16:9">16:9 · Widescreen</option><option value="9:16">9:16 · Portrait</option></select></label>
      <label>Framing<select className={input} value={film.reframe??'fit'} onChange={e=>edit({reframe:e.target.value as Project['reframe']})}><option value="fit">Fit entire picture</option><option value="fill">Fill frame (crop)</option></select></label>
      <label>Colour grade
        <select className={input} value={film.grade??'none'} onChange={e=>edit({grade:e.target.value})}>
          {GRADES.map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label>Ending
        <select className={input} value={film.ending??'cut'} onChange={e=>edit({ending:e.target.value as 'cut'|'fade'})}>
          <option value="cut">Cut</option>
          <option value="fade">Fade picture and sound to black</option>
        </select>
      </label>
      {(film.delivery_format||film.format)==='16:9'&&<label className="pb-2"><input type="checkbox" checked={!!film.letterbox} onChange={e=>edit({letterbox:e.target.checked})}/> Cinema bars · 2.39:1</label>}
    </div>
    {film.reframe==='fill'&&<fieldset className="rounded-lg border p-3 space-y-2"><legend>Reframe shot {index+1}</legend><label>Horizontal position<input type="range" className="block w-full" min={0} max={100} value={shot.reframe_x??50} onChange={e=>update({reframe_x:Number(e.target.value)})}/></label><label>Vertical position<input type="range" className="block w-full" min={0} max={100} value={shot.reframe_y??50} onChange={e=>update({reframe_y:Number(e.target.value)})}/></label></fieldset>}
    <FilmScreens key={film.cast?.channel} film={film} edit={edit}/>
    <CaptionEditor key={index} film={film} index={index} update={update}/>
    <label className="flex gap-2 items-center"><input type="checkbox" checked={!!film.burn_captions} onChange={e=>edit({burn_captions:e.target.checked})}/> Burn reviewed captions into the exported video</label>
    <CaptionDownload film={film}/>
    <FilmHandoff film={film}/>
    {missing>=0?<button className={btn} onClick={()=>guide.go(guide.rows?.[missing]?.approved===false?'board':'animation',missing)}>Review shot {missing+1} before export</button>:
      total>180?<p>Shorten the cut by {total-180}s including screens to fit three minutes.</p>:<button className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={preview.isPending}
        onClick={()=>preview.mutate(film)}>{preview.isPending?previewStatus:'Preview film · No credits'}</button>}
    </div>
    {current&&preview.isError&&<p role="alert">{preview.error.message}</p>}
    {current&&url&&preview.data&&<>
      <video ref={player} src={url} onPlaying={()=>milestone('preview_played')} controls playsInline className="max-h-96 w-full rounded-lg bg-black"
        onTimeUpdate={e=>{observePlayback(e); setPlaying(e.currentTarget.currentTime>=seconds+(film.opening?.seconds??0)?-1:starts.filter(s=>s<=e.currentTarget.currentTime).length-1)}} onEnded={()=>setPlaying(-1)}/>
      <a className="inline-block underline" href={url} onClick={()=>{
        milestone('download_clicked')
        if (url.startsWith('blob:') && preview.data?.video.size) milestone('result_downloaded')
      }} download={(film.title||'Storyboard')+'.mp4'}>Download {audio?'final mix':film.native_audio===false?'silent cut':'film'}</a>
      <TechnicalReview key={preview.data.id+'-technical'} exportId={preview.data.id}
        film={film} starts={starts} storyEnd={seconds+(film.opening?.seconds??0)}
        seek={seconds=>{
          const video=player.current
          if(!video)return
          video.currentTime=seconds
          video.scrollIntoView({block:'center'})
          void video.play().catch(()=>video.focus())
        }}/>
      <ReviewLinks key={'reviews-'+preview.data.id} exportId={preview.data.id}/>
      <Publish key={'publish-'+preview.data.id} id={preview.data.id} film={film}/>
      {admin&&<Feature key={'sample-'+preview.data.id} id={preview.data.id} film={film}/>}
    </>}
  </>
}

function StillAnimatic({film}:{film:Project}){
  const [open,setOpen]=useState(false)
  const [playing,setPlaying]=useState(false)
  const [position,setPosition]=useState(0)
  const length=film.shots.reduce((sum,shot)=>sum+cutSeconds(shot),0)
  const current=Math.min(position,Math.max(0,length-0.01))
  let elapsed=0
  const index=Math.max(0,film.shots.findIndex(shot=>{elapsed+=cutSeconds(shot);return current<elapsed}))
  const shot=film.shots[index]
  useEffect(()=>{
    if(!playing||!open)return
    const started=performance.now()-current*1000
    const timer=setInterval(()=>{
      const next=Math.min(length,(performance.now()-started)/1000)
      setPosition(next)
      if(next>=length)setPlaying(false)
    },100)
    return ()=>clearInterval(timer)
  },[playing,open,length])
  return <section className="rounded-lg border p-3 space-y-2">
    <div className="flex justify-between items-center gap-2"><h3 className="font-medium">Still animatic</h3><button className={btn} aria-expanded={open} onClick={()=>{setOpen(!open);setPlaying(false)}}>{open?'Close animatic':'Preview storyboard timing'}</button></div>
    {open&&<><div className="mx-auto flex h-48 w-full items-center justify-center overflow-hidden rounded-lg bg-slate-950 text-white">{shot.frame?<Picture key={shot.frame} id={shot.frame} label={'Animatic shot '+(index+1)}/>:<p className="p-4 text-center">No artwork for shot {index+1}</p>}</div>
      <p className="text-xs">Shot {index+1} · {shot.action||'Describe this shot'} · {clock(Math.floor(current))} / {clock(length)}</p>
      <input type="range" aria-label="Animatic playhead" className="w-full" min={0} max={length} step={0.1} value={Math.min(position,length)} onChange={e=>{setPlaying(false);setPosition(Number(e.target.value))}}/>
      <button className={btn} onClick={()=>{if(position>=length)setPosition(0);setPlaying(!playing)}}>{playing?'Pause animatic':'Play animatic'}</button>
      <p className="text-xs text-neutral-600">A silent storyboard preview using the retained shot lengths. No generation credits.</p>
    </>}
  </section>
}

function CaptionEditor({film,index,update}:Pick<Props,'film'|'index'|'update'>){
  const shot=film.shots[index]
  const cues=shot.captions
  const valid=(cues??[]).every((c,i)=>c.start>=0&&c.end>c.start&&c.end<=shot.seconds&&(!i||c.start>=(cues??[])[i-1].end))
  function patch(i:number,change:Partial<NonNullable<typeof cues>[number]>){
    update({captions:(cues??[]).map((cue,n)=>n===i?{...cue,...change}:cue)})
  }
  return <details className="rounded-lg border p-3 space-y-2">
    <summary className="cursor-pointer font-semibold">Shot {index+1} captions</summary>
    <p className="text-xs text-neutral-600">Edit captions independently from recorded speech. Times refer to the untrimmed source shot.</p>
    {cues==null?<button className={btn} onClick={()=>update({captions:[]})}>Create custom captions</button>:<>
      {cues.map((cue,i)=><div className="rounded-lg border p-2 space-y-2" key={i}>
        <label>Caption {i+1}<textarea className={input} maxLength={400} value={cue.text} onChange={e=>patch(i,{text:e.target.value})}/></label>
        <div className="grid grid-cols-2 gap-2"><label>Start<input className={input} type="number" min={i?cues[i-1].end:0} max={cue.end-0.01} step={0.01} value={cue.start} onChange={e=>patch(i,{start:Math.round(Math.max(i?cues[i-1].end:0,Math.min(cue.end-0.01,Number(e.target.value)))*100)/100})}/></label><label>End<input className={input} type="number" min={cue.start+0.01} max={cues[i+1]?.start??shot.seconds} step={0.01} value={cue.end} onChange={e=>patch(i,{end:Math.round(Math.max(cue.start+0.01,Math.min(cues[i+1]?.start??shot.seconds,Number(e.target.value)))*100)/100})}/></label></div>
        <button className={btn} onClick={()=>update({captions:cues.filter((_,n)=>n!==i)})}>Remove caption {i+1}</button>
      </div>)}
      {!valid&&<p role="alert" className="text-red-700">Caption times must be ordered and remain within the shot.</p>}
      <div className="flex flex-wrap gap-2"><button className={btn} disabled={cues.length>=20||(cues[cues.length-1]?.end??0)>=shot.seconds} onClick={()=>{const start=cues[cues.length-1]?.end??0;update({captions:[...cues,{start,end:Math.min(start+2,shot.seconds),text:''}]})}}>Add caption</button><button className={btn} onClick={()=>update({captions:null})}>Use dialogue cues</button></div>
    </>}
  </details>
}

function CaptionDownload({film}:{film:Project}){
  const draft=useMutation({mutationFn:async()=>{
    const {data}=await apiClient.post<Blob>('/api/cinematic/animation/captions',film,{responseType:'blob'})
    const url=URL.createObjectURL(data)
    const link=document.createElement('a')
    link.href=url;link.download=(film.title||'Storyboard')+' - draft.srt';link.click()
    setTimeout(()=>URL.revokeObjectURL(url),60000)
  }})
  if(!film.shots.some(s=>s.captions==null?s.lines?.some(line=>line.text.trim()):s.captions.some(c=>c.text.trim())))return null
  return <div className="space-y-1 rounded-lg border p-3">
    <h4 className="font-medium">Dialogue captions</h4>
    <p className="text-xs text-neutral-600">Download a draft SRT using planned dialogue and cue times. Check timing against the finished audio before publishing.</p>
    <button className={btn} disabled={draft.isPending} onClick={()=>draft.mutate()}>{draft.isPending?'Preparing captions…':'Download draft SRT'}</button>
    {draft.isError&&<p role="alert" className="text-xs text-amber-900">Could not prepare captions. Check the dialogue cue times.</p>}
  </div>
}

const GRADES:[string,string][]=[['none','Natural'],['warm','Warm golden hour'],['teal_orange','Teal & orange blockbuster'],['noir','Noir black & white'],['bleach','Bleach bypass · gritty']]

function Publish({id,film}:{id:string;film:Project}){
  const cache=useQueryClient()
  const [title,setTitle]=useState(film.title||'')
  const [description,setDescription]=useState(film.idea||'')
  const [rights,setRights]=useState(false)
  const [drawer,setDrawer]=useState(false)
  const send=useMutation({mutationFn:async()=>(await apiClient.post<{asset:{public_id:string};existing:boolean;job_id:string}>(
    '/api/cinematic/animation/exports/'+id+'/library',{title:title.trim(),description,rights_confirmed:rights,
      channel_slug:film.cast?.channel || ''})).data,
    onSuccess:()=>{setDrawer(true);void cache.invalidateQueries({queryKey:['jobs']})}})
  if(send.data)return <div className="space-y-2 rounded-lg bg-emerald-50 p-3 text-emerald-900">
    <p role="status">Your film is ready to finish and publish.</p>
    {film.series_id&&<ApplySeriesCover series={film.series_id} asset={send.data.asset.public_id}/>}
    <button className="font-semibold underline" onClick={()=>setDrawer(true)}>Open cover and YouTube settings</button>
    <Link className="block underline" to={'/app/jobs/'+encodeURIComponent(send.data.job_id)}>View film in Jobs →</Link>
    <Link className="block underline" to={'/app/studio?asset='+send.data.asset.public_id}>Open in Studio library →</Link>
    {drawer&&<AssetDrawer publicId={send.data.asset.public_id} onClose={()=>{
      setDrawer(false)
      void cache.invalidateQueries({queryKey:['job-share',send.data.job_id]})
      void cache.invalidateQueries({queryKey:['job',send.data.job_id]})
      void cache.invalidateQueries({queryKey:['jobs']})
    }}/>}
    <JobSharePanel jobId={send.data.job_id} manualOnly/>
  </div>
  return <details className="space-y-2 rounded-lg border p-3">
    <summary className="cursor-pointer font-semibold">Finish &amp; publish</summary>
    <p>Prepare your cover and YouTube details here. Your film is also saved to your library.</p>
    <label className="block">Title<input className={input} maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label className="block">Description<textarea className={input} rows={3} maxLength={5000} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    <label className="block"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I hold the rights to every character, voice, music track and likeness in this film.</label>
    <button className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={!title.trim()||!rights||send.isPending}
      onClick={()=>send.mutate()}>{send.isPending?'Preparing film…':'Continue to cover & YouTube'}</button>
    {send.isError&&<p role="alert">{reason(send.error)}</p>}
  </details>
}

function Feature({id,film}:{id:string;film:Project}){
  const cache=useQueryClient()
  const [summary,setSummary]=useState((film.idea||'').slice(0,300))
  const send=useMutation({mutationFn:async()=>(await apiClient.post<{title:string}>('/api/cinematic/showcase',{export:id,summary:summary.trim()})).data,
    onSuccess:()=>cache.invalidateQueries({queryKey:['showcase']})})
  if(send.data)return <p className="rounded-lg bg-emerald-50 p-3 text-emerald-900" role="status">“{send.data.title}” is now a sample film. Every creator can watch it, and paid plans can open it as a template.</p>
  return <details className="space-y-2 rounded-lg border border-amber-300 p-3">
    <summary className="cursor-pointer font-semibold">Admin · Feature as a sample film</summary>
    <p className="text-sm text-slate-600">Shares the full-quality export with all creators. Characters, locations and approved frames become a template; takes and private uploads stay in your account.</p>
    <label className="block">Card summary<textarea className={input} rows={2} maxLength={300} value={summary} onChange={e=>setSummary(e.target.value)}/></label>
    <button className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={send.isPending}
      onClick={()=>send.mutate()}>{send.isPending?'Publishing sample…':'Feature sample film'}</button>
    {send.isError&&<p role="alert">{reason(send.error)}</p>}
  </details>
}

function reason(error:unknown){
  const msg=(error as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail
  return typeof msg==='string'?msg:'Could not finish. Check your library and provider history before retrying.'
}

function SoundDirector({film,edit,seconds}:Pick<Props,'film'|'edit'>&{seconds:number}){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const prompt=film.score_prompt??''
  const duration=Math.max(30,seconds)
  const suggest=useMutation({mutationFn:async(snapshot:Project)=>(await apiClient.post<{score_prompt:string}>('/api/cinematic/films/director',{film:snapshot,mode:'score'})).data})
  const generate=useMutation({mutationFn:async()=>{
    const args={prompt,duration_seconds:duration,title:film.title.slice(0,120)}
    const cost=await musicApi.quoteGeneration(args)
    if(!confirm('Generate '+duration+' seconds of ElevenLabs music for '+cost.credits+' credits'+(cost.byok?' plus personal key costs':'')+'?'))return
    return (await musicApi.generate(args)).candidate
  }})
  const approve=useMutation({mutationFn:(id:string)=>musicApi.approveGeneration(id),
    onSuccess:()=>cache.invalidateQueries({queryKey:['film-assets',owner]})})
  const candidate=generate.data
  const error=suggest.error||generate.error||approve.error
  return <details className="rounded-lg border p-3">
    <summary className="cursor-pointer font-semibold">AI Sound Director</summary>
    <div className="mt-3 space-y-3">
      <p>Follow the action and dialogue with one continuous score. AI suggestions use writing credits.</p>
      <button className={btn} disabled={suggest.isPending||!film.idea.trim()||film.shots.length>30}
        onClick={()=>suggest.mutate(film)}>{suggest.isPending?'Writing…':'Suggest music instructions'}</button>
      {(!film.idea.trim()||film.shots.length>30)&&<p>Suggestions need a story idea and up to 30 shots.</p>}
      {suggest.data&&<div className="rounded-lg bg-amber-50 p-3"><p>{suggest.data.score_prompt}</p>
        {!sameFilmCreativeContent(suggest.variables,film)&&<p>Draft changed. Request a fresh suggestion.</p>}
        <button disabled={!sameFilmCreativeContent(suggest.variables,film)} className="underline" onClick={()=>{edit({score_prompt:suggest.data.score_prompt});suggest.reset()}}>Use suggestion</button></div>}
      <label className="block">Music instructions<textarea className={input} rows={4} maxLength={1000} value={prompt} onChange={e=>edit({score_prompt:e.target.value})}/></label>
      <button className={btn} disabled={generate.isPending||prompt.trim().length<4||duration>180} onClick={()=>generate.mutate()}>
        {generate.isPending?'Preparing music…':'Check ElevenLabs cost · '+duration+'s'}</button>
      {seconds<30&&<p>Music generation starts at 30 seconds. Your cut keeps its original length.</p>}
      {candidate&&<div className="space-y-2">
        <Listen key={candidate.id} path={candidate.preview_url} label="generated music"/>
        {approve.data?.asset.id===candidate.id?
          <button className={btn} onClick={()=>edit({music:'upload:'+candidate.id})}>Use as soundtrack</button>:
          <button className={btn} disabled={approve.isPending} onClick={()=>approve.mutate(candidate.id)}>Approve for my library</button>}
      </div>}
      {!!error&&<p role="alert">{reason(error)}</p>}
    </div>
  </details>
}

function DialogueEditor({film,index,update}:Pick<Props,'film'|'index'|'update'>){
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const {speakers:cast}=useFilmVoices(film)
  const lines=film.shots[index].lines??[]
  const seconds=film.shots[index].seconds
  const dialogueKey=JSON.stringify([index,seconds,lines,film.reference_version,film.steady_dialogue,film.steady_dialogue&&film.shots.map(s=>s.lines)])
  let previous=0
  let first=0
  const invalidTiming=[...lines.map(l=>l.start),seconds].some((start,i)=>{
    if(start==null)return false
    const invalid=start<0||Math.round((start-previous)*1000)<250*(i-first)
    previous=start
    first=i
    return invalid
  })
  const [rights,setRights]=useState(false)
  const change=(i:number,patch:Partial<typeof lines[number]>)=>update({lines:lines.map((l,n)=>n===i?{...l,...patch}:l)})
  const url='/api/cinematic/animation/dialogue'
  const render=useMutation({mutationFn:async(snapshot:string)=>{
    const body={film,index}
    const {data}=await apiClient.post(url+'/quote',body)
    if(!confirm('Create shot '+(index+1)+' dialogue with ElevenLabs for '+data.credits+' credits'+(data.byok?' plus personal key costs':'')+'?'))return
    const response=await apiClient.post(url,{...body,signature:data.signature,attempt:crypto.randomUUID(),rights_confirmed:rights})
    return {...response.data.asset,snapshot} as {id:string;preview_url:string;snapshot:string}
  },onSuccess:()=>cache.invalidateQueries({queryKey:['film-assets',owner]})})
  return <details className="rounded-lg border p-3">
    <summary className="cursor-pointer font-semibold">Shot {index+1} dialogue · {lines.length} lines</summary>
    <fieldset disabled={render.isPending} className="mt-3 space-y-3">
      <p>Optional: replace the take’s AI voices with saved ElevenLabs voices. Lines play in order over the existing video. Mouth movements stay unchanged.</p>
      {!cast.length&&<p>Add speakers from the character library first.</p>}
      {lines.map((line,i)=><div className="space-y-2 rounded-lg bg-neutral-50 p-3" key={i}>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>Speaker {i+1}<select className={input} value={line.speaker} onChange={e=>change(i,{speaker:Number(e.target.value)})}>
            {!cast.some(p=>p.id===line.speaker)&&<option disabled value={line.speaker}>Missing speaker</option>}
            {cast.map(p=><option key={p.id} value={p.id}>{p.name}{!p.elevenlabs?' · Assign voice':''}</option>)}
          </select></label>
          {film.steady_dialogue?<p className="self-center text-xs">Steady delivery · Film setting</p>:<label>Delivery<select className={input} value={line.delivery} onChange={e=>change(i,{delivery:e.target.value})}>
            {['natural','calm','animated','dramatic'].map(d=><option key={d}>{d}</option>)}</select></label>}
          <label>Speed · {line.speed}×<input className="block w-full" type="range" min={0.7} max={1.2} step={0.05} value={line.speed} onChange={e=>change(i,{speed:Number(e.target.value)})}/></label>
        </div>
        <label className="block">Line {i+1} start (seconds)
          <input type="number" className={input} min={0} max={seconds-0.25} step={0.01}
            placeholder="Auto" value={line.start??''} onChange={e=>change(i,{start:e.target.value===''?null:e.target.valueAsNumber})}/>
        </label>
        <textarea className={input} maxLength={400} aria-label={'Line '+(i+1)} value={line.text} onChange={e=>change(i,{text:e.target.value})}/>
        <button className="underline" onClick={()=>update({lines:lines.filter((_,n)=>n!==i)})}>Remove line</button>
      </div>)}
      <button className={btn} disabled={!cast.length||lines.length>=8} onClick={()=>update({lines:[...lines,{speaker:cast[0].id,text:'',speed:1,delivery:'natural'}]})}>Add line</button>
      {lines.length>0&&<>
        <p>Times start at the beginning of this shot. Leave blank to follow the previous line.</p>
        {invalidTiming&&<p role="alert">Keep starts in order and allow at least 0.25 seconds per line before the next start or shot end.</p>}
        <p>Keep lines within {film.shots[index].seconds}s. Speech may speed up by up to 20% to fit. Longer takes fail without cutting words.</p>
        <label className="block"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I have permission to use these voices and lines.</label>
        <button className={btn} disabled={!rights||invalidTiming||lines.some(l=>!l.text.trim())} onClick={()=>render.mutate(dialogueKey)}>{render.isPending?'Preparing dialogue…':'Check dialogue cost'}</button>
      </>}
      {render.data&&<>
        <Listen key={render.data.id} path={render.data.preview_url} label="dialogue"/>
        {render.data.snapshot!==dialogueKey&&<p>This recording uses earlier lines.</p>}
        <button className={btn} disabled={render.data.snapshot!==dialogueKey} onClick={()=>render.data&&update({recording:'upload:'+render.data.id,recording_edit:{start:0,trim:0}})}>Use recording for this shot</button>
      </>}
      {render.isError&&<p role="alert">{reason(render.error)}</p>}
    </fieldset>
  </details>
}

function LipSync({film,index}:Pick<Props,'film'|'index'>){
  const shot=film.shots[index]
  const [rights,setRights]=useState(false)
  const cache=useQueryClient()
  const url='/api/cinematic/animation/sync'
  const submit=useMutation({mutationFn:async()=>{
    const body={film,index}
    const {data}=await apiClient.post(url+'/quote',body)
    if(!confirm('Lip sync shot '+(index+1)+' for '+data.credits+' credits (estimated $'+data.usd.toFixed(2)+')? '+(data.byok?'Sync bills your account separately. ':'')+'Sync will receive and store the video and trimmed voice.'))return
    const result=await apiClient.post(url,{...body,signature:data.signature,attempt:crypto.randomUUID(),rights_confirmed:true})
    return result.data.id as string
  },onSuccess:()=>cache.invalidateQueries({queryKey:['cinematic-animation']})})
  return <details className="space-y-3 rounded-lg border p-3">
    <summary className="cursor-pointer font-semibold">Shot {index+1} lip sync · Optional</summary>
    <p>Use a close shot with one visible speaker. Sync creates a separate take using the selected recording. Music and effects stay in your edit.</p>
    {!shot.take||!shot.recording?<p>Select an original take and a voice recording first.</p>:submit.data?
      <p role="status">Submitted. Open Compare models to review and select the new take when ready.</p>:<>
      <label className="block"><input type="checkbox" checked={rights} disabled={submit.isPending} onChange={e=>setRights(e.target.checked)}/> I have permission to send this face and voice to Sync for lip sync.</label>
      <button className={btn} disabled={!rights||submit.isPending} onClick={()=>submit.mutate()}>{submit.isPending?'Checking…':'Check lip sync cost'}</button>
      {submit.isError&&<p role="alert">{reason(submit.error)}</p>}
    </>}
  </details>
}
