import apiClient from './client'
import { tokenStore } from '@lib/tokenStore'
import { Job, Channel, ProviderReadiness, YouTubeProcessingStatus, JobPublication, JobPublicationAsset } from '@/types/api'

// ── Analytics AI contracts (R1) ───────────────────────────────────────────────
//
// These mirror what `analytics_ai.py` returns. They are **declared** rather than inferred, which is the
// whole point: the previous mismatch between these two files was invisible to the compiler and rendered
// every insight card as raw JSON while leaving the weekly digest permanently empty. With types, changing
// one side without the other is a build error.

/** Three states the UI must not merge. `insufficient_data` is not a failure, and neither is a
 *  legitimately-empty result — but `error` is, and all three used to read as "sync from YouTube first". */
export type AiStatus = 'ok' | 'insufficient_data' | 'error'

/** One insight card. `analytics_ai.generate_insights_summary` builds exactly these keys. */
export interface InsightCard {
  /** Pattern name — this is the card heading. */
  title: string
  metric?: string
  effect?: string
  /** 0–1. */
  confidence?: number
  icon?: string
}

/** A recommended next step. Returned as a **top-level list**, not attached to a card. */
export interface InsightAction {
  action: string
  /** 0-based, lower is more important. */
  priority?: number
  status?: string
  evidence?: string
  confidence?: number
}

export interface InsightsResponse {
  /** Absent only from a backend older than this change; treat as 'ok'. */
  status?: AiStatus
  insights: InsightCard[]
  actions?: InsightAction[]
  summary?: string
  confidence?: number
  generated_at?: string
  /** Present when `status === 'error'`. */
  error?: string
  /** Present when `status === 'insufficient_data'`; `summary` carries the same text. */
  message?: string
}

/** A raw pattern as the model returns it, before `generate_insights_summary` maps it into a card.
 *  The digest returns these **unmapped** (no `title`, no `icon`), which is why the panel must read
 *  `name` rather than the card's `title`. */
export interface InsightPattern {
  name?: string
  metric?: string
  effect?: string
  confidence?: number
}

export interface DigestResponse {
  status?: AiStatus
  channel?: string
  period?: string
  generated_at?: string
  subject?: string
  top_patterns?: InsightPattern[]
  action_items?: string[]
  /** Prose summary. */
  insights?: string
  confidence?: number
  error?: string
  message?: string
}

const _apiBase = () => import.meta.env.VITE_API_URL ?? 'http://localhost:8080'
const _authFetch = (url: string, init: RequestInit) => {
  const token = tokenStore.getAccess()
  return fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })
}

// The effective-configuration quote (R7). Field names and their meaning are pinned server-side in
// `core/quote.py`; this mirrors `PipelineQuoteResponse`.
export interface JobQuote {
  version: number
  issued_at: number
  expires_at: number
  outputs: {
    format?: string
    shorts_count?: number
    shorts_mode?: string
    output_count?: number
    visual_source?: string
    languages?: string[]
    target_languages?: string[]
    duration_hint?: string | null
  }
  pricing: {
    /** `fixed` = the credits below are what will be charged. `measured` = they are a floor. */
    mode: 'fixed' | 'measured'
    /** The recipe the charge will use; `null` for a measured job. */
    recipe: string | null
    credits: number
    credits_remaining: number | null
    /** Allowance plus purchased credits. Distinct from `credits_remaining`, which is null both for a
     *  never-seeded account and for an unmetered one. */
    credits_total: number | null
    /** False when the balance read reported failure. It does not raise, so this flag is the only signal. */
    balance_known: boolean
    /** **The credit gate's own answer**, not a comparison done here. `null` means the gate could not be
     *  asked — render that as "checked when you start", never as "yes". */
    affordable: boolean | null
    reservation: string
    provider_cost_usd: number | null
    /** False means the cost is not knowable yet — do not print a figure. */
    provider_cost_known: boolean
  }
  funding: Array<{
    operation: string
    service: string
    model: string | null
    /** `user_key` = the creator's own invoice; `platform` = included; `free` = no key, no cost. */
    source: 'user_key' | 'platform' | 'free' | 'unavailable'
    usable: boolean
  }>
  readiness: {
    ok: boolean
    blockers: Array<{ error?: string; error_code?: string; channel?: string }>
    channel: string | null
  }
  publishing: {
    mode: string | null
    channel: string | null
    render_ready: boolean
  }
}

// Route paths mirror the FastAPI router prefixes (which already include /api/)
export const jobsApi = {
  publication: async (jobId: string): Promise<JobPublication> =>
    (await apiClient.get<JobPublication>(`/api/pipeline/jobs/${encodeURIComponent(jobId)}/publication`)).data,
  publishAsset: async (jobId: string, payload: {
    asset_key: string; channel_slug: string; privacy_status: 'public' | 'unlisted' | 'private'
  }): Promise<JobPublicationAsset & { warnings: string[] }> =>
    (await apiClient.post(`/api/pipeline/jobs/${encodeURIComponent(jobId)}/publish`, payload)).data,
  reconcileAsset: async (jobId: string, assetKey: string, youtubeId: string): Promise<JobPublicationAsset & { warnings: string[] }> =>
    (await apiClient.post(`/api/pipeline/jobs/${encodeURIComponent(jobId)}/publication/reconcile`,
      { asset_key: assetKey, youtube_id: youtubeId })).data,
  youtubeStatus: async (jobId: string, shortIndex?: number): Promise<YouTubeProcessingStatus> => {
    const response = await apiClient.get<YouTubeProcessingStatus>(
      `/api/pipeline/jobs/${encodeURIComponent(jobId)}/youtube-status`,
      { params: shortIndex === undefined ? undefined : { short_index: shortIndex } },
    )
    return response.data
  },
  // GET /api/pipeline/jobs
  list: async (params?: { search?: string; status?: string }) => {
    const response = await apiClient.get<{ ok: boolean; jobs: Job[] }>('/api/pipeline/jobs', {
      params: { ...params, limit: 100 },
    })
    return response.data.jobs ?? []
  },
  listPage: async (params?: {
    search?: string
    status?: string
    channel_slug?: string
    limit?: number
    offset?: number
  }): Promise<{ jobs: Job[]; total: number; limit: number; offset: number }> => {
    const response = await apiClient.get<{
      ok: boolean
      jobs: Job[]
      total: number
      limit: number
      offset: number
    }>('/api/pipeline/jobs', { params })
    return {
      jobs: response.data.jobs ?? [],
      total: response.data.total ?? response.data.jobs?.length ?? 0,
      limit: response.data.limit ?? params?.limit ?? 25,
      offset: response.data.offset ?? params?.offset ?? 0,
    }
  },
  dashboard: async (): Promise<{
    total: number
    done: number
    failed: number
    running: number
    uploaded: number
    preview?: { job_id: string; status: string } | null
    recent: Job[]
  }> => {
    const response = await apiClient.get('/api/pipeline/dashboard', {
      params: { recent_limit: 5 },
    })
    return response.data
  },

  get: async (jobId: string): Promise<Job | undefined> => {
    const response = await apiClient.get<{ ok: boolean; job?: Job }>(
      `/api/pipeline/jobs/${encodeURIComponent(jobId)}`,
    )
    return response.data.job
  },
  previewUrl: async (jobId: string): Promise<string> => {
    const { data } = await apiClient.post<{ url: string }>(
      `/api/pipeline/jobs/${encodeURIComponent(jobId)}/preview-url`,
    )
    return apiClient.getUri({ url: data.url })
  },
  companionPreviewUrl: async (jobId: string, index: number): Promise<string> => {
    const { data } = await apiClient.post<{ url: string }>(
      `/api/pipeline/jobs/${encodeURIComponent(jobId)}/companion-shorts/${index}/preview-url`,
    )
    return apiClient.getUri({ url: data.url })
  },
  cover: async (jobId: string): Promise<string | null> => {
    const response = await apiClient.get<{ ok: boolean; thumbnail_data_url: string | null }>(
      `/api/pipeline/jobs/${encodeURIComponent(jobId)}/cover`,
    )
    return response.data.thumbnail_data_url
  },

  // GET /api/pipeline/status (single active job state)
  getStatus: async () => {
    const response = await apiClient.get('/api/pipeline/status')
    return response.data
  },

  // POST /api/pipeline/run
  create: async (config: Record<string, any>) => {
    const response = await apiClient.post('/api/pipeline/run', config)
    return response.data
  },

  // POST /api/pipeline/quote — the effective-configuration quote (R7). Lives on jobsApi with the other
  // /api/pipeline/* routes.
  //
  // Everything the submit screen needs to describe a job honestly, computed server-side from the same
  // decision the credit gate and the completion charge use. `pricing.mode === 'measured'` means the job has
  // no fixed price (an animated channel's clip count is not known until the script exists), so
  // `pricing.credits` is a *floor* — render it as "from N credits", never as a total.
  //
  // `pricing.affordable` is `null` when the balance could not be read, which is not the same as `true`.
  quote: async (config: Record<string, unknown>): Promise<JobQuote> => {
    const response = await apiClient.post<JobQuote>('/api/pipeline/quote', config)
    return response.data
  },

  // POST /api/pipeline/run (alias used by Create flow SubmitPage)
  run: async (config: {
    topic: string
    channel_slug?: string
    content_type?: string
    scriptText?: string
    seoTitle?: string
    seoDescription?: string
    seoTags?: string
    thumbDataUrl?: string
    [key: string]: unknown
  }) => {
    const response = await apiClient.post('/api/pipeline/run', config)
    return response.data
  },

  // POST /api/pipeline/jobs/action { job_id, action: cancel | retry | resume-from-merge }
  // POST /api/pipeline/jobs/delete — remove job RECORDS only (never videos, never running jobs).
  deleteMany: async (jobIds: string[]) => {
    const response = await apiClient.post('/api/pipeline/jobs/delete', { job_ids: jobIds })
    return response.data as {
      ok: boolean
      deleted: number
      deleted_ids: string[]
      skipped: Array<{ job_id: string; reason: string }>
    }
  },

  action: async (jobId: string, action: 'cancel' | 'retry' | 'resume-from-merge') => {
    if (action === 'cancel') {
      // Cancel a SPECIFIC job by ID via the kill endpoint (marks the persisted
      // .jobs/*.json record as killed) instead of the old global /cancel call,
      // which only reset an in-memory singleton unrelated to this job_id and
      // never touched the job's actual persisted status.
      // NOTE: this still cannot forcibly stop the in-process background thread
      // doing the actual work (script/TTS/render) - see IMPROVEMENTS.md §1 B8.
      const response = await apiClient.post(`/api/pipeline/kill/${jobId}`)
      return response.data
    }
    // retry → 'rerun', resume-from-merge → 'continue'
    const apiAction = action === 'retry' ? 'rerun' : 'continue'
    const response = await apiClient.post('/api/pipeline/jobs/action', { job_id: jobId, action: apiAction })
    return response.data
  },

  // POST /api/pipeline/cancel
  cancel: async () => {
    const response = await apiClient.post('/api/pipeline/cancel')
    return response.data
  },

  // GET /api/pipeline/lock-status
  lockStatus: async () => {
    const r = await apiClient.get('/api/pipeline/lock-status')
    return r.data
  },

  // POST /api/pipeline/upload - publish the currently-ready pipeline video to YouTube.
  // job_id lets the backend recover the video's file paths from disk (runs/<job_id>/)
  // when the in-memory pipeline singleton no longer matches this job - e.g. after a
  // server restart, or once a later run has reset it.
  upload: async (payload: { channel_slug?: string; privacy_status?: 'public' | 'unlisted' | 'private'; job_id?: string }) => {
    const response = await apiClient.post('/api/pipeline/upload', payload)
    return response.data
  },
}

export const channelsApi = {
  // GET /api/channels[?all=true]
  // Scoped to the caller's own channels by default -- for admins too. `all` is the explicit
  // deployment-wide view an admin can ask for (the Admin page's job filter uses it); the server ignores
  // it for everyone else.
  list: async (all = false, strategy = false) => {
    const params = {
      ...(all ? { all: true } : {}),
      ...(strategy ? { strategy: true } : {}),
    }
    const response = await apiClient.get<{ ok: boolean; channels: Channel[]; scope?: string }>(
      '/api/channels',
      Object.keys(params).length ? { params } : undefined,
    )
    return response.data.channels ?? []
  },

  // POST /api/channels/add  { name } → { ok, slug, channel_id } (local) or
  // { ok, requires_oauth: true, oauth_url } (hosted - open in a popup)
  add: async (name: string) => {
    const response = await apiClient.post('/api/channels/add', { name })
    return response.data
  },

  // POST /api/channels/{slug}/reset-auth - same dual local/hosted-OAuth response shape as `add`
  resetAuth: async (slug: string) => {
    const response = await apiClient.post(`/api/channels/${slug}/reset-auth`)
    return response.data
  },

  // DELETE /api/channels/{slug} - removes the channel for the calling account. The server allows an admin
  // to remove any channel (the listing is unfiltered for them), which is how a stale or foreign entry is
  // cleaned up without touching the database by hand.
  remove: async (slug: string): Promise<{ ok: boolean }> => {
    const response = await apiClient.delete(`/api/channels/${encodeURIComponent(slug)}`)
    return response.data
  },

  // POST /api/channels/refresh-tokens
  refreshTokens: async () => {
    const response = await apiClient.post('/api/channels/refresh-tokens')
    return response.data
  },

  // POST /api/channels/default  { slug }
  setDefault: async (slug: string) => {
    const response = await apiClient.post('/api/channels/default', { slug })
    return response.data
  },

  // GET /api/channels/oauth-diagnostics
  oauthDiagnostics: async () => {
    const r = await apiClient.get('/api/channels/oauth-diagnostics')
    return r.data
  },
}

// One script model the account can pick (PRICING_STRATEGY.md §6.11).
export interface ScriptModelChoice {
  model: string
  label: string
  provider: 'anthropic' | 'openai' | 'gemini' | string
  tier: 'standard' | 'premium' | string
  input_usd_per_mtok: number | null
  output_usd_per_mtok: number | null
  // 'byok' (your key), 'platform' (our key, billed in credits) or null (nobody can pay -> falls back).
  funded_by?: 'byok' | 'platform' | null
  // Credits a long-form episode costs on top of the plan price (negative = saves credits).
  credits_delta_longform: number
}

export interface ScriptModelState {
  allowed: boolean
  selected: string | null
  effective: string
  effective_provider: string | null
  fallback: string | null
  ignored: string | null
  system_default: string
  choices: ScriptModelChoice[]
}

export const settingsApi = {
  getMusicProvider: async () => {
    const response = await apiClient.get<{ provider: 'elevenlabs' | 'suno' }>('/api/settings/music-provider')
    return response.data
  },
  putMusicProvider: async (provider: 'elevenlabs' | 'suno') => {
    const response = await apiClient.put<{ provider: 'elevenlabs' | 'suno' }>('/api/settings/music-provider', { provider })
    return response.data
  },
  getScriptModel: async () => {
    const response = await apiClient.get<ScriptModelState>('/api/settings/script-model')
    return response.data
  },
  // An empty model clears the choice and follows the system default.
  putScriptModel: async (model: string) => {
    const response = await apiClient.put<ScriptModelState>('/api/settings/script-model', { model })
    return response.data
  },
  getApiKeys: async () => {
    const response = await apiClient.get('/api/settings/api-keys')
    return response.data
  },
  createApiKey: async (name: string) => {
    const response = await apiClient.post('/api/settings/api-keys', { name })
    return response.data
  },
  deleteApiKey: async (keyId: string) => {
    const response = await apiClient.delete(`/api/settings/api-keys/${keyId}`)
    return response.data
  },
}

