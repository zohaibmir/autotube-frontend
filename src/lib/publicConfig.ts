export const CONFIG_EVENT = 'plotfinch:public-config'
export let measurementId: string | null = null

// Fetch only public settings. Never send a session, page URL or referral parameters.
export function startPublicConfig() {
  const base = (import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/$/, '')
  let loading = false
  async function refresh() {
    if (loading) return
    loading = true
    let next = ''
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 3000)
    try {
      const response = await fetch(base + '/api/public/config', {
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        redirect: 'error', signal: controller.signal,
      })
      if (response.ok) {
        const id = (await response.json()).ga4MeasurementId
        if (typeof id === 'string' && /^G-[A-Z0-9]{6,20}$/.test(id)) next = id
      }
    } catch { /* Missing or unreachable settings leave measurement off. */ }
    finally {
      clearTimeout(timeout)
      loading = false
    }
    if (next === measurementId) return
    measurementId = next
    window.dispatchEvent(new Event(CONFIG_EVENT))
  }
  void refresh()
  window.setInterval(() => { if (!document.hidden) void refresh() }, 60_000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh() })
  window.addEventListener('pageshow', event => { if (event.persisted) void refresh() })
}
