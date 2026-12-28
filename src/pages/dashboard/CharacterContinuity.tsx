import {useLibrary} from './CinematicCast'
import type {Project} from './CinematicPage'

type Shot=Project['shots'][number]
const field='mt-1 w-full rounded-lg border border-neutral-300 bg-white p-2 text-sm'
const btn='rounded-lg border px-3 py-2 text-sm'
export default function CharacterContinuity({film,index,select,edit,update}:{film:Project;index:number;select:(i:number)=>void;edit:(patch:Partial<Project>)=>void;update:(patch:Partial<Shot>)=>void}){
  const cast=film.cast?.members??[]
  const library=useLibrary(film.cast?.channel??'')
  const shot=film.shots[index]
  if(!cast.length)return null
  function outfit(s:Shot,id:number){return s.outfits?.[id]||cast.find(m=>m.id===id)?.outfit||'Profile default'}
  return <details className="app-surface rounded-xl p-4 space-y-3" aria-label="Character continuity timeline">
    <summary className="font-semibold cursor-pointer">Character relationships & wardrobe timeline</summary>
    <label className="block">Relationship baseline<textarea className={field} maxLength={2000} value={film.relationships??''} placeholder="Friends, rivals, family, alliances and how they develop" onChange={e=>edit({relationships:e.target.value})}/></label>
    <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">Character</th>{film.shots.map((_,i)=><th key={i} className="p-2 whitespace-nowrap"><button className="underline" onClick={()=>select(i)}>Shot {i+1}</button></th>)}</tr></thead><tbody>{cast.map(member=><tr key={member.id} className="border-t"><th className="p-2">{library.data?.find(p=>p.id===member.id)?.profile_name??'Character'}</th>{film.shots.map((s,i)=>{
      const visible=s.castIds?.includes(member.id)
      const changed=i>0&&visible&&film.shots[i-1].castIds?.includes(member.id)&&outfit(s,member.id)!==outfit(film.shots[i-1],member.id)
      return <td key={i} className={'p-2 min-w-28 '+(changed?'bg-amber-50':'')}><button className="text-left" onClick={()=>select(i)} aria-label={'Review wardrobe in shot '+(i+1)}>{visible?outfit(s,member.id):'—'}{changed&&<span className="block text-amber-800">Outfit changes</span>}</button></td>
    })}</tr>)}</tbody></table></div>
    <div className="flex flex-wrap gap-2 items-center"><strong>Shot {index+1}</strong>{index>0&&<button className={btn} onClick={()=>update({outfits:{...shot.outfits,...Object.fromEntries((shot.castIds??[]).map(id=>[id,film.shots[index-1].outfits?.[id]??'']))},relationship_state:film.shots[index-1].relationship_state??''})}>Copy previous continuity</button>}</div>
    {cast.filter(m=>shot.castIds?.includes(m.id)).map(member=>{const profile=library.data?.find(p=>p.id===member.id);const options=(profile?.design?.outfits??[]).map(o=>[o.name,o.details].filter(Boolean).join(' — '));const value=shot.outfits?.[member.id]??'';return <label key={member.id} className="block">{profile?.profile_name??'Character'} outfit
      <select className={field} value={value} onChange={e=>update({outfits:{...shot.outfits,[member.id]:e.target.value}})}><option value="">Film default · {member.outfit||'Profile'}</option>{value&&!options.includes(value)&&<option>{value}</option>}{options.map(o=><option key={o}>{o}</option>)}</select></label>})}
    <label className="block">Relationship state in shot {index+1}<textarea className={field} maxLength={500} placeholder="What has changed between characters in this moment?" value={shot.relationship_state??''} onChange={e=>update({relationship_state:e.target.value})}/></label>
    {index>0&&film.shots[index-1].relationship_state&&<p className="text-xs text-neutral-600">Previous shot: {film.shots[index-1].relationship_state}</p>}
  </details>
}
