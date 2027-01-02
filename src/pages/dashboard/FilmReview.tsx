import {card} from './FilmScreens'
import {useContext,useState} from 'react'
import {useMutation} from '@tanstack/react-query'
import apiClient from '@api/client'
import type {Project} from './CinematicPage'
import {filmCreativeKey} from './filmInputs'
import {GuideContext} from './FilmGuide'
import {FilmBoundaryPreview} from './FilmBoundaryPreview'

type Finding={shot:number;category:string;severity:'review'|'minor';observation:string;suggestion:string}
type Review={opening_line?:string;caption_ideas?:{shot:number;text:string}[];summary:string;findings:Finding[];images?:string[]}
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50'

// Only planned content is available here. Never infer silence in generated or recorded audio.
function DialogueGaps({film,select}:{film:Project;select:(index:number)=>void}){
  const gaps:{first:number;last:number;seconds:number}[]=[]
  film.shots.forEach((s,i)=>{
    const start=s.trim_start??0
    const end=s.seconds-(s.trim_end??0)
    if(s.recording||s.lines?.some(line=>line.text.trim())||
      s.captions?.some(c=>c.text.trim()&&c.start<end&&c.end>start))return
    const gap=gaps[gaps.length-1]
    if(gap&&gap.last===i-1){gap.last=i;gap.seconds+=end-start}
    else gaps.push({first:i,last:i,seconds:end-start})
  })
  const long=gaps.filter(g=>g.seconds>=15)
  if(!long.length)return null
  return <details className="rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer">Story pacing · {long.length} {long.length===1?'stretch':'stretches'} without planned dialogue or captions</summary>
    <p className="my-2 text-xs">These sections run at least 15 seconds. Keep the quiet if the action tells the story. This checks the plan, not the soundtrack.</p>
    <div className="flex flex-wrap gap-2">{long.map(g=><button key={g.first} className={button} onClick={()=>select(g.first)}>
      {g.first===g.last?'Shot '+(g.first+1):'Shots '+(g.first+1)+'–'+(g.last+1)} · {g.seconds}s
    </button>)}</div>
  </details>
}

