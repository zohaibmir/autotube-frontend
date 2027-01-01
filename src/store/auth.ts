import { create } from 'zustand'
import { tokenStore, StoredUser } from '@lib/tokenStore'
import { User } from '@/types/api'
import apiClient from '@api/client'
import { useCreateStore } from '@store/create'
import type { PurchaseIntent } from '@lib/purchaseIntent'

interface AuthStore {
  user: User | null
  verifiedUserId: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  completeEntraLogin: (accessToken: string, refreshToken: string) => Promise<void>
  signup: (email: string, password: string, name?: string, purchase?: PurchaseIntent, campaign?: string) => Promise<{ confirmEmail: boolean }>
  forgotPassword: (email: string) => Promise<void>
  resetPassword: (accessToken: string, newPassword: string) => Promise<void>
  /** Confirms the address from the emailed link and signs the user in. */
  verifyEmail: (token: string) => Promise<void>
  resendVerification: (email: string) => Promise<void>
  /** Signs every other session out; this one gets fresh tokens. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>
  logout: () => Promise<void>
  /** Rehydrate store from localStorage + optionally verify with /api/auth/me */
  syncSession: () => Promise<void>
}

function _toUser(u: any, fallback?: Partial<User>): User {
  return {
    id: u.id ?? u.user_id ?? '',
    email: u.email ?? '',
    name: u.name ?? u.display_name ?? u.email ?? '',
    plan: u.plan ?? fallback?.plan ?? 'free',
    created_at: u.created_at ?? fallback?.created_at ?? new Date().toISOString(),
    role: u.role ?? fallback?.role ?? 'user',
  } as User
}

/**
 * Fetch the authoritative role/plan from /api/auth/me and update the store +
 * cached user. Login/signup responses only return {id, email, name} - without
 * this, a freshly logged-in super_admin/unlimited user would be stuck showing
 * as role='user'/plan='free' until a full page reload re-ran syncSession().
 */
async function _refreshFromMe(set: (partial: Partial<AuthStore>) => void, fallback?: Partial<User>) {
  const requestOwner=tokenStore.getUser()?.id
  try {
    const { data } = await apiClient.get('/api/auth/me')
    if(typeof data?.user_id!=='string'||!data.user_id.trim())throw new Error('Invalid session verification response')
    const user = _toUser({
      id: data.user_id, email: data.email, name: data.email, plan: data.plan, role: data.role,
    }, fallback)
    const access=tokenStore.getAccess()
    if(!access||tokenStore.getUser()?.id!==requestOwner)return
    useCreateStore.getState().setOwner(user.id)
    tokenStore.setUser(user as StoredUser)
    tokenStore.verifyOwner(user.id,access)
    set({ user, verifiedUserId:user.id })
  } catch {
    // Best effort - keep whatever user state was already set from login/signup.
    console.warn('Unable to verify current account details. Retry session verification before opening private browser drafts.')
  }
}

/** Store a session from any endpoint that returns {access_token, refresh_token, user}. */
async function _startSession(set: (partial: Partial<AuthStore>) => void, data: any, fallback?: Partial<User>) {
  const user = _toUser(data.user, fallback)
  useCreateStore.getState().reset()
  useCreateStore.getState().setOwner(user.id)
  tokenStore.set(data.access_token, data.refresh_token, user as StoredUser)
  tokenStore.verifyOwner(user.id,data.access_token)
  set({ user, verifiedUserId:user.id })
  await _refreshFromMe(set, { created_at: user.created_at, ...fallback })
}

export const useAuthStore = create<AuthStore>((set) => ({
  user: null,
  verifiedUserId: null,
  isLoading: false,

  login: async (email, password) => {
    set({ isLoading: true })
    try {
      const { data } = await apiClient.post('/api/auth/login', { email, password })
      await _startSession(set, data)
    } finally {
      set({ isLoading: false })
    }
  },

  completeEntraLogin: async (accessToken, refreshToken) => {
    set({ isLoading: true, verifiedUserId:null })
    try {
      tokenStore.set(accessToken, refreshToken)
      await _refreshFromMe(set)
    } catch (error) {
      tokenStore.clear()
      throw error
    } finally {
      set({ isLoading: false })
    }
  },

  signup: async (email, password, name, purchase, campaign) => {
    set({ isLoading: true })
    try {
      const { data } = await apiClient.post('/api/auth/signup', {
        email, password, name, purchase, ...(campaign ? {campaign, campaign_consent:true} : {}),
      })
      if (data.access_token) await _startSession(set, data, { plan: 'free' })
      return { confirmEmail: data.confirm_email ?? false }
    } finally {
      set({ isLoading: false })
    }
  },

  // Password recovery.
  //
  // `forgot-password` always resolves, even for an address with no account --
  // the backend does the same, so that neither the API nor the UI can be used
  // to discover which emails are registered.
  forgotPassword: async (email) => {
    await apiClient.post('/api/auth/forgot-password', { email })
  },

  // Completes a reset using the token in the emailed link's fragment.
  // No user id is involved: the token is the proof of identity.
  resetPassword: async (accessToken, newPassword) => {
    await apiClient.post('/api/auth/reset-password', {
      access_token: accessToken,
      new_password: newPassword,
    })
  },

  verifyEmail: async (token) => {
    set({ isLoading: true })
    try {
      const { data } = await apiClient.post('/api/auth/verify-email', { token })
      await _startSession(set, data)
    } finally {
      set({ isLoading: false })
    }
  },

  // Always resolves, like forgot-password: the answer must not reveal who has an account.
  resendVerification: async (email) => {
    await apiClient.post('/api/auth/resend-verification', { email })
  },

  changePassword: async (currentPassword, newPassword) => {
    const { data } = await apiClient.post('/api/auth/change-password', {
      current_password: currentPassword,
      new_password: newPassword,
    })
    if (data.access_token) {
      const owner=tokenStore.getUser()?.id
      const verified=!!owner&&tokenStore.isOwnerVerified(owner)
      tokenStore.set(data.access_token, data.refresh_token)
      if(owner&&verified)tokenStore.verifyOwner(owner,data.access_token)
    }
  },

  logout: async () => {
    try { await apiClient.post('/api/auth/logout') } catch { /* best effort */ }
    useCreateStore.getState().reset()
    tokenStore.clear()
    set({ user: null, verifiedUserId:null })
  },

  syncSession: async () => {
    set({verifiedUserId:null})
    const stored = tokenStore.getUser()
    if (!tokenStore.hasToken()) {
      tokenStore.clear()
      useCreateStore.getState().reset()
      set({ user:null })
      return
    }
    // Rehydrate immediately from cache, then silently verify with /api/auth/me
    if (stored) {
      const user = _toUser(stored)
      useCreateStore.getState().setOwner(user.id)
      set({ user })
    }
    await _refreshFromMe(set, { created_at: stored?.created_at })
  },
}))
