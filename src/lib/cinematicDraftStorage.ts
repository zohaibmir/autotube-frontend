export const cinematicSessionKey=(owner:string)=>'cinematic:session:v1:'+owner
export const cinematicLegacyKey=(owner:string)=>'cinematic:v1:'+owner

export function clearCinematicDrafts(keepOwner?:string){
  let cleared=true
  for(const kind of ['sessionStorage','localStorage'] as const){
    try{
      const storage=window[kind]
      const prefix=kind==='sessionStorage'?'cinematic:session:v1:':'cinematic:v1:'
      for(let i=storage.length-1;i>=0;i--){
        const key=storage.key(i)
        if(key?.startsWith(prefix)&&(keepOwner===undefined||key!==prefix+keepOwner))storage.removeItem(key)
      }
    }catch{
      cleared=false
      console.error('Cinematic browser draft cleanup failed. Close this tab and clear site data before sharing this browser.')
    }
  }
  return cleared
}