// ── Topic Queue ──────────────────────────────────────────────────────────────
export const queueApi = {
  page: async (params: { channelSlug?: string; q?: string; limit: number; offset: number }) => {
    const response = await apiClient.get<{ ok: boolean; items: any[]; total: number }>('/api/queue/pending', {
      params: {
        ...(params.channelSlug ? { channel_slug: params.channelSlug } : {}),
        ...(params.q ? { q: params.q } : {}),
        limit: params.limit,
        offset: params.offset,
      },
    })
    if (!Array.isArray(response.data.items) || !Number.isInteger(response.data.total) || response.data.total < 0) {
      throw new Error('Queue pagination is unavailable. Restart or update the API and try again.')
    }
    return response.data
  },

  // GET /api/queue/pending?channel_slug=
  list: async (channelSlug?: string) => {
    const response = await apiClient.get<{ ok: boolean; items: any[] }>('/api/queue/pending', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data.items ?? []
  },

  // POST /api/queue/add  { topic, channel_slug?, scheduled_date?, content_type?, payload?, dedupe? }
  add: async (topic: string, channelSlug?: string, scheduledDate?: string, contentType?: string, payload?: Record<string, unknown>, dedupe = true, exactPublish = false) => {
    // `scheduled` is a timestamptz. A bare "2026-10-18" is read as 00:00 UTC, which is the evening of the
    // 17th west of Greenwich and put the topic on the wrong calendar day. Anchor a bare date to local
    // noon instead; a full ISO instant is passed through untouched.
    const scheduled = scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)
      ? new Date(`${scheduledDate}T12:00:00`).toISOString()
      : (scheduledDate ?? null)
    const response = await apiClient.post('/api/queue/add', {
      topic,
      channel_slug: channelSlug ?? null,
      scheduled_date: scheduled,
      content_type: contentType ?? null,
      payload: payload ?? null,
      dedupe,
      ...(exactPublish ? { exact_publish: true } : {}),
    })
    return response.data
  },

  // POST /api/queue/bulk-add
  bulkAdd: async (
    topics: string[],
    channelSlug?: string,
    contentType?: string,
    payload?: Record<string, unknown>,
    dedupe = true,
  ) => {
    const response = await apiClient.post('/api/queue/bulk-add', {
      topics,
      channel_slug: channelSlug ?? null,
      content_type: contentType ?? null,
      payload: payload ?? null,
      dedupe,
    })
    return response.data
  },

  // DELETE /api/queue/delete/:id
  remove: async (id: string | number) => {
    const response = await apiClient.delete(`/api/queue/delete/${id}`)
    return response.data
  },

  updateCompanionShorts: async (id: number, count: number, mode: 'separate' | 'extract', longDurationMinutes?: number) => {
    const response = await apiClient.patch(`/api/queue/${id}/companion-shorts`, { shorts_count: count, shorts_mode: mode, long_duration_minutes: longDurationMinutes })
    return response.data
  },

  retryFailed: async (id: string | number) => {
    const response = await apiClient.post(`/api/queue/history/${id}/retry`)
    return response.data
  },

  // POST /api/queue/reorder  { ordered_ids: number[] }
  reorder: async (ids: number[], preservePositions = false) => {
    const response = await apiClient.post('/api/queue/reorder', { ordered_ids: ids, preserve_positions: preservePositions })
    return response.data
  },

  // GET /api/queue/history?channel_slug=&status=&q=&limit=&offset=
  history: async (params?: { channelSlug?: string; status?: string; q?: string; limit?: number; offset?: number }) => {
    const response = await apiClient.get<{ ok: boolean; items: any[]; total?: number }>('/api/queue/history', {
      params: {
        ...(params?.channelSlug ? { channel_slug: params.channelSlug } : {}),
        ...(params?.status ? { status: params.status } : {}),
        ...(params?.q ? { q: params.q } : {}),
        ...(params?.limit ? { limit: params.limit } : {}),
        ...(params?.offset ? { offset: params.offset } : {}),
      },
    })
    return response.data
  },

  // DELETE /api/queue/history/:id
  deleteHistory: async (id: string | number) => {
    const response = await apiClient.delete(`/api/queue/history/${id}`)
    return response.data
  },

  // DELETE /api/queue/history?channel_slug=&status=
  clearHistory: async (params?: { channelSlug?: string; status?: string }) => {
    const response = await apiClient.delete('/api/queue/history', {
      params: {
        ...(params?.channelSlug ? { channel_slug: params.channelSlug } : {}),
        ...(params?.status ? { status: params.status } : {}),
      },
    })
    return response.data
  },
}

// ── Voice API ─────────────────────────────────────────────────────────────────

export type VoiceEntry = {
  id: string
  name: string
  locale?: string
  gender?: 'male' | 'female' | null
  desc?: string | null
  lang?: string
  region?: string
  accent?: string
  multilingual?: boolean
}

export type VoiceGroup = {
  id: string
  label: string
  voices: VoiceEntry[]
}

export type VoiceListResponse = {
  ok: boolean
  groups: VoiceGroup[]
  elevenlabs_configured: boolean
  elevenlabs_voice_id: string
  elevenlabs_stability: number
  elevenlabs_similarity: number
  elevenlabs_style: number
  tts_provider: 'edge' | 'elevenlabs' | 'gtts'
}

export type ElevenLabsVoice = {
  voice_id: string
  name?: string | null
  category?: string | null
}

export const voiceApi = {
  // GET /api/voices/list - all Edge TTS groups + EL settings
  list: async (): Promise<VoiceListResponse> => {
    const r = await apiClient.get<VoiceListResponse>('/api/voices/list')
    return r.data
  },

  // GET /api/voices/languages - canonical dubbing languages
  // (voice_config.LANGUAGE_VOICES, so the UI never hardcodes a second list)
  languages: async (): Promise<string[]> => {
    const r = await apiClient.get<{ ok: boolean; languages: string[] }>('/api/voices/languages')
    return r.data.languages ?? []
  },

  // GET /api/voices/assignments - { slug: voice_id } map
  assignments: async (): Promise<Record<string, string>> => {
    const r = await apiClient.get<{ ok: boolean; assignments: Record<string, string> }>('/api/voices/assignments')
    return r.data.assignments ?? {}
  },

  // GET /api/voices/elevenlabs - voices available to this user's resolved API key
  listElevenLabsVoices: async (): Promise<{ configured: boolean; voices: ElevenLabsVoice[] }> => {
    const r = await apiClient.get<{ configured: boolean; voices: ElevenLabsVoice[] }>('/api/voices/elevenlabs')
    return r.data
  },

  // GET /api/channels/:slug/voice
  channelVoice: async (slug: string): Promise<{ voice_id: string | null }> => {
    const r = await apiClient.get<{ ok: boolean; voice_id: string | null }>(`/api/channels/${slug}/voice`)
    return r.data
  },

  // POST /api/channels/:slug/voice  { voice_id }
  setChannelVoice: async (slug: string, voiceId: string) => {
    const r = await apiClient.post(`/api/channels/${slug}/voice`, { voice_id: voiceId })
    return r.data
  },

  // GET/POST /api/channels/{slug}/elevenlabs-voice
  channelElevenLabsVoice: async (slug: string): Promise<{ voice_id: string | null }> => {
    const r = await apiClient.get<{ voice_id: string | null }>(
      `/api/channels/${encodeURIComponent(slug)}/elevenlabs-voice`,
    )
    return r.data
  },
  setChannelElevenLabsVoice: async (slug: string, voiceId: string | null) => {
    const r = await apiClient.post(
      `/api/channels/${encodeURIComponent(slug)}/elevenlabs-voice`,
      { voice_id: voiceId },
    )
    return r.data as { ok: boolean; voice_id: string | null }
  },

  // POST /api/voices/elevenlabs/settings
  saveElevenLabsSettings: async (settings: {
    voice_id?: string
    stability?: number
    similarity?: number
    style?: number
    tts_provider?: 'edge' | 'elevenlabs' | 'gtts'
  }) => {
    const r = await apiClient.post('/api/voices/elevenlabs/settings', settings)
    return r.data
  },

  // GET /api/voices/preview/:voiceId — a short synthesised sample, cached server-side.
  // Fetched as a blob because the endpoint needs the bearer token, which an <audio src> cannot send.
  preview: async (voiceId: string): Promise<string> => {
    const r = await apiClient.get(`/api/voices/preview/${encodeURIComponent(voiceId)}`, {
      responseType: 'blob',
    })
    return URL.createObjectURL(r.data as Blob)
  },
}

// ── Admin API (W9 margin) ─────────────────────────────────────────────────────
// Cross-user platform intelligence, gated server-side by require_admin.
export const adminApi = {
  overview: async (): Promise<{
    ok: boolean
    users: number
    active_users_7d: number
    channels: number
    stale_channels: number
    running_jobs: number
    failed_jobs_24h: number
    pending_topics: number
    recent_failures: Array<{
      job_id: string
      topic: string | null
      status: string
      channel_slug: string | null
      start_time: string | null
      owner_email: string | null
    }>
  }> => {
    const r = await apiClient.get('/api/admin/overview')
    return r.data
  },
  // GET /api/admin/business -- MRR, dunning, conversion, churn and Free-tier cost (PRICING_STRATEGY.md §16)
  business: async (): Promise<BusinessReport> => {
    const r = await apiClient.get('/api/admin/business')
    return r.data
  },
  // GET /api/admin/margin?days=30
  margin: async (days = 30): Promise<{
    ok: boolean
    days: number
    generated_at: string
    throttle_ratio: number
    totals: {
      users: number
      paying_users: number
      revenue_usd: number
      cost_usd: number
      priced_cost_usd: number
      margin_pct: number | null
      custom_priced_users: number
    }
    by_plan: Array<{
      plan: string
      users: number
      revenue_usd: number
      cost_usd: number
      margin_pct: number | null
      custom_pricing: boolean
    }>
    top_spenders: MarginUser[]
    users: MarginUser[]
  }> => {
    const r = await apiClient.get('/api/admin/margin', { params: { days } })
    return r.data
  },
}

export interface BusinessReport {
  payments?: {
    mode: 'live' | 'test' | 'off'
    currencies: Array<{ currency: string; count: number; gross: number; refunded: number; pending: number; net: number }> | null
  }
  ok: boolean
  generated_at: string
  revenue: {
    mrr_usd: number
    arr_usd: number
    paying_accounts: number
    by_plan: Array<{ plan: string; accounts: number; annual_accounts: number; mrr_usd: number }>
    past_due_accounts: number
    at_risk_mrr_usd: number
    cancelling_accounts: number
    cancelling_mrr_usd: number
    comped_accounts: number
    custom_priced_accounts: number
  }
  growth: {
    signups_7d: number | null
    signups_30d: number | null
    converted_30d: number | null
    conversion_rate_pct: number | null
  }
  churn_30d: {
    new_paid: number
    churned: number
    churn_rate_pct: number | null
    lost_mrr_usd: number
    payment_failed_accounts: number
  } | null
  free_tier: {
    accounts: number
    cost_30d_usd: number | null
    spending_accounts_30d: number | null
    cost_per_spending_account_usd: number | null
    assistant_cost_30d_usd: number | null
    today_usd: number | null
    daily_budget_usd: number
    breaker_tripped: boolean
  }
  assistant_cost_30d_usd: number | null
  emails_30d: Record<string, number> | null
}

export interface MarginUser {
  user_id: string
  email: string | null
  plan: string
  credits_remaining: number | null
  cost_usd: number
  events: number
  byok_events: number
  revenue_usd: number | null
  margin_pct: number | null
  custom_pricing: boolean
  throttled: boolean
  top_provider: string | null
}

// ── BYOK API Keys ─────────────────────────────────────────────────────────────
export const byokApi = {
  // Backend returns { keys: { anthropic: bool, elevenlabs: bool, ... } } - normalise
  // to a flat Record<string, boolean> here so every consumer (DashboardHome onboarding
  // checklist, Settings → API Keys tab, AdminPage system-health widget) can keep using
  // simple Object.values(status).some/filter(Boolean) checks without re-implementing
  // the unwrap themselves. Previously each consumer read the raw nested shape directly,
  // which made Object.values(status) return a single (always-truthy) nested object —
  // so the Settings API Keys tab showed every provider as "Not set" regardless of
  // actual state, and the onboarding checklist / admin health widget were similarly wrong.
  status: async (): Promise<Record<string, boolean>> => {
    const response = await apiClient.get<{ keys?: Record<string, boolean> } | Record<string, boolean>>(
      '/api/user/api-keys',
      { params: { include_readiness: false } },
    )
    const data = response.data as any
    return data && typeof data === 'object' && data.keys && typeof data.keys === 'object'
      ? data.keys
      : data
  },

  // Whether each provider will actually work for this caller, and on whose key (R4/F1).
  // `status` above answers "what have I stored", which cannot tell a bundled-credit customer (funded by
  // the platform, nothing stored) apart from an account with nothing configured at all. The onboarding
  // checklist needs this one.
  readiness: async (service?: string): Promise<Record<string, ProviderReadiness>> => {
    const response = await apiClient.get<{ readiness?: Record<string, ProviderReadiness> }>(
      '/api/user/api-keys',
      { params: service ? { readiness_service: service } : undefined },
    )
    return response.data?.readiness ?? {}
  },

  // POST /api/user/api-keys  { service, key }
  save: async (service: string, key: string) => {
    const response = await apiClient.post('/api/user/api-keys', { service, key })
    return response.data
  },

  // DELETE /api/user/api-keys/:service
  remove: async (service: string) => {
    const response = await apiClient.delete(`/api/user/api-keys/${service}`)
    return response.data
  },

  // POST /api/user/api-keys/:service/test - cheap read-only check of the stored key.
  // `ok` is null when the provider cannot be tested or did not answer.
  test: async (service: string): Promise<{ service: string; ok: boolean | null; message: string }> => {
    const response = await apiClient.post(`/api/user/api-keys/${service}/test`)
    return response.data
  },
}

// ── Community Posts API ───────────────────────────────────────────────────────

export type CommunityPost = {
  id: number
  text: string
  channel_slug: string | null
  youtube_id: string | null
  job_id: string | null
  posted: number  // 0 = draft, 1 = posted
  posted_at: string | null
  created_at: string
}

export const communityApi = {
  // GET /api/community-posts?channel_slug=&limit=
  list: async (params?: { channel_slug?: string; limit?: number }): Promise<{ ok: boolean; posts: CommunityPost[] }> => {
    const r = await apiClient.get('/api/community-posts', { params })
    return r.data
  },

  // POST /api/community-posts/generate - returns text, does NOT save
  generate: async (payload: {
    title: string
    description?: string
    tags?: string[]
    channel_slug?: string
  }): Promise<{ ok: boolean; post?: string; source?: string; error?: string }> => {
    const r = await apiClient.post('/api/community-posts/generate', payload)
    return r.data
  },

  // POST /api/community-posts - save a draft to the library
  save: async (payload: {
    text: string
    channel_slug?: string
    youtube_id?: string
    job_id?: string
  }): Promise<{ ok: boolean; id?: number }> => {
    const r = await apiClient.post('/api/community-posts', payload)
    return r.data
  },

  // POST /api/community-posts/:id/mark-posted
  markPosted: async (id: number): Promise<{ ok: boolean }> => {
    const r = await apiClient.post(`/api/community-posts/${id}/mark-posted`)
    return r.data
  },

  // DELETE /api/community-posts/:id
  delete: async (id: number): Promise<{ ok: boolean }> => {
    const r = await apiClient.delete(`/api/community-posts/${id}`)
    return r.data
  },
}

// ─── Shorts ───────────────────────────────────────────────────────────────────

export type ShortsScenePrompt = {
  scene: number
  prompt: string
  duration_sec: number
}

export type ShortsAnimatedJob = {
  status: 'generating' | 'ready' | 'published' | 'failed' | 'not_found'
  phase: string
  progress: number
  topic: string
  paths: string[]
  results: Array<{ path: string; uploaded: Record<string, string>; errors: Record<string, string> }>
  error?: string | null
  provider?: string
  provider_model?: string
  provider_resolution?: '720p' | '1080p'
  provider_funding?: 'byok' | 'platform'
  reused_scenes?: number
  channel_slug?: string
  visibility?: 'private' | 'unlisted' | 'public'
  publish_error?: string | null
}

export type ShortsScriptJob = {
  duration_seconds?: number
  measured_duration_seconds?: number
  requested_duration_seconds?: number
  duration_adjusted?: boolean
  status: 'idle' | 'running' | 'done' | 'failed'
  topic?: string
  message?: string
  video_path?: string | null
  video_url?: string | null
  youtube_url?: string | null
  error?: string | null
  job_id?: string
  youtube_id?: string
  channel_slug?: string
  privacy_status?: 'private' | 'unlisted' | 'public'
  thumbnail_data_url?: string | null
  thumbnail?: { ok: boolean; reason?: string | null; detail: string; retryable?: boolean }
}

export type ShortsLibraryItem = {
  job_id: string
  clips: string[]
  count: number
  channel_slug?: string
  topic?: string
  status?: 'ready' | 'published'
  visibility?: 'private' | 'unlisted' | 'public'
  audio_versions?: Array<{
    id: string
    audio_mode: 'voice' | 'music' | 'native'
    audio?: { provider?: string }
  }>
  selected_audio_version?: string
}

