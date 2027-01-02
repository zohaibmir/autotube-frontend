import {useMutation} from '@tanstack/react-query'
import apiClient,{accountRequest} from '@api/client'
import {useAuthStore} from '@store/auth'
import type {Project} from './CinematicPage'
import {filmCreativeKey} from './filmInputs'
import {plannedBoundaryChanges} from './FilmHealth'

type Boundary={shot:number;seconds:number;jpeg:string}
type Comparison={previous:Boundary;current:Boundary}
export function FilmBoundaryPreview({film,index}:{film:Project;index:number}){
  const owner=useAuthStore(s=>s.user?.id)
  const fingerprint=JSON.stringify([owner,filmCreativeKey(film),index])
  const comparison=useMutation({
    mutationFn:async(request:{fingerprint:string;film:Project;index:number;owner:string|undefined})=>{
      const {data}=await apiClient.post<Comparison>('/api/cinematic/animation/boundaries',{film:request.film,index:request.index},{...accountRequest(request.owner),timeout:120000})
      if(data.previous?.shot!==request.index||data.current?.shot!==request.index+1||
        [data.previous,data.current].some(b=>!Number.isFinite(b.seconds)||b.seconds<0||typeof b.jpeg!=='string'||
          !b.jpeg||b.jpeg.length>3_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.jpeg)))throw Error('Invalid boundary preview')
      return data
    },
  })
  if(index<1)return null
  const current=comparison.variables?.fingerprint===fingerprint
  const data=current&&!comparison.isError?comparison.data:undefined
  const changes=plannedBoundaryChanges(film,index)
  return <section aria-label="Shot boundary comparison" className="min-w-0 space-y-3 rounded border p-3">
    <h3 className="font-semibold">Shot {index} ending vs shot {index+1} opening</h3>
    <p className="text-xs">Compare the actual retained cut, including trims. No credits, provider call, new frame approval or automatic repair.</p>
    <p className="text-xs">{changes.length?'Planned changes: '+changes.join(' · ')+'. Confirm they are intentional.':'Same planned cast, location and outfit overrides; this does not prove visual consistency.'}</p>
    <button className="min-h-11 rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={comparison.isPending||!film.shots[index-1].take||!film.shots[index].take} onClick={()=>comparison.mutate({fingerprint,film,index,owner})}>
      {comparison.isPending?'Sampling retained frames…':'Compare retained boundary · free'}
    </button>
    {comparison.data&&!current&&<p role="status">The selected shots or draft changed. Compare again before using the old images.</p>}
    {comparison.isError&&current&&<p role="alert">Could not verify this boundary. Choose current finished takes and retry; your draft and original takes are unchanged.</p>}
    {data&&<div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {([['Retained ending',data.previous],['Retained opening',data.current]] as const).map(([label,boundary])=><figure key={label} className="min-w-0 space-y-2">
        <img className="max-h-80 w-full rounded bg-slate-950 object-contain" src={'data:image/jpeg;base64,'+boundary.jpeg} alt={`Shot ${boundary.shot} ${label.toLowerCase()}`}/>
        <figcaption>Shot {boundary.shot} · {label} · source {boundary.seconds.toFixed(1)}s</figcaption>
      </figure>)}
    </div>}
    <p className="text-xs">Inspect identity, wardrobe, props, position and screen direction. Try an existing usable take first; then adjust a trim if the problem is outside the retained interval. Quote only the affected repair when necessary, and keep intentional costume changes.</p>
  </section>
}
