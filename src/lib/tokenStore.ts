/**
 * tokenStore - central localStorage token management.
 *
 * All auth state lives here.  The apiClient interceptors read/write here.
 * No Supabase JS client is imported anywhere - all auth proxies through FastAPI.
 */
import {clearCinematicDrafts} from './cinematicDraftStorage'

const ACCESS_KEY  = 'vidora_access_token'
const REFRESH_KEY = 'vidora_refresh_token'
const USER_KEY    = 'vidora_user'
// Populated by authenticated responses, never restored from cached user metadata.
let verifiedSession:{owner:string;access:string}|null=null
let sessionEpoch=0
let sessionSnapshot:string|undefined
const snapshot=()=>JSON.stringify([localStorage.getItem(ACCESS_KEY),localStorage.getItem(REFRESH_KEY),localStorage.getItem(USER_KEY)])

export interface StoredUser {
  role?: string
  id: string
  email: string
  name: string
  plan: string
  created_at: string
}

export const tokenStore = {
  getSessionEpoch:():number=>{
    const next=snapshot()
    if(sessionSnapshot!==undefined&&sessionSnapshot!==next){
      sessionEpoch++
      verifiedSession=null
    }
    sessionSnapshot=next
    return sessionEpoch
  },
  getAccess:  (): string | null => localStorage.getItem(ACCESS_KEY),
  getRefresh: (): string | null => localStorage.getItem(REFRESH_KEY),

  getUser: (): StoredUser | null => {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null')
    } catch {
      return null
    }
  },

  /** Store tokens (and optionally the user object) after login / signup / refresh. */
  set: (access: string, refresh: string, user?: StoredUser) => {
    tokenStore.getSessionEpoch()
    sessionEpoch++
    if(user&&user.id!==tokenStore.getUser()?.id)clearCinematicDrafts()
    if(access!==tokenStore.getAccess()||(user&&user.id!==verifiedSession?.owner))verifiedSession=null
    localStorage.setItem(ACCESS_KEY, access)
    localStorage.setItem(REFRESH_KEY, refresh)
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
    sessionSnapshot=snapshot()
  },

  /** Only a refresh response from this session may preserve in-flight requests. */
  rotate:(access:string,refresh:string,epoch:number):boolean=>{
    if(tokenStore.getSessionEpoch()!==epoch)return false
    const owner=verifiedSession?.owner
    localStorage.setItem(ACCESS_KEY,access)
    localStorage.setItem(REFRESH_KEY,refresh)
    verifiedSession=owner?{owner,access}:null
    sessionSnapshot=snapshot()
    return true
  },
  /** Update only the cached user object (e.g. after /api/auth/me). */
  setUser: (user: StoredUser) => {
    tokenStore.getSessionEpoch()
    if(user.id!==tokenStore.getUser()?.id)sessionEpoch++
    if(user.id!==verifiedSession?.owner)verifiedSession=null
    clearCinematicDrafts(user.id===tokenStore.getUser()?.id?user.id:undefined)
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    sessionSnapshot=snapshot()
  },

  /** Clear everything - called on logout or after a failed refresh. */
  clear: () => {
    sessionEpoch++
    verifiedSession=null
    if(!clearCinematicDrafts())window.alert("Browser draft copies could not be cleared. Close this tab and clear this site's browser data before sharing this browser.")
    localStorage.removeItem(ACCESS_KEY)
    localStorage.removeItem(REFRESH_KEY)
    localStorage.removeItem(USER_KEY)
    sessionSnapshot=snapshot()
  },

  /** Returns true if an access token is present (doesn't validate expiry). */
  hasToken: (): boolean => Boolean(localStorage.getItem(ACCESS_KEY)),
  isSessionKey: (key:string|null):boolean => key===null||[ACCESS_KEY,REFRESH_KEY,USER_KEY].includes(key),
  verifyOwner: (owner:string,access:string) => {
    if(owner===tokenStore.getUser()?.id&&access===tokenStore.getAccess())verifiedSession={owner,access}
  },
  isOwnerVerified: (owner:string):boolean => verifiedSession?.owner===owner&&verifiedSession.access===tokenStore.getAccess(),
}