export const shortsApi = {
  // POST /api/shorts/scene-prompts
  scenePrompts: async (payload: { topic: string; context?: string; channel_slug?: string; scene_count?: number }): Promise<{ ok: boolean; prompts: ShortsScenePrompt[]; model_used?: string; language?: string; error?: string }> => {
    const r = await apiClient.post('/api/shorts/scene-prompts', payload)
    return r.data
  },

  validateScenes: async (scenes: ShortsScenePrompt[], channelSlug?: string): Promise<AnimationQualityReport> => {
    const r = await apiClient.post('/api/shorts/validate-scenes', {
      scenes,
      channel_slug: channelSlug || null,
      aspect_ratio: '9:16',
    })
    return r.data
  },

  animationQuote: async (scenes: number, resolution = '720p', channelSlug?: string): Promise<{
    ok: boolean
    scenes: number
    clips: number
    duration_seconds: number
    resolution: '720p' | '1080p'
    video_provider: 'kling' | 'minimax'
    video_model?: string
    cost_usd: number
    credits: number
    credits_remaining: number | null
    affordable: boolean
    byok_providers: string[]
  }> => {
    const r = await apiClient.post('/api/shorts/animation-quote', {
      scenes,
      resolution,
      channel_slug: channelSlug || null,
    })
    return r.data
  },

  // POST /api/shorts/generate-animated
  generateAnimated: async (payload: { topic: string; hooks?: string[]; aspect_ratio?: string; resolution?: string; channel_slug?: string }): Promise<{ ok: boolean; job_id: string }> => {
    const r = await apiClient.post('/api/shorts/generate-animated', {
      ...payload,
      aspect_ratio: '9:16',
      clip_duration_seconds: 5,
    })
    return r.data
  },

  // GET /api/shorts/status?job_id=
  status: async (jobId: string): Promise<ShortsAnimatedJob> => {
    const r = await apiClient.get('/api/shorts/status', { params: { job_id: jobId } })
    return r.data
  },

  loadCover: async (jobId: string, index: number): Promise<string | null> => {
    const response = await apiClient.get(`/api/shorts/jobs/${encodeURIComponent(jobId)}/preview/${index}/cover`)
    return response.data.image
  },

  saveCover: async (jobId: string, index: number, image: string) => {
    await apiClient.put(`/api/shorts/jobs/${encodeURIComponent(jobId)}/preview/${index}/cover`, { image })
  },

  preview: async (jobId: string, clipIndex: number): Promise<Blob> => {
    const r = await apiClient.get(
      `/api/shorts/jobs/${encodeURIComponent(jobId)}/preview/${clipIndex}`,
      { responseType: 'blob' },
    )
    return r.data
  },

  audioRemix: async (
    jobId: string,
    payload: {
      audio_mode: 'voice' | 'music' | 'native'
      script?: string
      prompt?: string
      voice_id?: string
    },
  ) => {
    const r = await apiClient.post(`/api/shorts/jobs/${encodeURIComponent(jobId)}/audio-remix`, payload)
    return r.data
  },

  audioPreview: async (jobId: string, versionId: string): Promise<Blob> => {
    const r = await apiClient.get(
      `/api/shorts/jobs/${encodeURIComponent(jobId)}/audio-preview/${encodeURIComponent(versionId)}`,
      { responseType: 'blob' },
    )
    return r.data
  },

  // POST /api/shorts/distribute
  distribute: async (payload: {
    jobId: string
    platforms: string[]
    title?: string
    description?: string
    tags?: string[]
    channelSlug?: string
    visibility?: 'private' | 'unlisted' | 'public'
  }): Promise<{ ok: boolean; status?: string; results: any[]; error?: string }> => {
    const r = await apiClient.post('/api/shorts/distribute', {
      job_id: payload.jobId,
      platforms: payload.platforms,
      title: payload.title,
      description: payload.description,
      tags: payload.tags,
      channel_slug: payload.channelSlug,
      privacy_status: payload.visibility ?? 'private',
    })
    return r.data
  },

  // GET /api/shorts/list
  list: async (): Promise<{ ok: boolean; shorts: ShortsLibraryItem[] }> => {
    const r = await apiClient.get('/api/shorts/list')
    return r.data
  },

  // POST /api/shorts/script/run
  scriptRun: async (payload: {
    topic: string
    scriptText: string
    voice_id?: string
    language?: string
    channel_slug?: string
    seoTitle?: string
    seoDescription?: string
    seoTags?: string
    thumbDataUrl?: string
    visualSource?: string
    artStyle?: string
    imageProvider?: string
    bgMusicPath?: string
    musicSelection?: MusicSelection
    privacy_status?: 'private' | 'unlisted' | 'public'
    publish_approved?: boolean
    thumbnail_text?: string
    tts_provider?: 'edge' | 'gtts' | 'elevenlabs'
    captions_enabled?: boolean
    duration_seconds?: number
    upload_now?: boolean
  }): Promise<{ ok: boolean }> => {
    const r = await apiClient.post('/api/shorts/script/run', payload)
    return r.data
  },

  // POST /api/shorts/script/status
  scriptStatus: async (): Promise<ShortsScriptJob> => {
    const r = await apiClient.get('/api/shorts/script/status')
    return r.data
  },

  retryUpload: async (
    jobId: string,
    payload: { channel_slug?: string; privacy_status?: 'private' | 'unlisted' | 'public' },
  ): Promise<{ ok: boolean; youtube_id: string; youtube_url: string; already_uploaded?: boolean }> => {
    const r = await apiClient.post(`/api/shorts/jobs/${encodeURIComponent(jobId)}/upload`, payload)
    return r.data
  },

  rendered: async (jobId: string): Promise<Blob> => {
    const r = await apiClient.get(
      `/api/shorts/jobs/${encodeURIComponent(jobId)}/rendered`,
      { responseType: 'blob' },
    )
    return r.data
  },

  // POST /api/shorts/pipeline-run { topic, aspect_ratio?, platforms? }
  pipelineRun: async (payload: {
    topic: string
    aspect_ratio?: string
    platforms?: string[]
    channel_slug?: string
  }): Promise<{ ok: boolean; job_id?: string }> => {
    // `/api/shorts/pipeline/run` — the old "/pipeline-run" never existed, so every "Run" on a Short queued
    // item 404'd and the catch below (which only reports 402s) swallowed it: the button looked dead.
    const r = await apiClient.post('/api/shorts/pipeline/run', payload)
    return r.data
  },
}

export const billingApi = {
  // GET /api/auth/me - real plan + usage data
  getMe: async () => {
    const response = await apiClient.get('/api/auth/me')
    return response.data
  },

  // POST /api/billing/checkout { plan_id, interval } → { checkout_url }
  checkout: async (
    planId: string,
    interval: 'month' | 'year' = 'month',
  ): Promise<{ checkout_url: string }> => {
    const response = await apiClient.post('/api/billing/checkout', { plan_id: planId, interval })
    return response.data
  },

  // GET /api/billing/plan → current plan, billing interval, and which plans are sold yearly
  plan: async (): Promise<{
    plan: string
    billing_interval?: 'month' | 'year'
    stripe_configured?: boolean
    monthly_plans?: string[]
    annual_plans?: Record<string, { price_usd: number; monthly_equivalent_usd: number }>
  }> => {
    const response = await apiClient.get('/api/billing/plan')
    return response.data
  },

  // GET /api/billing/portal → { portal_url }
  portal: async (): Promise<{ portal_url: string }> => {
    const response = await apiClient.get('/api/billing/portal')
    return response.data
  },

  // GET /api/billing/usage → { plan, used, limit, pct, credits_remaining?, plan_credits?, recipe_costs? }
  usage: async (): Promise<{
    plan: string
    used: number
    limit: number
    pct: number
    credits_remaining?: number | null
    plan_credits?: number | null
    credits_topup?: number | null
    credits_total?: number | null
    credits_reset_at?: string | null
    recipe_costs?: Record<string, number>
    channels_used?: number | null
    channels_limit?: number | null
    renders_used?: number | null
    renders_limit?: number | null
    subscription_status?: string | null
    payment_failed_at?: string | null
    subscription_cancel_at?: string | null
    schedule_trial?: 'available' | 'booked' | 'used' | null
    stock_shorts_last_week?: number | null
  }> => {
    const response = await apiClient.get('/api/billing/usage')
    return response.data
  },

  // GET /api/billing/packages → { stripe_configured, packages }
  // Only packages whose Stripe price ID is configured are returned, so this can
  // legitimately be empty. `stripe_configured` says whether that is why.
  packages: async (): Promise<{
    stripe_configured: boolean
    packages: { id: string; credits: number; price_usd: number; label: string }[]
  }> => {
    const response = await apiClient.get('/api/billing/packages')
    return response.data
  },

  // POST /api/billing/topup { package_id } → { checkout_url }
  topup: async (packageId: string): Promise<{ checkout_url: string }> => {
    const response = await apiClient.post('/api/billing/topup', { package_id: packageId })
    return response.data
  },
}

// ── Social API ────────────────────────────────────────────────────────────────
export interface SocialProvider {
  platform: string
  label: string
  method: 'oauth' | 'app_password' | 'bot'
  formats: string[]
  available: boolean
  paid_only: boolean
  plan_allowed: boolean
  help_url: string
}

export interface TikTokCreatorPreview {
  creator_nickname: string
  creator_username: string
  privacy_level_options: string[]
  max_video_post_duration_sec: number
  duration_seconds: number
  comment_disabled: boolean
  duet_disabled: boolean
  stitch_disabled: boolean
  approval_token: string
}

export interface TikTokPostApproval {
  approval_token: string
  privacy_level: string
  consent: boolean
  allow_comment: boolean
  allow_duet: boolean
  allow_stitch: boolean
  brand_organic_toggle: boolean
  brand_content_toggle: boolean
}

export interface SocialSettings {
  enabled?: boolean
  auto_post?: boolean
  review_first?: boolean
  stories_enabled?: boolean
  announce_long?: boolean
  post_mode?: 'draft' | 'direct'
}

// One connection as the API reports it - never tokens.
export interface SocialConnection extends SocialProvider {
  connected: boolean
  enabled: boolean
  auto_post: boolean
  review_first?: boolean
  active: boolean
  inherited: boolean
  shared_destination?: boolean
  account_name: string
  avatar_url: string
  stories_enabled: boolean
  announce_long: boolean
  destination_kind?: string
  post_mode: string
  connected_via: string
  expires_at: number | null
  needs_reconnect: boolean
  choices: { id: string; name: string }[]
  selected_choice: string
  destination_limit?: number | null
  recent_posts_count?: number
  total_views?: number
}

export const socialApi = {
  // GET /api/social/posts?channel_slug&platform&limit
  posts: async (params?: { channel_slug?: string; platform?: string; limit?: number }) => {
    const response = await apiClient.get('/api/social/posts', { params })
    return response.data
  },

  // GET /api/social/posts/stats?channel_slug
  stats: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/social/posts/stats', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },

  // GET /api/social/platforms?channel
  platforms: async (channel?: string) => {
    const response = await apiClient.get('/api/social/platforms', {
      params: channel ? { channel } : {},
    })
    return response.data
  },

  // POST /api/social/posts/sync-metrics  { channel_slug?, platform?, post_id? }
  syncMetrics: async (params?: { channel_slug?: string; platform?: string; post_id?: string }) => {
    const response = await apiClient.post('/api/social/posts/sync-metrics', params ?? {})
    return response.data
  },

  // GET /api/social/status?channel_slug - platforms with connection status + stats
  status: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/social/status', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },

  // POST /api/social/config - save platform credentials
  saveConfig: async (platform: string, data: Record<string, string>, channelSlug?: string) => {
    const response = await apiClient.post('/api/social/config', {
      platform,
      channel_slug: channelSlug ?? null,
      ...data,
    })
    return response.data
  },

  // GET /api/social/providers - every supported platform and the plan's social rules
  providers: async (): Promise<{ plan: string | null; destination_limit: number | null; providers: SocialProvider[] }> => {
    const response = await apiClient.get('/api/social/providers')
    return response.data
  },

  // POST /api/social/oauth/:platform/start → consent URL for the popup
  oauthStart: async (platform: string, channelSlug?: string): Promise<string> => {
    const response = await apiClient.post(`/api/social/oauth/${platform}/start`, { channel_slug: channelSlug ?? null })
    return response.data.url
  },

  // POST /api/social/connect/bluesky { handle, app_password }
  connectBluesky: async (handle: string, appPassword: string, channelSlug?: string) => {
    const response = await apiClient.post('/api/social/connect/bluesky', {
      handle, app_password: appPassword, channel_slug: channelSlug ?? null,
    })
    return response.data
  },

  // POST /api/social/platforms/:platform/select - which Facebook Page / Pinterest board
  selectAccount: async (platform: string, choiceId: string, channelSlug?: string) => {
    const response = await apiClient.post(`/api/social/platforms/${platform}/select`, {
      choice_id: choiceId, channel_slug: channelSlug ?? null,
    })
    return response.data
  },

  // PATCH /api/social/platforms/:platform - enabled / stories / long-video announcements / TikTok mode
  updateSettings: async (platform: string, settings: SocialSettings, channelSlug?: string) => {
    const response = await apiClient.patch(`/api/social/platforms/${platform}`, {
      ...settings, channel_slug: channelSlug ?? null,
    })
    return response.data
  },

  // DELETE /api/social/platforms/:platform?channel=slug
  removePlatform: async (platform: string, channelSlug?: string) => {
    const response = await apiClient.delete(`/api/social/platforms/${platform}`, {
      params: channelSlug ? { channel: channelSlug } : {},
    })
    return response.data
  },

  // GET /api/social/jobs/:jobId/share - the job's videos, the channel's platforms, posts made from it
  jobShare: async (jobId: string): Promise<JobShareState> => {
    const response = await apiClient.get(`/api/social/jobs/${jobId}/share`)
    return response.data
  },

  // POST /api/social/jobs/:jobId/captions - per-platform captions (ai: written by AI, 0 credits)
  jobCaptions: async (jobId: string, videoKey: string, platforms: string[], ai = false):
    Promise<{ ok: boolean; ai: boolean; captions: Record<string, string>; warning?: string }> => {
    const response = await apiClient.post(`/api/social/jobs/${jobId}/captions`,
      { video_key: videoKey, platforms, ai }, { timeout: 90_000 })
    return response.data
  },

  tiktokPreview: async (jobId: string, videoKey: string): Promise<TikTokCreatorPreview> => {
    const response = await apiClient.get(`/api/social/jobs/${jobId}/tiktok-preview`, {params: {video_key: videoKey}})
    return response.data
  },

  tiktokVideo: async (jobId: string, videoKey: string): Promise<Blob> => {
    const response = await apiClient.get(`/api/social/jobs/${jobId}/tiktok-video`,
      {params: {video_key: videoKey}, responseType: 'blob'})
    return response.data
  },

  // POST /api/social/jobs/:jobId/share - queue one video: posted now, or at scheduledAt (ISO)
  shareJob: async (jobId: string, videoKey: string, platforms: string[], captions: Record<string, string>,
    scheduledAt?: string, tiktokApproval?: TikTokPostApproval) => {
    const response = await apiClient.post(`/api/social/jobs/${jobId}/share`,
      { video_key: videoKey, platforms, captions, scheduled_at: scheduledAt || null, tiktok_approval: tiktokApproval })
    return response.data as { ok: boolean; queued: string[]; duplicates: string[]; video_key: string;
      scheduled_at: string | null }
  },

  // DELETE /api/social/posts/:id - cancel a post still waiting in the queue
  cancelPost: async (postId: number) => {
    const response = await apiClient.delete(`/api/social/posts/${postId}`)
    return response.data as { ok: boolean }
  },
}

export interface JobShareVideo {
  key: string
  label: string
  kind: 'short' | 'link'
  title: string
  youtube_id: string | null
  youtube_url: string
  youtube_upload_privacy?: string | null
  available: boolean
  reason: string | null
}

export interface JobSharePost {
  id: number
  platform: string
  // queued: waiting for scheduled_at (UTC); posting: being published; cancelled: removed from the queue
  status: 'queued' | 'posting' | 'published' | 'failed' | 'cancelled' | string
  post_url: string | null
  error_message: string | null
  post_type: string | null
  asset_key: string | null
  created_at: string
  scheduled_at: string | null
  published_at: string | null
  attempts: number | null
}

