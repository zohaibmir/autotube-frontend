import type {Project} from './CinematicPage'

type Shot = Project['shots'][number]
type Line = Shot['lines'][number]
const field = 'rounded-lg border border-neutral-300 bg-white p-2 text-sm text-neutral-900'

export function speechSeconds(lines:Line[],slow:number[]=[]){
  const spoken=lines.filter(l=>l.text.trim())
  return spoken.reduce((sum,l)=>sum+l.text.trim().split(/\s+/).length/(2.5*(l.speed||1)*(slow.includes(l.speaker)?0.5:1)),0)+0.4*Math.max(spoken.length-1,0)
}

export const slowVoice=(notes='')=>/\b(slow|pause|measured|deliberate)/i.test(notes.match(/(?:^|\n)Voice direction: ([^\n]*)$/)?.[1]??'')

export default function ShotDialogue({shot,speakers,preferred,update}:{shot:Shot;speakers:{id:number;name:string;slow?:boolean}[];preferred:number[];update:(patch:Partial<Shot>)=>void}){
  const lines=shot.lines??[]
  const change=(i:number,patch:Partial<Line>)=>update({lines:lines.map((l,n)=>n===i?{...l,...patch}:l)})
  const need=speechSeconds(lines,speakers.filter(s=>s.slow).map(s=>s.id))
  const first=preferred.find(id=>speakers.some(s=>s.id===id))??speakers[0]?.id
  return <fieldset className="space-y-2">
    <legend className="font-medium">Dialogue · spoken in the take</legend>
    {lines.map((line,i)=><div key={i} className="flex flex-wrap items-center gap-2">
      <select aria-label={'Speaker '+(i+1)} className={field} value={line.speaker} onChange={e=>change(i,{speaker:Number(e.target.value)})}>
        {!speakers.some(s=>s.id===line.speaker)&&<option disabled value={line.speaker}>Missing speaker</option>}
        {speakers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <input aria-label={'Line '+(i+1)} className={field+' min-w-0 flex-1'} maxLength={400} placeholder="What they say" value={line.text} onChange={e=>change(i,{text:e.target.value})}/>
      <select aria-label={'Delivery '+(i+1)} className={field} value={line.delivery} onChange={e=>change(i,{delivery:e.target.value})}>
        {['natural','calm','animated','dramatic'].map(d=><option key={d}>{d}</option>)}
      </select>
      <button className="text-xs underline" onClick={()=>update({lines:lines.filter((_,n)=>n!==i)})}>Remove</button>
    </div>)}
    <button className="rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-40" disabled={first===undefined||lines.length>=8}
      onClick={()=>first!==undefined&&update({lines:[...lines,{speaker:first,text:'',delivery:'natural',speed:1}]})}>Add spoken line</button>
    <p className={'text-xs '+(need>shot.seconds?'text-amber-900':'text-neutral-600')}>
      {!speakers.length?'Add characters to the film cast to write dialogue. ':lines.length?(need>shot.seconds?`Needs about ${Math.ceil(need)}s. Shorten the lines or lengthen the shot. `:`Fits ${shot.seconds}s. `):''}
      Models marked sound speak these lines with matching mouth movement, in each character's voice direction. One or two short lines per shot work best.
    </p>
  </fieldset>
}
