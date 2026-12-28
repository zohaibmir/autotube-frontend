import type {Project} from './CinematicPage'

// Account revisions describe persistence, and are independent of creative inputs.
export function filmContentKey({cloud_revision:_revision,...film}:Project):string {
  return JSON.stringify(film)
}

export function sameFilmContent(first:Project|undefined,second:Project):boolean {
  return !!first&&(first===second||filmContentKey(first)===filmContentKey(second))
}
