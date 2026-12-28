import { useLibrary } from './CinematicCast'
import { useLocations } from './CinematicLocations'
import { Picture } from './VisualBoard'
import { Fragment } from 'react'
import type { Project } from './CinematicPage'

type Shot = Project['shots'][number]
type Status = { approved:boolean; selected:boolean; available:boolean; active:boolean; failed:boolean }
type Props = {
  film:Project
  index:number
  rows?:Status[]
  checking:boolean
  statusError:boolean
  select:(index:number)=>void
  update:(index:number, changes:Partial<Shot>)=>void
  move:(index:number, to:number)=>void
  insert:(index:number)=>void
  duplicate:(index:number)=>void
  remove:(index:number)=>void
  review:(step:'board'|'animation', index:number)=>void
  canUndo:boolean
  undo:()=>void
  locked:boolean
}

const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-40'
const field='mt-1 w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm'

export default function StoryGrid({film,index,rows,checking,statusError,select,update,move,insert,duplicate,remove,review,canUndo,undo,locked}:Props){
  const cast=useLibrary(film.cast?.channel??'')
  const places=useLocations()
  const atLimit=film.shots.length>=180
  const seconds=film.shots.reduce((sum,shot)=>sum+shot.seconds,0)
  const characterName=(id:number)=>cast.data?.find(p=>p.id===id)?.profile_name??(cast.isLoading?'Loading character':'Character unavailable')
  function locationName(id:string|undefined){
    if(!id||id==='none')return 'No location'
    const place=places.data?.find(p=>p.id===id)
    return place?[place.world,place.name].filter(Boolean).join(' / '):places.isLoading?'Loading location':'Location unavailable'
  }
  function changes(before:Shot,after:Shot){
    const result:string[]=[]
    const previous=before.castIds??[], next=after.castIds??[]
    if(previous.some(id=>!next.includes(id))||next.some(id=>!previous.includes(id))) {
      result.push('Cast: '+(previous.map(characterName).join(', ')||'None')+' → '+(next.map(characterName).join(', ')||'None'))
    }
    const outfit=(shot:Shot,id:number)=>shot.outfits?.[id]||film.cast?.members.find(m=>m.id===id)?.outfit||''
    for(const id of next){
      if(previous.includes(id)&&outfit(before,id)!==outfit(after,id)) {
        result.push('Wardrobe: '+characterName(id)+' ('+(outfit(before,id)||'Profile default')+' → '+(outfit(after,id)||'Profile default')+')')
      }
    }
    const from=before.location||film.location, to=after.location||film.location
    const locationKey=(id:string|undefined)=>id==='none'?'':id||''
    if(locationKey(from)!==locationKey(to))result.push('Location: '+locationName(from)+' → '+locationName(to))
    if(before.end_state?.trim()&&after.start_state?.trim()&&before.end_state.trim()!==after.start_state.trim())result.push('Action-state handoff differs; review the join')
    return result.length?result.join(' · '):'No planned cast, wardrobe or location changes'
  }
  return <section aria-label="Story grid" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-neutral-600">See the story in order. Editing is free; artwork and video require a separate quote.</p>
      <button className={button} disabled={!canUndo} onClick={undo}>Undo last grid change</button>
    </div>
    <p className="text-xs text-neutral-600">Consecutive shots with the same scene label are grouped without changing their order. Changes to a shot may require its artwork or take to be reviewed again. Moving or inserting shots can also affect a take that ends on the next frame. Undo is available until the next shot edit.</p>
    {statusError&&<p role="status">Could not check artwork and take status. Open the film guide to retry.</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {film.shots.map((shot,i)=>{
        const row=rows?.[i]
        const frameStatus=checking?'Checking artwork':row?(row.approved?'Approved artwork':shot.frame?'Artwork needs review':'No approved artwork'):shot.frame?'Artwork status unknown':'No approved artwork'
        const takeStatus=checking?'Checking take':row?(row.active?'Rendering':row.selected?'Selected take ready':shot.take?'Take needs review':row.available?'Take available':row.failed?'Previous render failed':'No selected take'):shot.take?'Take status unknown':'No selected take'
        const locationId=shot.location||film.location
        const location=locationName(locationId)
        const scene=(shot.scene??'').trim()
        const previousScene=(film.shots[i-1]?.scene??'').trim()
        return <Fragment key={i}>
        {(i===0||scene!==previousScene)&&<h3 className="col-span-full mt-2 break-words border-b border-neutral-300 pb-1 font-semibold">{scene?'Scene: '+scene:'Unlabeled shots'}</h3>}
        <article aria-label={'Story grid shot '+(i+1)} className={'min-w-0 space-y-2 rounded-xl border bg-white p-3 '+(i===index?'border-amber-600 ring-1 ring-amber-600':'border-neutral-200')}>
          <button type="button" className="block w-full text-left" aria-pressed={i===index} onClick={()=>select(i)}>
            <span className="flex justify-between font-semibold"><span>Shot {i+1}</span><span>{shot.seconds}s</span></span>
            <span className="mt-2 grid h-36 place-items-center overflow-hidden rounded-lg bg-slate-950 text-xs text-white">
              {shot.frame?<Picture key={shot.frame} id={shot.frame} label={'Shot '+(i+1)+' selected artwork'}/>:<span>No selected frame</span>}
            </span>
            <span className="mt-2 block break-words">{shot.action||'Add the action for this shot'}</span>
          </button>
          <p className="break-words text-xs text-neutral-600">{shot.framing} · {shot.movement}</p>
          <p className="break-words text-xs text-neutral-600">Cast: {(shot.castIds??[]).length?(shot.castIds??[]).map(characterName).join(', '):'None'} · Location: {location}</p>
          <p className="text-xs text-neutral-600">{frameStatus} · {takeStatus}</p>
          {i===index&&<div className="space-y-2 rounded-lg bg-neutral-50 p-2">
            <label className="block">Scene or beat<input aria-label={'Scene for shot '+(i+1)} maxLength={80} className={field} value={shot.scene??''} onChange={e=>update(i,{scene:e.target.value})}/></label>
            {i>0&&<button className={button} onClick={()=>update(i,{scene:film.shots[i-1].scene??''})}>Copy previous scene</button>}
            <label className="block">Action<textarea aria-label={'Grid action for shot '+(i+1)} className={field} value={shot.action} onChange={e=>update(i,{action:e.target.value})}/></label>
            <label className="block">Opening state<textarea className={field} maxLength={400} value={shot.start_state??''} onChange={e=>update(i,{start_state:e.target.value})}/></label>
            <label className="block">Ending state<textarea className={field} maxLength={400} value={shot.end_state??''} onChange={e=>update(i,{end_state:e.target.value})}/></label>
            <label className="block">Camera framing<input aria-label={'Grid framing for shot '+(i+1)} className={field} value={shot.framing} onChange={e=>update(i,{framing:e.target.value})}/></label>
            <label className="block">Camera movement<input aria-label={'Grid movement for shot '+(i+1)} className={field} value={shot.movement} onChange={e=>update(i,{movement:e.target.value})}/></label>
            {(i>0||i+1<film.shots.length)&&<div className="space-y-1 text-xs">
              <p className="font-semibold">Adjacent-shot review</p>
              <p>Compares planned details only, not the generated images or action continuity.</p>
              {i>0&&<p className="break-words">From shot {i}: {film.shots[i-1].action||'No action yet'} · {changes(film.shots[i-1],shot)}</p>}
              {i+1<film.shots.length&&<p className="break-words">To shot {i+2}: {film.shots[i+1].action||'No action yet'} · {changes(shot,film.shots[i+1])}</p>}
            </div>}
          </div>}
          <div className="flex flex-wrap gap-1">
            <button className={button} aria-label={'Move shot '+(i+1)+' earlier'} disabled={i===0} onClick={()=>move(i,i-1)}>Earlier</button>
            <button className={button} aria-label={'Move shot '+(i+1)+' later'} disabled={i===film.shots.length-1} onClick={()=>move(i,i+1)}>Later</button>
            <button className={button} aria-label={'Duplicate shot '+(i+1)} disabled={atLimit||seconds+shot.seconds>180} onClick={()=>duplicate(i)}>Duplicate</button>
            <button className={button} aria-label={'Delete shot '+(i+1)} disabled={film.shots.length===1} onClick={()=>remove(i)}>Delete</button>
            {!locked&&<><button className={button} onClick={()=>review('board',i)}>Review artwork</button>
              <button className={button} onClick={()=>review('animation',i)}>Review take / quote</button></>}
          </div>
          {i+1<film.shots.length&&<button className={button+' w-full'} disabled={atLimit||seconds+shot.seconds>180} onClick={()=>insert(i)}>Insert bridge between shots {i+1} and {i+2}</button>}
        </article></Fragment>
      })}
    </div>
  </section>
}
