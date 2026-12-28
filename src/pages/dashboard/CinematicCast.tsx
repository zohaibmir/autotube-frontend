import { useGuidePanel } from './FilmGuide'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { characterApi, type CharacterDesign } from '@api/services'
import { useChannels } from '@hooks/useJobs'
import { useAuthStore } from '@store/auth'

type Profile = {
  design?:CharacterDesign
  style_lock?:string
  id:number
  profile_name:string
  character_lock?:string
  continuity_notes?:string
  image_data_url?:string
  voice_assignments?:Record<string,string>
  kling_voice_id?:string
}
export type FilmCast = {channel:string; members:{id:number; outfit:string; voice_direction?:string}[]}
const input = 'mt-1 block w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm'
const btn = 'rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50'

export function useLibrary(channel:string) {
  const owner = useAuthStore(s=>s.user?.id)
  return useQuery<Profile[]>({
    queryKey:['cinematic-library',owner,channel],
    queryFn:()=>characterApi.list(channel,true),
    enabled:!!owner,
    retry:false,
  })
}

function Portrait({profile}:{profile:Profile}) {
  const src=profile.image_data_url
  return src && /^data:image\/(png|jpeg|webp);base64,/.test(src)
    ? <img className="size-12 rounded-lg object-cover" alt={profile.profile_name} src={src}/>
    : <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-lg bg-slate-800 text-lg text-amber-200">{profile.profile_name.slice(0,1)}</span>
}

const angles:Record<string,string> = {
  Portrait:'front portrait', Profile:'side profile', 'Three-quarter':'three-quarter view',
  'Full body':'full-body front view', Expression:'expressive face closeup', Back:'full-body rear view',
}
const templates = {
  Warrior:'A seasoned sentinel with braided hair, a square jaw and a weathered bronze cuirass.',
  Mage:'A silver-haired traveler with a moonstone staff, layered indigo robes and copper rings.',
  Dragon:'A four-legged obsidian dragon with amber eyes, swept ivory horns and copper wing edges.',
  Deity:'A towering guardian with jade skin, a floating gold halo and a sea-green mantle.',
  Robot:'A small ceramic repair robot with a single cyan lens, brass joints and a dented shell.',
  Animal:'A russet fox with black paws, a white ear tip and an olive canvas satchel.',
}

