import apiClient from '@api/client'
import type { Project } from './CinematicPage'

type Job = {id:string, status:'waiting'|'working'|'failed'|'ready', progress:number, worker_available?:boolean}
const path = '/api/cinematic/animation/exports'

export async function exportFilm(film:Project, update:(value:string)=>void) {
  update('Checking film…')
  let job = (await apiClient.post<Job>(path,film)).data
  const route = path+'/'+job.id
  const deadline = Date.now()+30*60*1000
  while(job.status!=='ready'){
    if(job.status==='failed') throw new Error('Export failed. Check your selected takes and audio.')
    if(job.status==='waiting'&&job.worker_available===false) throw new Error('The export worker is unavailable. Your export is still queued; try again later to reconnect.')
    if(Date.now()>deadline) throw new Error('Export still queued. Try again to reconnect.')
    update(job.status==='waiting'?'Queued…':job.progress>=90?'Finishing · '+job.progress+'%':'Assembling · '+job.progress+'%')
    await new Promise(resolve=>setTimeout(resolve,2000))
    job = (await apiClient.get<Job>(route)).data
  }
  update('Fetching MP4…')
  return {id:job.id, video:(await apiClient.get<Blob>(route+'/video',{responseType:'blob'})).data}
}
