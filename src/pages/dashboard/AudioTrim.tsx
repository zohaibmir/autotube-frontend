import {useEffect,useRef,useState} from 'react'
import {musicApi} from '@api/services'
import type {AudioEdit} from './CinematicPage'

type Props={label:string;path?:string;duration:number;seconds:number;edit?:AudioEdit;change:(edit:AudioEdit)=>void}

export function AudioTrim({label,path,duration,seconds,edit={start:0,trim:0},change}:Props){
  const [peaks,setPeaks]=useState<number[]>([])
  const [state,setState]=useState('Show waveform')
  const audio=useRef<AudioBuffer|null>(null)
  const context=useRef<AudioContext|null>(null)
  const playing=useRef<AudioBufferSourceNode|null>(null)
  useEffect(()=>()=>{void context.current?.close();context.current=null},[])
  const total=audio.current?.duration||duration
  const room=Math.min(total-edit.trim,seconds-edit.start)
  const length=Math.min(room,edit.length??room)
  async function load(){
    setState('Loading…')
    let url=''
    try{
      const ctx=context.current??=new AudioContext({sampleRate:12000})
      url=await musicApi.preview(path!)
      const buffer=await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())
      const samples=buffer.getChannelData(0)
      audio.current=buffer
      setPeaks(Array.from({length:160},(_,i)=>{
        let peak=0
        for(let n=Math.floor(i*samples.length/160);n<(i+1)*samples.length/160;n++)peak=Math.max(peak,Math.abs(samples[n]))
        return peak
      }))
    }catch{setState('Retry waveform')}finally{if(url)URL.revokeObjectURL(url)}
  }
  async function play(){
    const ctx=context.current!
    await ctx.resume()
    playing.current?.stop()
    const source=ctx.createBufferSource()
    source.buffer=audio.current
    source.connect(ctx.destination)
    source.start(0,edit.trim,length)
    playing.current=source
  }
  return <div className="space-y-2 text-xs">
    {peaks.length>0?<><svg className="h-14 w-full rounded bg-slate-100" role="img" aria-label={label+' waveform'} viewBox="0 0 320 60" preserveAspectRatio="none">
      <rect x={320*edit.trim/total} width={320*Math.max(0,length)/total} height="60" fill="#99f6e4"/>
      {peaks.map((v,i)=><path key={i} stroke="#155e75" d={'M'+2*i+' '+(29-28*v)+'v'+(2+56*v)}/>)}
    </svg>
    <button className="underline" disabled={length<=0} onClick={play}>Play selection</button>
    <button className="ml-3 underline" onClick={()=>playing.current?.stop()}>Stop</button></>:
    path&&<button className="underline" disabled={state==='Loading…'} onClick={load}>{state}</button>}
    {([['Start in shot',edit.start,seconds-0.01,'start'],['Trim from source',edit.trim,total-0.01,'trim'],['Play for',Math.max(0,length),room,'length']] as const).map(([name,value,max,key])=>
      <label className="block" key={key}>{name} · {value.toFixed(2)}s
        <input aria-label={label+' '+name} type="range" className="block w-full accent-teal-700" min={key==='length'?0.01:0} max={Math.max(0.01,max)} step={0.01} value={value}
          onChange={e=>{playing.current?.stop();change({...edit,[key]:Number(e.target.value)})}}/>
      </label>)}
    {length<=0&&<p role="alert">Move the start inside this shot or reset the trim.</p>}
    <button className="underline" onClick={()=>change({start:0,trim:0,length:null})}>Reset timing</button>
  </div>
}