function ProfileForm({channel,original,close}:{channel:string; original?:Profile; close:()=>void}) {
  const owner = useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const [native,setNative]=useState(false)
  const voices=useQuery({enabled:native,queryKey:['kling-character-voices',owner],queryFn:characterApi.klingVoices,retry:false,staleTime:60000})
  const [name,setName]=useState(original?.profile_name ?? '')
  const [appearance,setAppearance]=useState(original?.character_lock ?? '')
  const savedNotes=original?.continuity_notes ?? ''
  const [notes,setNotes]=useState(savedNotes.replace(/(?:^|\n)Voice direction: [^\n]*$/, ''))
  const [direction,setDirection]=useState(savedNotes.match(/(?:^|\n)Voice direction: ([^\n]*)$/)?.[1] ?? '')
  const existingDialogue=original?.voice_assignments?.[original.profile_name] ?? ''
  const [dialogue,setDialogue]=useState(existingDialogue)
  const [image,setImage]=useState(original?.image_data_url ?? '')
  const [voice,setVoice]=useState(original?.kling_voice_id ?? '')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const selected=voices.data?.find(v=>v.voice_id===voice)
  const [design,setDesign]=useState<CharacterDesign>({locks:['Face','Build','Markings'],views:{},outfits:[],favorite:false,...original?.design})
  const [style,setStyle]=useState(original?.style_lock ?? '')
  const [step,setStep]=useState('Identity')
  const [pending,setPending]=useState<{target:string;url:string}>()
  const [suggestion,setSuggestion]=useState<{character_lock:string;style_lock:string;continuity_notes:string}>()
  const [source,setSource]=useState('Describe')
  const [task,setTask]=useState('')
  const patchDesign=(patch:Partial<CharacterDesign>)=>setDesign(prev=>({...prev,...patch}))
  function patchOutfit(i:number,patch:Partial<CharacterDesign['outfits'][number]>) {
    patchDesign({outfits:design.outfits.map((o,n)=>i===n?{...o,...patch}:o)})
  }
  function applyImage(target:string,url:string) {
    if(target==='Main') setImage(url)
    else if(target.startsWith('outfit-')) patchOutfit(Number(target.slice(7)),{image:url})
    else {
      const views={...design.views}
      if(url) views[target]=url
      else delete views[target]
      patchDesign({views})
    }
    if(pending?.target===target)setPending(undefined)
  }
  async function assist(target:string) {
    if(!confirm('This requests one AI result and may use credits. Continue?')) return
    setBusy(true)
    setTask(target)
    setError('')
    try {
      const characterName=name.trim() || 'Character'
      if(target==='Description'){
        const data=source==='Photo' ? await characterApi.analyzeReferenceImage({imageDataUrl:image,characterName,storyContext:style})
          : await characterApi.generateWithClaude({characterName,characterDescription:appearance,storyContext:style,cinematic:true})
        if(!data.locks?.character_lock) throw Error()
        setSuggestion(data.locks)
      } else {
        const outfit=target.startsWith('outfit-') ? design.outfits[Number(target.slice(7))] : undefined
        const data=await characterApi.generateImage({
          characterName,referenceImageDataUrl:image || undefined,
          cinematicView:angles[target] || 'full-body front view',
          styleLock:style || 'Cinematic concept art',
          characterLock:[appearance,notes,design.locks.length?'Keep unchanged from the reference: '+design.locks.join(', '):'',
            outfit?'Replace only the wardrobe and equipment with '+outfit.name+' '+outfit.details:''].filter(Boolean).join('. '),
        })
        if(!data.image_data_url) throw Error()
        setPending({target,url:data.image_data_url})
      }
    } catch (e) {
      const detail=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
      setError(typeof detail==='string'?detail:'AI could not finish this request. Check the provider settings. Your saved character is unchanged.')
    } finally {setBusy(false);setTask('')}
  }
  function artwork(target:string,src:string) {
    return <div key={target} className="rounded-xl border bg-white p-3 space-y-2">
      <strong>{target.startsWith('outfit-')?'Outfit artwork':target}</strong>
      {src?<img alt={target} className="h-36 w-full object-contain" src={src}/>:<div className="grid h-24 place-items-center rounded-lg bg-slate-100 text-neutral-500">No artwork</div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={!image || !!pending} onClick={()=>assist(target)}>Generate {src?'again':'view'}</button>
        <label className={btn+' cursor-pointer'}>Upload<input className="sr-only" aria-label={'Upload '+target} type="file" accept="image/png,image/jpeg" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f,target);e.target.value=''}}/></label>
        {src&&<button type="button" className={btn} onClick={()=>applyImage(target,'')}>Clear</button>}
      </div>
    </div>
  }
  async function upload(file:File,target="Main") {
    setError('')
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>5242880){
      setError('Choose a JPEG or PNG up to 5 MB.')
      return
    }
    setBusy(true)
    try {
      const reader=new FileReader()
      const url=await new Promise<string>((resolve,reject)=>{
        reader.onload=()=>resolve(String(reader.result))
        reader.onerror=reject
        reader.readAsDataURL(file)
      })
      const photo=new Image()
      photo.src=url
      await photo.decode()
      applyImage(target,url)
    } catch {setError('Could not open this image. Try another file.')}
    finally {setBusy(false)}
  }
  async function submit() {
    const names=design.outfits.map(o=>o.name.trim().toLowerCase())
    if(names.includes('')||new Set(names).size!==names.length){setStep('Wardrobe');setError('Give each outfit a unique name.');return}
    setBusy(true)
    setError('')
    try {
      const assignments={...original?.voice_assignments}
      if(dialogue.trim()) assignments[name.trim()]=dialogue.trim()
      else delete assignments[name.trim()]
      const continuityNotes=[notes.trim(),direction.trim() && 'Voice direction: '+direction.trim()].filter(Boolean).join('\n')
      const fields={design,styleLock:style,characterLock:appearance.trim(),continuityNotes,imageDataUrl:image,
        ...(dialogue.trim()!==existingDialogue ? {voiceAssignments:assignments} : {}),
        ...(original && voice===original.kling_voice_id ? {} : {klingVoiceId:voice})}
      const result=original ? await characterApi.update(original.id,fields)
        : await characterApi.create({...fields,channelSlug:channel,profileName:name.trim(),setActive:false})
      if(!result.profile?.id) throw Error()
      cache.setQueryData<Profile[]>(['cinematic-library',owner,channel],(old=[])=>
        [result.profile,...old.filter(p=>p.id!==result.profile.id)])
      void cache.invalidateQueries({queryKey:['cinematic-library',owner,channel]})
      void cache.invalidateQueries({queryKey:['frame-review',owner]})
      void cache.invalidateQueries({queryKey:['cinematic-animation',owner]})
      close()
    } catch {setError('Could not save. Check the voice and keep the reference sheet and wardrobe artwork under 24 MB total.')}
    finally {setBusy(false)}
  }
  return <form onSubmit={e=>{e.preventDefault();void submit()}}>
    <fieldset disabled={busy} className="space-y-3 rounded-xl bg-neutral-50 p-4">
      <legend className="font-semibold">{original?'Edit shared character':'Create a character'}</legend>
      {original && <p>Changes apply to every project that uses this profile.</p>}
      <div className="flex flex-wrap gap-2">
        {['Identity','Reference sheet','Wardrobe','Voice'].map((tab,i)=><button type="button" key={tab} aria-pressed={tab===step}
          className={step===tab?'rounded-lg bg-slate-900 px-3 py-2 text-white':btn} onClick={()=>setStep(tab)}>{i+1} · {tab}</button>)}
      </div>
      {task && <p role="status">Creating {task}… Keep this editor open.</p>}
      {pending && <div className="rounded-xl border bg-white p-3">
        <strong>Review {pending.target} artwork</strong>
        <img src={pending.url} alt="Generated preview" className="max-h-72 mx-auto"/>
        <button type="button" className={btn} onClick={()=>applyImage(pending.target,pending.url)}>Use artwork</button>
        <button type="button" className={btn} onClick={()=>setPending(undefined)}>Discard</button>
      </div>}
      {step==='Identity' && <>
        <div className="grid grid-cols-3 gap-2">
          {['Describe','Photo','Template'].map(mode=><button type="button" key={mode} aria-pressed={mode===source} className={btn+(mode===source?' bg-amber-100':' bg-white')} onClick={()=>setSource(mode)}>{mode}</button>)}
        </div>
        {source==='Template' && <div className="flex flex-wrap gap-2">{Object.entries(templates).map(([label,description])=>
          <button key={label} type="button" className={btn} onClick={()=>{if(!appearance||confirm('Replace the current appearance?'))setAppearance(description)}}>{label}</button>)}</div>}
        <p>{source==='Photo'?'Upload a photo and analyze it, or create artwork directly from the reference.':source==='Template'?'Choose a starting point and personalize the appearance.':'Describe a character, then draft details with AI or save your own version.'}</p>
        <label className="block">Visual style<input className={input} placeholder="Cinematic realism, graphic animation, anime…" value={style} onChange={e=>setStyle(e.target.value)}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Character name<input className={input} placeholder="Hero, dragon or companion" readOnly={!!original} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>Reference artwork<input className={input} type="file" accept="image/png,image/jpeg" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=''}}/></label>
        <label>Appearance<textarea className={input} placeholder="Face, build, markings and signature features" value={appearance} onChange={e=>setAppearance(e.target.value)}/></label>
        <label>Continuity notes<textarea className={input} placeholder="Usual outfit, props, personality and movement" value={notes} onChange={e=>setNotes(e.target.value)}/></label>
      </div>
      {image && <div className="flex items-center gap-3"><img src={image} alt="Artwork preview" className="size-24 rounded-lg object-contain"/><button type="button" className={btn} onClick={()=>setImage('')}>Remove artwork</button></div>}
      <div className="flex gap-2 flex-wrap">
        <button type="button" className={btn} disabled={source==='Photo'?!image:!appearance.trim()} onClick={()=>assist('Description')}>{source==='Photo'?'Analyze photo':'Draft with AI'}</button>
        <button type="button" className={btn} disabled={!!pending||(!appearance.trim()&&!image)} onClick={()=>assist('Main')}>{image?'Create from reference':'Generate artwork'}</button>
      </div>
      {suggestion && <div className="space-y-2 border rounded-lg bg-white p-3">
        <strong>Suggested identity</strong><p>{suggestion.character_lock}</p><p>{suggestion.style_lock}</p><p>{suggestion.continuity_notes}</p>
        <button type="button" className={btn} onClick={()=>{
          setAppearance(suggestion.character_lock)
          if(!design.locks.includes('Style')||!style)setStyle(suggestion.style_lock||style)
          setNotes(suggestion.continuity_notes||notes);setSuggestion(undefined)
        }}>Apply suggestion</button>
        <button type="button" className={btn} onClick={()=>setSuggestion(undefined)}>Dismiss</button>
      </div>}
      <p className="font-medium">Keep consistent across generated references</p>
      <div className="flex flex-wrap gap-2">{['Face','Build','Hair','Markings','Style','Movement','Voice'].map(attr=>
        <label key={attr} className={btn}><input type="checkbox" className="mr-2" checked={design.locks.includes(attr)} onChange={e=>patchDesign({locks:e.target.checked?[...design.locks,attr]:design.locks.filter(v=>v!==attr)})}/>{attr}</label>)}</div>
      <p className="text-xs">These are directions for AI. Review each result before saving. Movement and voice apply to future video planning.</p>
      </>}
      {step==='Reference sheet' && <>
        <p>Use your main artwork as the reference for each angle. Upload your own images or generate one view at a time.</p>
        {!image && <p>Add main artwork in Identity to enable generation.</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Object.keys(angles).map(a=>artwork(a,design.views[a]))}</div>
      </>}
      {step==='Wardrobe' && <>
        <p>Save outfits with equipment and props. Choose a default for the film or change it in a single shot.</p>
        {design.outfits.map((o,i)=><div className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2" key={i}>
          <div className="space-y-3">
            <label className="block">Outfit name<input maxLength={80} className={input} value={o.name} onChange={e=>patchOutfit(i,{name:e.target.value})}/></label>
            <label className="block">Clothes and equipment<textarea maxLength={1000} className={input} value={o.details} onChange={e=>patchOutfit(i,{details:e.target.value})}/></label>
            <button type="button" className={btn} disabled={!!pending} onClick={()=>{if(confirm('Remove this outfit from the library?'))patchDesign({outfits:design.outfits.filter((_,n)=>n!==i)})}}>Remove outfit</button>
          </div>{artwork('outfit-'+i,o.image)}
        </div>)}
        <button type="button" disabled={design.outfits.length>=8} className={btn} onClick={()=>patchDesign({outfits:[...design.outfits,{name:'',details:'',image:''}]})}>+ Add outfit</button>
      </>}
      <div hidden={step!=='Voice'} className="space-y-3">
      <label className="block">Voice direction<input className={input} placeholder="Warm, low voice with slow, measured pauses" value={direction} onChange={e=>setDirection(e.target.value)}/></label>
      <label className="block">Dialogue voice ID (optional)<input className={input} placeholder="Voice ID from your speech provider" value={dialogue} onChange={e=>setDialogue(e.target.value)}/></label>
      <p className="text-xs text-neutral-600">Sound-capable models speak this character's dialogue in the voice direction above. A dialogue voice ID is optional: it replaces the AI voice with a saved ElevenLabs voice in Timeline & audio.</p>
      <details onToggle={e=>setNative(e.currentTarget.open)}>
      <summary className="cursor-pointer">Optional native voice · Kling{voice?' (assigned)':''}</summary>
      <label className="block">Kling voice<select className={input} value={voice} onChange={e=>setVoice(e.target.value)}>
        <option value="">Unassigned</option>
        {voice&&!selected&&<option value={voice}>Saved voice · {voice}</option>}
        {voices.data?.map(v=><option key={v.voice_id} value={v.voice_id}>{v.name}</option>)}
      </select></label>
      {voices.isError && <button type="button" className={btn} onClick={()=>voices.refetch()}>Retry loading voices</button>}
      {selected?.preview_url && <audio controls preload="none" src={selected.preview_url}/>}
      </details>
      </div>
      <label className="block"><input type="checkbox" checked={design.favorite} onChange={e=>patchDesign({favorite:e.target.checked})}/> Favourite character</label>
      {pending && <p>Use or discard the preview before saving.</p>}
      {error && <p role="alert">{error}</p>}
      {step!=='Identity' && (!name.trim()||(!appearance.trim()&&!image)) && <p>Add a name and appearance or artwork in Identity first.</p>}
      <div className="flex flex-wrap gap-2"><button className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={!!pending||!name.trim()||(!appearance.trim()&&!image)}>Save character</button>
        <button type="button" className={btn} onClick={close}>Cancel</button></div>
    </fieldset>
  </form>
}