export interface JobShareState {
  ok: boolean
  ready: boolean
  channel_slug: string | null
  videos: JobShareVideo[]
  platforms: SocialConnection[]
  posts: JobSharePost[]
  caption_limits: Record<string, number>
}

// ── Analytics API ─────────────────────────────────────────────────────────────
type AttemptCounts = {
  successful: number
  failed: number
  unresolved: number
  cancelled: number
  rate: number | null
}
type PaidCohort = {signups: number; paid: number; rate: number}

type EvidenceRatio = {count: number; eligible: number} | null

export const analyticsApi = {
  productEvidence: async (days: number) => {
    const {data} = await apiClient.get<{
      minimum: number
      usable: EvidenceRatio
      day7: EvidenceRatio
      day30: EvidenceRatio
      campaigns: Array<{name: string; signups: number; paid: EvidenceRatio}>
      money: Array<{currency: string; gross: number; refunded: number; pending: number; net: number}>
      live: boolean
    }>('/api/analytics/product-evidence', {params: {days}})
    return data
  },
  productHealth: async (days: number) => {
    const { data } = await apiClient.get<{
      days: number
      start: string
      through: string
      minimum: number
      signals: Array<{reason: string; failures: number}>
      operations: {
        creators: number | null
        spend_usd: number | null
        per_creator_usd: number | null
        refunded: number | null
        extension: number | null
      }
      workflows: Array<AttemptCounts & {segment: string; previous: AttemptCounts | null}>
      conversion: {start: string; through: string; current: PaidCohort | null; previous: PaidCohort | null}
    }>('/api/analytics/product-health', {params: {days}})
    return data
  },
  animationSource: async (video: string) => {
    const response = await apiClient.get('/api/analytics/animation-source/' + encodeURIComponent(video))
    return response.data as {source: {
      kind: 'episode' | 'portrait' | 'short'; generation_id: string; asset_id: string | null
    } | null}
  },
  similarClips: async (channel: string, video: string) => {
    const response = await apiClient.get('/api/analytics/clip/' + encodeURIComponent(video) + '/similar',
      {params: {channel_slug: channel}})
    return response.data as {videos: {video_id: string; title: string; duration_seconds: number}[]}
  },
  clip: async (channel: string, video: string) => {
    const response = await apiClient.get('/api/analytics/clip/' + encodeURIComponent(video), {params: {channel_slug: channel}})
    return response.data as {metrics: {views: number; minutes: number; average_seconds: number} | null}
  },
  weeklyPlan: async (channelSlug?: string, lookbackDays = 30) => {
    const response = await apiClient.get('/api/analytics/weekly-plan', {
      params: { channel_slug: channelSlug, lookback_days: lookbackDays },
    })
    return response.data as {
      ok: boolean
      window_days: number
      sample_size: number
      freshness: string | null
      freshness_note: string
      actions: Array<{
        action: string
        evidence: string
        confidence: 'high' | 'medium' | 'low'
        sample_size: number
        source: string
      }>
    }
  },
  productActivity: async (days: number) => {
    const { data } = await apiClient.get<{
      days: number
      minimum: number
      workflows: Array<{
        studio: 'new_video' | 'cinematic' | 'kids' | 'reels' | 'queue' | 'calendar'
        accounts: number | null
        reached: number | null
        counts: Record<string,number>
      }>
    }>('/api/analytics/product-activity', {params: {days}})
    return data
  },
  productFunnel: async (days = 90) => {
    const response = await apiClient.get('/api/analytics/product-funnel', { params: { days } })
    return response.data as {
      ok: boolean
      window_days: number
      freshness: string
      methodology: string
      median_first_render_minutes?: number | null
      timed_accounts?: number
      steps: Array<{
        name: string
        count: number
        eligible: number
        rate: number | null
        evidence: string
      }>
    }
  },
  // POST /api/analytics/sync — pull metrics for one channel (writes rows, so it is scoped server-side).
  sync: async (channelSlug?: string, lookbackDays = 30) => {
    const response = await apiClient.post('/api/analytics/sync', {
      channel_slug: channelSlug,
      lookback_days: lookbackDays,
    })
    return response.data as {
      success: boolean
      synced: number
      errors: number
      imported?: number
      message?: string
      error?: string
    }
  },
  // GET /api/analytics/fleet — per-channel sync health (admins see all, users see their own).
  fleet: async (scope: 'mine' | 'all' = 'mine') => {
    const response = await apiClient.get('/api/analytics/fleet', { params: { scope } })
    return response.data as {
      ok: boolean
      channels: Array<{
        channel_slug: string
        channel_name: string | null
        category_id: string | null
        videos: number
        measured: number
        views: number
        last_sync: string | null
        pending_topics: number
        user_id: string | null
        owner_email: string | null
      }>
    }
  },
  // POST /api/analytics/sync-all — admin-only fleet sync.
  syncAll: async () => {
    const response = await apiClient.post('/api/analytics/sync-all')
    return response.data as {
      ok: boolean
      channels: number
      ok_count?: number
      synced: number
      imported: number
      failed: Array<{ channel: string; error: string }>
    }
  },
  // GET /api/db/stats - channel stats (videos, views, subs, watch time)
  channelStats: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/db/stats', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/db/costs - monthly API cost breakdown per service
  costs: async () => {
    const response = await apiClient.get('/api/db/costs')
    return response.data
  },
  // GET /api/db/videos - recent video history
  videos: async (limit = 20) => {
    const response = await apiClient.get('/api/db/videos', { params: { limit } })
    return response.data
  },
  // GET /api/extension/ctr/summary - impressions/CTR the browser extension read out of Studio.
  // Empty unless the extension is installed and capture is switched on; the panel says so rather
  // than rendering zeros, because "no readings" and "a CTR of zero" are different things.
  ctrSummary: async (limit = 100) => {
    const response = await apiClient.get('/api/extension/ctr/summary', { params: { limit } })
    return response.data
  },
  // POST /api/studio/ctr-snapshots → { ok, snapshot }
  // Record one cumulative CTR reading (authenticated-user path; the extension uses /api/extension/ctr).
  createCtrSnapshot: async (payload: {
    youtube_id: string
    channel_slug?: string
    impressions?: number
    ctr_percent?: number
    source?: string
  }) => {
    const response = await apiClient.post('/api/studio/ctr-snapshots', payload)
    return response.data
  },
  // §2.3 thumbnail A/B. The verdict comes from the server, which refuses to name a winner below a
  // sample floor -- so the panel renders whatever state it is given rather than picking a number.
  thumbnailAb: async (videoId: string) => {
    const response = await apiClient.get(`/api/thumbnail/ab/${videoId}`)
    return response.data
  },
  thumbnailAbBaseline: async (videoId: string, label?: string) => {
    const response = await apiClient.post(`/api/thumbnail/ab/${videoId}/baseline`, { label })
    return response.data
  },
  thumbnailAbImport: async (videoId: string, channelSlug: string) => {
    const response = await apiClient.post(`/api/thumbnail/ab/${videoId}/import`, { channel_slug: channelSlug })
    return response.data
  },
  thumbnailAbChallenger: async (videoId: string, thumbnailData: string, label?: string) => {
    const response = await apiClient.post(`/api/thumbnail/ab/${videoId}/challenger`, {
      thumbnail_data: thumbnailData,
      label,
    })
    return response.data
  },
  thumbnailAbStop: async (videoId: string) => {
    const response = await apiClient.post(`/api/thumbnail/ab/${videoId}/stop`)
    return response.data
  },
  thumbnailAbSelect: async (videoId: string, variantId: number) => {
    const response = await apiClient.post(`/api/thumbnail/ab/${videoId}/select/${variantId}`)
    return response.data
  },
  // POST /api/studio/thumbnail-ab/variants/{variant_id}/select → { ok, selected_variant, youtube_id }
  // Creator's explicit override: retire every other variant, leave this one live.
  selectThumbnailVariant: async (variantId: number) => {
    const response = await apiClient.post(
      `/api/studio/thumbnail-ab/variants/${encodeURIComponent(String(variantId))}/select`,
    )
    return response.data
  },
  // POST /api/studio/thumbnail-ab/variants/{variant_id}/retire → { ok, variant }
  retireThumbnailVariant: async (variantId: number) => {
    const response = await apiClient.post(
      `/api/studio/thumbnail-ab/variants/${encodeURIComponent(String(variantId))}/retire`,
    )
    return response.data
  },
  // GET /api/analytics/insights - AI insight cards + actions (contract: InsightsResponse)
  insights: async (channelSlug?: string): Promise<InsightsResponse> => {
    const response = await apiClient.get<InsightsResponse>('/api/analytics/insights', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/analytics/best-times - best-time-to-publish recommendation
  bestTimes: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/analytics/best-times', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/db/ypp - YouTube Partner Program progress (rolling last-30-days snapshot)
  ypp: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/db/ypp', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/analytics/ypp-lifetime - real lifetime YPP progress, fetched live from YouTube
  yppLifetime: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/analytics/ypp-lifetime', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/analytics/traffic-sources - channel-wide traffic source breakdown, live from YouTube
  trafficSources: async (channelSlug: string, lookbackDays = 30) => {
    const response = await apiClient.get('/api/analytics/traffic-sources', {
      params: { channel_slug: channelSlug, lookback_days: lookbackDays },
    })
    return response.data
  },
  // GET /api/analytics/ctr-retention - captured click-through paired against retention, per video.
  // The pairing the extension made possible: click-through is read off the creator's own Studio page
  // and retention comes from the Analytics API, so their relationship separates a *packaging* problem
  // from a *content* problem from a *topic* problem. The server does the classification and refuses to
  // chart anything below a sample floor, so the panel renders whatever state it is handed.
  ctrRetention: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/analytics/ctr-retention', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/analytics/retention-pattern - where this channel's recent videos lose viewers (§5.4).
  // The same line goes into the script prompt before the next script is written, so the panel that
  // shows it is not a chart: it is the creator's only sight of what is shaping their output.
  retentionPattern: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/analytics/retention-pattern', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/analytics/retention/{videoId} - where viewers left, and which script segment they left during
  retention: async (videoId: string, refresh = false) => {
    const response = await apiClient.get(`/api/analytics/retention/${encodeURIComponent(videoId)}`, {
      params: { refresh },
    })
    return response.data
  },
  // POST /api/analytics/retention/{videoId}/explain - Claude reads the cliffs against the stored script
  explainRetention: async (videoId: string) => {
    const response = await apiClient.post(`/api/analytics/retention/${encodeURIComponent(videoId)}/explain`)
    return response.data
  },
  // GET /api/analytics/digest - AI weekly digest (contract: DigestResponse)
  digest: async (channelSlug?: string, lookbackDays = 7): Promise<DigestResponse> => {
    const response = await apiClient.get<DigestResponse>('/api/analytics/digest', {
      params: {
        ...(channelSlug ? { channel_slug: channelSlug } : {}),
        lookback_days: lookbackDays,
      },
    })
    return response.data
  },
  // GET /api/analytics/status - sync status per channel
  syncStatus: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/analytics/status', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/analytics/history - sync history per channel
  syncHistory: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/analytics/history', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // POST /api/analytics/sync - trigger manual sync
  triggerSync: async (channelSlug?: string) => {
    const response = await apiClient.post('/api/analytics/sync', {
      ...(channelSlug ? { channel_slug: channelSlug } : {}),
    })
    return response.data
  },
}

export type ScheduleConfig = {
  enabled: boolean
  time: string          // first slot, kept for compatibility
  times: string[]       // every daily slot, "HH:MM" local wall clock (e.g. 09:00 + 18:00)
  timezone: string      // IANA name
  days: string[]        // ["mon", ...]
  per_run: number       // topics started at each slot
  last_run_slot?: string | null
  mode?: 'inherit' | 'custom' | 'continuous' | 'paused'
  master_paused?: boolean
  daily_limit?: number
  daily_credit_limit?: number
  publish_mode?: 'auto' | 'review' | 'scheduled'
  lead_minutes?: number
}

export type ScheduleDetails = { schedule: ScheduleConfig; effective_schedule?: ScheduleConfig; master_paused?: boolean; daily_limit_reached?: boolean; next_run_at: string | null; local_now: string; server_now: string }
export type ChannelScheduleDetails = ScheduleDetails & { channel_slug: string; channel_name: string; pending_count: number }

export const schedulerApi = {
  // GET /api/scheduler/status?channel_slug
  status: async (channelSlug?: string) => {
    const response = await apiClient.get('/api/scheduler/status', {
      params: channelSlug ? { channel_slug: channelSlug } : {},
    })
    return response.data
  },
  // GET /api/scheduler/job-history?limit
  history: async (limit = 20) => {
    const response = await apiClient.get('/api/scheduler/job-history', { params: { limit } })
    return response.data
  },
  // GET /api/scheduler/schedule - this account's own publishing schedule
  getSchedule: async (channelSlug?: string): Promise<ScheduleDetails & {
    ok: boolean
    schedule: ScheduleConfig
    next_run_at: string | null
    local_now: string
    server_now: string
  }> => {
    const response = await apiClient.get('/api/scheduler/schedule', { params: channelSlug ? { channel_slug: channelSlug } : {} })
    return response.data
  },
  // PUT /api/scheduler/schedule - the runner reads this; no process restart, no .env write
  saveSchedule: async (payload: ScheduleConfig, channelSlug?: string): Promise<{
    ok: boolean
    schedule: ScheduleConfig
    next_run_at: string | null
  }> => {
    const response = await apiClient.put('/api/scheduler/schedule', payload, { params: channelSlug ? { channel_slug: channelSlug } : {} })
    return response.data
  },
  channelSchedules: async (): Promise<{ channels: ChannelScheduleDetails[]; account: ScheduleDetails }> => (await apiClient.get('/api/scheduler/channel-schedules')).data,
  dispatchHistory: async (channelSlug?: string) => (await apiClient.get('/api/scheduler/dispatch-history', { params: channelSlug ? { channel_slug: channelSlug } : {} })).data,
  // POST /api/scheduler/run-next
  // Without `topicId` this runs the next pending topic; with it, exactly that queued row.
  // Either way the row is DEQUEUED server-side (marked processing → done/failed), which is
  // what the queue's Run buttons must use — calling the pipeline directly left the row pending.
  runNext: async (channelSlug?: string, topicId?: number) => {
    const response = await apiClient.post('/api/scheduler/run-next', {
      channel_slug: channelSlug ?? null,
      ...(topicId != null ? { topic_id: topicId } : {}),
    })
    return response.data as {
      ok: boolean
      topic: string
      topic_id: number
      job_id?: string
      channel_slug: string | null
      topic_type: string
    }
  },

  // POST /api/scheduler/test-run - triggers publish_next() directly
  testRun: async (channelSlug?: string) => {
    const r = await apiClient.post('/api/scheduler/test-run', { channel_slug: channelSlug ?? null })
    return r.data
  },
}

export const automationApi = {
  // GET /api/env - returns platform .env values (admin-only; non-admin gets DB settings)
  get: async () => {
    const response = await apiClient.get('/api/env')
    return response.data
  },
  // POST /api/settings/sync-env - save toggles to .env
  save: async (values: Record<string, unknown>) => {
    const response = await apiClient.post('/api/settings/sync-env', values)
    return response.data
  },
}

export type MusicSelection =
  | { mode: 'inherit'; volumeDb?: number }
  | { mode: 'none'; volumeDb?: number }
  | { mode: 'platform'; trackId: string; volumeDb?: number }
  | { mode: 'upload'; assetId: string; volumeDb?: number }

export interface PlatformMusicTrack {
  id: string
  title: string
  artist: string
  mood: string
  duration_seconds: number
  license: string
  license_url?: string
  attribution_text?: string | null
  preview_url: string
}

export interface UserMusicAsset {
  id: string
  title: string
  original_filename: string
  duration_seconds: number
  preview_url: string
  provider?: string | null
  generation_cost_usd?: number | null
  status?: 'ready' | 'pending'
  generation_prompt?: string | null
  created_at?: string
}

export const musicApi = {
  catalogue: async () => {
    const response = await apiClient.get('/api/music/platform')
    return response.data as {
      ok: boolean
      enabled: boolean
      uploads_enabled: boolean
      settings: Record<string, any>
      tracks: PlatformMusicTrack[]
    }
  },
  uploads: async () => {
    const response = await apiClient.get('/api/music/uploads')
    return response.data as { ok: boolean; assets: UserMusicAsset[] }
  },
  upload: async (file: File, rightsConfirmed: boolean, title?: string) => {
    const form = new FormData()
    form.append('file', file)
    form.append('rights_confirmed', String(rightsConfirmed))
    if (title) form.append('title', title)
    const response = await apiClient.post('/api/music/uploads', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return response.data as { ok: boolean; asset: UserMusicAsset }
  },
  quoteGeneration: async (params: { prompt: string; duration_seconds: number; title?: string }) => {
    const response = await apiClient.post('/api/music/generated/quote', params)
    return response.data as {
      ok: boolean
      provider: string
      duration_seconds: number
      cost_usd: number
      credits: number
      byok: boolean
      limit?: number | null
      used?: number
      remaining?: number | null
    }
  },
  generate: async (params: { prompt: string; duration_seconds: number; title?: string }) => {
    const response = await apiClient.post('/api/music/generated', params)
    return response.data as {
      ok: boolean
      candidate: UserMusicAsset & { provider: string; cost_usd: number }
    }
  },
  approveGeneration: async (candidateId: string, title?: string) => {
    const response = await apiClient.post(`/api/music/generated/${candidateId}/approve`, { title })
    return response.data as { ok: boolean; asset: UserMusicAsset }
  },
  generatedHistory: async () => {
    const response = await apiClient.get('/api/music/generated')
    return response.data as { ok: boolean; assets: UserMusicAsset[] }
  },
  regenerate: async (assetId: string, variation?: string) => {
    const response = await apiClient.post(`/api/music/generated/${assetId}/regenerate`, { variation })
    return response.data as {
      ok: boolean
      candidate: UserMusicAsset & { provider: string; cost_usd: number }
    }
  },
  deleteAsset: async (assetId: string) => {
    const response = await apiClient.delete(`/api/music/uploads/${assetId}`)
    return response.data as { ok: boolean; deleted: string }
  },
  settings: async () => {
    const response = await apiClient.get('/api/music/settings')
    return response.data as { ok: boolean; settings: Record<string, any> }
  },
  updateSettings: async (settings: Record<string, unknown>) => {
    const response = await apiClient.put('/api/music/settings', settings)
    return response.data as { ok: boolean; settings: Record<string, any> }
  },
  preview: async (url: string) => {
    const response = await _authFetch(url.startsWith('/') ? `${_apiBase()}${url}` : url, {})
    if (!response.ok) throw new Error('Music preview unavailable')
    return URL.createObjectURL(await response.blob())
  },
}

export const aiApi = {
  trending: async (params: {
    channel_slug?: string
    niche?: string
    audience?: string
    recency?: string
    content_type?: string
    count?: number
    prompt?: string
    dedupe?: boolean
    language?: string
  }) => {
    const response = await apiClient.post('/api/ai/trending', params)
    return response.data
  },

  // POST /api/ai/claude - proxies a single-prompt call using the account's effective script model.
  // NOTE: despite the historical name, this endpoint is NOT streaming (SSE) —
  // it returns a single JSON body `{ text, stop_reason }`. Field names must
  // match the backend's ClaudeRequest model exactly (`prompt`/`tokens`), not
  // `messages`/`max_tokens` - a mismatch here previously caused every script
  // generation call to fail with a 422.
  claude: async (prompt: string, tokens = 4096, context?: { channel_slug?: string; script_draft?: boolean }) => {
    return _authFetch(`${_apiBase()}/api/ai/claude`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, tokens, ...context }),
    })
  },

  // POST /api/ai/seo
  prepareScript: async (params: { topic: string; script: string; channel_slug?: string; duration_hint?: string }) => {
    const response = await apiClient.post<{
      formatted_script: string
      transliterated?: boolean
    }>('/api/ai/prepare-script', params)
    return response.data
  },

  seo: async (params: {
    topic: string
    script?: string
    region?: string
    category?: string
    channel_slug?: string
    language?: string
  }) => {
    const response = await apiClient.post('/api/ai/seo', params)
    return response.data
  },

  // POST /api/ai/score - retention score for a script
  score: async (script: string, channelSlug?: string) => {
    const response = await apiClient.post('/api/ai/score', { script, channel_slug: channelSlug || undefined })
    return response.data
  },
}

