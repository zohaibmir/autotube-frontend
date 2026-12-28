import {useQuery} from '@tanstack/react-query'
import apiClient from '@api/client'
import {useAuthStore} from '@store/auth'
import {useLibrary} from './CinematicCast'
import type {Project} from './CinematicPage'

type Speaker={id:number;name:string;direction:string;kling:boolean;elevenlabs:boolean}

export function useFilmVoices(film:Project){
  const owner=useAuthStore(s=>s.user?.id)
  const library=useLibrary(film.cast?.channel??'')
  const ids=film.cast?.members.map(m=>m.id)??[]
  const saved=useQuery({
    queryKey:['cinematic-voice-plan',owner,film.reference_version,film.cast?.channel,ids],
    enabled:!!owner&&!!film.reference_version&&!!ids.length,
    staleTime:Infinity,retry:false,
    queryFn:async()=>{
      const {data}=await apiClient.post<{speakers:Speaker[]}>('/api/cinematic/animation/voice-plan',film)
      if(!Array.isArray(data.speakers))throw Error('Missing voice plan')
      return data.speakers
    },
  })
  if(film.reference_version)return {speakers:saved.data??[],failed:saved.isError,retry:saved.refetch}
  const speakers=(library.data??[]).filter(p=>ids.includes(p.id)).map(p=>({
    id:p.id,name:p.profile_name,kling:!!p.kling_voice_id,
    direction:p.continuity_notes?.match(/(?:^|\n)Voice direction: ([^\n]*)$/)?.[1]?.trim()??'',
    elevenlabs:Object.entries(p.voice_assignments??{}).some(([name,value])=>
      name.trim().toLowerCase()===p.profile_name.trim().toLowerCase()&&!!value.trim()),
  }))
  return {speakers,failed:library.isError,retry:library.refetch}
}

export function FilmVoices({film,edit,openShot}:{film:Project;edit:(patch:Partial<Project>)=>void;openShot:(i:number)=>void}){
  const {speakers,failed,retry}=useFilmVoices(film)
  const cast=film.cast
  if(!cast?.members.length)return null
  const mentioned=new Set(film.shots.flatMap(s=>(s.lines??[]).filter(l=>l.text.trim()).map(l=>l.speaker)))
  const missing=film.shots.findIndex(s=>s.lines?.some(l=>l.text.trim()&&!cast.members.some(m=>m.id===l.speaker)))
  return <details className="app-surface space-y-3 rounded-xl p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Character voices · {mentioned.size} speaking {mentioned.size===1?'role':'roles'}</summary>
    <p>Use one direction across new shots and episodes. Native audio can vary. For a fixed voice, use a Kling profile on supported shots or attach a recording in Timeline &amp; audio.</p>
    <p className="text-xs text-neutral-600">{film.reference_version?'Using saved Film Bible voices.':'Using library voices. Save a Film Bible version to keep these assignments.'} Changes here stay in this film and leave existing takes playable.</p>
    {failed&&<button className="underline" onClick={()=>retry()}>Retry loading voices</button>}
    {missing>=0&&<button className="text-amber-900 underline" onClick={()=>openShot(missing)}>Shot {missing+1} needs a speaker from this cast</button>}
    <div className="grid gap-3 md:grid-cols-2">{cast.members.map(member=>{
      const profile=speakers.find(s=>s.id===member.id)
      const name=profile?.name??'Character '+member.id
      const shots=film.shots.flatMap((s,i)=>s.lines?.some(l=>l.speaker===member.id&&l.text.trim())?
        [{i,source:s.recording?'Recording':film.native_audio===false?'Muted':'Native'}]:[])
      const mixed=shots.some(s=>s.source==='Native')&&shots.some(s=>s.source==='Recording')
      return <section key={member.id} className="min-w-0 space-y-2 rounded-xl border p-3">
        <h3 className="font-semibold">{name}</h3>
        <p className="text-xs">{profile?[profile.kling?'Kling assigned':'No Kling profile',profile.elevenlabs?'ElevenLabs assigned':'No ElevenLabs voice'].join(' · '):'Voice details unavailable'}</p>
        <label className="block">Film voice direction
          <input className="mt-1 w-full rounded-lg border p-2" aria-label={name+' film voice direction'} maxLength={180}
            value={member.voice_direction??''} placeholder={profile?.direction||'Warm alto, soft accent, even pace'}
            onChange={e=>edit({cast:{...cast,members:cast.members.map(m=>m.id===member.id?{...m,voice_direction:e.target.value}:m)}})}/>
        </label>
        {!member.voice_direction?.trim()&&!profile?.direction&&shots.some(s=>s.source==='Native')&&<p className="text-xs text-amber-900">Describe pitch, accent and pace to guide native speech.</p>}
        {mixed&&<p className="text-xs text-amber-900">This character mixes recordings and native audio. Check for a voice change.</p>}
        <div className="flex flex-wrap gap-1">{shots.map(({i,source})=><button key={i} className="rounded-full border px-2 py-1 text-xs" onClick={()=>openShot(i)}>Shot {i+1} · {source}</button>)}</div>
      </section>
    })}</div>
    <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={!!film.steady_dialogue} onChange={e=>edit({steady_dialogue:e.target.checked})}/>
      <span>Steady ElevenLabs delivery<span className="block text-xs text-neutral-600">Future dialogue recordings use consistent settings instead of per-line emotion presets. Supported models receive adjacent lines from the same speaker for context. Speed stays editable.</span></span>
    </label>
  </details>
}
