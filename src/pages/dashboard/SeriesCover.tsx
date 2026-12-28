import {useState} from 'react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import apiClient from '@api/client'
import {studioApi} from '@api/services'
import {useAuthStore} from '@store/auth'

type Cover={artwork:string;revision:number}
const button='rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50'
function useCover(series:string){
  const owner=useAuthStore(s=>s.user?.id)
  const path='/api/cinematic/series/'+encodeURIComponent(series)+'/cover'
  const key=['cinematic-series-cover',owner,series]
  const query=useQuery({queryKey:key,enabled:!!owner&&!!series,retry:false,queryFn:async()=>(await apiClient.get<Cover>(path)).data})
  return {query,key,path}
}
export function SeriesCover({series,frame}:{series:string;frame?:string}){
  const {query,key,path}=useCover(series)
  const cache=useQueryClient()
  const [open,setOpen]=useState(false)
  const [uploadError,setUploadError]=useState('')
  const save=useMutation({mutationFn:async(source:{artwork?:string;frame_id?:string})=>(await apiClient.put<Cover>(path,{...source,revision:query.data?.revision??0})).data,
    onSuccess:data=>cache.setQueryData(key,data)})
  async function upload(file:File){
    setUploadError('')
    if(file.size>2_000_000||!['image/png','image/jpeg'].includes(file.type)){setUploadError('Choose a JPEG or PNG under 2 MB.');return}
    try{
      const reader=new FileReader()
      const artwork=await new Promise<string>((resolve,reject)=>{reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file)})
      save.mutate({artwork})
    }catch{setUploadError('The cover file could not be read.')}
  }
  return <section className="space-y-2 rounded-lg border p-3" aria-label="Series cover">
    <div className="flex items-center justify-between gap-2"><div className="flex gap-2 items-center">{query.data?.artwork&&<img src={query.data.artwork} alt="Shared series cover" className="h-12 w-20 object-contain rounded"/>}<strong>Shared series cover</strong></div><button className={button} onClick={()=>setOpen(!open)} aria-expanded={open}>{open?'Close cover':'Edit series cover'}</button></div>
    {open&&<><p className="text-xs text-neutral-600">Save one reusable artwork for episode covers. Each episode can still use its own cover in the publishing drawer.</p>
      {query.data?.artwork&&<img src={query.data.artwork} alt="Series cover preview" className="max-h-40 rounded"/>}
      {query.isError&&<button className={button} onClick={()=>query.refetch()}>Retry series cover</button>}
      <button className={button} disabled={!frame||save.isPending||query.isLoading||query.isError} onClick={()=>save.mutate({frame_id:frame})}>Use selected storyboard frame</button>
      <label className="block">Upload series cover<input className="block w-full text-sm" type="file" accept="image/png,image/jpeg" disabled={save.isPending||query.isLoading||query.isError} onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file);e.target.value=''}}/></label>
      {query.data?.artwork&&<button className={button} disabled={save.isPending} onClick={()=>{if(confirm('Remove the shared series cover? Existing episode covers stay saved.'))save.mutate({})}}>Remove series cover</button>}
      {uploadError&&<p role="alert" className="text-red-700">{uploadError}</p>}
      {save.isError&&<p role="alert" className="text-red-700">Could not save this cover. Refresh the cover and check the image size.</p>}
      {save.isSuccess&&<p role="status" className="text-xs text-green-700">Series cover saved.</p>}
    </>}
  </section>
}

export function ApplySeriesCover({series,asset}:{series:string;asset:string}){
  const {query}=useCover(series)
  const cache=useQueryClient()
  const apply=useMutation({mutationFn:async()=>studioApi.saveThumbnail(asset,query.data!.artwork),onSuccess:()=>{
    void cache.invalidateQueries({queryKey:['studio-assets']});void cache.invalidateQueries({queryKey:['studio-asset',asset]})
  }})
  if(!query.data?.artwork)return null
  return <div className="flex flex-wrap gap-2 items-center rounded border p-2"><img src={query.data.artwork} alt="Shared cover" className="h-14 w-24 object-contain"/><button className={button} disabled={apply.isPending} onClick={()=>apply.mutate()}>{apply.isSuccess?'Shared cover applied':'Use shared series cover'}</button>{apply.isError&&<p role="alert">Could not apply the series cover.</p>}</div>
}
