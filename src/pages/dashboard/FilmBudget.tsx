import {useEffect,useState} from 'react'
import {useMutation,useQuery} from '@tanstack/react-query'
import {isAxiosError} from 'axios'
import apiClient,{accountRequest} from '@api/client'
import {useAuthStore} from '@store/auth'
import type {Project} from './CinematicPage'
import {filmContentKey} from './filmInputs'
import {useCinematicPreferences} from './AnimationPanel'

type Estimate={model:string;native_audio:boolean;seconds:number;render_limit_seconds:number;credits:number;
  platform_estimate_usd:number;personal_key_estimate_usd:number;issues:string[];exclusions:string[];
  components:{kind:string;count:number;credits:number;usd:number;byok:boolean}[]}
type Spend={actions:number;credits:number;platform_cost_estimate:number;personal_key_actions:number;unpriced_actions:number;coverage:string}
const path='/api/cinematic/animation'
const button='min-h-11 rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 focus-visible:ring-2 disabled:opacity-50'
function message(error:unknown){
  if(isAxiosError(error)&&typeof error.response?.data?.detail==='string')return error.response.data.detail
  return 'Costs could not be verified. Your draft is unchanged; no generation was requested.'
}

export function FilmBudget({film,enabled,activity}:{film:Project;enabled:boolean;activity?:string}){
  const owner=useAuthStore(s=>s.user?.id)
  const preferences=useCinematicPreferences()
  const [visible,show]=useState(false)
  const [frames,setFrames]=useState(0)
  const [takes,setTakes]=useState(0)
  const [utilities,setUtilities]=useState(0)
  const [dialogue,setDialogue]=useState(false)
  const [model,setModel]=useState('current')
  const assumptions={frame_retries:frames,animation_retries:takes,utility_actions:utilities,additional_dialogue:dialogue}
  const recorded=useQuery({
    queryKey:['cinematic-project-costs',owner,film.id],enabled:visible&&enabled&&!!owner,retry:false,
    refetchInterval:visible?6000:false,
    queryFn:async()=>{
      const {data}=await apiClient.get<Spend>(path+'/projects/'+encodeURIComponent(film.id)+'/costs',accountRequest(owner))
      if(typeof data.coverage!=='string'||![data.actions,data.credits,data.platform_cost_estimate,data.personal_key_actions,data.unpriced_actions].every(n=>Number.isFinite(n)&&n>=0))throw Error('Invalid spending record')
      return data
    },
  })
  const {refetch}=recorded
  useEffect(()=>{
    if(visible&&enabled)void refetch()
  },[activity,visible,enabled,refetch])
  const fingerprint=JSON.stringify([owner,filmContentKey(film),preferences.data,model,assumptions,activity,recorded.data,recorded.isError])
  const estimate=useMutation({
    mutationFn:async(request:{fingerprint:string;film:Project;owner:string|undefined;model:string;assumptions:typeof assumptions})=>{
      const {data}=await apiClient.post<Estimate>(path+'/budget',{film:request.film,model:request.model,...request.assumptions},accountRequest(request.owner))
      if(!Array.isArray(data.components)||!Array.isArray(data.issues)||!Array.isArray(data.exclusions)||
        data.native_audio!==(request.film.native_audio!==false)||(request.model!=='current'&&data.model!==request.model)||
        ![data.credits,data.platform_estimate_usd,data.personal_key_estimate_usd].every(n=>Number.isFinite(n)&&n>=0)||
        data.components.some(c=>typeof c.kind!=='string'||![c.count,c.credits,c.usd].every(n=>Number.isFinite(n)&&n>=0))||
        data.credits!==data.components.reduce((total,c)=>total+c.credits,0))throw Error('Invalid cost estimate')
      return {fingerprint:request.fingerprint,data}
    },
  })
  const result=!estimate.isError&&estimate.data?.fingerprint===fingerprint?estimate.data.data:undefined
  return <section aria-label="Film budget" className="space-y-3">
    <button className={button} aria-expanded={visible} disabled={!enabled} onClick={()=>show(!visible)}>Plan whole-film budget</button>
    {visible&&<div className="min-w-0 space-y-3 rounded-lg border p-3 text-sm break-words">
      <p>Planning never submits a render or reserves credits. Existing usable takes and approved frames are reused.</p>
      <p>{film.native_audio===false?'Generator audio is off in this draft.':'Generator-native audio is included by default.'} Additional dialogue is optional.</p>
      <form className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={e=>{
        e.preventDefault()
        estimate.mutate({fingerprint,film,owner,model:model==='current'?preferences.data?.model??'current':model,assumptions})
        void recorded.refetch()
      }}>
        <label className="text-xs">Budget video model<select aria-label="Budget video model" className="mt-1 block min-h-11 w-full min-w-0 rounded border p-2" value={model} onChange={e=>setModel(e.target.value)}>
          <option value="current">Use saved default</option>
          {Object.entries(preferences.data?.models??{}).map(([id,spec])=><option key={id} value={id}>{spec.label}</option>)}
        </select></label>
        {([['Frame retry allowance',frames,setFrames],['Animation retry allowance',takes,setTakes],['AI utility actions',utilities,setUtilities]] as const).map(([label,value,change])=>
          <label key={label} className="text-xs">{label}<input aria-label={label} className="mt-1 block min-h-11 w-full rounded border p-2" type="number" min={0} max={180} step={1} value={value} onChange={e=>change(Number(e.target.value))}/></label>)}
        <label className="flex min-h-11 items-center gap-2 sm:col-span-2"><input type="checkbox" checked={dialogue} onChange={e=>setDialogue(e.target.checked)}/> Estimate additional ElevenLabs dialogue</label>
        <button className={button} disabled={estimate.isPending||!preferences.data||preferences.isError}>{estimate.isPending?'Calculating…':'Calculate film estimate'}</button>
      </form>
      <p className="text-xs text-neutral-600">Planning a model does not change Settings or individual-shot overrides. Confirm the model and fresh cost in each render approval.</p>
      {preferences.isError&&<p role="alert">Could not verify model settings. <button className="underline" onClick={()=>preferences.refetch()}>Retry model settings</button></p>}
      {estimate.isError&&<p role="alert">{message(estimate.error)}</p>}
      {estimate.data&&!result&&!estimate.isError&&<p role="status">Draft, model or assumptions changed. Calculate a fresh estimate.</p>}
      {result&&<div aria-label="Whole-film estimate" className="space-y-2">
        <p className="font-semibold">{result.credits} estimated credits · {result.model} · {result.seconds} seconds</p>
        <details><summary className="flex min-h-11 cursor-pointer items-center">Provider cost details (not your bill)</summary><p>Estimated platform provider cost ${result.platform_estimate_usd.toFixed(2)} · personal-key provider estimate ${result.personal_key_estimate_usd.toFixed(2)} (not an invoice). Your platform charge is in credits.</p></details>
        <ul>{result.components.map(c=><li key={c.kind}>{c.kind}: {c.count} actions · {c.credits} credits{c.byok?' · personal key':''}</li>)}</ul>
        {!!result.issues.length&&<div role="alert"><strong>Resolve before generation:</strong><ul>{result.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul></div>}
        <ul className="text-xs text-neutral-600">{result.exclusions.map((item,i)=><li key={i}>{item}</li>)}</ul>
      </div>}
      <div aria-label="Recorded project spend">
        {recorded.isError?<p role="alert">{message(recorded.error)}</p>:recorded.data?<>
          <p className="font-semibold">{recorded.data.actions?`${recorded.data.credits} recorded credits · ${recorded.data.actions} completed actions`:'No attributed actions recorded yet — this does not mean previous work was free.'}</p>
          <p>Recorded platform cost estimate ${recorded.data.platform_cost_estimate.toFixed(2)}. {recorded.data.unpriced_actions} actions have no recorded provider cost. {recorded.data.personal_key_actions} personal-key actions have unknown invoices.</p>
          <p className="text-xs text-neutral-600">{recorded.data.coverage}</p>
        </>:<p>Checking recorded spend…</p>}
        <button className={button} disabled={recorded.isFetching} onClick={()=>recorded.refetch()}>Refresh recorded spend</button>
      </div>
    </div>}
  </section>
}