// ── Notifications API ─────────────────────────────────────────────────────────

export type NotificationPrefs = {
  notify_on_complete: boolean
  notify_on_error: boolean
  in_app_on_complete: boolean
  in_app_on_error: boolean
  email_override: string | null
  /** Welcome, tips and credit reminders. Billing notices are sent regardless. */
  lifecycle_emails?: boolean
}

export type InboxNotification = {
  notification_id: string
  type: string
  severity: 'info' | 'success' | 'warning' | 'error'
  title: string
  message: string | null
  action_url: string | null
  source_type: string | null
  source_id: string | null
  read_at: string | null
  dismissed_at: string | null
  created_at: string
}

export const notificationsApi = {
  inbox: async (params?: { unread_only?: boolean; cursor?: string | null }) => {
    const response = await apiClient.get<{
      ok: boolean
      items: InboxNotification[]
      unread_count: number
      next_cursor: string | null
    }>('/api/notifications', { params: { limit: 10, ...params } })
    return response.data
  },
  unreadCount: async (): Promise<number> => {
    const response = await apiClient.get('/api/notifications/unread-count')
    return Number(response.data?.unread_count ?? 0)
  },
  markRead: async (id: string) => {
    const response = await apiClient.patch(`/api/notifications/${encodeURIComponent(id)}/read`)
    return response.data
  },
  markAllRead: async (before?: string) => {
    const response = await apiClient.post('/api/notifications/read-all', { before })
    return response.data
  },
  dismiss: async (id: string) => {
    const response = await apiClient.patch(`/api/notifications/${encodeURIComponent(id)}/dismiss`)
    return response.data
  },
  dismissAll: async (before?: string) => {
    const response = await apiClient.post('/api/notifications/dismiss-all', { before })
    return response.data
  },
  // GET /api/user/notifications
  getPrefs: async (): Promise<{ prefs: NotificationPrefs; smtp_configured: boolean }> => {
    const response = await apiClient.get('/api/user/notifications')
    return response.data
  },
  // PUT /api/user/notifications
  updatePrefs: async (prefs: NotificationPrefs) => {
    const response = await apiClient.put('/api/user/notifications', prefs)
    return response.data
  },
  // POST /api/user/notifications/test
  sendTest: async (): Promise<{ ok: boolean; sent_to: string }> => {
    const response = await apiClient.post('/api/user/notifications/test')
    return response.data
  },
  // POST /api/user/notifications/unsubscribe — signed link from a lifecycle email; no login needed
  unsubscribe: async (u: string, t: string): Promise<{ ok: boolean }> => {
    const response = await apiClient.post('/api/user/notifications/unsubscribe', null, { params: { u, t } })
    return response.data
  },
}

// ── Account / Profile API ─────────────────────────────────────────────────────

export type UserProfile = {
  user_id: string
  email: string
  plan: 'free' | 'own_keys' | 'starter' | 'pro' | 'studio' | 'agency' | 'unlimited' | 'enterprise'
  display_name: string
  /** @deprecated Credits are the currency; the video counter is no longer
   *  incremented or displayed. Kept optional for API back-compat. */
  videos_used_this_month?: number
}

export const accountApi = {
  // GET /api/user/profile
  getProfile: async (): Promise<{ profile: UserProfile }> => {
    const response = await apiClient.get('/api/user/profile')
    return response.data
  },
  // PUT /api/user/profile
  updateProfile: async (display_name: string) => {
    const response = await apiClient.put('/api/user/profile', { display_name })
    return response.data
  },
  // DELETE /api/user/account
  deleteAccount: async () => {
    const response = await apiClient.delete('/api/user/account')
    return response.data
  },
}

// ── Channel Ops API ───────────────────────────────────────────────────────────
// ── Channel Profiles API (per-channel video defaults: visuals, captions) ───────
export const channelProfilesApi = {
  // GET /api/channel-profiles/{slug} → { ok, profile }
  get: async (slug: string) => {
    const response = await apiClient.get(`/api/channel-profiles/${encodeURIComponent(slug)}`)
    return response.data as { ok: boolean; profile: Record<string, any> }
  },

  // POST /api/channel-profiles/{slug} (partial save — only sent fields are updated)
  update: async (slug: string, fields: {
    channel_name?: string
    tone?: string
    preview_voice_id?: string
    elevenlabs_voice_id?: string | null
    tts_provider?: 'edge' | 'elevenlabs' | 'gtts' | null
    publishing_language?: 'channel' | 'roman_hindi'
    script_preparation?: 'verbatim' | 'native_script'
    default_format?: 'longform' | 'short'
    default_long_duration_minutes?: number
    default_companion_shorts_count?: number
    default_companion_shorts_mode?: 'separate' | 'extract'
    niche?: string
    audience?: string
    shorts_duration_seconds?: number
    shorts_min_duration_seconds?: number | null
    shorts_max_duration_seconds?: number | null
    default_visual_source?: string
    default_art_style?: string
    default_image_provider?: string
    captions_enabled?: boolean
    made_for_kids?: boolean | null
    // YouTube category id for future uploads. Null clears the per-channel choice and falls back to the
    // platform default, which is why it is sent explicitly rather than omitted.
    category_id?: string | null
    language?: string
    // Multilingual dubbing. `target_languages` is the FULL ordered list and the
    // FIRST entry is the primary language -- `resolve_multilingual_config()`
    // treats languages[0] as primary and generates a variant for every later
    // entry. So it must include the channel's own language, not just the extras;
    // a list of length 1 means "no variants", which is why the pipeline's guard
    // is `len(target_languages) > 1`.
    multilingual_enabled?: boolean
    multilingual_strategy?: string
    target_languages?: string[]
    background_music_mode?: 'inherit' | 'none' | 'platform' | 'upload'
    background_music_track_id?: string | null
    background_music_asset_id?: string | null
    background_music_volume_db?: number | null
  }) => {
    const response = await apiClient.post(`/api/channel-profiles/${encodeURIComponent(slug)}`, fields)
    return response.data as { ok: boolean; profile: Record<string, any> }
  },
}

export const channelOpsApi = {
  // GET /api/channel/video-categories — YouTube's real, region-specific category list plus this
  // channel's saved default. Cached server-side for a day (1 quota unit per region).
  videoCategories: async (channel?: string, region = 'SE') => {
    const response = await apiClient.get('/api/channel/video-categories', {
      params: { ...(channel ? { channel } : {}), region },
    })
    return response.data as {
      ok: boolean
      region: string
      channel: string
      default_id: string | null
      categories: Array<{ id: string; title: string }>
    }
  },

  // GET /api/channel/audit?slug
  audit: async (slug?: string) => {
    const response = await apiClient.get('/api/channel/audit', {
      params: slug ? { slug } : {},
    })
    return response.data
  },

  // POST /api/channel/update
  update: async (payload: {
    channel?: string
    description?: string
    keywords?: string
    country?: string
    language?: string
    trailerVideoId?: string
  }) => {
    const response = await apiClient.post('/api/channel/update', payload)
    return response.data
  },

  // POST /api/channel/suggest-branding
  suggestBranding: async (payload: {
    channel?: string
    title?: string
    description?: string
    keywords?: string
    focus?: string
  }) => {
    const response = await apiClient.post('/api/channel/suggest-branding', payload)
    return response.data
  },

  // POST /api/channel/fix-video  { videoId, channel }
  fixVideo: async (videoId: string, channel?: string) => {
    const response = await apiClient.post('/api/channel/fix-video', { videoId, channel })
    return response.data
  },

  // POST /api/channel/fix-selected  { videoIds, channel } - bulk-fix an explicit selection
  fixSelected: async (videoIds: string[], channel?: string) => {
    const response = await apiClient.post('/api/channel/fix-selected', { videoIds, channel })
    return response.data
  },

  // POST /api/channel/bulk-preview  { videoIds, operations, channel } - dry run, writes nothing
  bulkPreview: async (videoIds: string[], operations: Array<{ field: string; action: string; value?: any }>, channel?: string) => {
    const response = await apiClient.post('/api/channel/bulk-preview', { videoIds, operations, channel })
    return response.data
  },

  // POST /api/channel/bulk-apply  { videoIds, operations, channel, confirm } - edits live videos
  bulkApply: async (videoIds: string[], operations: Array<{ field: string; action: string; value?: any }>, channel?: string, confirm = false) => {
    const response = await apiClient.post('/api/channel/bulk-apply', { videoIds, operations, channel, confirm })
    return response.data
  },

  // POST /api/channel/fix-all  { channel }
  fixAll: async (channel?: string) => {
    const response = await apiClient.post('/api/channel/fix-all', { channel })
    return response.data
  },

  // POST /api/channel/audit/coach  { channel } → AI coaching layer on top of the rule-based audit
  auditCoach: async (channel?: string) => {
    const response = await apiClient.post('/api/channel/audit/coach', { channel })
    return response.data
  },

  // GET /api/channel/benchmark?slug&compare → compare against another public channel
  benchmark: async (compare: string, slug?: string) => {
    const response = await apiClient.get('/api/channel/benchmark', {
      params: { compare, ...(slug ? { slug } : {}) },
    })
    return response.data
  },

  // POST /api/channel/keyword-clusters { topic, channel } → real YouTube-data-backed
  // keyword clusters with competition read + recommendation per cluster.
  // Rate-limited server-side (5/hour) since each call spends real YouTube API quota.
  keywordClusters: async (topic: string, channel?: string) => {
    const response = await apiClient.post('/api/channel/keyword-clusters', { topic, channel })
    return response.data
  },

  // POST /api/channel/rank-check { videoId, keyword, channel } → real YouTube search
  // rank snapshot for this video+keyword, stored for future "explain movement" calls.
  // Shares the same 5/hour rate limit as keywordClusters (same quota cost).
  rankCheck: async (videoId: string, keyword: string, channel?: string) => {
    const response = await apiClient.post('/api/channel/rank-check', { videoId, keyword, channel })
    return response.data
  },

  // GET /api/channel/rank-history?videoId&keyword → past rank snapshots, most recent first
  rankHistory: async (videoId: string, keyword: string) => {
    const response = await apiClient.get('/api/channel/rank-history', { params: { videoId, keyword } })
    return response.data
  },

  // POST /api/channel/collaborators - creators in this niche worth approaching.
  // Costs the same YouTube quota as keywordClusters, and shares its 5/hour per-user budget.
  collaborators: async (channel?: string) => {
    const response = await apiClient.post('/api/channel/collaborators', { channel })
    return response.data
  },

  // GET /api/channel/rank-narrative?videoId&keyword → AI narrative explaining movement
  // between the two most recent rank checks (requires 2+ checks to exist)
  rankNarrative: async (videoId: string, keyword: string) => {
    const response = await apiClient.get('/api/channel/rank-narrative', { params: { videoId, keyword } })
    return response.data
  },
}

