import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import apiClient from '@api/client'

type Settings = { wan: string; fast: string; pro: string; songs: string; stories: string; cinematic: string; budget_usd: number }
type Data = {
  settings: Settings
  prices: Record<string, {label: string; estimates: {usd: number; credits: number}[]}>
  wan_configured: boolean
  ltx_configured: boolean
}
const path = '/api/admin/video-settings'
const key = ['admin', 'video-settings']
const input = 'mt-1 block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm'
export default function VideoSettings() {
  const cache = useQueryClient()
  const [draft, setDraft] = useState<Settings>()
  const [size, setSize] = useState(0)
  const [length, setLength] = useState(2)
  const query = useQuery({queryKey: key, queryFn: async () => (await apiClient.get<Data>(path)).data})
  const save = useMutation({
    mutationFn: async (settings: Settings) => (await apiClient.put<Data>(path, settings)).data,
    onSuccess(data) { cache.setQueryData(key, data); cache.invalidateQueries({queryKey:['cinematic-animation']}); setDraft(undefined) },
  })
  const data = query.data
  if (!data) return query.isError ? <button onClick={() => query.refetch()}>Retry loading video settings</button> : <p>Loading video settings…</p>
  const values = draft ?? data.settings
  const allowed = (id: string) => id !== 'audio' && !(id.startsWith('wan') && values.wan === 'off') && !(id === 'ltx-2-3-fast' && values.fast === 'off') && !(id === 'ltx-2-3-pro' && values.pro === 'off')
  const conflict = ![values.songs, values.stories, values.cinematic].every(allowed)
  function change(patch: Partial<Settings>) {save.reset(); setDraft({...values, ...patch})}
  return <section className="app-surface p-5 space-y-4 text-sm text-neutral-800">
    <div><h2 className="font-semibold text-base">Video generation</h2>
      <p className="text-neutral-600">Cinematic Studio uses these defaults for new test shots. Kids Studio settings remain in preview.</p></div>
    <VideoKeys />
    <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-3">
      {(['fast','pro','wan'] as const).map(id => <label key={id}>{id === 'wan' ? 'Wan' : id === 'fast' ? 'LTX Fast' : 'LTX Pro'} access
        <select className={input} value={values[id]} onChange={e => change({[id]:e.target.value})}>
          <option value="off">Disabled</option><option value="admin">Admin pilot</option>
        </select></label>)}
      <label>Limit per test ($)<input className={input} type="number" min={1} max={1000} value={values.budget_usd || ''} onChange={e => change({budget_usd:Number(e.target.value)})}/></label>
      {(['songs','stories','cinematic'] as const).map((id,i) => <label key={id}>{['Kids songs','Kids stories','Cinematic Studio'][i]}
        <select className={input} value={values[id]} onChange={e => change({[id]:e.target.value})}>
          <option value="current">Keep current provider</option>
          {Object.entries(data.prices).filter(([k]) => k !== 'audio').map(([k,p]) => <option key={k} value={k} disabled={!allowed(k)||(id!=='cinematic'&&['wan2.6-i2v','wan2.7-i2v'].includes(k))}>{p.label}</option>)}
        </select></label>)}
    </fieldset>
    <p className="text-neutral-600">Use Kling for assigned voices and separate cast images. LTX needs a composed image. Pro can follow a recording. Wan supports 2–15 seconds at 720p or 1080p. Use 2.7 for linked endings, or Flash for lower-cost or silent shots.</p>
    <div className="flex flex-wrap gap-3 items-center"><strong>Video cost preview</strong>
      <select aria-label="Preview resolution" value={size} onChange={e=>setSize(Number(e.target.value))}><option value={0}>720p</option><option value={1}>1080p</option></select>
      <select aria-label="Preview duration" value={length} onChange={e=>setLength(Number(e.target.value))}>{[10,60,120].map((n,i)=><option value={i} key={n}>{n} seconds</option>)}</select>
    </div>
    <table className="w-full text-right tabular-nums"><thead><tr><th className="text-left">Model</th><th>Cost</th><th>Est. credits</th></tr></thead>
      <tbody>{Object.entries(data.prices).map(([id,p])=>{
        if(size && (id === 'kling-4.0-flash' || p.estimates.length < 6)) return null
        const price=p.estimates[size*3+length]
        return <tr className="border-t" key={id}><td className="text-left py-2">{p.label}</td><td>{price.usd>values.budget_usd && 'Over limit · '}${price.usd.toFixed(2)}</td><td>{price.credits}</td></tr>
      })}</tbody></table>
    <p className="text-neutral-600">Platform video only. Excludes music, artwork, retries and personal keys. Flash upgrades to Kling 4 at 1080p.</p>
    <button className="rounded-md bg-black px-4 py-2 text-white disabled:opacity-50" disabled={!draft || conflict || save.isPending || !Number.isInteger(values.budget_usd) || values.budget_usd<1 || values.budget_usd>1000} onClick={()=>save.mutate(values)}>Save pilot settings</button>
    <p role="status">{conflict ? 'Change the workflow using a disabled model before saving.' : save.isError ? 'Save failed. Check your settings and retry.' : save.isSuccess ? 'Pilot settings saved.' : ''}</p>
  </section>
}

