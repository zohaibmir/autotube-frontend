import { useAuthStore } from '@store/auth'
import { readConsent } from './consent'
import { tokenStore } from './tokenStore'

type Milestone = 'topic_chosen' | 'script_accepted' | 'queued' | 'submitted' |
  'story_edited' | 'frame_approved' | 'take_selected' | 'preview_played' | 'download_clicked'

const endpoint = (import.meta.env.VITE_API_URL || 'http://localhost:8080') + '/api/analytics/product-activity'
const observed = new Set<Milestone>()
let scope = ''

// No event queue, persistent tracking identifiers, customer text or API retry interceptors.
// A failed analytics request must never log someone out or block their project.
export function milestone(name: Milestone) {
  try {
    if (readConsent()?.product !== 'granted') return
    const user = tokenStore.getUser()
    const token = tokenStore.getAccess()
    if (!user?.id || user.id !== useAuthStore.getState().user?.id || !token || ['admin','super_admin','system'].includes(user.role ?? '')) return
    const key = user.id + '/' + new Date().toISOString().slice(0,10)
    if (key !== scope) {
      observed.clear()
      scope = key
    }
    if (observed.has(name)) return
    observed.add(name)
    void fetch(endpoint, {
      method: 'POST', headers: {Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
      body: JSON.stringify({name, version:3, consent:true}), referrerPolicy:'no-referrer',
      credentials:'omit', redirect:'error', signal:AbortSignal.timeout(5000),
    }).catch(() => undefined)
  } catch { /* Optional measurement is best effort. */ }
}

export async function eraseActivity(accountId: string) {
  const token = tokenStore.getAccess()
  if (!accountId || accountId !== tokenStore.getUser()?.id || !token) throw Error('Sign in to delete activity')
  const response = await fetch(endpoint, {
    method:'DELETE', headers:{Authorization:'Bearer ' + token}, referrerPolicy:'no-referrer',
    credentials:'omit', redirect:'error', signal:AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('Could not delete activity')
  observed.clear()
}
