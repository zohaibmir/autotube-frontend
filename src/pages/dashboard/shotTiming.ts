import type {Project} from './CinematicPage'

type Shot=Project['shots'][number]

export function needsTimingAdjustment(shot:Shot,seconds:number):boolean {
  return (shot.trim_start??0)+(shot.trim_end??0)>=seconds||!!shot.captions?.some(c=>c.end>seconds)
}

// Keep existing edits in source-relative time. When a shorter source would make them
// invalid, fit the retained trims and every caption into the new length.
export function resizeShot(shot:Shot,seconds:number):Shot {
  if(shot.seconds===seconds)return shot
  let trim_start=shot.trim_start??0
  let trim_end=shot.trim_end??0
  if(trim_start+trim_end>=seconds){
    const budget=seconds-1
    trim_start=Math.floor(trim_start/(trim_start+trim_end)*budget)
    trim_end=budget-trim_start
  }
  let captions=shot.captions
  if(captions?.some(c=>c.end>seconds)){
    const scale=seconds/shot.seconds
    let previous=0
    const limit=seconds*100
    captions=captions.map((cue,i)=>{
      const remaining=captions!.length-i-1
      const start=Math.min(limit-remaining-1,Math.max(previous,Math.round(cue.start*scale*100)))
      const end=Math.min(limit-remaining,Math.max(start+1,Math.round(cue.end*scale*100)))
      previous=end
      return {...cue,start:start/100,end:end/100}
    })
  }
  return {...shot,seconds,trim_start,trim_end,captions}
}
