import { useAuthStore } from '@store/auth'
import { readConsent } from './consent'
import { tokenStore } from './tokenStore'

type Milestone = 'result_played' | 'result_downloaded' | 'kids_title_edited' | 'kids_story_requested' | 'kids_render_requested' |
  'clip_editor_opened' | 'clip_saved' | 'clip_download_clicked' |
  'queue_form_opened' | 'queue_topic_added' | 'queue_run_requested' |
  'calendar_form_opened' | 'calendar_topic_added' | 'calendar_rescheduled' |
  'topic_chosen' | 'script_accepted' | 'queued' | 'submitted' |
  'story_edited' | 'frame_approved' | 'take_selected' | 'preview_played' | 'download_clicked'

const endpoint = (import.meta.env.VITE_API_URL || 'http://localhost:8080') + '/api/analytics/product-activity'
type Attempt = { state: 'pending' | 'confirmed' } | { state: 'failed'; retryAt: number; delay: number }
const attempts = new Map<Milestone, Attempt>()
let scope = ''
const epochs = new Map<string, number>()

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
      attempts.clear()
      scope = key
    }
    const previous = attempts.get(name)
    if (previous && (previous.state !== 'failed' || previous.retryAt > Date.now())) return
    const attempt: Attempt = {state: 'pending'}
    attempts.set(name, attempt)
    // Only a new interaction can retry. A keystroke must not start a request storm.
    const delay = previous ? Math.min(previous.delay * 2, 60_000) : 2_000
    void (async () => {
      let confirmed = false
      let wait = delay
      try {
        const response = await fetch(endpoint, {
          method: 'POST', headers: {Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
          body: JSON.stringify({name, version:3, consent:true, epoch:epochs.get(user.id)}), referrerPolicy:'no-referrer',
          credentials:'omit', redirect:'error', signal:AbortSignal.timeout(5000),
        })
        confirmed = response.status === 204
        if (response.status === 409) {
          // A deletion invalidated this request. Never replay it with fresh permission.
          const epoch = (await response.json()).detail?.epoch
          if (Number.isSafeInteger(epoch) && epoch > (epochs.get(user.id) ?? 0)) {
            epochs.set(user.id, epoch)
            wait = 0
          }
        }
        if (response.status === 429) {
          const retry = response.headers.get('Retry-After')
          const ms = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry ?? '') - Date.now()
          wait = Math.max(delay, Number.isFinite(ms) ? ms : 60_000)
        }
      } catch {
        // Timeouts and offline requests remain eligible on the next interaction.
      } finally {
        // Ignore late responses after account changes, day rollover or history deletion.
        if (attempts.get(name) === attempt) {
          attempts.set(name, confirmed ? {state:'confirmed'} : {state:'failed', retryAt:Date.now() + wait, delay})
        }
      }
    })()
  } catch { /* Optional measurement is best effort. */ }
}

export async function eraseActivity(accountId: string) {
  const token = tokenStore.getAccess()
  if (!accountId || accountId !== tokenStore.getUser()?.id || !token) throw Error('Sign in to delete activity')
  const prior = epochs.get(accountId) ?? 0
  const response = await fetch(endpoint, {
    method:'DELETE', headers:{Authorization:'Bearer ' + token}, referrerPolicy:'no-referrer',
    credentials:'omit', redirect:'error', signal:AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('Could not delete activity')
  epochs.set(accountId, Math.max(prior + 1, epochs.get(accountId) ?? 0))
  if (scope.startsWith(accountId + '/')) attempts.clear()
}

// A seek, poster load or pressing Play alone cannot establish that frames played.
export function observePlayback(event: {currentTarget: HTMLVideoElement}) {
  const video = event.currentTarget
  if (video.autoplay || document.visibilityState !== 'visible' || !video.videoWidth) return
  for (let i = 0; i < video.played.length; i++) {
    if (video.played.end(i) - video.played.start(i) >= 1) {
      milestone('result_played')
      return
    }
  }
}
