import type {Project} from './CinematicPage'

// Account revisions describe persistence, and are independent of creative inputs.
export function filmContentKey({cloud_revision:_revision,...film}:Project):string {
  return JSON.stringify(film)
}

export function filmCreativeKey({budget:_budget,...film}:Project):string {
  return filmContentKey(film)
}

export function filmExportKey({cloud_revision:_revision,budget:_budget,...film}:Project):string {
  return JSON.stringify({...film,shots:film.shots.map(({scene:_scene,...shot})=>shot)})
}

export function sameFilmContent(first:Project|undefined,second:Project):boolean {
  return !!first&&(first===second||filmContentKey(first)===filmContentKey(second))
}

export function sameFilmCreativeContent(first:Project|undefined,second:Project):boolean {
  return !!first&&(first===second||filmCreativeKey(first)===filmCreativeKey(second))
}