// ── Upload Studio API ─────────────────────────────────────────────────────────
export const studioApi = {
  // GET /api/studio/videos → { ok, videos: [{name, path, size_mb, dir, mtime}] }
  videos: async () => {
    const response = await apiClient.get('/api/studio/videos')
    return response.data
  },

  // GET /api/studio/info/{encoded_path} → { ok, name, path, duration, duration_str, width, height, codec, fps, size_mb }
  info: async (videoPath: string) => {
    const encoded = encodeURIComponent(videoPath)
    const response = await apiClient.get(`/api/studio/info/${encoded}`)
    return response.data
  },

  // POST /api/studio/extract-clips → { ok, clips: [{label, path, duration, size_mb}] }
  extractClips: async (videoPath: string, clips: Array<{ start: number; end: number; label: string }>) => {
    const response = await apiClient.post('/api/studio/extract-clips', {
      video_path: videoPath,
      clips,
    })
    return response.data
  },

  // POST /api/studio/upload-main → { ok, video_id, url }
  uploadMain: async (payload: {
    video_path: string
    title: string
    description?: string
    tags?: string[]
    channel?: string
    thumbnail_path?: string
    thumbnail_data?: string
    privacy_status?: 'public' | 'unlisted' | 'private'
    notify_subscribers?: boolean
  }) => {
    const response = await apiClient.post('/api/studio/upload-main', payload)
    return response.data
  },

  // POST /api/studio/upload-clips → { ok, ... }
  uploadClips: async (payload: {
    clip_paths: string[]
    title: string
    description?: string
    tags?: string[]
    channel?: string
    youtube_shorts?: boolean
    social_platforms?: boolean
    include_stories?: boolean
    privacy_status?: 'public' | 'unlisted' | 'private'
    notify_subscribers?: boolean
  }) => {
    const response = await apiClient.post('/api/studio/upload-clips', payload)
    return response.data
  },

  // POST /api/studio/generate-metadata → { ok, description, tags[], captions{...} }
  generateMetadata: async (title: string, channel?: string, contentFormat: 'video' | 'short' = 'video') => {
    const response = await apiClient.post('/api/studio/generate-metadata', {
      title, channel, content_format: contentFormat,
    })
    return response.data
  },

  // POST /api/studio/delete → { ok, deleted }
  deleteVideo: async (videoPath: string) => {
    const response = await apiClient.post('/api/studio/delete', { video_path: videoPath })
    return response.data
  },

  // POST /api/studio/import/analyze { url } → { ok, video_id, title, duration, suggested_clips: [...] }
  // Fetches real captions (no video download) and asks Claude for 2-3 clip-worthy
  // moments grounded in the actual transcript timing. Rate-limited (10/hour).
  importAnalyze: async (url: string) => {
    const response = await apiClient.post('/api/studio/import/analyze', { url })
    return response.data
  },

  // POST /api/studio/import/extract { url, clips } → { ok, clips: [{label, path, duration, size_mb}] }
  // Downloads the source video (cached after first time) and extracts the given
  // clips - same shape/flow as extractClips() above.
  importExtract: async (url: string, clips: Array<{ start: number; end: number; label: string }>) => {
    const response = await apiClient.post('/api/studio/import/extract', { url, clips })
    return response.data
  },

  // ── Creator Studio assets (Phase 1) ───────────────────────────────────────
  // A creator's own source video, before it is published. Owner-scoped on the server; URLs carry
  // `public_id`, never a filesystem path.

  // GET /api/studio/assets?status=&limit=&offset= → { ok, count, assets[] }
  assets: async (params?: { status?: string; limit?: number; offset?: number }) => {
    const response = await apiClient.get('/api/studio/assets', { params })
    return response.data
  },

  // GET /api/studio/assets/{public_id} → { ok, asset, publications[] }
  asset: async (publicId: string) => {
    const response = await apiClient.get(`/api/studio/assets/${encodeURIComponent(publicId)}`)
    return response.data
  },

  // POST /api/studio/assets (multipart) → { ok, asset }
  // Streamed by the server with a size cap, and validated with ffprobe (extension alone is not
  // enough). `onProgress` is the browser's upload byte count, not a render percentage.
  createAsset: async (
    file: File,
    opts?: {
      title?: string
      channelSlug?: string
      onProgress?: (percent: number) => void
      signal?: AbortSignal
    },
  ) => {
    const form = new FormData()
    form.append('file', file)
    if (opts?.title) form.append('title', opts.title)
    if (opts?.channelSlug) form.append('channel_slug', opts.channelSlug)
    const response = await apiClient.post('/api/studio/assets', form, {
      // Let the browser set the multipart boundary; only the auth header is added by the client.
      headers: { 'Content-Type': 'multipart/form-data' },
      signal: opts?.signal,
      onUploadProgress: (event) => {
        if (!opts?.onProgress) return
        const total = event.total ?? 0
        if (total > 0) opts.onProgress(Math.min(99, Math.round((event.loaded / total) * 100)))
      },
    })
    return response.data
  },

  // PATCH /api/studio/assets/{public_id} → { ok, asset }
  updateAsset: async (
    publicId: string,
    payload: { title?: string; description?: string; tags?: string[]; channel_slug?: string | null },
  ) => {
    const response = await apiClient.patch(
      `/api/studio/assets/${encodeURIComponent(publicId)}`,
      payload,
    )
    return response.data
  },

  // POST /api/studio/assets/{public_id}/preview-url → { ok, url, expires_in }
  // The file route needs the Authorization header, which a <video src> cannot send; this mints a
  // short-lived, asset-scoped URL instead.
  previewUrl: async (publicId: string) => {
    const response = await apiClient.post(
      `/api/studio/assets/${encodeURIComponent(publicId)}/preview-url`,
      {},
    )
    return response.data as {
      ok: boolean
      url: string
      expires_in: number
      thumbnail_url?: string
    }
  },

  // POST /api/studio/assets/{public_id}/thumbnail → { ok, asset }
  // Extracts one frame from the source as the asset's cover image. Stored server-side so publish
  // reuses the chosen frame instead of silently re-extracting a different one at upload time.
  generateThumbnail: async (publicId: string, timeS?: number) => {
    const response = await apiClient.post(
      `/api/studio/assets/${encodeURIComponent(publicId)}/thumbnail`,
      timeS !== undefined ? { time_s: timeS } : {},
    )
    return response.data
  },

  saveThumbnail: async (publicId: string, image: string) => {
    const response = await apiClient.put(
      `/api/studio/assets/${encodeURIComponent(publicId)}/thumbnail`, { image },
    )
    return response.data
  },

  // POST /api/studio/assets/{public_id}/publications → { ok, job_id, publication }
  // Durable: `publishing` → `published` (with external_id) or `failed` (with last_error). 409 when
  // the asset is already publishing or already published.
  publishAsset: async (
    publicId: string,
    payload: {
      platform?: 'youtube'
      channel_slug?: string
      title?: string
      description?: string
      tags?: string[]
      privacy_status?: 'public' | 'unlisted' | 'private'
      made_for_kids?: boolean
      scheduled_at?: string
    },
  ) => {
    const response = await apiClient.post(
      `/api/studio/assets/${encodeURIComponent(publicId)}/publications`,
      payload,
    )
    return response.data
  },

  // GET /api/studio/publications/{publication_id}/analytics → { available, views, watch_time_minutes, avg_view_duration_seconds, analytics_fetched_at, reason? }
  // Real YouTube Analytics per publication. `available: false` means "not published yet" or
  // "analytics unavailable" — never zeros masquerading as measured data.
  publicationAnalytics: async (publicationId: number) => {
    const response = await apiClient.get(
      `/api/studio/publications/${encodeURIComponent(String(publicationId))}/analytics`,
    )
    return response.data as {
      available: boolean
      reason: string | null
      views: number | null
      watch_time_minutes: number | null
      avg_view_duration_seconds: number | null
      analytics_fetched_at: string | null
    }
  },

  // GET /api/studio/recoverable-renders → { ok, count, renders: [{job_id,title,status,channel_slug,size_bytes,start_time}] }
  // Finished pipeline jobs whose render is still on disk and not yet in the library. This is the
  // "the upload failed, not the render" recovery path.
  recoverableRenders: async () => {
    const response = await apiClient.get('/api/studio/recoverable-renders')
    return response.data as {
      ok: boolean
      count: number
      renders: Array<{
        job_id: string
        title: string
        status: string
        channel_slug: string | null
        youtube_id: string | null
        start_time: string | null
        size_bytes: number
      }>
    }
  },

  // POST /api/studio/recoverable-renders/{job_id} → { ok, asset, already_in_library }
  // Idempotent: the same job returns the same asset, so a double click cannot publish twice.
  recoverRender: async (jobId: string) => {
    const response = await apiClient.post(
      `/api/studio/recoverable-renders/${encodeURIComponent(jobId)}`,
      {},
    )
    return response.data as {
      ok: boolean
      asset: { public_id: string }
      already_in_library: boolean
    }
  },
}

// ── Custom Studio API ─────────────────────────────────────────────────────────
export const customStudioApi = {
  // GET /api/custom-studio/status → { status, step, pct, message, youtube_url, error }
  status: async () => {
    const response = await apiClient.get('/api/custom-studio/status')
    return response.data
  },

  // GET /api/custom-studio/clips → { ok, clips: [{name, size_mb}] }
  listClips: async () => {
    const response = await apiClient.get('/api/custom-studio/clips')
    return response.data
  },

  // POST /api/custom-studio/upload-clips (multipart) → { ok, saved[], total_clips }
  uploadClips: async (formData: FormData) => {
    const res = await _authFetch(`${_apiBase()}/api/custom-studio/upload-clips`, {
      method: 'POST',
      body: formData,
    })
    return res.json()
  },

  // POST /api/custom-studio/upload-narration (multipart) → { ok, filename, duration }
  uploadNarration: async (formData: FormData) => {
    const res = await _authFetch(`${_apiBase()}/api/custom-studio/upload-narration`, {
      method: 'POST',
      body: formData,
    })
    return res.json()
  },

  // DELETE /api/custom-studio/clips/{filename} → { ok }
  deleteClip: async (filename: string) => {
    const response = await apiClient.delete(`/api/custom-studio/clips/${encodeURIComponent(filename)}`)
    return response.data
  },

  // POST /api/custom-studio/run → { ok, ... }
  run: async (payload: {

    topic: string
    scriptText: string
    clips: string[]
    assignment?: Record<string, string>
    voice_id?: string
    tts_provider?: string
    el_voice_id?: string
    narration_audio?: string
    language?: string
    channel_slug?: string
    seoTitle?: string
    seoDescription?: string
    seoTags?: string
  }) => {
    const response = await apiClient.post('/api/custom-studio/run', payload)
    return response.data
  },
}

// ── Calendar API ──────────────────────────────────────────────────────────────
export const calendarApi = {
  // GET /api/calendar/events?start=YYYY-MM-DD&end=YYYY-MM-DD&channel_slug=
  events: async (start: string, end: string, channelSlug?: string) => {
    const response = await apiClient.get('/api/calendar/events', {
      params: {
        start,
        end,
        ...(channelSlug ? { channel_slug: channelSlug } : {}),
      },
    })
    return response.data
  },

  // POST /api/calendar/update-scheduled  { topic_id, scheduled_at }
  // `scheduledAt` is an ISO instant, not a date: the runner compares against the current time, so a
  // topic for 18:00 must carry 18:00. Pass null to take it off the calendar.
  updateScheduled: async (topicId: number, scheduledAt: string | null, exactPublish = false) => {
    const response = await apiClient.post('/api/calendar/update-scheduled', {
      topic_id: topicId,
      scheduled_at: scheduledAt,
      exact_publish: exactPublish,
    })
    return response.data
  },
}

// ── Public API (no signup required) ───────────────────────────────────────────
export const publicApi = {
  // POST /api/public/seo-analyze { url } - free SEO checklist for any public YouTube video
  seoAnalyze: async (url: string) => {
    const response = await apiClient.post('/api/public/seo-analyze', { url })
    return response.data
  },

  // GET /api/public/api-key-costs - typical provider cost of one video, per BYOK service
  apiKeyCosts: async (): Promise<{ providers: Record<string, { usd: number | null; basis: string; estimated?: boolean }> }> => {
    const response = await apiClient.get('/api/public/api-key-costs')
    return response.data
  },
}


// ── Kids / Animated Promo API ─────────────────────────────────────────────────
export type CropPosition = 'left' | 'center' | 'right' | 'fit'
export interface PortraitSettings {
  start_seconds: number
  end_seconds: number
  framing: CropPosition
  changes: { time: number; framing: CropPosition }[]
  captions: 'off' | 'top' | 'bottom'
  caption_revision: number
}
export interface PortraitPublishForm {
  title: string
  description: string
  tags: string
  channel: string
  visibility: 'private' | 'unlisted' | 'public'
  made_for_kids: boolean
  caption_language: string
  include_captions: boolean
  cover_revision: string
}

export interface PortraitPublication extends Partial<PortraitPublishForm> {
  status: 'ready' | 'preparing' | 'uploading' | 'delivering' | 'published' | 'failed' | 'unconfirmed'
  video_id?: string
  cover?: {status: string; message?: string}
  captions?: {status: string; message?: string}
}

function portraitExportPath(genId: string, id: string) {
  return `/api/promo/animated/generation/${encodeURIComponent(genId)}/portrait-exports/${encodeURIComponent(id)}`
}

export interface SavedPortrait extends PortraitSettings {
  label?: string
  youtube_video_id?: string
  id: string
  created_at: string
}

export interface SeriesCardContent {
  setting: string
  setting_artwork?: string
  cast: {
    name: string; outfit: string; height: string; personality: string
    pronunciation?: string; pronunciation_audio?: string
  }[]
}

export interface SeriesCard extends SeriesCardContent {
  revision: number
  generation_id: string
  source_version: string
}

export interface SceneCorrection {
  id: string
  source: string
  time: number
  direction: string
  index: number
  credits: number
  linked_next: boolean
  occurrence?: number
  occurrence_count?: number
  lock_recording?: boolean
  candidate?: string
}

function correctionPath(genId: string, noteId?: string) {
  const base = `/api/promo/animated/generation/${encodeURIComponent(genId)}/corrections`
  return noteId ? `${base}/${encodeURIComponent(noteId)}` : base
}

type SequelBrief = {key: string; title: string; idea: string; setting: string}
type SequelBriefSnapshot = {version: string; brief: SequelBrief | null; used_key?: string | null}

export interface CaptionTimingVersion {
  revision: number
  cues: {start: number; end: number; text: string}[]
  lyric_mismatches?: number[]
}

export type SavedChorus = {first_line: number; last_line: number; caption_revision: number; start: number; end: number}

export interface SavedRoughCut {
  id: string
  label: string
  durations: number[]
  audio_seconds: number
  stale: boolean
}

export type FinishedCutReport = {
  duration: number
  width: number
  height: number
  has_audio: boolean
  issues: {kind: string; start: number; end: number; message: string}[]
}

export type StoryboardDirectionChange = {
  scene_number: number
  visual_keyword: string
  performance_note?: string
  continue_from_previous?: boolean
  reason: string
}

export type StoryboardDirectionReview = {
  signature: string
  summary: string
  changes: StoryboardDirectionChange[]
}