export default function CinematicCast({cast,change,remove}:{cast:FilmCast;change:(c:FilmCast)=>void;remove:(id:number)=>void}) {
  const channels=useChannels()
  const profiles=useLibrary(cast.channel)
  const [editing,setEditing]=useState<Profile | 'new'>()
  const [open,setOpen]=useGuidePanel('cast')
  const [search,setSearch]=useState('')
  const [favorites,setFavorites]=useState(false)
  const visible=(profiles.data??[]).filter(p=>(!favorites||p.design?.favorite)&&p.profile_name.toLowerCase().includes(search.toLowerCase()))
  const members=cast.members
  return <section id="film-cast" tabIndex={-1} className="scroll-mt-24 app-surface space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Film cast · {members.length}</h2>
      <button className={btn} disabled={!!editing} onClick={()=>setOpen(!open)}>{open?'Close library':'Character library'}</button>
    </div>
    {!members.length && !open && <p>Choose recurring characters or leave the film without a cast.</p>}
    {open && <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Character library channel" className={btn} disabled={!!members.length||!!editing} value={cast.channel} onChange={e=>{change({...cast,channel:e.target.value});setSearch('')}}>
          <option value="">Personal library</option>
          {channels.data?.map(c=><option key={c.slug} value={c.slug}>{c.name||c.slug}</option>)}
        </select>
        <button disabled={!!editing} className={btn} onClick={()=>setEditing('new')}>+ New character</button>
      </div>
      <p className="text-neutral-600">Profiles are shared across studios. Film outfits and shot choices stay in this draft.{members.length>0?' Remove the cast to switch libraries.':''}</p>
      {editing ? <ProfileForm channel={cast.channel} original={editing==='new'?undefined:editing} close={()=>{setEditing(undefined);setSearch('')}}/> : <>
        {profiles.isError ? <button className={btn} onClick={()=>profiles.refetch()}>Retry loading profiles</button> : profiles.isLoading ? <p>Loading library…</p> : !profiles.data?.length ? <p>No characters here yet. Create one or choose a channel.</p> : <>
          <input className={input} aria-label="Search characters" placeholder="Search characters" value={search} onChange={e=>setSearch(e.target.value)}/>
          <label><input type="checkbox" checked={favorites} onChange={e=>setFavorites(e.target.checked)}/> Favourites only</label>
          {!visible.length && <p>No matches. Try another name or filter.</p>}
          <div className="grid max-h-[34rem] gap-3 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
            {visible.map(p=>{
              const added=members.some(m=>m.id===p.id)
              return <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
                <div className="w-full rounded-lg bg-slate-100 h-40 grid place-items-center overflow-hidden">
                  {p.image_data_url?.startsWith('data:image/')?<img className="h-40 w-full object-contain" src={p.image_data_url} alt={p.profile_name}/>:<Portrait profile={p}/>}
                </div>
                <div className="w-full"><strong>{p.design?.favorite?'★ ':''}{p.profile_name}</strong><p className="truncate text-xs">{p.character_lock}</p>{p.voice_assignments?.[p.profile_name] && <small>Dialogue voice assigned </small>}{p.kling_voice_id && <small>Kling voice assigned</small>}</div>
                <p className="w-full text-xs text-neutral-600">{p.image_data_url?'Artwork saved':'Needs artwork'} · {Object.keys(p.design?.views??{}).length}/6 views · {p.design?.outfits?.length??0} outfits</p>
                {p.image_data_url&&(!Object.keys(p.design?.views??{}).length||!p.design?.outfits?.length)&&
                  <p className="w-full text-xs text-slate-700">For continuity, use Edit to add {[
                    !Object.keys(p.design?.views??{}).length?'a side view':'',
                    !p.design?.outfits?.length?'a recurring outfit':''
                  ].filter(Boolean).join(' and ')}.</p>}
                <button className={btn} onClick={()=>setEditing(p)}>Edit</button>
                <button disabled={added} className={btn} onClick={()=>change({...cast,members:[...members,{id:p.id,outfit:''}]})}>{added?'In cast':'Add to film'}</button>
              </div>
            })}
          </div>
        </>}
      </>}
    </div>}
    {members.map(m=>{
      const profile=profiles.data?.find(p=>p.id===m.id)
      return <div key={m.id} className="flex flex-wrap items-center gap-3 border-t pt-3">
        {profile && <Portrait profile={profile}/>}
        <strong>{profile?.profile_name ?? (profiles.isLoading?'Loading…':'Profile unavailable')}</strong>
        {!!profile?.design?.outfits?.length && <label>Saved wardrobe<select className={input} value="" onChange={e=>change({...cast,members:members.map(item=>item.id===m.id?{...item,outfit:e.target.value}:item)})}>
          <option value="">Choose outfit</option>{profile.design.outfits.map(o=><option key={o.name} value={[o.name,o.details].filter(Boolean).join(' — ')}>{o.name}</option>)}
        </select></label>}
        <label className="min-w-40 flex-1">Film outfit<input className={input} placeholder="Use profile defaults" value={m.outfit} onChange={e=>change({...cast,members:members.map(item=>item.id===m.id?{...item,outfit:e.target.value}:item)})}/></label>
        <button className={btn} onClick={()=>remove(m.id)}>Remove from film</button>
      </div>
    })}
  </section>
}
