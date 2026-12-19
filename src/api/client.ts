import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios'
import { tokenStore } from '@lib/tokenStore'
import { entraAuthEnabled, refreshEntraToken } from '@lib/entraAuth'

// FastAPI routers include /api/ in their own prefix, so baseURL is the bare host.
// VITE_API_URL should be set to e.g. http://localhost:8080 (no trailing /api)
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080'

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
})

// ── Request interceptor: attach stored JWT ────────────────────────────────────
apiClient.interceptors.request.use(
  (config) => {
    const token = tokenStore.getAccess()
    if (token) config.headers.Authorization = `Bearer ${token}`
    return config
  },
  (error) => Promise.reject(error)
)

// ── Response interceptor: silent token refresh on 401 ────────────────────────
let _refreshing = false
let _waitQueue: Array<(token: string | null) => void> = []

function _drainQueue(token: string | null) {
  _waitQueue.forEach((cb) => cb(token))
  _waitQueue = []
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    // ── W8: structured 402 = insufficient credits ───────────────────────────
    // The backend gates renders with a structured body:
    //   { detail: { code: 'insufficient_credits', cost_credits, credits_remaining, … } }
    // Dispatch a global event that DashboardLayout turns into an upgrade banner.
    // The error is still rejected so the caller's inline handling also runs.
    if (error.response?.status === 402) {
      const detail = error.response?.data?.detail
      if (detail && typeof detail === 'object' && (detail as any).code === 'insufficient_credits') {
        window.dispatchEvent(new CustomEvent('credits:insufficient', { detail }))
      }
    }

    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean }
    // Credential endpoints return 401 for bad input — not an expired session.
    // Let the caller show the error instead of refreshing/redirecting.
    const isAuthEndpoint = /\/api\/auth\/(login|signup|refresh)/.test(original?.url ?? '')
    if (error.response?.status !== 401 || original._retry || isAuthEndpoint) {
      return Promise.reject(error)
    }

    const refreshToken = tokenStore.getRefresh()
    if (!refreshToken) {
      tokenStore.clear()
      window.location.href = '/login'
      return Promise.reject(error)
    }

    if (_refreshing) {
      // Queue this request until the in-flight refresh completes
      return new Promise((resolve, reject) => {
        _waitQueue.push((newToken) => {
          if (!newToken) return reject(error)
          original._retry = true
          original.headers.Authorization = `Bearer ${newToken}`
          resolve(apiClient(original))
        })
      })
    }

    original._retry = true
    _refreshing = true

    try {
      const data = entraAuthEnabled()
        ? await refreshEntraToken(refreshToken)
        : (await axios.post(`${API_BASE_URL}/api/auth/refresh`, {
          refresh_token: refreshToken,
        })).data
      if (!data) throw new Error('Token refresh failed')
      tokenStore.set(data.access_token, data.refresh_token)
      _drainQueue(data.access_token)
      original.headers.Authorization = `Bearer ${data.access_token}`
      return apiClient(original)
    } catch {
      tokenStore.clear()
      _drainQueue(null)
      window.location.href = '/login'
      return Promise.reject(error)
    } finally {
      _refreshing = false
    }
  }
)

export default apiClient
