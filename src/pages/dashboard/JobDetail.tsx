import { observePlayback } from '@lib/productActivity'
import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import {
  ArrowLeft, CheckCircle, Circle, Loader, XCircle,
  RotateCcw, X, ExternalLink, AlertCircle,
  Copy, Check, FastForward, Timer, UploadCloud, Clapperboard, Play, Smartphone, ChevronDown,
} from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useJob, useJobAction, useChannels } from '@hooks/useJobs'
import { jobsApi, shortsApi, youtubeApi } from '@api/services'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'
import { JobLifecycleBadge } from '@components/JobLifecycleBadge'
import { JobPublicationPanel, useJobPublication } from '@components/JobPublicationPanel'
import { JobSharePanel } from '@components/JobSharePanel'
import AssetDrawer from '@components/studio/AssetDrawer'
import type { CompanionShort, CompanionShortsSummary, JobLifecycle, YouTubeProcessingStatus } from '@/types/api'

function useYouTubeStatus(jobId: string | undefined, videoId?: string | null, shortIndex?: number) {
  return useQuery({
    queryKey: ['youtube-processing', jobId, videoId, shortIndex ?? 'main'],
    queryFn: () => {
      if (!jobId) throw new Error('Select a job before checking YouTube processing.')
      return jobsApi.youtubeStatus(jobId, shortIndex)
    },
    enabled: Boolean(jobId && videoId),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
}

function processingLifecycle(data?: YouTubeProcessingStatus): JobLifecycle {
  if (data?.readiness === 'processing') {
    return { state: 'uploading', label: 'Processing on YouTube', tone: 'info',
      next_step: 'YouTube has the upload. Check processing status before trying another upload.' }
  }
  if (data?.readiness === 'failed') {
    return { state: 'failed', label: 'YouTube processing failed', tone: 'danger',
      next_step: 'Check the processing error in YouTube Studio before uploading another copy.' }
  }
  if (data?.readiness === 'ready') {
    const privacy = data.privacy
    return {
      state: privacy === 'public' ? 'published' : privacy === 'private' ? 'uploaded_private'
        : privacy === 'unlisted' ? 'uploaded_unlisted' : 'uploaded',
      label: privacy ? `${privacy[0].toUpperCase()}${privacy.slice(1)} · Ready` : 'Ready on YouTube',
      tone: 'success',
    }
  }
  return { state: 'uploaded', label: 'Uploaded · Not verified', tone: 'neutral',
    next_step: 'Check YouTube processing; an upload receipt does not confirm playback readiness.' }
}

function YouTubeStatusControl({ query, videoId }: {
  query: ReturnType<typeof useYouTubeStatus>
  videoId: string
}) {
  const data = query.isError ? undefined : query.data
  const lifecycle = processingLifecycle(data)
  const errorMessage = query.isError
    ? apiErrorMessage(query.error, 'Could not verify YouTube processing. Check YouTube Studio or retry.')
    : null
  return <div className="space-y-2">
    <p className="text-sm font-medium">{lifecycle.label}</p>
    {data?.privacy && <p className="text-xs text-[#737373]">Visibility: {data.privacy}</p>}
    {data?.failure_reason && <p role="alert" className="text-xs text-[#BE123C]">YouTube reason: {data.failure_reason}</p>}
    {query.isError && <p role="alert" className="text-xs text-[#BE123C]">
      {errorMessage === 'Not Found'
        ? 'The processing status endpoint is unavailable. An API update may be required; check YouTube Studio.'
        : errorMessage}
    </p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" className="text-xs underline disabled:opacity-50"
        disabled={query.isFetching} onClick={() => void query.refetch()}>
        {query.isFetching ? 'Checking YouTube…' : 'Refresh YouTube status'}
      </button>
      <a className="text-xs underline" target="_blank" rel="noreferrer"
        href={`https://studio.youtube.com/video/${encodeURIComponent(videoId)}/edit`}>Open YouTube Studio</a>
    </div>
    {data?.checked_at && <p className="text-[11px] text-[#737373]">
      Checked {new Date(data.checked_at).toLocaleTimeString()}
    </p>}
    <p className="text-xs text-[#737373]">Status checks do not upload another copy or change visibility.</p>
  </div>
}

function RenderPreview({ jobId, isPreview }: { jobId: string; isPreview: boolean }) {
  const preview = useMutation({ mutationFn: () => jobsApi.previewUrl(jobId) })
  const download = useMutation({
    mutationFn: () => jobsApi.previewUrl(jobId),
    onSuccess: link => {
      const url = new URL(link, window.location.origin)
      url.searchParams.set('download', 'true')
      window.location.assign(url.href)
    },
  })
  return (
    <section className="bg-white border border-[#E5E5E5] rounded-md p-5 space-y-3">
      <h2 className="text-sm font-semibold">Video preview</h2>
      {preview.data && <video onTimeUpdate={isPreview ? undefined : observePlayback} className="w-full rounded-md" src={preview.data} controls playsInline onError={() => preview.reset()} />}
      <button className="text-sm underline" disabled={preview.isPending} onClick={() => preview.mutate()}>
        {preview.isPending ? 'Opening preview…' : preview.data ? 'Refresh playback link' : 'Watch preview'}
      </button>
      <button type="button" className="ml-4 min-h-11 text-sm font-medium underline disabled:opacity-50"
        disabled={download.isPending} onClick={() => download.mutate()}>
        {download.isPending ? 'Preparing download…' : 'Download MP4'}
      </button>
      {download.isError && <p role="alert">{apiErrorMessage(download.error, 'Could not prepare your download.')}</p>}
      {preview.isError && <p role="alert">{apiErrorMessage(preview.error, 'Could not open this preview.')}</p>}
    </section>
  )
}

// During a rolling deployment, older job responses may still carry publication events only.
function companionDetails(job: {companion_shorts?: CompanionShortsSummary; topic?: string; events?: Array<{message?: string; details?: {youtube_ids?: string[]; failed?: number; uploaded?: number}}> ; upload_privacy?: string; status?: string}): CompanionShortsSummary | undefined {
  if (job.companion_shorts) return job.companion_shorts
  const events = job.events || []
  const publication = [...events].reverse().find(event => event.message?.startsWith('Companion Shorts:') && event.details?.youtube_ids)
  const identifiers = publication?.details?.youtube_ids ?? []
  const failed = publication?.details?.failed ?? 0
  if (!identifiers.length && !failed) return undefined
  const renderEvent = [...events].reverse().find(event => /Building \d+ (?:YouTube )?Short/i.test(event.message || ''))
  const match = renderEvent?.message?.match(/Building (\d+) (?:YouTube )?Short.*mode=(separate|extract)/i)
  const requested = Math.max(identifiers.length + failed, Number(match?.[1] || 0))
  const mode = match?.[2] === 'extract' ? 'extract' : match?.[2] === 'separate' ? 'separate' : undefined
  return { requested, mode, render_complete: true, rendered: identifiers.length + failed, uploaded: identifiers.length,
    upload_failed: failed, items: identifiers.map((id, index) => ({ index, title: `${job.topic || 'Companion Short'} #Shorts`,
      status: 'uploaded', youtube_id: id, privacy: job.upload_privacy, preview_available: false })) }
}

function CompanionShortCard({jobId, item}: {jobId: string; item: CompanionShort}) {
  const [expanded, setExpanded] = useState(false)
  const preview = useMutation({mutationFn: () => jobsApi.companionPreviewUrl(jobId, item.index)})
  const uploaded = item.status === 'uploaded'
  const failed = item.status === 'upload_failed'
  const youtubeStatus = useYouTubeStatus(jobId, item.youtube_id, item.index)
  const readiness = youtubeStatus.isError ? undefined : youtubeStatus.data?.readiness
  const statusLabel = uploaded ? processingLifecycle(youtubeStatus.isError ? undefined : youtubeStatus.data).label
    : failed ? 'Upload failed' : item.status === 'upload_unknown' ? 'Upload status unavailable' : 'Ready to publish'

  const openPreview = () => {
    if (expanded) { setExpanded(false); return }
    setExpanded(true)
    if (!preview.data) preview.mutate()
  }
  return <article className="rounded-lg border border-[#E5E5E5] overflow-hidden">
    <div className="flex gap-3 p-3 sm:p-4">
      <div className="w-12 h-[85px] self-start flex-shrink-0 rounded-md bg-[#F5F5F5] border border-[#E5E5E5] flex items-center justify-center">
        <Smartphone size={22} strokeWidth={1.5} className="text-[#737373]" />
      </div>
      <div className="min-w-0 flex-1 flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-[12px] font-semibold">Short {item.index + 1}</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${failed || readiness === 'failed'
            ? 'bg-[#FFF1F2] text-[#BE123C]' : readiness === 'ready' ? 'bg-[#F0FDF4] text-[#15803D]'
              : readiness === 'processing' ? 'bg-[#EFF6FF] text-[#2563EB]' : 'bg-[#F5F5F5] text-[#525252]'}`}>{statusLabel}</span>
        </div>
        <p title={item.title} className="text-[13px] leading-5 text-[#262626] line-clamp-2">{item.title}</p>
        <p className="text-[11px] text-[#737373] flex flex-wrap items-center gap-2">
          {item.duration_seconds != null && <span>{formatDuration(Math.round(item.duration_seconds))}</span>}
          {item.width && item.height && <span>{item.width} × {item.height}</span>}
          <span>Vertical</span>
        </p>
        <div className="flex flex-wrap gap-2 mt-auto pt-1">
          {item.preview_available && <button type="button" onClick={openPreview} aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-md border border-[#E5E5E5] hover:bg-[#F5F5F5]">
            {expanded ? <ChevronDown size={12} /> : <Play size={12} />} {expanded ? 'Hide preview' : 'Preview'}
          </button>}
          {item.youtube_id && <a href={`https://www.youtube.com/shorts/${encodeURIComponent(item.youtube_id)}`} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] font-medium bg-[#0A0A0A] text-white px-2.5 py-1.5 rounded-md hover:bg-[#262626]">
            YouTube <ExternalLink size={11} />
          </a>}
        </div>
      </div>
    </div>
    {item.youtube_id && <div className="border-t border-[#E5E5E5] px-4 py-3">
      <YouTubeStatusControl query={youtubeStatus} videoId={item.youtube_id} />
    </div>}
    {expanded && <div className="bg-[#FAFAFA] border-t border-[#E5E5E5] p-4 flex flex-col items-center gap-2">
      {preview.isPending && <p className="text-xs text-[#737373]">Opening preview…</p>}
      {preview.data && <video onTimeUpdate={observePlayback} className="w-full max-w-[240px] aspect-[9/16] rounded-md bg-black" src={preview.data} controls playsInline onError={() => preview.reset()} />}
      {preview.isError && <p role="alert" className="text-xs text-[#BE123C]">{apiErrorMessage(preview.error, 'Preview unavailable.')}</p>}
      {!preview.data && !preview.isPending && <button className="text-xs underline" onClick={() => preview.mutate()}>Retry preview</button>}
    </div>}
  </article>
}

function CompanionShortsPanel({jobId, details}: {jobId: string; details: CompanionShortsSummary}) {
  return <section aria-labelledby="companion-shorts-heading" className="bg-white border border-[#E5E5E5] rounded-lg p-4 sm:p-5 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex gap-2 items-center"><Clapperboard size={17} strokeWidth={1.5} /><h2 id="companion-shorts-heading" className="text-sm font-semibold">Companion Shorts</h2></div>
      {details.mode && <span className="text-[11px] text-[#737373] border border-[#E5E5E5] rounded-full px-2 py-0.5">{details.mode === 'extract' ? 'Extracted clips' : 'Separate generation'}</span>}
    </div>
    <div className="grid grid-cols-3 gap-2 border-y border-[#E5E5E5] py-3">
      {[['Requested', details.requested], ['Rendered', details.rendered], ['Uploaded', details.uploaded]].map(([label, count]) => <div key={label} className="text-center">
        <p className="text-[20px] font-semibold tabular-nums">{count}</p><p className="text-[11px] text-[#737373]">{label}</p>
      </div>)}
    </div>
    {details.upload_failed > 0 && <p className="text-xs text-[#B45309]">{details.upload_failed} companion Short{details.upload_failed === 1 ? '' : 's'} could not be uploaded.</p>}
    <div className="space-y-2.5">{details.items.map(item => <CompanionShortCard key={item.index} jobId={jobId} item={item} />)}</div>
    {details.unmatched_youtube_ids?.map((id, index) => <a key={id} href={`https://www.youtube.com/shorts/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs underline">Uploaded Short {index + 1} <ExternalLink size={11} /></a>)}
    {details.render_complete && details.rendered < details.requested && <p className="text-xs text-[#B45309]">{details.requested - details.rendered} requested companion Short{details.requested - details.rendered === 1 ? ' was' : 's were'} not generated.</p>}
    {!details.items.length && !details.render_complete && <p className="text-xs text-[#737373]">Companion videos will appear here after rendering.</p>}
  </section>
}

interface CoverEvent {
  details?: {
    short_preview?: {
      thumbnail_data_url?: string | null
      has_thumbnail_data?: boolean
      thumbnail?: { ok: boolean; detail?: string; reason?: string | null }
    }
  }
}

function JobCoverPanel({ jobId, videoId, channelSlug, events }: {
  jobId: string
  videoId: string
  channelSlug?: string
  events: CoverEvent[]
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const preview = [...events].reverse().find(event => event.details?.short_preview)?.details?.short_preview
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(
    preview?.thumbnail_data_url ?? null,
  )
  const loadCover = useMutation({
    mutationFn: () => jobsApi.cover(jobId),
    onSuccess: (data) => {
      setThumbnailDataUrl(data)
      if (!data) toast.info('No saved cover data is available for this job')
    },
    onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Could not load the saved cover')),
  })
  const retry = useMutation({
    mutationFn: () => {
      if (!thumbnailDataUrl) throw new Error('Load the saved cover before reapplying it.')
      return youtubeApi.setThumbnail(videoId, thumbnailDataUrl, channelSlug, jobId)
    },
    onSuccess: () => {
      toast.success('Cover accepted by YouTube. Display updates may take time.')
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: ['job', jobId] })
    },
    onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Could not reapply the cover')),
  })

  return (
    <div className="bg-white border border-[#E5E5E5] rounded-md p-6">
      <h3 className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-3">YouTube cover</h3>
      <p className="text-sm">
        {preview?.thumbnail?.ok
          ? 'Custom cover accepted by YouTube'
          : preview?.thumbnail
            ? `Cover not applied: ${preview.thumbnail.detail || preview.thumbnail.reason || 'Unknown error'}`
            : 'Cover outcome not recorded for this older job'}
      </p>
      <p className="text-xs text-[#737373] mt-2">
        Video upload success does not confirm the Shorts-grid image. YouTube can update the
        watch thumbnail before the Shorts grid; refresh and check both surfaces.
      </p>
      {thumbnailDataUrl && (
        <div className="flex items-start gap-4 mt-4">
          <img src={thumbnailDataUrl} alt="Saved YouTube cover" className="w-24 rounded" />
          <button onClick={() => retry.mutate()} disabled={retry.isPending}
            className="border rounded px-3 py-2 text-xs disabled:opacity-40">
            {retry.isPending ? 'Applying cover…' : 'Reapply cover only'}
          </button>
        </div>
      )}
      {!thumbnailDataUrl && preview?.has_thumbnail_data && (
        <button
          type="button"
          onClick={() => loadCover.mutate()}
          disabled={loadCover.isPending}
          className="app-button app-button-secondary mt-4"
        >
          {loadCover.isPending ? 'Loading cover…' : 'Load saved cover'}
        </button>
      )}
      <p className="text-xs text-[#737373] mt-2">Cover retries do not re-upload or change video visibility.</p>
    </div>
  )
}

// ── Pipeline stages - keyed to job.current_step values ───────────────────────
const STAGES = [
  { key: 'script',  label: 'Script Preparation', keys: ['script', 'content', 'prompt'] },
  { key: 'audio',   label: 'Audio & Voiceover',  keys: ['audio', 'voice', 'tts', 'music'] },
  { key: 'visuals', label: 'Visuals Assembly',   keys: ['visual', 'pexels', 'image', 'b-roll'] },
  // 'assembl' is what the standalone Short path reports ("assembling_vertical_video"); without it the
  // tracker had no active stage for that whole phase, so every stage looked unstarted at 75%.
  { key: 'render',  label: 'Final Render',       keys: ['render', 'ffmpeg', 'encode', 'compose', 'assembl', 'mux', 'building video', 'thumbnail'] },
  { key: 'upload',  label: 'YouTube Upload',     keys: ['upload', 'youtube', 'publish'] },
]

function matchStage(currentStep: string | undefined): number {
  if (!currentStep) return -1
  const step = currentStep.toLowerCase()
  return STAGES.findIndex((s) => s.keys.some((k) => step.includes(k)))
}

// Last resort when a step name belongs to a renderer we have not seen yet: the progress the job already
// reports is a better signal than "no stage active". Buckets follow the reported milestones
// (10 script, 25-30 audio, 55 visuals, 75-92 render, 95 upload).
function stageFromProgress(progress: number | undefined): number {
  const pct = Number(progress || 0)
  if (pct <= 0) return -1
  if (pct < 25) return 0
  if (pct < 50) return 1
  if (pct < 70) return 2
  if (pct < 92) return 3
  return 4
}

// ── Stage icon - Nordic tokens only ─────────────────────────────────────────
type StageState = 'done' | 'active' | 'error' | 'pending'

function StageIcon({ state }: { state: StageState }) {
  if (state === 'done')    return <CheckCircle size={18} strokeWidth={1.5} className="text-[#16A34A]" />
  if (state === 'active')  return <Loader      size={18} strokeWidth={1.5} className="text-[#0A0A0A] animate-spin" />
  if (state === 'error')   return <XCircle     size={18} strokeWidth={1.5} className="text-[#BE123C]" />
  return <Circle size={18} strokeWidth={1.5} className="text-[#E5E5E5]" />
}

// ── Duration / ETA helpers ────────────────────────────────────────────────────
function formatDuration(seconds: number): string {
  if (seconds < 60)  return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return `${h}h ${m}m`
}

function computeDuration(job: any): string | null {
  if (job.duration_seconds) return formatDuration(job.duration_seconds)
  if (job.start_time && job.end_time) {
    const diff = (new Date(job.end_time).getTime() - new Date(job.start_time).getTime()) / 1000
    return formatDuration(Math.round(diff))
  }
  if (job.status === 'running' && job.start_time) {
    const elapsed = (Date.now() - new Date(job.start_time).getTime()) / 1000
    return formatDuration(Math.round(elapsed)) + ' elapsed'
  }
  return null
}

// ── Error insight - maps known error patterns to friendly guidance ─────────────
function errorInsight(errorMsg: string): string {
  const msg = (errorMsg || '').toLowerCase()
  // A server-side crash, not a configuration problem. Deliberately checked FIRST, and blunt about it: the
  // old order matched the word "visual" inside "VISUAL_MODE is not defined" (the message is lowercased)
  // and advised the user to check their Pexels key -- which sent them looking in completely the wrong place
  // while the actual fault was an undeclared name in shorts_builder.py (TEST.md §29.41).
  const crashes = ['is not defined', 'nameerror', 'traceback', 'attributeerror', 'typeerror',
    'keyerror', 'indexerror', 'valueerror', 'unexpected keyword', 'positional argument']
  if (crashes.some((needle) => msg.includes(needle)))
    return 'This looks like a bug in the platform rather than a setting you can change. Please report it with the job id — the details below are what is needed.'
  // Voice-over before the generic "quota" line: a TTS quota failure and a YouTube quota failure need
  // completely different actions, and the message names the providers now.
  if (msg.includes('tts') || msg.includes('elevenlabs') || msg.includes('edge-tts') || msg.includes('gtts')) {
    if (msg.includes('403'))
      return 'The free Edge voice is being refused by Microsoft — usually a stale edge-tts package (the token scheme changed in 7.3.0). Update the dependency, or add ElevenLabs credits.'
    return 'Voice-over failed. ElevenLabs credits may be exhausted; check Settings → API Keys, or let the free fallback voices run.'
  }
  if (msg.includes('pexels'))
    return 'The stock media search was refused. If you use your own Pexels key, check it in Settings → API Keys; otherwise the server’s key needs rotating.'
  if (msg.includes('no clips were generated'))
    return 'The visual provider returned no clips. If you use your own Pexels key, check it in Settings → API Keys; if that key works, the provider may be rate-limiting or down.'
  if (msg.includes('anthropic'))
    return 'Your Anthropic API key may be missing or invalid. Check Settings → API Keys.'
  if (msg.includes('quota') || msg.includes('rate limit') || msg.includes('429'))
    return 'API rate limit hit. Wait a few minutes and retry.'
  if (msg.includes('upload') || msg.includes('youtube') || msg.includes('oauth') || msg.includes('token'))
    return 'YouTube auth may need refreshing. Go to Channels and reset auth.'
  if (msg.includes('ffmpeg') || msg.includes('render') || msg.includes('encode'))
    return 'Render failed - usually a disk space or corrupt clip issue. Retry or check server logs.'
  return 'Review the error below and retry. If it persists, check the server logs.'
}


// ── Component ─────────────────────────────────────────────────────────────────
export default function JobDetail() {
  const { jobId } = useParams<{ jobId: string }>()
  const { job: storedJob, isLoading, isError, refetch } = useJob(jobId)
  const isShort = /\[short\]/i.test(storedJob?.topic || '')
  const isCinematic = storedJob?.job_kind === 'cinematic'
  const showPublication = Boolean(storedJob && !isShort && !isCinematic && (
    ['ready', 'done'].includes(storedJob.status)
      || (['error', 'interrupted'].includes(storedJob.status) && storedJob.progress >= 95)
  ))
  const publication = useJobPublication(jobId, showPublication)
  const mainReceipt = publication.isError ? undefined : publication.data?.assets?.find(asset => asset.asset_key === 'main')
  const job = storedJob && mainReceipt?.youtube_id ? {
    ...storedJob, youtube_id: mainReceipt.youtube_id,
    youtube_url: `https://youtube.com/watch?v=${mainReceipt.youtube_id}`, upload_privacy: mainReceipt.privacy || storedJob.upload_privacy,
  } : storedJob
  const youtubeStatus = useYouTubeStatus(jobId, isCinematic ? undefined : job?.youtube_id)
  const { mutate: runAction, isPending: acting } = useJobAction()
  const [copied, setCopied] = useState(false)
  const [filmDrawerOpen, setFilmDrawerOpen] = useState(false)
  const toast = useToast()
  const queryClient = useQueryClient()
  const { data: channels = [] } = useChannels()
  const connectedChannels = (channels as Array<{ slug: string; name?: string; has_token?: boolean; auth_status?: string }>)
    .filter(channel => channel.has_token && !['missing', 'revoked', 'error'].includes(channel.auth_status || ''))
  const [uploadChannel, setUploadChannel] = useState('')
  const [uploadPrivacy, setUploadPrivacy] = useState<'public' | 'unlisted' | 'private'>('public')
  const uploadWasReached = Array.isArray(job?.events)
    && job.events.some((event: any) => String(event?.message || '').toLowerCase().includes('uploading to youtube'))
  const canRetryShortUpload = isShort && !job?.youtube_id
    && (job?.status === 'error' || job?.status === 'interrupted')
    && uploadWasReached

  // The job stores the slug; the page should show the channel's name (WildFactBook, not
  // "truthnevershared"). The slug is still what the API receives.
  const channelLabel = (slug: string | null | undefined): string => {
    if (!slug) return '—'
    const match = (channels as Array<{ slug: string; name?: string }>).find((c) => c.slug === slug)
    return match?.name || slug
  }

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (canRetryShortUpload && jobId) {
        return shortsApi.retryUpload(jobId, {
          channel_slug: selectedChannel || undefined,
          privacy_status: uploadPrivacy,
        })
      }
      return jobsApi.upload({
        channel_slug: selectedChannel || undefined,
        privacy_status: uploadPrivacy,
        job_id: jobId,
      })
    },
    onSuccess: () => {
      toast.success('Upload completed; YouTube may still be processing.')
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: ['job', jobId] })
      queryClient.invalidateQueries({ queryKey: ['pipeline', 'status'] })
    },
    onError: (err: any) => {
      // Surface the real backend reason (e.g. "No video ready (status: done)"
      // when this job is no longer the server's active in-memory pipeline run)
      // instead of a generic message that hides why it failed.
      const detail = err?.response?.data?.detail
      toast.error(typeof detail === 'string' ? detail : 'Upload failed - check the server logs')
    },
  })

  const currentStep = job?.current_step || job?.stage || ''
  // The live overlay (/api/pipeline/status) has no current_step/progress fields —
  // only a free-text `message` (e.g. "Building video…", "Generating audio…").
  // The job-list entry's current_step also isn't updated in real time during a run
  // (stays "initialization" the whole time). Prefer the live message for anything
  // shown to the user while running, and use it as a fallback for stage matching
  // so the tracker actually advances instead of staying stuck on step 1.
  const displayStep = (job?.status === 'running' && job?.message) ? job.message : currentStep
  // Step names arrive as machine tokens ("assembling_vertical_video") from the renderers' progress
  // callbacks; show them as words. Matching still uses the raw value.
  const prettyStep = (step: string | undefined): string =>
    step ? step.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : ''
  const activeIdx = job?.status === 'done'
    // A "done" job has all pipeline work complete. But YouTube Upload (the last
    // stage) should only be marked ✅ if there is actually a youtube_id - it's
    // legitimately skipped when the job ran without a channel_slug.
    // STAGES.length   → marks every stage (including upload) complete
    // STAGES.length-1 → marks only stages 0-3 complete, upload stays pending
    ? (job?.youtube_id ? STAGES.length : STAGES.length - 1)
    : (() => {
        const fromStep = matchStage(currentStep)
        if (fromStep >= 0) return fromStep
        const fromMessage = matchStage(job?.message)
        if (fromMessage >= 0) return fromMessage
        // Unknown vocabulary: fall back to how far the job says it has got, so the tracker still
        // advances for a renderer whose step names we have not enumerated.
        return stageFromProgress(job?.progress)
      })()

  const topicLabel = job?.topic?.replace(/^\[Short\]\s*/i, '') || job?.job_id || '—'
  const isLive = job?.status === 'running'
  const ytUrl = job?.youtube_id
    ? /\[Short\]/i.test(job.topic || '')
      ? `https://youtube.com/shorts/${job.youtube_id}`
      : `https://youtube.com/watch?v=${job.youtube_id}`
    : null
  const duration = job ? computeDuration(job) : null
  const companionBase = job && !isShort ? companionDetails(job) : undefined
  const companionItems = companionBase?.items.map((item): CompanionShort => {
    if (!publication.isError) {
      const receipt = publication.data?.assets?.find(asset => asset.asset_key === `short:${item.index}`)
      if (receipt?.youtube_id) return { ...item, youtube_id: receipt.youtube_id,
        status: 'uploaded', privacy: receipt.privacy || undefined }
      if (receipt && ['uploading', 'unconfirmed', 'blocked'].includes(receipt.status)) {
        return { ...item, status: 'upload_unknown' }
      }
      if (receipt?.status === 'failed') return { ...item, status: 'upload_failed' }
    }
    return item
  })
  const companions = companionBase && companionItems ? {
    ...companionBase, items: companionItems,
    uploaded: Math.max(companionBase.uploaded, companionItems.filter(item => item.status === 'uploaded').length),
    upload_failed: Math.max(0, companionBase.upload_failed - companionBase.items.filter((item, index) =>
      item.status === 'upload_failed' && companionItems[index]?.status === 'uploaded').length),
  } : undefined

  // ETA label for running jobs
  let etaLabel: string | null = null
  if (job?.status === 'running') {
    if (job.eta_seconds != null) etaLabel = `~${formatDuration(job.eta_seconds)} remaining`
    else if (job.eta_minutes != null) etaLabel = `~${job.eta_minutes}m remaining`
  }

  const copyError = () => {
    navigator.clipboard.writeText(job?.error ?? '')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const preferredChannel = connectedChannels.find(channel => channel.slug === job?.channel_slug)?.slug
    || connectedChannels[0]?.slug || ''
  const selectedChannel = connectedChannels.some(channel => channel.slug === uploadChannel)
    ? uploadChannel : preferredChannel

  // Show the manual upload panel whenever there's a built video with no
  // youtube_id yet - either explicitly "ready for review", or a "done" job
  // that completed without uploading (e.g. no channel was assigned at run
  // time, or the upload step failed/was skipped for some other reason).
  // A channel being assigned now (job.channel_slug, or one picked here) is
  // enough to upload - we don't gate the option on why it didn't happen.
  const readyToUpload = canRetryShortUpload
    || job?.status === 'ready'
    || (job?.status === 'done' && !job?.youtube_id)

  return (
    <div className="app-page min-h-screen">
      <div className="pb-2">
      <Link to="/app/jobs" className="inline-flex items-center gap-1.5 text-sm text-[#A3A3A3] hover:text-[#0A0A0A] mb-6 transition-colors">
        <ArrowLeft size={13} strokeWidth={1.5} /> Back to Jobs
      </Link>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-28">
          <Loader size={20} strokeWidth={1.5} className="text-[#D4D4D4] animate-spin" />
        </div>
      ) : isError ? (
        <div className="app-surface p-10 md:p-16 text-center">
          <AlertCircle size={32} strokeWidth={1.5} className="text-[#B45309] mx-auto mb-4" />
          <p className="font-semibold text-[#0A0A0A] mb-1">Couldn't load this job</p>
          <p className="text-[#737373] text-sm mb-6">The server did not return the job details.</p>
          <button onClick={() => refetch()} className="app-button app-button-primary">
            Retry
          </button>
        </div>
      ) : !job ? (
        <div className="app-surface p-10 md:p-16 text-center">
          <XCircle size={32} strokeWidth={1.5} className="text-[#D4D4D4] mx-auto mb-4" />
          <p className="font-semibold text-[#0A0A0A] mb-1">Job not found</p>
          <p className="text-[#A3A3A3] text-sm mb-6">
            Job <code className="font-mono text-xs bg-[#F5F5F5] px-1.5 py-0.5 rounded">{jobId}</code> does not exist or you don't have access.
          </p>
          <Link to="/app/jobs" className="bg-[#0A0A0A] text-white px-6 py-2 rounded-md text-sm font-medium">
            Back to Jobs
          </Link>
        </div>
      ) : isCinematic ? (
        <div className="pb-12 space-y-5">
          <section className="app-surface space-y-3 p-5">
            <p className="text-xs uppercase text-[#737373]">Cinematic film</p>
            <h2 className="text-lg font-semibold">{job.topic || 'Finished film'}</h2>
            <JobLifecycleBadge job={job} />
            {job.asset_public_id ? <button className="app-button app-button-primary" onClick={() => setFilmDrawerOpen(true)}>
              Open cover and YouTube settings
            </button> : <p role="alert">The saved film is unavailable. Check the Content Library before retrying.</p>}
            {job.asset_public_id && filmDrawerOpen && <AssetDrawer publicId={job.asset_public_id} onClose={() => {
              setFilmDrawerOpen(false)
              void refetch()
              void queryClient.invalidateQueries({queryKey: ['job-share', job.job_id]})
              void queryClient.invalidateQueries({queryKey: ['jobs']})
            }}/>}
          </section>
          <JobSharePanel jobId={job.job_id} manualOnly />
        </div>
      ) : (
        <div className="pb-12 grid grid-cols-1 lg:grid-cols-3 gap-5">

          {/* Left: Pipeline progress */}
          <div className="lg:col-span-2 space-y-5">
            {/* Topic + status header */}
            <div className="app-surface px-5 md:px-6 py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[11px] text-[#A3A3A3] font-medium uppercase tracking-widest mb-1">
                    {/\[short\]/i.test(job.topic || '') ? 'Short' : 'Long-form'}
                  </p>
                  <h2 className="text-lg font-semibold text-[#0A0A0A] leading-snug truncate" title={topicLabel}>
                    {topicLabel}
                  </h2>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {isLive && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-widest uppercase text-[#2563EB]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse" />
                      Live
                    </span>
                  )}
                  <JobLifecycleBadge job={job} lifecycleOverride={job.youtube_id
                    ? processingLifecycle(youtubeStatus.isError ? undefined : youtubeStatus.data)
                    : undefined} />
                </div>
              </div>
              {job.status === 'running' && (
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs text-[#A3A3A3] mb-1.5">
                    <span className="flex items-center gap-1.5">
                      <Timer size={11} strokeWidth={1.5} />
                      {prettyStep(displayStep) || 'Processing…'}
                    </span>
                    <div className="flex items-center gap-3">
                      {etaLabel && <span className="text-[#525252]">{etaLabel}</span>}
                      {!!job.progress && (
                        <span className="tabular-nums font-medium text-[#0A0A0A]">{job.progress}%</span>
                      )}
                    </div>
                  </div>
                  {job.progress ? (
                    <div className="h-1 bg-[#F5F5F5] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0A0A0A] rounded-full transition-all duration-500"
                        style={{ width: `${job.progress}%` }}
                      />
                    </div>
                  ) : (
                    // No numeric progress is reported by the backend for a running
                    // job (see comment above `displayStep`) - show an indeterminate
                    // pulsing bar instead of a misleading static "0%" fill.
                    <div className="h-1 bg-[#F5F5F5] rounded-full overflow-hidden">
                      <div className="h-full w-1/3 bg-[#0A0A0A] rounded-full animate-pulse" />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Stage timeline */}
            <div className="app-surface p-5 md:p-6">
              <h3 className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-5">Pipeline Stages</h3>
              <div className="space-y-0">
                {STAGES.map((stage, idx) => {
                  let state: StageState = 'pending'
                  if (job.status === 'done') {
                    // Upload stage is only "done" when a youtube_id is recorded;
                    // without one the pipeline completed but the upload hasn't
                    // happened yet (channel may or may not be assigned - see
                    // the sub-label below, which reflects the real reason).
                    if (idx < STAGES.length - 1) {
                      state = 'done'
                    } else {
                      state = job.youtube_id ? 'done' : 'pending'
                    }
                  } else if (idx < activeIdx) {
                    state = 'done'
                  } else if (idx === activeIdx) {
                    state = job.status === 'error' || job.status === 'interrupted' ? 'error' : 'active'
                  }

                  const isLast = idx === STAGES.length - 1
                  // Human-readable sub-label for the upload stage when not yet
                  // uploaded - only claim "no channel assigned" when that's
                  // actually true; otherwise point at the upload panel below.
                  const uploadSkipped = stage.key === 'upload' && job.status === 'done' && !job.youtube_id

                  return (
                    <div key={stage.key} className="flex gap-4">
                      {/* Icon + connector */}
                      <div className="flex flex-col items-center flex-shrink-0">
                        <StageIcon state={state} />
                        {!isLast && (
                          <div className={`w-px flex-grow mt-1 mb-1 ${
                            state === 'done' ? 'bg-[#BBF7D0]' : 'bg-[#F5F5F5]'
                          }`} style={{ minHeight: '20px' }} />
                        )}
                      </div>
                      {/* Label + active step text */}
                      <div className={`pb-5 ${isLast ? 'pb-0' : ''}`}>
                        <p className={`text-sm font-medium leading-5 ${
                          state === 'pending' ? 'text-[#D4D4D4]' : 'text-[#0A0A0A]'
                        }`}>
                          {stage.label}
                        </p>
                        {state === 'active' && (
                          <p className="text-xs text-[#525252] mt-0.5">
                            {prettyStep(displayStep) || 'In progress…'}
                          </p>
                        )}
                        {state === 'done' && (
                          <p className="text-xs text-[#A3A3A3] mt-0.5">Complete</p>
                        )}
                        {uploadSkipped && (
                          <p className="text-xs text-[#B45309] mt-0.5">
                            {job.channel_slug
                              ? 'Not uploaded yet - publish it below'
                              : 'Skipped - no channel assigned. Pick one below to publish.'}
                          </p>
                        )}
                        {state === 'error' && (
                          <p className="text-xs text-[#BE123C] mt-0.5">{job.error || 'Failed at this stage'}</p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {job.youtube_id && /^\[Short\]/i.test(job.topic || '') && (
              <JobCoverPanel jobId={job.job_id} videoId={job.youtube_id}
                channelSlug={job.channel_slug} events={Array.isArray(job.events) ? job.events : []} />
            )}

            {/* Recent activity — non-step outcomes from the job record's `events`
                array (written by pipeline._append_job_event, last 25 kept, and
                returned as-is by GET /api/pipeline/jobs). These lines used to
                reach the server console only, so a video that published without
                a thumbnail was indistinguishable here from one that published
                with it (§29.42). */}
            {Array.isArray(job.events) && job.events.length > 0 && (
              <div className="bg-white border border-[#E5E5E5] rounded-md p-6">
                <h3 className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-5">Recent Activity</h3>
                <ul className="space-y-2.5">
                  {job.events.slice(-8).reverse().map((event: any, i: number) => {
                    const ev = job.upload_privacy === 'private' && event.message === 'First comment could not be posted; retry later'
                      ? { ...event, level: 'info', message: 'First comment unavailable while the video is private.' }
                      : event
                    return <li key={`${ev.timestamp || ''}-${i}`} className="flex items-start gap-2.5">
                      {ev.level === 'error' ? (
                        <XCircle size={14} strokeWidth={1.5} className="text-[#BE123C] flex-shrink-0 mt-0.5" />
                      ) : ev.level === 'warning' ? (
                        <AlertCircle size={14} strokeWidth={1.5} className="text-[#B45309] flex-shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle size={14} strokeWidth={1.5} className="text-[#A3A3A3] flex-shrink-0 mt-0.5" />
                      )}
                      <span className={`text-[13px] leading-5 ${
                        ev.level === 'error' ? 'text-[#BE123C]'
                          : ev.level === 'warning' ? 'text-[#B45309]'
                          : 'text-[#525252]'
                      }`}>
                        {ev.message}
                      </span>
                    </li>
                  })}
                </ul>
              </div>
            )}

            {/* Error detail card - shown when job errored or was interrupted */}
            {(job.status === 'error' || job.status === 'interrupted') && job.error && (
              <div className="bg-white border border-[#FECDD3] rounded-md p-5">
                <div className="flex items-start gap-3 mb-3">
                  <AlertCircle size={16} strokeWidth={1.5} className="text-[#BE123C] flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-[#BE123C] mb-0.5">Pipeline stopped</p>
                    <p className="text-[12px] text-[#525252]">{errorInsight(job.error)}</p>
                  </div>
                </div>
                <div className="relative">
                  <pre className="text-[11px] text-[#525252] bg-[#FFF1F2] border border-[#FECDD3] rounded p-3 overflow-x-auto whitespace-pre-wrap break-all leading-relaxed max-h-32">
                    {job.error}
                  </pre>
                  <button
                    onClick={copyError}
                    className="absolute top-2 right-2 flex items-center gap-1 text-[10px] font-medium text-[#A3A3A3] hover:text-[#0A0A0A] bg-white border border-[#E5E5E5] px-1.5 py-0.5 rounded transition-colors"
                  >
                    {copied
                      ? <><Check size={9} strokeWidth={2} /> Copied</>
                      : <><Copy size={9} strokeWidth={1.5} /> Copy</>
                    }
                  </button>
                </div>
              </div>
            )}

            {jobId && !isShort && (job.status === 'ready' || job.status === 'done') && (
              <RenderPreview key={`RenderPreview-${jobId}`} jobId={jobId} isPreview={job.job_kind === 'preview'} />
            )}
            {jobId && companions && <CompanionShortsPanel jobId={jobId} details={companions} />}
            {jobId && showPublication && <JobPublicationPanel key={`JobPublicationPanel-${jobId}`} jobId={jobId}
              query={publication} channels={connectedChannels} defaultChannel={preferredChannel} />}
            {isShort && readyToUpload && connectedChannels.length === 0 && (
              <Link className="text-sm underline" to="/app/channels">Connect YouTube to publish this video</Link>
            )}
            {/* Upload to YouTube - shown once the video is built and awaiting review/publish */}
            {isShort && readyToUpload && connectedChannels.length > 0 && (
              <div className="bg-white border border-[#FDE68A] rounded-md p-5">
                <div className="flex items-start gap-3 mb-4">
                  <UploadCloud size={16} strokeWidth={1.5} className="text-[#B45309] flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[13px] font-semibold text-[#0A0A0A] mb-0.5">
                      {canRetryShortUpload
                        ? 'Video rendered — upload it now'
                        : job.status === 'done'
                          ? 'Video not yet uploaded'
                          : 'Video ready for review'}
                    </p>
                    <p className="text-[12px] text-[#525252]">
                      {canRetryShortUpload
                        ? 'The upload was interrupted, but the finished video is still available. Retry without rerendering.'
                        : 'Pick a channel and privacy setting, then publish to YouTube.'}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                  <div>
                    <label htmlFor="upload-channel" className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Channel</label>
                    <select
                      id="upload-channel"
                      value={selectedChannel}
                      onChange={(e) => setUploadChannel(e.target.value)}
                      className="w-full h-8 px-2 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors"
                    >
                      {connectedChannels.map((ch) => (
                        <option key={ch.slug} value={ch.slug}>{ch.name ?? ch.slug}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="upload-privacy" className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Privacy</label>
                    <select
                      id="upload-privacy"
                      value={uploadPrivacy}
                      onChange={(e) => setUploadPrivacy(e.target.value as any)}
                      className="w-full h-8 px-2 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors"
                    >
                      <option value="public">Public</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="private">Private</option>
                    </select>
                  </div>
                </div>
                <button
                  onClick={() => uploadMutation.mutate()}
                  disabled={uploadMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#0A0A0A] text-white hover:bg-[#262626] text-sm font-medium transition-colors disabled:opacity-50"
                >
                  {uploadMutation.isPending
                    ? <><Loader size={13} strokeWidth={1.5} className="animate-spin" /> Uploading…</>
                    : <><UploadCloud size={13} strokeWidth={1.5} /> Upload to YouTube</>
                  }
                </button>
              </div>
            )}

            {/* Output */}
            {ytUrl && (
              <section aria-label="Main video processing" className="bg-white border border-[#E5E5E5] rounded-md px-6 py-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-[#A3A3A3] font-medium uppercase tracking-widest mb-0.5">Output</p>
                    <p className="text-sm font-semibold text-[#0A0A0A]">YouTube upload received</p>
                  </div>
                  <a
                    href={ytUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 bg-[#FF0000] hover:bg-[#CC0000] text-white px-4 py-2 rounded-md text-sm font-medium transition-colors"
                  >
                    {youtubeStatus.data?.readiness === 'ready' && !youtubeStatus.isError ? 'Watch' : 'Open on YouTube'}
                    <ExternalLink size={12} strokeWidth={1.5} />
                  </a>
                </div>
                <YouTubeStatusControl query={youtubeStatus} videoId={job.youtube_id} />
              </section>
            )}
            {jobId && (job.status === 'ready' || job.status === 'done') && <JobSharePanel key={`JobSharePanel-${jobId}`} jobId={jobId} />}
          </div>

          {/* Right sidebar: Details + Actions */}
          <div className="space-y-5">
            <div className="bg-white border border-[#E5E5E5] rounded-md p-5">
              <h3 className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-4">Details</h3>
              <dl className="space-y-3">
                {[
                  { label: 'Job ID',   value: job.job_id },
                  { label: 'Channel',  value: channelLabel(job.channel_slug) },
                  { label: 'Progress', value: `${job.progress || 0}%` },
                  { label: 'Started',  value: job.start_time ? new Date(job.start_time).toLocaleString() : '—' },
                  { label: 'Ended',    value: job.end_time ? new Date(job.end_time).toLocaleString() : '—' },
                  ...(duration ? [{ label: 'Duration', value: duration }] : []),
                ].map(({ label, value }) => (
                  <div key={label} className="flex justify-between gap-2 text-sm">
                    <dt className="text-[#A3A3A3] flex-shrink-0">{label}</dt>
                    <dd className="text-[#0A0A0A] font-medium text-right truncate max-w-[150px]" title={String(value)}>
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Actions */}
            {(job.status === 'error' || job.status === 'interrupted' || job.status === 'running') && (
              <div className="bg-white border border-[#E5E5E5] rounded-md p-5 space-y-2">
                <h3 className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-3">Actions</h3>
                {(job.status === 'error' || job.status === 'interrupted') && (
                  <>
                    {job.status === 'interrupted' && (
                      <button
                        disabled={acting}
                        onClick={() => runAction({ jobId: job.job_id, action: 'resume-from-merge' })}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#0A0A0A] text-white hover:bg-[#262626] text-sm font-medium transition-colors disabled:opacity-50"
                      >
                        <FastForward size={13} strokeWidth={1.5} /> Resume from checkpoint
                      </button>
                    )}
                    <button
                      disabled={acting}
                      onClick={() => runAction({ jobId: job.job_id, action: 'retry' })}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-[#E5E5E5] text-[#0A0A0A] hover:bg-[#F5F5F5] text-sm font-medium transition-colors disabled:opacity-50"
                    >
                      <RotateCcw size={13} strokeWidth={1.5} /> Retry from start
                    </button>
                  </>
                )}
                {job.status === 'running' && (
                  <button
                    disabled={acting}
                    onClick={() => runAction({ jobId: job.job_id, action: 'cancel' })}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-[#FECDD3] text-[#BE123C] hover:bg-[#FFF1F2] text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    <X size={13} strokeWidth={1.5} /> Cancel Job
                  </button>
                )}
              </div>
            )}
          </div>

        </div>
      )}
    </div>
  )
}
