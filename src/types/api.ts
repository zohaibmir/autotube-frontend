/** Whether one provider can actually be used by the caller, and on whose key (R4/F1).
 *  Produced by `api/key_resolver.provider_readiness()`. */
export interface ProviderReadiness {
  /** The account has stored its own key for this service. */
  user_key: boolean
  /** The deployment lends its key for this service *and* the account has the credits to pay for it. */
  platform_available: boolean
  /** Either of the above. */
  usable: boolean
  funding: 'byok' | 'platform' | null
  /** One canonical classification of the four booleans (R4 criterion 2). The two "not usable" cases are
   *  distinct because they have different fixes: `needs_key` (this deployment cannot provide it) vs
   *  `needs_credits` (included, but the balance cannot cover it). */
  state: 'user_key' | 'platform' | 'needs_key' | 'needs_credits' | 'plan_locked'
  /** A human sentence naming the specific fix, so a UI does not have to derive one. */
  why: string
}

/** One event line on a job record, appended by `pipeline._add_job_event()`. */
export interface JobEvent {
  timestamp?: string
  level?: string
  message?: string
}

/** One pipeline job record — what `GET /api/pipeline/jobs` returns.
 *
 *  Shaped by `pipeline._JOB_FIELDS` (`pipeline.py`), which is the single list of what a record holds.
 *
 *  This interface previously declared `{ id, channel_id, type, status: 'pending' | 'processing' |
 *  'completed', config, output }` — **none** of which the endpoint returns, and it described a
 *  vocabulary (`completed`) the pipeline has never used (`done`). It was asserted at the API boundary
 *  (`apiClient.get<{ ok: boolean; jobs: Job[] }>`) and then overridden with `as any[]` at every consumer,
 *  so it neither described the payload nor checked anything. Corrected in R4 because the publication
 *  states below depend on `status` and `youtube_id` actually being typed.
 */
export interface CompanionShort {
  index: number
  title: string
  status: 'ready' | 'uploaded' | 'upload_failed' | 'upload_unknown'
  duration_seconds?: number
  width?: number
  height?: number
  youtube_id?: string | null
  privacy?: string | null
  preview_available: boolean
}

export interface CompanionShortsSummary {
  requested: number
  rendered: number
  render_complete: boolean
  uploaded: number
  upload_failed: number
  mode?: 'separate' | 'extract' | null
  items: CompanionShort[]
  unmatched_youtube_ids?: string[]
}

export interface YouTubeProcessingStatus {
  video_id: string
  readiness: 'processing' | 'ready' | 'failed' | 'unknown'
  upload_status: string | null
  processing_status: string | null
  privacy: 'public' | 'unlisted' | 'private' | null
  failure_reason: string | null
  duration: string | null
  definition: string | null
  checked_at: string
}

export interface Job {
  job_id: string
  job_kind?: string
  asset_public_id?: string
  topic?: string
  /** `running` / `done` / `error` are written by the pipeline. `interrupted` is set on startup for a
   *  job whose process is gone, `stale` is added by `list_jobs()` at read time for a `running` record
   *  whose pid is dead, and `queued` / `processing` appear on rows that have not started. */
  status: 'running' | 'done' | 'error' | 'interrupted' | 'stale' | 'queued' | 'processing'
  progress?: number
  current_step?: string
  pid?: number
  user_id?: string
  channel_slug?: string
  start_time?: string
  end_time?: string
  duration_seconds?: number
  /** Present once the render has been **uploaded** to YouTube. Visibility is `upload_privacy`;
   *  legacy rows predate it, so only `lifecycle.state === 'published'` may claim a public video. */
  youtube_id?: string
  youtube_url?: string
  error?: string
  events?: JobEvent[]
  companion_shorts?: CompanionShortsSummary
  multilingual_variants?: Record<string, { youtube_id?: string; youtube_url?: string }>
  /** Visibility the YouTube upload actually got (migration 054). Absent on legacy rows. */
  upload_privacy?: 'public' | 'unlisted' | 'private' | null
  /** Set when the user stopped the job (migration 054). */
  cancelled_at?: string | null
  /** Derived server-side by `core/job_lifecycle.py`; the vocabulary the UI shows (O3). */
  lifecycle?: JobLifecycle
}

export type JobLifecycleState =
  | 'queued' | 'rendering' | 'ready' | 'uploading' | 'published' | 'uploaded_unlisted'
  | 'uploaded_private' | 'uploaded' | 'failed' | 'interrupted' | 'cancelled'

export interface JobLifecycle {
  state: JobLifecycleState
  label: string
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger'
  next_step?: string | null
}

// Exactly what GET /api/channels returns -- one entry built by
// youtube_uploader.list_channels().
//
// This interface previously declared `{ id, channel_slug, channel_name,
// platform, account_id, connected_at, is_active }`, a payload the server has
// never returned. The pages correctly read `.slug` / `.name` (matching the
// server), so the TYPE was wrong, not the code -- and the previous tsconfig
// error (TS5070) was aborting `tsc` before it could report this.
export interface Channel {
  niche?: string | null
  audience?: string | null
  category_id?: string | null
  language?: string | null
  tone?: string | null
  preview_voice_id?: string | null
  default_format?: 'longform' | 'short' | null
  slug: string
  name: string
  handle?: string
  channel_id?: string
  is_default?: boolean
  has_token?: boolean
  auth_status?: string
  auth_message?: string
  token_refreshed?: boolean
  auth_scopes?: string[]
}

export interface User {
  id: string
  email: string
  name: string
  avatar?: string
  created_at: string
  plan: 'free' | 'pro' | 'enterprise'
  role?: string
}

export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  message?: string
}

export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  per_page: number
  has_more: boolean
}
export interface JobPublicationAsset {
  asset_key: string
  short_index?: number | null
  status: 'ready' | 'preparing' | 'uploading' | 'unconfirmed' | 'accepted' | 'failed' | 'blocked'
  youtube_id?: string | null
  channel_slug?: string | null
  privacy?: string | null
  message?: string | null
}

export interface JobPublication {
  version: 1
  assets: JobPublicationAsset[]
}