export const kidsApi = {
  animationRecommendations: async (channel: string, aspect_ratio: '16:9' | '9:16', purpose: string, duration_seconds: number) =>
    (await apiClient.get<{
      indexed: number; curves: number; paired: number; recommendation: string | null; packaging: string | null
      pattern: {state: string; videos: number; share: number | null; window: [number, number] | null}
    }>('/api/promo/animated/recommendations', {params: {channel, aspect_ratio, purpose, duration_seconds}})).data,

  reviewFinishedCut: async (genId: string, source_version: string): Promise<FinishedCutReport> =>
    (await apiClient.get(`/api/promo/animated/generation/${encodeURIComponent(genId)}/finished-cut-review`,
      {params: {source_version}, timeout: 240_000})).data,

  reviewStoryboardDirection: async (genId: string): Promise<StoryboardDirectionReview> =>
    (await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(genId)}/storyboard-direction`)).data,

  applyStoryboardDirection: async (genId: string, signature: string, changes: StoryboardDirectionChange[]) =>
    (await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(genId)}/storyboard-direction/apply`,
      {signature, changes})).data,

  draftShotDirection: async (project_id: string, context: string) =>
    (await apiClient.post<{visual_keyword: string; performance_note?: string}>(
      '/api/promo/animated/shot-direction', {project_id, context},
    )).data,

  draftSetup: async (request: {purpose: 'movie' | 'rhyme'; brief: string}) =>
    (await apiClient.post<Partial<Record<'outline' | 'supportingCast' | 'wardrobe' | 'songTiming', string>>>(
      '/api/promo/animated/setup-draft', request,
    )).data,

  draftCreativeField: async (request: {
    field: 'outline' | 'recording cues' | 'visible action' | 'dialogue' | 'performance' | 'wardrobe' | 'supporting cast'
      | 'character appearance' | 'animation style' | 'setting' | 'continuity' | 'personality' | 'episode summary'
      | 'audio direction' | 'music direction'
    action: 'draft' | 'improve' | 'shorten' | 'alternative'
    text: string
    context: string
    project_id?: string
  }) => (await apiClient.post<{text: string}>('/api/promo/animated/creative-draft', request)).data,

  async saveSceneNote(genId: string, source: string, time: number, direction: string, id: string, lockRecording = false) {
    return (await apiClient.post<SceneCorrection>(correctionPath(genId), {
      source_version: source, time, direction, note_id: id, lock_recording: lockRecording,
    })).data
  },
  async renderSceneTake(genId: string, noteId: string) {
    return (await apiClient.post<SceneCorrection>(correctionPath(genId, noteId) + '/render')).data
  },
  async sceneTakeClip(genId: string, noteId: string, replacement: boolean) {
    return (await apiClient.get<Blob>(correctionPath(genId, noteId) + '/clip', {
      params: { replacement }, responseType: 'blob',
    })).data
  },
  async applySceneTake(genId: string, noteId: string) {
    return (await apiClient.post<{ gen_id: string }>(correctionPath(genId, noteId) + '/apply')).data
  },
  readiness: async (resolution: '720p' | '1080p' = '720p', probe = false): Promise<AnimationProviderReadiness> => {
    const response = await apiClient.get('/api/promo/animated/readiness', {
      params: { resolution, probe },
    })
    return response.data
  },

  quality: async (genId: string): Promise<AnimationQualityReport> => {
    const response = await apiClient.post('/api/promo/animated/quality', { gen_id: genId })
    return response.data
  },

  resume: async (genId: string) => {
    const response = await apiClient.post(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}/resume`,
    )
    return response.data
  },

  // POST /api/promo/animated/generate → { ok, gen_id, status }
  generate: async (params: {
    purpose?: string
    draftKey?: string
    predecessorId?: string
    predecessorVersion?: string
    seriesCardRevision?: number
    episodeSetting?: string
    summaryRevision?: number
    previousEnding?: string
    lockedLyrics?: string
    aspectRatio?: '16:9' | '9:16'
    tempoBpm?: number
    title: string
    style?: string
    outline?: string
    channel?: string
    castIds?: number[]
    audioMode?: string
    voiceId?: string
    targetDurationSeconds?: number
  }) => {
    const response = await apiClient.post('/api/promo/animated/generate', {
      draft_key: params.draftKey, predecessor_id: params.predecessorId, predecessor_version: params.predecessorVersion, previous_ending: params.previousEnding, summary_revision: params.summaryRevision, series_card_revision: params.seriesCardRevision, episode_setting: params.episodeSetting,
      purpose: params.purpose, locked_lyrics: params.lockedLyrics, aspect_ratio: params.aspectRatio, tempo_bpm: params.tempoBpm,
      title: params.title,
      style: params.style ?? 'bright kids-friendly animation',
      outline: params.outline ?? '',
      channel: params.channel ?? '',
      character_profile_ids: params.castIds,
      audio_mode: params.audioMode ?? 'music',
      voice_id: params.voiceId ?? null,
      target_duration_seconds: params.targetDurationSeconds ?? 120,
    })
    return response.data
  },

  // GET /api/promo/animated/generation/{gen_id} → GenData
  poll: async (genId: string, signal?: AbortSignal) => {
    const response = await apiClient.get(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}`, {signal},
    )
    return response.data
  },

  pollStatus: async (genId: string, signal?: AbortSignal) => {
    const response = await apiClient.get(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}/status`, {signal},
    )
    return response.data as {
      status: string
      step?: string
      message?: string
      error?: string
    }
  },

  storySeries: async (offset: number) => {
    const response = await apiClient.get('/api/promo/animated/series', {params: {offset}})
    return response.data as {
      series: Array<{gen_id: string; title?: string}>
      previous_offset: number | null
      next_offset: number | null
    }
  },

  storyEpisodes: async (seriesId: string) => {
    const response = await apiClient.get('/api/promo/animated/series', {params: {series_id: seriesId}})
    return response.data as {
      episodes: Array<{gen_id: string; title?: string; status: string; episode_number: number;
        correction_of?: string; approved: boolean; approved_version?: string; recap?: string}>
      latest_approved_id: string | null
    }
  },

  generations: async () => {
    const response = await apiClient.get('/api/promo/animated/generations', { params: { include_drafts: true, limit: 20 } })
    return response.data as {
      ok: boolean
      generations: Array<{
        gen_id: string
        title?: string
        status: string
        series_id?: string
        correction_of?: string
        episode_number?: number
        predecessor_id?: string
        purpose?: string
        approved?: boolean
        audio_mode?: string
        updated_at?: string
      }>
    }
  },

  // POST /api/promo/animated/approve → { ok, status }
  // `coverageRatio` is the animation cost dial (core/animation_coverage.py): the
  // fraction of scenes that get their own generated clip. Omit for the default.
  // `resolution` is '720p' | '1080p' and must match the quote the user saw.
  approve: async (genId: string, coverageRatio?: number, resolution?: string,
    retry?: {missingShots: number[]; expectedCredits: number}) => {
    const response = await apiClient.post('/api/promo/animated/approve', {
      gen_id: genId,
      ...(coverageRatio === undefined ? {} : { coverage_ratio: coverageRatio }),
      ...(resolution === undefined ? {} : { resolution }),
      ...(retry ? {retry_missing_shots: retry.missingShots, expected_credits: retry.expectedCredits} : {}),
    })
    return response.data
  },

  // POST /api/promo/animated/publish → { ok, status }
  publish: async (params: {
    genId: string
    reviewedVersion?: string
    title: string
    description?: string
    tags?: string
    channel?: string
    visibility?: 'private' | 'unlisted' | 'public'
  }) => {
    const response = await apiClient.post('/api/promo/animated/publish', {
      gen_id: params.genId, reviewed_version: params.reviewedVersion,
      title: params.title,
      description: params.description ?? '',
      tags: params.tags ?? '',
      channel: params.channel ?? '',
      visibility: params.visibility ?? 'private',
    })
    return response.data
  },

  captionTiming: async (id: string, version: string, revision: number, timings: {start: number; end: number}[], lyricMismatches?: number[]) => {
    const response = await apiClient.put<CaptionTimingVersion>(`/api/promo/animated/generation/${encodeURIComponent(id)}/caption-timing`,
      {source_version: version, revision, timings, lyric_mismatches: lyricMismatches})
    return response.data
  },

  async addSongCast(id: string, channel: string, profileId: number, sceneNumber: number) {
    return (await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(id)}/song-cast`, {
      channel, profile_id: profileId, scene_number: sceneNumber,
    })).data
  },

  async keepChorus(id: string, version: string, revision: number, firstLine: number, lastLine: number) {
    return (await apiClient.put<SavedChorus>(`/api/promo/animated/generation/${encodeURIComponent(id)}/chorus`, {
      source_version: version, caption_revision: revision, first_line: firstLine, last_line: lastLine,
    })).data
  },

  async repeatChorus(id: string, version: string, chorus: SavedChorus) {
    return (await apiClient.post<{gen_id: string}>(`/api/promo/animated/generation/${encodeURIComponent(id)}/chorus/repeat`, {
      source_version: version, caption_revision: chorus.caption_revision, first_line: chorus.first_line, last_line: chorus.last_line,
    }, {timeout: 200000})).data
  },

  async confirmSeriesCard(id: string, version: string, revision: number, card: SeriesCardContent) {
    return (await apiClient.put<SeriesCard>(
      `/api/promo/animated/generation/${encodeURIComponent(id)}/series-card`,
      { source_version: version, revision, ...card },
    )).data
  },

  async captionTranscript(id: string, sourceVersion: string) {
    return (await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(id)}/caption-transcript`, null,
      {params: {source_version: sourceVersion}, timeout: 240_000})).data as {words: unknown[]}
  },

  async sequelBrief(id: string, version: string) {
    return (await apiClient.get<SequelBriefSnapshot>(
      `/api/promo/animated/generation/${encodeURIComponent(id)}/sequel-brief`,
      {params: {source_version: version}},
    )).data
  },

  async saveSequelBrief(id: string, sourceVersion: string, version: string, brief: SequelBrief) {
    return (await apiClient.put<SequelBriefSnapshot>(
      `/api/promo/animated/generation/${encodeURIComponent(id)}/sequel-brief`,
      {source_version: sourceVersion, version, draft_key: brief.key, title: brief.title, idea: brief.idea, setting: brief.setting},
    )).data
  },

  async draftSequelIdea(id: string, sourceVersion: string, input: {
    summary: string; title: string; idea: string; setting: string; durationSeconds: number
  }) {
    return (await apiClient.post<{idea: string}>(
      `/api/promo/animated/generation/${encodeURIComponent(id)}/sequel-idea`,
      {source_version: sourceVersion, summary: input.summary, title: input.title, idea: input.idea,
        setting: input.setting, duration_seconds: input.durationSeconds},
    )).data
  },

  async approveStorySummary(id: string, version: string, revision: number, text: string) {
    return (await apiClient.put<{ text: string; revision: number }>(
      `/api/promo/animated/generation/${encodeURIComponent(id)}/story-summary`,
      { source_version: version, revision, text },
    )).data
  },

  reviewCut: async (genId: string, version: string, approved: boolean, captionRevision: number) => {
    await apiClient.put(`/api/promo/animated/generation/${encodeURIComponent(genId)}/review`,
      { source_version: version, approved, caption_revision: captionRevision })
  },

  retryCover: async (id: string) => {
    const response = await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(id)}/cover/retry`)
    return response.data as { ok: boolean; message: string }
  },

  loadCover: async (genId: string, sourceVersion: string): Promise<string | null> => {
    const response = await apiClient.get(`/api/promo/animated/generation/${encodeURIComponent(genId)}/cover`,
      { params: { source_version: sourceVersion } })
    return response.data.image
  },

  saveCover: async (genId: string, sourceVersion: string, image: string) => {
    await apiClient.put(`/api/promo/animated/generation/${encodeURIComponent(genId)}/cover`,
      { image }, { params: { source_version: sourceVersion } })
  },

  async portraitReview(genId: string, version: string, id: string) {
    return (await apiClient.get<{publication: PortraitPublication; cover: string | null; cover_revision: string}>(
      portraitExportPath(genId, id) + '/publication', {params: {source_version: version}})).data
  },
  async portraitCover(genId: string, version: string, id: string, image: string) {
    return (await apiClient.put<{cover_revision: string}>(portraitExportPath(genId, id) + '/cover', {image},
      {params: {source_version: version}})).data
  },
  async publishPortrait(genId: string, version: string, id: string, form: PortraitPublishForm) {
    return (await apiClient.post<PortraitPublication>(portraitExportPath(genId, id) + '/publish', form,
      {params: {source_version: version}})).data
  },
  async retryPortraitAttachments(genId: string, version: string, id: string) {
    return (await apiClient.post<PortraitPublication>(portraitExportPath(genId, id) + '/retry-attachments', null,
      {params: {source_version: version}})).data
  },
  async reconnectPortrait(genId: string, version: string, id: string, videoId: string) {
    return (await apiClient.post<PortraitPublication>(portraitExportPath(genId, id) + '/reconnect', null,
      {params: {source_version: version, video_id: videoId}})).data
  },

  async listPortraits(genId: string, version: string) {
    return (await apiClient.get<SavedPortrait[]>(`/api/promo/animated/generation/${encodeURIComponent(genId)}/portrait-exports`,
      {params: {source_version: version}})).data
  },
  async savePortrait(genId: string, version: string, settings: PortraitSettings) {
    return (await apiClient.post<SavedPortrait>(`/api/promo/animated/generation/${encodeURIComponent(genId)}/portrait-exports`,
      {...settings, source_version: version}, {timeout: 300000})).data
  },
  async portraitAsset(genId: string, version: string, id: string, asset: 'video' | 'captions') {
    return (await apiClient.get<Blob>(`/api/promo/animated/generation/${encodeURIComponent(genId)}/portrait-exports/${encodeURIComponent(id)}/${asset}`,
      {params: {source_version: version}, responseType: 'blob'})).data
  },

  portrait: async (genId: string, start: number, end: number, framing: string, sourceVersion: string): Promise<Blob> => {
    const response = await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(genId)}/portrait`, {
      start_seconds: start, end_seconds: end, framing, source_version: sourceVersion,
    }, { responseType: 'blob', timeout: 300000 })
    return response.data
  },

  async saveTeachingGraphics(genId: string, version: string, cues: {text: string; start: number; end: number}[]) {
    return (await apiClient.post<{gen_id: string}>(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}/teaching-graphics`,
      {source_version: version, cues},
    )).data
  },

  async repairPicture(genId: string, version: string, range: {start: number; end: number}, replacement: File) {
    const form = new FormData()
    form.set('source_version', version)
    form.set('start', String(range.start))
    form.set('end', String(range.end))
    form.set('replacement', replacement)
    return (await apiClient.post<{gen_id: string}>(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}/picture-repair`,
      form, {timeout: 650000, headers: {'Content-Type': 'multipart/form-data'}},
    )).data
  },

  async shotTimeline(genId: string, sourceVersion: string) {
    return (await apiClient.get<{shots: {scene_index: number; start: number; end: number}[]}>(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}/shot-timeline`,
      {params: {source_version: sourceVersion}},
    )).data.shots
  },

  preview: async (genId: string, audioVersion?: string): Promise<Blob> => {
    const response = await apiClient.get(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}/preview`,
      { responseType: 'blob', params: { audio_version: audioVersion } },
    )
    return response.data
  },

  async getRoughCut(genId: string): Promise<SavedRoughCut | null> {
    return (await apiClient.get(`/api/promo/animated/generation/${encodeURIComponent(genId)}/rough-cut`)).data
  },

  async roughCutSongQuote(genId: string): Promise<{credits: number; duration_seconds: number}> {
    return (await apiClient.get(`/api/promo/animated/generation/${encodeURIComponent(genId)}/rough-cut/song-quote`)).data
  },

  async generateRoughCutSong(genId: string, provider: 'elevenlabs' | 'suno', direction: string): Promise<Blob> {
    return (await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(genId)}/rough-cut/song`,
      {provider, direction}, {responseType: 'blob', timeout: 240_000})).data
  },

  async prepareRoughCutSample(genId: string, approved_id: string, first_shot: number, shot_count: 1 | 2) {
    return (await apiClient.post<{gen_id: string}>(
      `/api/promo/animated/generation/${encodeURIComponent(genId)}/rough-cut/sample`,
      {approved_id, first_shot, shot_count},
    )).data
  },

  async suggestPortrait(genId: string, source_version: string, start_seconds: number, end_seconds: number) {
    return (await apiClient.post<{
      framing: CropPosition; changes: PortraitSettings['changes'];
      shots: {time: number; framing: CropPosition; reason: string}[]
    }>(`/api/promo/animated/generation/${encodeURIComponent(genId)}/portrait-suggestions`,
      {source_version, start_seconds, end_seconds}, {timeout: 180_000})).data
  },

  async roughCutRecording(genId: string): Promise<Blob> {
    return (await apiClient.get(`/api/promo/animated/generation/${encodeURIComponent(genId)}/rough-cut/audio`, {
      responseType: 'blob',
    })).data
  },

  async approveRoughCut(genId: string, durations: number[], recording: File): Promise<SavedRoughCut> {
    const body = new FormData()
    body.append('durations', JSON.stringify(durations))
    body.append('recording', recording)
    return (await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(genId)}/rough-cut`, body, {
      headers: {'Content-Type': 'multipart/form-data'}, timeout: 180_000,
    })).data
  },

  async clearRoughCut(genId: string, expectedId: string) {
    await apiClient.delete(`/api/promo/animated/generation/${encodeURIComponent(genId)}/rough-cut`, {
      params: {expected_id: expectedId},
    })
  },

  async saveRecording(genId: string, sourceVersion: string, recording: File) {
    const body = new FormData()
    body.append('source_version', sourceVersion)
    body.append('recording', recording)
    return (await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(genId)}/recording`, body, {
      headers: {'Content-Type': 'multipart/form-data'}, timeout: 180_000,
    })).data
  },

  audioQuote: async (genId: string, audioMode: 'voice' | 'dialogue' | 'music' | 'native') => {
    const response = await apiClient.post('/api/promo/animated/audio/quote', {
      gen_id: genId,
      audio_mode: audioMode,
    })
    return response.data as {
      ok: boolean
      audio_mode: 'voice' | 'dialogue' | 'music' | 'native'
      credits: number
      cost_usd: number
      duration_seconds: number
    }
  },

  audioRemix: async (params: {
    genId: string
    audioMode: 'voice' | 'dialogue' | 'music' | 'native'
    voiceId?: string
    prompt?: string
    musicDirection?: string
    musicLyrics?: string
    syncMode?: 'trim' | 'loop'
    musicProvider?: 'auto' | 'elevenlabs' | 'suno'
  }) => {
    const response = await apiClient.post('/api/promo/animated/audio/remix', {
      gen_id: params.genId,
      audio_mode: params.audioMode,
      voice_id: params.voiceId || null,
      prompt: params.prompt || null,
      music_direction: params.musicDirection || '',
      music_lyrics: params.musicLyrics || '',
      sync_mode: params.syncMode || 'trim',
      music_provider: params.musicProvider || 'auto',
    })
    return response.data
  },

  async musicDirection(genId: string, sourceVersion: string, vocals: boolean): Promise<{direction: string}> {
    const url = `/api/promo/animated/generation/${encodeURIComponent(genId)}/music-direction`
    return (await apiClient.get(url, {params: {source_version: sourceVersion, vocals}})).data
  },

  async draftMusicDirection(genId: string, sourceVersion: string, provider: 'elevenlabs' | 'suno',
    vocals: boolean, direction?: string): Promise<{direction: string}> {
    const url = `/api/promo/animated/generation/${encodeURIComponent(genId)}/music-direction`
    return (await apiClient.post(url, {source_version: sourceVersion, provider, vocals, direction})).data
  },

  async draftMusicLyrics(genId: string, sourceVersion: string, provider: 'elevenlabs' | 'suno',
    currentLyrics: string, musicDirection: string): Promise<{lyrics: string}> {
    const url = `/api/promo/animated/generation/${encodeURIComponent(genId)}/music-lyrics`
    return (await apiClient.post(url, {
      source_version: sourceVersion, provider, current_lyrics: currentLyrics, music_direction: musicDirection,
    })).data
  },

  audioSelect: async (genId: string, versionId: string) => {
    const response = await apiClient.post('/api/promo/animated/audio/select', {
      gen_id: genId,
      version_id: versionId,
    })
    return response.data
  },

  // PATCH /api/promo/animated/scene → { ok, scene }   (free)
  appendScene: async (id: string, count: number, narration: string, visual: string, speaker: string) => {
    const response = await apiClient.post(`/api/promo/animated/generation/${encodeURIComponent(id)}/scenes`,
      { expected_count: count, narration, visual, speaker })
    return response.data
  },

  editScene: async (params: {
    genId: string
    sceneIndex: number
    narration?: string
    visualKeyword?: string
    performanceNote?: string
    audioDirection?: string
    supportingCast?: string
    wardrobe?: string
    visibleCast?: string[]
    continueFromPrevious?: boolean
    speaker?: string
  }) => {
    const response = await apiClient.patch('/api/promo/animated/scene', {
      gen_id: params.genId,
      scene_index: params.sceneIndex,
      narration: params.narration,
      visual_keyword: params.visualKeyword,
      performance_note: params.performanceNote,
      audio_direction: params.audioDirection,
      supporting_cast: params.supportingCast,
      wardrobe: params.wardrobe,
      visible_cast: params.visibleCast,
      continue_from_previous: params.continueFromPrevious,
      speaker: params.speaker,
    })
    return response.data
  },

  // POST /api/promo/animated/quote → { credits, clips, segments, cost_usd,
  //                                     byok_credits, affordable, credits_remaining }
  // The coverage dial changes what a render costs, so the price comes from the
  // server rather than being hard-coded here -- hard-coding it is how the
  // displayed price drifted 6-13x below the real charge. Free, no side effects.
  quote: async (genId: string, coverageRatio?: number, resolution?: string) => {
    const response = await apiClient.post('/api/promo/animated/quote', {
      gen_id: genId,
      ...(coverageRatio === undefined ? {} : { coverage_ratio: coverageRatio }),
      ...(resolution === undefined ? {} : { resolution }),
    })
    return response.data
  },

  // POST /api/promo/animated/scene/reroll → { ok, scene, credits_remaining }
  // Costs one Claude call (utility = 1 credit). Deliberately NOT the 15-credit
  // `scene_reroll` recipe: that buys a Kling clip, and per-scene clips do not
  // exist yet, so this rewrites the storyboard rather than the video.
  rerollScene: async (params: {
    genId: string
    sceneIndex: number
    instructions?: string
  }) => {
    const response = await apiClient.post('/api/promo/animated/scene/reroll', {
      gen_id: params.genId,
      scene_index: params.sceneIndex,
      instructions: params.instructions ?? '',
    })
    return response.data
  },

  // POST /api/promo/animated/scenes/reorder → { ok, segments }   (free)
  reorderScenes: async (params: { genId: string; order: number[] }) => {
    const response = await apiClient.post('/api/promo/animated/scenes/reorder', {
      gen_id: params.genId,
      order: params.order,
    })
    return response.data
  },
}