const providers = {sync:'Sync · Lip sync', kling:'Kling', minimax:'MiniMax', ltx:'LTX', wan:'Wan · DashScope Singapore'}
function VideoKeys(){
  const url='/api/admin/video-keys'
  const cache=useQueryClient()
  const query=useQuery({queryKey:[url],queryFn:async()=>(await apiClient.get<Record<string,string>>(url)).data})
  const [provider,setProvider]=useState('kling')
  const [secret,setSecret]=useState('')
  const [workspace,setWorkspace]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const status=query.data?.[provider]
  function clear(){setSecret('');setWorkspace('');setMessage('')}
  async function save(remove=false){
    if(remove && !confirm('Remove this saved key and use server credentials if available?'))return
    setBusy(true)
    try{
      const path=url+'/'+provider
      const response=remove?await apiClient.delete(path):await apiClient.put(path,{secret,workspace})
      cache.setQueryData([url],response.data)
      cache.invalidateQueries({queryKey:['cinematic-animation']})
      clear()
      setMessage(remove?'Saved key removed.':'Key saved. Connection unverified.')
    }catch(error:any){
      const detail=error.response?.data?.detail
      setMessage(typeof detail==='string'?detail:'Could not update credentials.')
    }finally{setBusy(false)}
  }
  return <fieldset disabled={busy} className="space-y-2 rounded-lg bg-neutral-50 p-4">
    <h3 className="font-semibold">Cinematic Studio API keys</h3>
    <p>Encrypted keys override server settings for test shots only. Eligible personal keys take priority.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Video provider<select className={input} value={provider} onChange={e=>{clear();setProvider(e.target.value)}}>
        {Object.entries(providers).map(([id,name])=><option key={id} value={id}>{name} · {query.data?.[id]??'unknown'}</option>)}
      </select></label>
      <label>Provider API key<input className={input} type="password" autoComplete="new-password" value={secret} onChange={e=>{setSecret(e.target.value);setMessage('')}}/></label>
      {provider==='wan'&&<label>Workspace ID<input className={input} value={workspace} onChange={e=>setWorkspace(e.target.value)}/></label>}
    </div>
    <button className="rounded-md bg-black px-3 py-2 text-white disabled:opacity-50" disabled={!secret.trim()||(provider==='wan'&&!workspace.trim())} onClick={()=>save()}>Save key</button>
    {(status==='saved'||status==='locked')&&<button className="ml-3 underline" onClick={()=>save(true)}>Remove saved key</button>}
    <p role="status">{message||(query.isError?'Could not load key status.':'')}</p>
  </fieldset>
}
