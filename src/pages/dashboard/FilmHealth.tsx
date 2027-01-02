import type {Project} from './CinematicPage'
import type {GuideState} from './FilmGuide'

export type ReviewEvidence={fingerprint:string;kind:'story'|'visual';index:number;summary:string;
  findings:{shot:number;category:string;observation:string;suggestion:string}[]}
export type TechnicalReport={duration:number;width:number;height:number;has_audio:boolean;
  issues:{kind:string;start:number;end:number;message:string}[]}
export type ExportIdentity={fingerprint:string;exportId:string}
export type InspectionEvidence=ExportIdentity & {report:TechnicalReport}

export function plannedBoundaryChanges(film:Project,index:number):string[]{
  const before=film.shots[index-1],after=film.shots[index]
  if(!before||!after)return []
  const changes:string[]=[]
  if((before.location||film.location)!==(after.location||film.location))changes.push('Location')
  const previous=before.castIds??[],current=after.castIds??[]
  if(previous.some(id=>!current.includes(id))||current.some(id=>!previous.includes(id)))changes.push('Cast')
  if(current.some(id=>previous.includes(id)&&before.outfits?.[id]!==after.outfits?.[id]))changes.push('Outfit override')
  if(before.end_state?.trim()&&after.start_state?.trim()&&before.end_state.trim()!==after.start_state.trim())changes.push('Planned handoff text')
  return changes
}

export function FilmHealth({film,guide}:{film:Project;guide:GuideState}){
  const {rows,go}=guide
  const shots=film.shots
  const blank=shots.findIndex(s=>!s.action.trim())
  const frame=shots.findIndex((s,i)=>!s.frame||(rows&&!rows[i]?.approved))
  const take=shots.findIndex((s,i)=>!s.take||(rows&&!rows[i]?.selected))
  const members=new Set(film.cast?.members.map(m=>m.id)??[])
  const missingCast=shots.findIndex(s=>(s.castIds??[]).some(id=>!members.has(id)))
  const handoff=shots.findIndex((_,i)=>plannedBoundaryChanges(film,i).includes('Planned handoff text'))
  const dialogue=shots.filter(s=>s.lines?.some(l=>l.text.trim())).length
  const recordings=shots.filter(s=>s.recording).length
  const music=!!film.music||!!film.ambience||shots.some(s=>s.effects?.length)
  const report=guide.inspection?.report
  const storyReview=guide.reviews?.find(r=>r.kind==='story')
  const visualReviews=guide.reviews?.filter(r=>r.kind==='visual')??[]
  const suggestions=(storyReview?.findings.length??0)+visualReviews.reduce((n,r)=>n+r.findings.length,0)
  const expectedAudio=film.native_audio!==false||music||recordings>0
  const checks:{name:string;state:'attention'|'verified'|'not checked';text:string;step:Parameters<typeof go>[0];index?:number}[]=[
    {name:'Story and actions',state:film.idea.trim()&&blank<0?'verified':'attention',
      text:!film.idea.trim()?'Add a story brief.':blank>=0?'Shot '+(blank+1)+' needs action.':'Every shot has planned action. This is not a story-quality assessment.',
      step:!film.idea.trim()?'story':'action',index:blank<0?undefined:blank},
    {name:'Frame approvals',state:frame>=0?'attention':rows?'verified':'not checked',
      text:frame>=0?'Review opening frame for shot '+(frame+1)+'.':rows?'All current frames are approved.':'Saved frame IDs are not verified approvals. Refresh the workflow checks.',
      step:'board',index:frame<0?undefined:frame},
    {name:'Selected takes',state:take>=0?'attention':rows?'verified':'not checked',
      text:take>=0?(rows?.[take]?.active?'Shot '+(take+1)+' is still rendering.':'Choose a current finished take for shot '+(take+1)+'.'):
        rows?'All selected takes match current inputs.':'Saved take IDs are not proof of finished, usable media.',
      step:'animation',index:take<0?undefined:take},
    {name:'Cast and references',state:missingCast>=0?'attention':'not checked',
      text:missingCast>=0?'Shot '+(missingCast+1)+' references a character outside this film cast.':
        'Inspect attached references in Visual storyboard. Image availability and identity are not inferred from draft IDs.',
      step:missingCast>=0?'cast':'board',index:missingCast<0?undefined:missingCast},
    {name:'Continuity',state:handoff>=0?'attention':'not checked',
      text:handoff>=0?'Shot '+(handoff+1)+' starts with different handoff text. Confirm whether the change is intentional.':
        'Compare each previous retained ending with the next opening. Matching plans do not prove visual continuity.',
      step:'animation',index:handoff>=0?handoff:shots.length>1?1:0},
    {name:'Dialogue and audio',state:'not checked',
      text:`${dialogue} shots have planned dialogue; ${recordings} have selected recordings. `+
        (film.native_audio!==false?'Generator-native audio is planned by default.':
          music||recordings?'Generator audio is muted; additional tracks are planned.':'A silent cut is planned.')+
        ' Listen to the finished mix; text does not prove spoken dialogue.',
      step:'audio'},
    {name:'AI review evidence',state:suggestions?'attention':storyReview||visualReviews.length?'verified':'not checked',
      text:storyReview||visualReviews.length?
        `${storyReview?'Story reviewed; ':''}${visualReviews.length} shots visually reviewed; `+
        `${suggestions} suggestions reported. These are review evidence, not confirmed defects or approval.`:
        'No current AI review evidence in this session. Reviews are optional and use utility credits or your key.',
      step:'story'},
    {name:'Finished export inspection',state:report?report.issues.length||(!report.has_audio&&expectedAudio)?'attention':'verified':'not checked',
      text:report?`${report.width} × ${report.height}; ${report.has_audio?'audio present':'no audio stream'}; ${report.issues.length} technical findings. Scan results do not verify identity or dialogue quality.`:
        'No current finished-export scan in this session. Preview the cut and run Technical quality check; no generation credits.',
      step:'export'},
  ]
  const attention=checks.filter(c=>c.state==='attention').length
  return <section aria-label="Film health" className="min-w-0 rounded-lg border p-3 text-sm">
    <details>
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 font-semibold">
        Film health · {attention?attention+' checks need attention':'Review checks before export'}
      </summary>
      <p className="my-2 text-xs text-neutral-600">Planning checks, saved approvals and measured scan results are different evidence. This checklist never renders, repairs or approves spending. Optional review evidence stays in this account’s editor session, not a permanent approval.</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {checks.map(c=><li key={c.name} className="min-w-0 space-y-2 rounded border p-3">
          <strong>{c.name} · {c.state}</strong><p className="break-words">{c.text}</p>
          <button className="min-h-11 rounded border px-3 py-2 text-xs hover:bg-neutral-50" onClick={()=>go(c.step,c.index)}>Review {c.name.toLowerCase()}</button>
        </li>)}
      </ul>
    </details>
  </section>
}