export type AnimationProviderReadiness = {
  ok: boolean
  ready: boolean
  provider: 'kling' | 'minimax'
  funding: 'byok' | 'platform'
  model: string
  resolution: '720p' | '1080p'
  status: 'ready' | 'configured' | 'not_configured' | 'auth_failed' | 'insufficient_balance' | 'provider_unreachable' | 'rate_limited' | 'unsupported_model' | 'plan_locked'
  message: string
  action: string
  probe: boolean
  remaining: number | null
  balance_checked: boolean
}

export type AnimationQualityIssue = {
  code: string
  scene?: number
  message: string
  action: string
}

export type AnimationQualityReport = {
  kind: 'episode' | 'short'
  ready: boolean
  score: number
  scene_count: number
  duration_seconds: number
  characters: string[]
  speakers: string[]
  blockers: AnimationQualityIssue[]
  warnings: AnimationQualityIssue[]
  blocked_scenes: number[]
  scenes: Array<{
    scene: number
    duration_seconds: number
    words: number
    characters: string[]
    speaker: string | null
    issues: string[]
  }>
  summary: string
}

// ── Character Profiles API ────────────────────────────────────────────────────
export interface KlingCharacterVoice {
  voice_id: string
  name: string
  preview_url: string
  source: 'preset' | 'custom'
}

export interface CharacterDesign {
  locks: string[]
  views: Record<string,string>
  outfits: {name:string; details:string; image:string}[]
  favorite: boolean
}

export const characterApi = {
  klingVoices: async (): Promise<KlingCharacterVoice[]> => {
    const response = await apiClient.get<{ voices: KlingCharacterVoice[] }>('/api/character-profiles/kling-voices')
    return response.data.voices
  },
  // GET /api/character-profiles?channel= → [CharProfile]
  list: async (channel: string, includeDesign = false) => {
    const response = await apiClient.get('/api/character-profiles', { params: { channel, include_design: includeDesign || undefined } })
    return response.data.profiles ?? []
  },

  // POST /api/character-profiles → CharProfile
  create: async (payload: {
    channelSlug: string
    profileName: string
    styleLock?: string
    worldLock?: string
    characterLock?: string
    continuityNotes?: string
    voiceAssignments?: Record<string, string>
    imageDataUrl?: string
    setActive?: boolean
    design?: CharacterDesign
    klingVoiceId?: string
  }) => {
    const response = await apiClient.post('/api/character-profiles', {
      design: payload.design,
      channel_slug: payload.channelSlug,
      profile_name: payload.profileName,
      style_lock: payload.styleLock ?? '',
      world_lock: payload.worldLock ?? '',
      character_lock: payload.characterLock ?? '',
      continuity_notes: payload.continuityNotes ?? '',
      voice_assignments: payload.voiceAssignments ?? {},
      image_data_url: payload.imageDataUrl ?? '',
      set_active: payload.setActive ?? false,
      kling_voice_id: payload.klingVoiceId ?? '',
    })
    return response.data
  },

  // POST /api/character-profiles/{id} → CharProfile
  update: async (id: number, payload: {
    profileName?: string
    styleLock?: string
    worldLock?: string
    characterLock?: string
    continuityNotes?: string
    voiceAssignments?: Record<string, string>
    imageDataUrl?: string
    design?: CharacterDesign
    klingVoiceId?: string
  }) => {
    const body: Record<string, unknown> = {}
    if (payload.design) body.design = payload.design
    if (payload.profileName !== undefined) body.profile_name = payload.profileName
    if (payload.styleLock !== undefined) body.style_lock = payload.styleLock
    if (payload.worldLock !== undefined) body.world_lock = payload.worldLock
    if (payload.characterLock !== undefined) body.character_lock = payload.characterLock
    if (payload.continuityNotes !== undefined) body.continuity_notes = payload.continuityNotes
    if (payload.voiceAssignments !== undefined) body.voice_assignments = payload.voiceAssignments
    if (payload.imageDataUrl !== undefined) body.image_data_url = payload.imageDataUrl
    if (payload.klingVoiceId !== undefined) body.kling_voice_id = payload.klingVoiceId
    const response = await apiClient.post(`/api/character-profiles/${id}`, body)
    return response.data
  },

  // POST /api/character-profiles/{id}/activate → CharProfile
  activate: async (id: number, channelSlug: string, active: boolean) => {
    const response = await apiClient.post(`/api/character-profiles/${id}/activate`, {
      channel_slug: channelSlug,
      active,
    })
    return response.data
  },

  // POST /api/character-profiles/generate-with-claude → { profile }
  generateWithClaude: async (params: {
    characterName: string
    cinematic?: boolean
    characterDescription: string
    storyContext?: string
    age?: string
    personality?: string
  }) => {
    const response = await apiClient.post('/api/character-profiles/generate-with-claude', {
      character_name: params.characterName,
      cinematic: params.cinematic,
      character_description: params.characterDescription,
      story_context: params.storyContext ?? '',
      age: params.age ?? '',
      personality: params.personality ?? '',
    })
    return response.data
  },

  // POST /api/character-profiles/generate-image → { image_data_url }
  generateImage: async (params: {
    characterLock: string
    styleLock: string
    characterName?: string
    profileId?: number
    cinematicView?: string
    referenceImageDataUrl?: string
  }) => {
    const payload: Record<string, unknown> = {
      cinematic_view: params.cinematicView,
      character_lock: params.characterLock ?? '',
      style_lock: params.styleLock ?? '',
      character_name: params.characterName?.trim() || 'Character',
    }
    if (params.profileId && params.profileId > 0) payload.profile_id = params.profileId
    if (params.referenceImageDataUrl) payload.reference_image_data_url = params.referenceImageDataUrl
    const response = await apiClient.post('/api/character-profiles/generate-image', payload)
    return response.data
  },

  analyzeReferenceImage: async (params: {
    imageDataUrl: string
    characterName?: string
    storyContext?: string
  }) => {
    const response = await apiClient.post('/api/character-profiles/analyze-reference-image', {
      image_data_url: params.imageDataUrl,
      character_name: params.characterName ?? '',
      story_context: params.storyContext ?? '',
    })
    return response.data
  },

  // DELETE /api/character-profiles/{id} → { ok }
  delete: async (id: number) => {
    const response = await apiClient.delete(`/api/character-profiles/${id}`)
    return response.data
  },
}

// ── Thumbnail API ─────────────────────────────────────────────────────────────
export const thumbnailApi = {
  // POST /api/thumbnail/generate-bg → { ok, b64, mime }
  generateBg: async (params: { topic: string; niche?: string; audience?: string; concept?: 'hero' | 'reveal' | 'comparison'; aspect?: 'landscape' | 'vertical'; channel_slug?: string }) => {
    const response = await apiClient.post('/api/thumbnail/generate-bg', params)
    return response.data as { ok: boolean; b64: string; mime: string }
  },

  // POST /api/thumbnail/generate → { ok, b64, mime, path, width, height }
  // Full thumbnail with text overlay (headline, subhead, badge, channel name).
  // Supports faceless/hybrid modes and stock/Pollinations backgrounds.
  generate: async (params: {
    topic: string
    thumbnail_text?: string
    thumbnail_subtext?: string
    badge?: string
    channel_name?: string
    mode?: 'faceless' | 'hybrid'
    provider?: 'stock' | 'pollinations'
    face_image_b64?: string
    aspect?: 'landscape' | 'vertical'
  }) => {
    const response = await apiClient.post('/api/thumbnail/generate', params)
    return response.data as {
      ok: boolean
      b64: string
      mime: string
      path: string
      width: number
      height: number
    }
  },

  // GET /api/pexels/bg?q= → { ok, b64, mime, url }
  pexelsBg: async (query: string, orientation: 'landscape' | 'portrait' = 'landscape') => {
    const response = await apiClient.get('/api/pexels/bg', { params: { q: query, orientation } })
    return response.data as {
      ok: boolean
      b64: string
      mime: string
      url?: string
      credit?: string
      choices?: Array<{ b64: string; mime: string; url?: string; credit?: string }>
    }
  },
}

export interface ThumbnailLabSample {
  id: string
  format: 'long' | 'short'
  topic: string
  template: string
  headline: string
  subheadline: string
  dimensions: { width: number; height: number }
  production_pipeline: boolean
  images: Record<'original' | 'improved' | 'mobile' | 'safe', string>
}

export const thumbnailLabApi = {
  samples: async () => {
    const response = await apiClient.get('/api/thumbnail-lab/samples')
    return response.data as { ok: boolean; id: string; samples: ThumbnailLabSample[] }
  },
  image: async (path: string) => {
    const response = await _authFetch(`${_apiBase()}${path}`, {})
    if (!response.ok) throw new Error('Thumbnail preview unavailable')
    return URL.createObjectURL(await response.blob())
  },
}

// ── Visual Formats API (creation wizard "Visuals" step) ────────────────────────
export const visualsApi = {
  // POST /api/upload-visual-video (multipart) → { ok, path }
  uploadVideo: async (file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const res = await _authFetch(`${_apiBase()}/api/upload-visual-video`, {
      method: 'POST',
      body: formData,
    })
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.detail || 'Upload failed')
    return res.json() as Promise<{ ok: boolean; path: string }>
  },

  // POST /api/upload-visual-audio (multipart) → { ok, path }
  uploadAudio: async (file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const res = await _authFetch(`${_apiBase()}/api/upload-visual-audio`, {
      method: 'POST',
      body: formData,
    })
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.detail || 'Upload failed')
    return res.json() as Promise<{ ok: boolean; path: string }>
  },
}

// ── YouTube API ───────────────────────────────────────────────────────────────
export const youtubeApi = {
  // POST /api/youtube/set-thumbnail → { ok, message, video_id }
  setThumbnail: async (videoId: string, thumbnailData: string, channelSlug?: string, jobId?: string) => {
    const response = await apiClient.post('/api/youtube/set-thumbnail', {
      video_id: videoId,
      thumbnail_data: thumbnailData,
      channel_slug: channelSlug,
      job_id: jobId,
    })
    return response.data as { ok: boolean; message: string; video_id: string }
  },
}

// ── Branding API ──────────────────────────────────────────────────────────────
export interface BrandingAsset {
  name: string
  path: string
  url?: string
}

export const brandingApi = {
  // GET /api/branding/assets?channel= → { ok, assets: BrandingAsset[] }
  listAssets: async (channel?: string) => {
    const response = await apiClient.get('/api/branding/assets', {
      params: channel ? { channel } : {},
    })
    return response.data as { ok: boolean; assets: BrandingAsset[] }
  },

  // POST /api/branding/generate → { ok, assets: BrandingAsset[] }
  generate: async (payload: {
    channel?: string
    channelName: string
    tagline: string
    stylePreset?: string
    stylePrompt?: string
    scheduleText?: string
  }) => {
    const response = await apiClient.post('/api/branding/generate', payload)
    return response.data as { ok: boolean; assets: BrandingAsset[]; error?: string }
  },

  // POST /api/branding/upload-banner → { ok, error? }
  uploadBanner: async (channel?: string) => {
    const response = await apiClient.post('/api/branding/upload-banner', { channel: channel ?? null })
    return response.data as { ok: boolean; error?: string }
  },

  // POST /api/branding/set-trailer → { ok, error? }
  setTrailer: async (videoId: string, channel?: string) => {
    const response = await apiClient.post('/api/branding/set-trailer', {
      videoId,
      channel: channel ?? null,
    })
    return response.data as { ok: boolean; error?: string }
  },
}

// ── Brand Kit API ─────────────────────────────────────────────────────────────
export interface BrandKit {
  channel_slug: string
  avatar_url?: string | null
  watermark_url?: string | null
  intro_video_id?: string | null
  outro_video_id?: string | null
  thumbnail_template?: string | null
  voice_id?: string | null
}

export const brandKitApi = {
  // GET /api/brand-kit?channel= → BrandKit
  get: async (channel?: string) => {
    const response = await apiClient.get<BrandKit>('/api/brand-kit', {
      params: channel ? { channel } : {},
    })
    return response.data
  },

  // PUT /api/brand-kit → BrandKit
  upsert: async (payload: {
    channel?: string
    avatar_url?: string | null
    watermark_url?: string | null
    intro_video_id?: string | null
    outro_video_id?: string | null
    thumbnail_template?: string | null
    voice_id?: string | null
  }) => {
    const response = await apiClient.put<BrandKit>('/api/brand-kit', payload)
    return response.data
  },
}