export default function FilmReview({film,index,select,edit,visual=false}:{film:Project;edit?:(patch:Partial<Project>)=>void;index:number;select:(index:number)=>void;visual?:boolean}){
  const guide=useContext(GuideContext)
  const [dismissed,setDismissed]=useState<number[]>([])
  const [ideas,setIdeas]=useState<Record<number,string>>({})
  const [opening,setOpening]=useState('')
  const content=filmCreativeKey(film)
  const snapshot=visual?JSON.stringify({film:JSON.parse(content),index}):content
  const review=useMutation({mutationFn:async(request:{snapshot:string;fingerprint:string;index:number})=>{
    const path=visual?'/api/cinematic/frames/consistency/review':'/api/cinematic/films/story-review'
    return (await apiClient.post<Review>(path,JSON.parse(request.snapshot),{timeout:240000})).data
  },onSuccess:(result,request)=>{
    guide.recordReview?.({fingerprint:request.fingerprint,kind:visual?'visual':'story',index:visual?request.index:-1,
      summary:result.summary,findings:result.findings})
    setDismissed([])
    setIdeas(Object.fromEntries((result.caption_ideas??[]).map(i=>[i.shot,i.text])))
    setOpening(film.opening?'':result.opening_line??'')
  }})
  const current=review.variables?.snapshot===snapshot
  const data=current?review.data:undefined
  const ready=visual?!!film.shots[index]?.frame:!!film.idea.trim()&&film.shots.some(s=>s.action.trim())&&film.shots.length<=30
  return <section className="app-surface rounded-xl p-4 space-y-3" aria-label={visual?'Visual consistency review':'AI story review'}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="font-semibold">{visual?`Visual consistency · Shot ${index+1}`:'AI story review'}</h2>
        <p className="text-xs text-neutral-600">{visual?'Compare the previous take’s ending with this shot, its references and sampled frames.':'Review story, pacing, action handoffs and the ending before rendering.'}</p></div>
      <button className={button} disabled={!ready||review.isPending} onClick={()=>{
        if(confirm('Run one AI review using your configured AI model? This uses utility credits or your own key.'))review.mutate({snapshot,fingerprint:content,index})
      }}>{review.isPending?'Reviewing…':data?'Review again':visual?'Review selected shot':'Review story'}</button>
    </div>
    {!visual&&<DialogueGaps film={film} select={select}/>}
    {visual&&<FilmBoundaryPreview key={film.id+':'+index} film={film} index={index}/>}
    {review.isError&&current&&<p role="alert" className="text-sm text-red-700">{typeof (review.error as any)?.response?.data?.detail==='string'?(review.error as any).response.data.detail:'Review failed. Check your AI model settings and selected assets.'}</p>}
    {review.data&&!current&&<p className="text-xs text-amber-800">The draft changed. Run a fresh review when ready.</p>}
    {data&&<div className="space-y-2">
      <p>{data.summary}</p>
      {edit&&(Object.keys(ideas).length>0||(!film.opening&&data.opening_line))&&<fieldset className="space-y-3 rounded-xl border p-3">
        <legend className="px-1 font-semibold">Storytelling suggestions</legend>
        <p className="text-xs">Edit before applying. Clear any line to skip it. The opening adds five seconds. Captions are text only. Enable caption burn-in under Export to include them.</p>
        {!film.opening&&data.opening_line&&<label className="block">Opening line<input className="block w-full rounded border p-2" maxLength={140} value={opening} onChange={e=>setOpening(e.target.value)}/></label>}
        {Object.entries(ideas).map(([n,text])=><label key={n} className="block">Shot {n} caption<input className="block w-full rounded border p-2" maxLength={120} value={text} onChange={e=>setIdeas({...ideas,[n]:e.target.value})}/></label>)}
        <button className={button} disabled={!opening.trim()&&!Object.values(ideas).some(t=>t.trim())} onClick={()=>{
          const shots=film.shots.map((shot,i)=>{
            const text=ideas[i+1]?.trim()
            if(!text||shot.lines?.length||shot.recording||shot.captions!=null)return shot
            const start=shot.trim_start??0
            return {...shot,captions:[{start,end:Math.min(start+6,shot.seconds-(shot.trim_end??0)),text}]}
          })
          edit({shots,...(opening.trim()&&!film.opening?{opening:card(opening.trim())}:{})})
        }}>Apply storytelling suggestions</button>
      </fieldset>}
      {data.images&&<p className="text-xs text-neutral-600">Reviewed {data.images.join(' · ')}</p>}
      {data.findings.length===0&&<p className="text-sm text-green-700">No concerns reported by this review. Check the final playback as well.</p>}
      {data.findings.map((item,i)=>dismissed.includes(i)?null:<article key={i} className="rounded-lg border p-3 space-y-1">
        <div className="flex flex-wrap justify-between gap-2"><strong>{item.category} · {item.shot?`Shot ${item.shot}`:'Whole story'}</strong><span className="text-xs text-amber-800">{item.severity==='review'?'Review suggested':'Minor detail'}</span></div>
        <p>{item.observation}</p><p className="text-neutral-700">{item.suggestion}</p>
        {visual&&/identity|character|wardrobe|costume|outfit/i.test(item.category)&&<p className="rounded bg-neutral-50 p-2 text-xs">
          Verify this observation in the retained boundary and playback first. Confirm any costume change is intentional. Choose an existing usable take or trim only an unwanted edge before requesting a paid repair. For a confirmed interior defect, quote picture-only repair for the smallest affected interval; keep the original and its audio.
        </p>}
        <div className="flex gap-2">{item.shot>0&&item.shot<=film.shots.length&&<button className={button} onClick={()=>select(item.shot-1)}>Open shot</button>}<button className={button} onClick={()=>setDismissed(old=>[...old,i])}>Dismiss</button></div>
        {visual&&item.shot>0&&item.shot<=film.shots.length&&<button className={button+' min-h-11'} onClick={()=>guide.go('animation',item.shot-1)}>Review takes and repair options</button>}
      </article>)}
      {dismissed.length>0&&<button className={button} onClick={()=>setDismissed([])}>Show dismissed findings</button>}
    </div>}
  </section>
}
