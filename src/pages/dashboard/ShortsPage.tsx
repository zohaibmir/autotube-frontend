import { useState, useEffect, useRef, useCallback } from 'react'
import { FrameCover } from '@components/studio/FrameCover'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Clapperboard, Sparkles, Play, Loader2, Plus, Trash2,
  Youtube, Globe, Share2, RefreshCw, CheckCircle2, XCircle,
  ChevronDown, ChevronRight, Upload, ExternalLink,
} from 'lucide-react'
import { useChannels } from '@hooks/useJobs'
import {
  shortsApi,
  kidsApi,
  characterApi,
  youtubeApi,
  billingApi,
  type ShortsScenePrompt,
  type ShortsAnimatedJob,
  type ShortsScriptJob,
  type ShortsLibraryItem,
  type AnimationQualityReport,
} from '@api/services'
import { useToast } from '@components/Toast'
import { useDialog } from '@hooks/useDialog'
import ShortsDurationSelect, { useShortsDuration } from '@components/ShortsDurationSelect'
import { renderLimitReached, spendableCredits, UNIT_CREDITS } from '@lib/creditCosts'
import { upgradeHref } from '@lib/planBlock'
import { apiErrorMessage } from '@lib/apiError'
import { composeThumbnail, DEFAULT_OVERLAY_STYLE } from '@lib/thumbnailOverlay'
import { useAuthStore } from '@store/auth'

// ─── Constants ────────────────────────────────────────────────────────────────

const ASPECT_OPTIONS = [
  { value: '9:16', label: '9:16  Vertical' },
  { value: '16:9', label: '16:9  Widescreen in Kids Studio' },
]

const PLATFORM_OPTIONS = [
  { id: 'youtube',   label: 'YT Shorts', icon: <Youtube size={11} strokeWidth={1.5} /> },
  { id: 'tiktok',   label: 'TikTok',    icon: <Clapperboard size={11} strokeWidth={1.5} /> },
  { id: 'instagram', label: 'Instagram', icon: <Share2 size={11} strokeWidth={1.5} /> },
  { id: 'facebook',  label: 'Facebook',  icon: <Globe size={11} strokeWidth={1.5} /> },
  { id: 'threads',   label: 'Threads',   icon: <Share2 size={11} strokeWidth={1.5} /> },
  { id: 'x',         label: 'X',         icon: <Share2 size={11} strokeWidth={1.5} /> },
  { id: 'linkedin',  label: 'LinkedIn',  icon: <Globe size={11} strokeWidth={1.5} /> },
  { id: 'pinterest', label: 'Pinterest', icon: <Globe size={11} strokeWidth={1.5} /> },
  { id: 'bluesky',   label: 'Bluesky',   icon: <Share2 size={11} strokeWidth={1.5} /> },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function ProgressBar({ pct, phase }: { pct: number; phase: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-[#525252] capitalize">{phase || 'Processing…'}</span>
        <span className="text-[11px] font-mono text-[#525252]">{pct}%</span>
      </div>
      <div className="h-1.5 bg-[#F5F5F5] rounded-full overflow-hidden">
        <div
          className="h-full bg-[#0A0A0A] rounded-full transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    generating: 'bg-[#FFF7ED] text-[#C2410C] border-[#FDBA74]',
    running:    'bg-[#FFF7ED] text-[#C2410C] border-[#FDBA74]',
    ready:      'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]',
    published:  'bg-[#EEF2FF] text-[#4F46E5] border-[#C7D2FE]',
    done:       'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]',
    failed:     'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]',
  }
  const cls = map[status] ?? 'bg-[#F5F5F5] text-[#525252] border-[#E5E5E5]'
  return (
    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${cls}`}>
      {status}
    </span>
  )
}

function PreviewClip({
  jobId,
  index,
  className = '',
  controls = true,
  download = false,
  editCover = false,
}: {
  jobId: string
  index: number
  className?: string
  controls?: boolean
  editCover?: boolean
  download?: boolean
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    shortsApi.preview(jobId, index)
      .then(blob => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => setUrl(null))
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [jobId, index])
  if (!url) return <div className={`${className} bg-[#F5F5F5] animate-pulse`} />
  return (
    <div className="flex flex-col gap-1 shrink-0">
      <video
        ref={player}
        src={url}
        controls={controls}
        muted={!controls}
        playsInline
        preload={controls ? 'metadata' : 'auto'}
        onLoadedData={event => {
          if (!controls && event.currentTarget.duration > 0.1) {
            event.currentTarget.currentTime = 0.1
          }
        }}
        className={className}
      />
      {editCover && <FrameCover video={player} name={`${jobId}-${index + 1}`}
        load={() => shortsApi.loadCover(jobId, index)}
        save={image => shortsApi.saveCover(jobId, index, image)} />}
      {download && (
        <a href={url} download={`plotfinch-short-${jobId}-${index + 1}.mp4`} className="text-[10px] text-center text-[#525252] underline">
          Download
        </a>
      )}
    </div>
  )
}

// ─── Distribute modal ─────────────────────────────────────────────────────────

function DistributeModal({
  item,
  channels,
  onClose,
}: {
  item: ShortsLibraryItem
  channels: Array<{ slug: string; name?: string }>
  onClose: () => void
}) {
  const toast = useToast()
  const [platforms, setPlatforms] = useState<string[]>(['youtube'])
  const [title, setTitle]         = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('Shorts')
  const [channel, setChannel] = useState(item.channel_slug ?? '')
  const [visibility, setVisibility] = useState<'private' | 'unlisted' | 'public'>(
    item.visibility ?? 'private',
  )
  const [busy, setBusy]           = useState(false)
  const dialogRef = useDialog(onClose)

  const toggle = (p: string) =>
    setPlatforms(ps => ps.includes(p) ? ps.filter(x => x !== p) : [...ps, p])

  const handle = async () => {
    if (!platforms.length) { toast.error('Select at least one platform'); return }
    setBusy(true)
    try {
      const res = await shortsApi.distribute({
        jobId: item.job_id,
        platforms,
        title: title.trim() || `Short: ${item.job_id}`,
        description: description.trim(),
        tags: tags.split(',').map(value => value.trim()).filter(Boolean),
        channelSlug: channel || undefined,
        visibility,
      })
      if (res.ok) {
        toast.success(`Published ${item.clips.length} clip(s) to ${platforms.join(', ')}`)
        onClose()
      } else {
        toast.error(res.error || 'Publication failed; the preview is still available')
      }
    } catch { toast.error('Distribution failed') }
    finally { setBusy(false) }
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Distribute clips"
    >
      <div ref={dialogRef} tabIndex={-1} className="bg-white rounded-xl border border-[#E5E5E5] w-full max-w-sm p-6 shadow-xl">
        <h3 className="text-[15px] font-semibold text-[#0A0A0A] mb-1">Distribute Clips</h3>
        <p className="text-[12px] text-[#A3A3A3] mb-4">{item.clips.length} clip(s) · Job {item.job_id}</p>

        <div className="mb-4">
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Title</label>
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder={`Short: ${item.job_id}`}
            className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
          />
        </div>
        <div className="mb-4">
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Description</label>
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            rows={3}
            className="w-full px-3 py-2 text-[12px] border border-[#E5E5E5] rounded resize-none focus:outline-none focus:border-[#0A0A0A]"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Channel</label>
            <select value={channel} onChange={e => setChannel(e.target.value)} className="w-full h-8 px-2 text-[11px] border border-[#E5E5E5] rounded bg-white">
              <option value="">Default channel</option>
              {channels.map(value => <option key={value.slug} value={value.slug}>{value.name ?? value.slug}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Visibility</label>
            <select value={visibility} onChange={e => setVisibility(e.target.value as typeof visibility)} className="w-full h-8 px-2 text-[11px] border border-[#E5E5E5] rounded bg-white">
              <option value="private">Private</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public</option>
            </select>
          </div>
        </div>
        <div className="mb-5">
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Tags</label>
          <input value={tags} onChange={e => setTags(e.target.value)} className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded" />
        </div>

        <div className="mb-5">
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-2">Platforms</label>
          <div className="grid grid-cols-2 gap-2">
            {PLATFORM_OPTIONS.map(p => (
              <button
                key={p.id}
                onClick={() => toggle(p.id)}
                className={`h-9 flex items-center gap-2 px-3 text-[12px] font-medium rounded border transition-colors ${
                  platforms.includes(p.id)
                    ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                    : 'bg-white text-[#525252] border-[#E5E5E5] hover:border-[#0A0A0A]'
                }`}
              >
                {p.icon}{p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 h-9 text-[12px] font-medium rounded border border-[#E5E5E5] text-[#525252] hover:bg-[#F5F5F5] transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handle}
            disabled={busy || !platforms.length}
            className="flex-1 h-9 text-[12px] font-medium rounded bg-[#0A0A0A] text-white hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center justify-center gap-1.5"
          >
            {busy ? <Loader2 size={12} strokeWidth={1.5} className="animate-spin" /> : <Upload size={12} strokeWidth={1.5} />}
            Distribute
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Library card ─────────────────────────────────────────────────────────────

function LibraryCard({
  item,
  onDistribute,
  onAudio,
  onReview,
}: {
  item: ShortsLibraryItem
  onDistribute: (item: ShortsLibraryItem) => void
  onAudio: (item: ShortsLibraryItem) => void
  onReview: (item: ShortsLibraryItem) => void
}) {
  return (
    <div className="border border-[#E5E5E5] rounded-lg bg-white overflow-hidden">
      {/* Clip previews */}
      <div className="flex gap-1.5 p-2.5 bg-[#F5F5F5] overflow-x-auto">
        {item.clips.slice(0, 3).map((_, i) => (
          <PreviewClip
            key={i}
            jobId={item.job_id}
            index={i}
            controls
            className="h-36 w-20 object-cover rounded border border-[#E5E5E5] shrink-0 cursor-pointer"
          />
        ))}
        {item.clips.length > 3 && (
          <div className="h-36 w-20 flex items-center justify-center bg-[#E5E5E5] rounded text-[10px] text-[#525252] font-medium shrink-0">
            +{item.clips.length - 3}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div>
          <span className="text-[11px] font-medium text-[#0A0A0A]">{item.clips.length} clip{item.clips.length !== 1 ? 's' : ''}</span>
          <span className="text-[10px] text-[#A3A3A3] ml-2 font-mono">{item.job_id}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => onReview(item)}
            className="h-6 rounded border border-[#E5E5E5] px-2.5 text-[10px] font-medium text-[#525252]">
            Review clips and covers
          </button>
          <button
            onClick={() => onAudio(item)}
            className="h-6 px-2.5 text-[10px] font-medium flex items-center gap-1 border border-[#E5E5E5] rounded text-[#525252] hover:border-[#0A0A0A] hover:text-[#0A0A0A] transition-colors"
          >
            <Play size={9} strokeWidth={1.5} />
            Change audio
          </button>
          <button
            onClick={() => onDistribute(item)}
            className="h-6 px-2.5 text-[10px] font-medium flex items-center gap-1 border border-[#E5E5E5] rounded text-[#525252] hover:border-[#0A0A0A] hover:text-[#0A0A0A] transition-colors"
          >
            <Upload size={9} strokeWidth={1.5} />
            Distribute
          </button>
        </div>
      </div>
    </div>
  )
}

function AudioRemixModal({
  item,
  onClose,
}: {
  item: ShortsLibraryItem
  onClose: () => void
}) {
  const toast = useToast()
  const [mode, setMode] = useState<'voice' | 'music' | 'native'>('voice')
  const [script, setScript] = useState('')
  const [prompt, setPrompt] = useState('Warm playful kids music with a gentle, clear ending')
  const [voiceId, setVoiceId] = useState('')
  const [busy, setBusy] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const dialogRef = useDialog(onClose)

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const create = async () => {
    setBusy(true)
    try {
      const result = await shortsApi.audioRemix(item.job_id, {
        audio_mode: mode,
        script: mode === 'voice' ? script : undefined,
        prompt: mode === 'music' ? prompt : undefined,
        voice_id: mode === 'voice' ? voiceId || undefined : undefined,
      })
      const blob = await shortsApi.audioPreview(item.job_id, result.version.id)
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setPreviewUrl(URL.createObjectURL(blob))
      toast.success(`${mode === 'native' ? 'Kling audio restored' : 'Audio version created'} without rerendering video`)
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not change this Short audio'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Change Short audio"
    >
      <div ref={dialogRef} tabIndex={-1} className="bg-white rounded-xl border border-[#E5E5E5] w-full max-w-md p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-[15px] font-semibold text-[#0A0A0A]">Change audio</h3>
            <p className="text-[11px] text-[#A3A3A3] mt-1">Reuses the finished video. Kling is not rerendered.</p>
          </div>
          <button type="button" onClick={onClose} className="text-[11px] text-[#525252]">Close</button>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-3">
          {(['voice', 'music', 'native'] as const).map(value => (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              className={`h-8 rounded border text-[11px] ${mode === value ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]' : 'bg-white border-[#E5E5E5] text-[#525252]'}`}
            >
              {value === 'voice' ? 'Voiceover' : value === 'music' ? 'Music' : 'Kling original'}
            </button>
          ))}
        </div>

        {mode === 'voice' && (
          <div className="space-y-2">
            <textarea
              value={script}
              onChange={event => setScript(event.target.value)}
              rows={4}
              placeholder="Paste the exact narration for this finished Short…"
              className="w-full px-3 py-2 text-[12px] border border-[#E5E5E5] rounded resize-none"
            />
            <input
              value={voiceId}
              onChange={event => setVoiceId(event.target.value)}
              placeholder="Optional voice ID; blank uses channel/episode voice"
              className="w-full h-8 px-3 text-[11px] border border-[#E5E5E5] rounded"
            />
          </div>
        )}
        {mode === 'music' && (
          <textarea
            value={prompt}
            onChange={event => setPrompt(event.target.value)}
            rows={3}
            className="w-full px-3 py-2 text-[12px] border border-[#E5E5E5] rounded resize-none"
          />
        )}
        {mode === 'native' && (
          <p className="text-[11px] text-[#525252] border border-[#E5E5E5] bg-[#FAFAFA] rounded p-3">
            Restore the exact original audio already returned with this Kling/Minimax clip.
          </p>
        )}

        {previewUrl && <video src={previewUrl} controls playsInline className="w-full max-h-64 mt-3 rounded bg-black" />}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={create}
            disabled={busy || (mode === 'voice' && !script.trim()) || (mode === 'music' && !prompt.trim())}
            className="h-8 px-4 text-[11px] font-medium rounded bg-[#0A0A0A] text-white disabled:opacity-40"
          >
            {busy ? 'Creating…' : previewUrl ? 'Create another version' : 'Create audio version'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Active animated job strip ────────────────────────────────────────────────

function AnimatedJobStrip({
  jobId,
  onDone,
  onPublishLater,
}: {
  jobId: string
  onDone: () => void
  onPublishLater: () => void
}) {
  const [job, setJob] = useState<ShortsAnimatedJob | null>(null)
  const doneRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      try {
        const data = await shortsApi.status(jobId)
        if (cancelled) return
        setJob(data)
        if (['ready', 'published', 'failed', 'not_found'].includes(data.status)) {
          if (!doneRef.current) { doneRef.current = true; onDone() }
          return
        }
        setTimeout(poll, 2500)
      } catch { if (!cancelled) setTimeout(poll, 4000) }
    }
    poll()
    return () => { cancelled = true }
  }, [jobId, onDone])

  if (!job) return null
  if (job.status === 'not_found') return <div className="mt-4 flex flex-wrap items-center gap-3 rounded border p-3 text-sm">
    <p role="status">This reel no longer has a saved preview.</p>
    <button type="button" className="underline" onClick={onPublishLater}>Dismiss</button>
  </div>

  return (
    <div className="mt-4 border border-[#E5E5E5] rounded-lg p-4 bg-[#FAFAFA]">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-medium text-[#0A0A0A]">Job {jobId}</span>
          <StatusBadge status={job.status} />
        </div>
        {(job.status === 'ready' || job.status === 'published') && (
          <span className="text-[11px] text-[#16A34A] flex items-center gap-1">
            <CheckCircle2 size={11} strokeWidth={1.5} /> {job.paths.length} clips ready
          </span>
        )}
        {job.status === 'failed' && (
          <span className="text-[11px] text-[#BE123C] flex items-center gap-1">
            <XCircle size={11} strokeWidth={1.5} /> {job.error}
          </span>
        )}
      </div>
      {job.status === 'generating' && (
        <>
          <ProgressBar pct={job.progress} phase={job.phase} />
          {(job.reused_scenes ?? 0) > 0 && (
            <p className="text-[10px] text-emerald-700 mt-1">
              Reused {job.reused_scenes} completed scene{job.reused_scenes === 1 ? '' : 's'}; only missing clips were regenerated.
            </p>
          )}
        </>
      )}
      {(job.status === 'ready' || job.status === 'published') && (
        <div className="space-y-3">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {job.paths.map((path, index) => (
              <PreviewClip
                key={path}
                jobId={jobId}
                index={index}
                download
                editCover={job.status === 'ready'}
                className="h-40 w-24 bg-black object-contain rounded border border-[#E5E5E5] shrink-0"
              />
            ))}
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-[#525252]">
              {job.status === 'published'
                ? `Published${job.visibility ? ` as ${job.visibility}` : ''}.`
                : 'Private preview ready. Review it now or publish later.'}
            </p>
            <button
              type="button"
              onClick={onPublishLater}
              className="text-[11px] font-medium underline text-[#525252] hover:text-[#0A0A0A]"
            >
              Publish later
            </button>
          </div>
          {job.publish_error && <p className="text-[11px] text-[#BE123C]">{job.publish_error}</p>}
        </div>
      )}
    </div>
  )
}

// ─── Script Short mode ────────────────────────────────────────────────────────

function ScriptMode({ channels, usage }: {
  channels: Array<{ slug: string; name?: string }>
  usage?: Awaited<ReturnType<typeof billingApi.usage>>
}) {
  const toast = useToast()
  const queryClient = useQueryClient()

  const [channel,  setChannel]  = useState('')
  const [duration, setDuration] = useState<number | null>(null)
  const shortDuration = useShortsDuration(channel, duration)
  const [topic,    setTopic]    = useState('')
  const [script,   setScript]   = useState('')
  const [voice,    setVoice]    = useState('')
  const [language, setLanguage] = useState('')
  const [seoOpen,  setSeoOpen]  = useState(false)
  const [seoTitle, setSeoTitle] = useState('')
  const [seoDsc,   setSeoDsc]   = useState('')
  const [seoTags,  setSeoTags]  = useState('')
  const [busy,     setBusy]     = useState(false)
  const [job,      setJob]      = useState<ShortsScriptJob | null>(null)
  const [privacy, setPrivacy] = useState<'private' | 'unlisted' | 'public'>('private')
  const [approved, setApproved] = useState(false)
  const [coverText, setCoverText] = useState('')
  const [coverBackground, setCoverBackground] = useState<string | null>(null)
  const [cover, setCover] = useState<string | null>(null)
  const [coverError, setCoverError] = useState<string | null>(null)
  const [retryingCover, setRetryingCover] = useState(false)
  const [captionsEnabled, setCaptionsEnabled] = useState(true)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stockCost = usage?.plan === 'own_keys' || usage?.plan === 'unlimited' || usage?.plan === 'enterprise'
    ? null : usage?.recipe_costs?.short_stock
  const available = spendableCredits(usage)
  const shortfall = stockCost != null && available != null ? stockCost - available : 0

  useEffect(() => { setApproved(false) }, [channel, topic, script, cover, coverText, seoTitle, seoDsc, seoTags, voice, language, captionsEnabled, duration])

  useEffect(() => {
    let cancelled = false
    setCover(null)
    setCoverError(null)
    if (coverBackground) {
      composeThumbnail(coverBackground, { ...DEFAULT_OVERLAY_STYLE, text: coverText || topic },
        { w: 1080, h: 1920 })
        .then(image => { if (!cancelled) setCover(image) })
        .catch((error: unknown) => {
          if (!cancelled) setCoverError(error instanceof Error ? error.message : 'Cover composition failed')
        })
    }
    return () => { cancelled = true }
  }, [coverBackground, coverText, topic])

  const retryCover = async () => {
    if (!job?.youtube_id || !job.thumbnail_data_url) return
    setRetryingCover(true)
    try {
      const result = await youtubeApi.setThumbnail(job.youtube_id, job.thumbnail_data_url, job.channel_slug, job.job_id)
      setJob(current => current ? { ...current, thumbnail: { ok: true, detail: result.message } } : current)
      toast.success(result.message)
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Cover retry failed'))
    } finally { setRetryingCover(false) }
  }

  const startPolling = useCallback(() => {
    const poll = async () => {
      try {
        const data = await shortsApi.scriptStatus()
        setJob(data.status === 'idle' ? null : data)
        if (data.status === 'running') {
          setBusy(true)
          pollRef.current = setTimeout(poll, 2500)
        } else {
          setBusy(false)
          if (data.status === 'done') queryClient.invalidateQueries({ queryKey: ['billing-usage'] })
        }
      } catch { pollRef.current = setTimeout(poll, 4000) }
    }
    poll()
  }, [queryClient])

  useEffect(() => {
    startPolling()
    return () => { if (pollRef.current) clearTimeout(pollRef.current) }
  }, [startPolling])

  useEffect(() => {
    if (!job?.job_id || job.status !== 'done' || job.youtube_id) {
      setPreviewUrl(null)
      return
    }
    let cancelled = false
    shortsApi.rendered(job.job_id)
      .then(blob => {
        if (!cancelled) setPreviewUrl(URL.createObjectURL(blob))
      })
      .catch(error => toast.error(apiErrorMessage(error, 'Could not load Short preview')))
    return () => {
      cancelled = true
    }
  }, [job?.job_id, job?.status, job?.youtube_id, toast])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const handleBuild = async () => {
    if (!topic.trim() || !script.trim()) { toast.error('Topic and script are required'); return }
    if (privacy === 'public' && !approved) { toast.error('Confirm public publication first'); return }
    if (coverBackground && !cover) { toast.error('Wait for a valid cover preview'); return }
    setBusy(true)
    setJob(null)
    try {
      const res = await shortsApi.scriptRun({
        topic: topic.trim(),
        scriptText: script.trim(),
        voice_id: voice || undefined,
        language: language || undefined,
        channel_slug: channel || undefined,
        seoTitle: seoTitle || undefined,
        seoDescription: seoDsc || undefined,
        seoTags: seoTags || undefined,
        privacy_status: privacy,
        publish_approved: approved,
        thumbDataUrl: cover || undefined,
        thumbnail_text: coverText || undefined,
        visualSource: 'stock',
        tts_provider: 'edge',
        captions_enabled: captionsEnabled,
        duration_seconds: shortDuration.seconds,
        upload_now: false,
      })
      if (res.ok) {
        toast.success('Short preview build started')
        startPolling()
      } else {
        toast.error('Failed to start build')
        setBusy(false)
      }
    } catch (error) { toast.error(apiErrorMessage(error, 'Failed to start build')); setBusy(false) }
  }

  const uploadRendered = async () => {
    if (!job?.job_id) return
    setUploading(true)
    try {
      const result = await shortsApi.retryUpload(job.job_id, {
        channel_slug: job.channel_slug,
        privacy_status: privacy,
      })
      setJob(current => current ? {
        ...current,
        youtube_id: result.youtube_id,
        youtube_url: result.youtube_url,
        privacy_status: privacy,
      } : current)
      toast.success('Rendered Short uploaded without rerendering')
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not upload rendered Short'))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Channel / Voice / Language */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="shorts-channel" className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Channel</label>
          <select
            id="shorts-channel"
            value={channel}
            onChange={e => { setChannel(e.target.value); setDuration(null) }}
            className="w-full h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors"
          >
            <option value="">Default channel</option>
            {channels.map(ch => <option key={ch.slug} value={ch.slug}>{ch.name || ch.slug}</option>)}
          </select>
          {/* "Any channel" was misleading: the upload always resolves to exactly one channel, and when a
              Short landed on the wrong one there was nothing on screen saying which it would be. */}
          <p className="text-[10px] text-[#A3A3A3] mt-1">
            Leave on Default to upload to your default channel. Choose one to be explicit — this is the
            channel the Short will be published to.
          </p>
        </div>
        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Voice ID <span className="font-normal normal-case tracking-normal">(optional)</span></label>
          <input
            value={voice}
            onChange={e => setVoice(e.target.value)}
            placeholder="e.g. en-GB-RyanNeural"
            className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
          />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Language</label>
          <input
            value={language}
            onChange={e => setLanguage(e.target.value)}
            placeholder="e.g. en, ar, fr"
            className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
          />
        </div>
      </div>

      <ShortsDurationSelect value={duration} onChange={setDuration} channelDefault={shortDuration.channelDefault} />
      {shortDuration.error && <p role="alert" className="text-xs text-red-600">Could not load the channel default. Retry or select an explicit length.</p>}
      <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-2 text-[11px] text-[#525252]">
        Stock mode · 9:16 · target {shortDuration.seconds}s
        {usage?.plan === 'own_keys' ? ' · 1 Own Keys render' : stockCost != null && (
          <> · estimated cost {stockCost} credits</>
        )}
      </div>

      {/* Topic */}
      <div>
        <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Topic <span className="text-[#DC2626]">*</span></label>
        <input
          value={topic}
          onChange={e => setTopic(e.target.value)}
          placeholder="e.g. 3 Facts About the Ocean"
          className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
        />
      </div>

      {/* Script */}
      <div>
        <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">
          Script <span className="text-[#DC2626]">*</span>
          <span className="ml-2 font-normal normal-case tracking-normal text-[#A3A3A3]">
            Aim for {Math.ceil(shortDuration.seconds * .85 * 140 / 60)}-{Math.floor(Math.min(180, shortDuration.seconds * 1.15) * 140 / 60)} English words; target {shortDuration.seconds}s
          </span>
        </label>
        <textarea
          value={script}
          onChange={e => setScript(e.target.value)}
          placeholder="Hook: One specific, truthful surprise.&#10;Context: What the viewer needs to know.&#10;Explanation: Show why it happens.&#10;Payoff: Deliver the answer.&#10;Callback: Connect naturally to the opening."
          rows={8}
          className="w-full px-3 py-2.5 text-[13px] border border-[#E5E5E5] rounded focus:outline-none focus:ring-1 focus:ring-[#0A0A0A] transition-colors resize-none placeholder:text-[#D4D4D4]"
        />
        <p className="text-[10px] text-[#A3A3A3] mt-1">
          <span>
            {script.split(/\s+/).filter(Boolean).length} words
          </span>
          {' '}· ~{Math.round(script.split(/\s+/).filter(Boolean).length * 60 / 140)}s spoken (estimate)
        </p>
      </div>

      {/* SEO accordion */}
      <div className="border border-[#E5E5E5] rounded-lg overflow-hidden">
        <button
          onClick={() => setSeoOpen(v => !v)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-[12px] font-medium text-[#525252] hover:bg-[#FAFAFA] transition-colors"
        >
          <span>SEO - Title, Description, Tags</span>
          {seoOpen ? <ChevronDown size={13} strokeWidth={1.5} /> : <ChevronRight size={13} strokeWidth={1.5} />}
        </button>
        {seoOpen && (
          <div className="border-t border-[#E5E5E5] p-4 space-y-3">
            <div>
              <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Title</label>
              <input value={seoTitle} onChange={e => setSeoTitle(e.target.value)} placeholder="Override video title" className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Description</label>
              <textarea value={seoDsc} onChange={e => setSeoDsc(e.target.value)} rows={2} placeholder="YouTube description" className="w-full px-3 py-2 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:ring-1 focus:ring-[#0A0A0A] resize-none placeholder:text-[#D4D4D4]" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Tags <span className="font-normal normal-case tracking-normal">(comma-separated)</span></label>
              <input value={seoTags} onChange={e => setSeoTags(e.target.value)} placeholder="shorts, facts, education" className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]" />
            </div>
          </div>
        )}
      </div>

      <div className="border border-[#E5E5E5] rounded-lg p-4 space-y-3">
        <label className="block text-xs">
          Portrait cover headline (ideally 2–5 words)
          <input aria-label="Cover headline" value={coverText} maxLength={120}
            onChange={e => setCoverText(e.target.value)}
            placeholder="e.g. THREE HEARTS?"
            className="block w-full border rounded p-2 mt-1" />
        </label>
        <label className="block text-xs">
          Optional cover background (JPEG/PNG)
          <input type="file" accept="image/jpeg,image/png" className="block mt-1"
            onChange={e => {
              const file = e.target.files?.[0]
              if (!file) return
              if (file.size > 6_000_000) { toast.error('Choose an image under 6 MB'); return }
              const reader = new FileReader()
              reader.onload = () => { if (typeof reader.result === 'string') setCoverBackground(reader.result) }
              reader.onerror = () => toast.error('Could not read the cover image')
              reader.readAsDataURL(file)
            }} />
        </label>
        {cover && <img src={cover} alt="9:16 cover preview" className="w-36 aspect-[9/16] object-cover rounded" />}
        {coverError && <p className="text-xs text-red-600">{coverError}</p>}
        <p className="text-xs text-[#737373]">Without an image, a portrait cover is composed from the video. Stock visuals and free Edge narration are used. YouTube can crop covers differently by surface.</p>
        <label className="block text-xs">
          <input type="checkbox" checked={captionsEnabled} onChange={e => setCaptionsEnabled(e.target.checked)} />
          {' '}Burn in captions
        </label>
        <label className="block text-xs">
          Upload visibility
          <select aria-label="Upload visibility" value={privacy}
            onChange={e => { setPrivacy(e.target.value as typeof privacy); setApproved(false) }}
            className="block border rounded p-2 mt-1">
            <option value="private">Private — review before publishing</option>
            <option value="unlisted">Unlisted — anyone with the link</option>
            <option value="public">Public — publish immediately</option>
          </select>
        </label>
        {privacy === 'public' && <label className="block text-xs">
          <input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />
          {' '}I reviewed this script and cover and approve public publication.
        </label>}
        <p className="text-xs text-[#737373]">No subscriber notifications or social cross-posting. Private uploads stay private until you publish them in YouTube Studio.</p>
      </div>

      {/* Build button */}
      {shortfall > 0 && <p role="status" className="text-xs text-amber-800">
        You need {shortfall} more {shortfall === 1 ? 'credit' : 'credits'} for this Short. Wait for your next allowance or{' '}
        <Link className="underline" to="/app/billing" target="_blank" rel="noopener">review plans and top-ups in a new tab</Link>.
      </p>}
      <button
        onClick={handleBuild}
        disabled={renderLimitReached(usage) || shortfall > 0 || busy || shortDuration.loading || !!shortDuration.error || !topic.trim() || !script.trim() || (privacy === 'public' && !approved) || (!!coverBackground && !cover)}
        className="h-9 px-5 text-[13px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center gap-2"
      >
        {busy
          ? <><Loader2 size={13} strokeWidth={1.5} className="animate-spin" /> Building…</>
          : <><Play size={13} strokeWidth={1.5} /> Build stock preview · {shortDuration.seconds}s</>
        }
      </button>

      {/* Job progress */}
      {job && (
        <div className="border border-[#E5E5E5] rounded-lg p-4 bg-[#FAFAFA] space-y-2">
          <div className="flex items-center justify-between">
            <StatusBadge status={job.status} />
            {job.youtube_url && (
              <a
                href={job.youtube_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-[#0A0A0A] flex items-center gap-1 hover:underline"
              >
                <Youtube size={11} strokeWidth={1.5} />
                View on YouTube
                <ExternalLink size={9} strokeWidth={1.5} />
              </a>
            )}
          </div>
          {job.message && <p className="text-[12px] text-[#525252]">{job.message}</p>}
          {previewUrl && (
            <div className="space-y-2">
              <video src={previewUrl} controls playsInline className="w-full max-w-[280px] aspect-[9/16] rounded bg-black" />
              <div className="flex flex-wrap gap-2">
                <a href={previewUrl} download={`plotfinch-short-${job.job_id}.mp4`} className="border rounded px-3 py-1 text-[11px]">
                  Download preview
                </a>
                <button
                  onClick={uploadRendered}
                  disabled={uploading}
                  className="border rounded px-3 py-1 text-[11px] bg-[#0A0A0A] text-white disabled:opacity-40"
                >
                  {uploading ? 'Uploading…' : `Upload ${privacy} to YouTube`}
                </button>
              </div>
            </div>
          )}
          {job.measured_duration_seconds != null && <p className="text-xs">
            Actual: {job.measured_duration_seconds.toFixed(1)}s / target: {job.duration_seconds}s
          </p>}
          {job.duration_adjusted && <p className="text-xs text-[#B45309]">
            Accepted at the {job.duration_seconds}s profile; requested target was {job.requested_duration_seconds}s. The video was not padded or truncated.
          </p>}
          {job.thumbnail_data_url && <img src={job.thumbnail_data_url} alt="Uploaded portrait cover" className="w-36 aspect-[9/16] object-cover rounded" />}
          {job.thumbnail && <div className="text-xs space-y-2">
            <p>{job.thumbnail.ok ? 'Cover accepted by YouTube; check its displayed crop on YouTube.' :
              `Cover not applied: ${job.thumbnail.detail || job.thumbnail.reason}`}</p>
            {!job.thumbnail.ok && job.thumbnail_data_url && job.youtube_id && (
              <button onClick={retryCover} disabled={retryingCover} className="border rounded px-3 py-1 disabled:opacity-40">
                {retryingCover ? 'Retrying cover…' : 'Retry cover only — do not re-upload video'}
              </button>
            )}
          </div>}
          {job.error && <p className="text-[11px] text-[#BE123C]">{job.error}</p>}
          {job.status === 'running' && (
            <div className="flex items-center gap-2 text-[11px] text-[#A3A3A3]">
              <Loader2 size={11} strokeWidth={1.5} className="animate-spin" /> Processing…
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Animated Short mode ──────────────────────────────────────────────────────

function AnimatedMode({ channels, atRenderLimit }: { channels: any[]; atRenderLimit: boolean }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)

  const [topic,        setTopic]        = useState('')
  const navigate = useNavigate()
  const [aspect,       setAspect]       = useState('9:16')
  const [context,      setContext]      = useState('')
  const [scenes,       setScenes]       = useState<ShortsScenePrompt[]>([])
  const [resolution,   setResolution]   = useState<'720p' | '1080p'>('720p')
  const [channel,      setChannel]      = useState('')
  const [generatingScenes, setGeneratingScenes] = useState(false)
  const [generatingClips,  setGeneratingClips]  = useState(false)
  const [activeJobs,   setActiveJobs]   = useState<string[]>([])
  const [quality, setQuality] = useState<AnimationQualityReport | null>(null)
  const [checkingQuality, setCheckingQuality] = useState(false)
  const [targetSceneCount, setTargetSceneCount] = useState<2 | 4 | 6 | 12>(2)
  const jobsStorageKey = user?.id ? `vidora.animation.shorts.${user.id}` : null

  useEffect(() => {
    if (!jobsStorageKey) return
    try {
      const stored = JSON.parse(window.localStorage.getItem(jobsStorageKey) || '[]')
      if (Array.isArray(stored)) setActiveJobs(stored.filter(item => typeof item === 'string'))
    } catch {
      window.localStorage.removeItem(jobsStorageKey)
    }
  }, [jobsStorageKey])

  useEffect(() => {
    if (jobsStorageKey) window.localStorage.setItem(jobsStorageKey, JSON.stringify(activeJobs))
  }, [activeJobs, jobsStorageKey])
  const { data: provider, refetch: checkProvider, isFetching: checkingProvider } = useQuery({
    queryKey: ['animation-readiness', resolution],
    queryFn: () => kidsApi.readiness(resolution, false),
    staleTime: 30_000,
    retry: false,
  })
  const selectedChannel = channel
    || channels.find(item => item.is_default)?.slug
    || channels[0]?.slug
    || ''
  const { data: animationQuote, isError: quoteError, isFetching: pricing, refetch: retryQuote } = useQuery({
    queryKey: ['byok', 'animated-short-quote', user?.id, scenes.length, resolution, selectedChannel],
    queryFn: () => shortsApi.animationQuote(scenes.length, resolution, selectedChannel || undefined),
    enabled: scenes.length > 0,
    staleTime: 15_000,
    retry: false,
  })
  const hasQuote = !quoteError && animationQuote?.ok && Number.isFinite(animationQuote.credits)
  const ownVideoKey = animationQuote?.byok_providers?.includes(animationQuote.video_provider)
  const { data: activeProfiles = [] } = useQuery({
    queryKey: ['shorts-character-profiles', selectedChannel],
    queryFn: () => characterApi.list(selectedChannel),
    enabled: Boolean(selectedChannel),
    staleTime: 30_000,
  })
  const activeCast = (activeProfiles as any[]).filter(profile => profile.is_active)
  const continuity = activeCast
    .flatMap(profile => [
      profile.character_lock && `Character ${profile.profile_name}: ${profile.character_lock}`,
      profile.style_lock && `Style: ${profile.style_lock}`,
      profile.world_lock && `World: ${profile.world_lock}`,
      profile.continuity_notes && `Continuity: ${profile.continuity_notes}`,
    ].filter(Boolean))
    .join('. ')
  useEffect(() => {
    if (scenes.length === 0) {
      setQuality(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setCheckingQuality(true)
      try {
        const report = await shortsApi.validateScenes(scenes, selectedChannel || undefined)
        if (!cancelled) setQuality(report)
      } catch (e) {
        if (!cancelled) toast.error(apiErrorMessage(e, 'Could not check scene quality'))
      } finally {
        if (!cancelled) setCheckingQuality(false)
      }
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [scenes, selectedChannel, toast])
  // The queue's Run button starts a Shorts job and then navigates here. This page only knew about jobs
  // started on this page (activeJobs is local state), so that navigation landed on an empty studio with
  // the run invisible. `/app/shorts?job=<id>` now hands the job over and the progress strip renders.
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    const jobId = searchParams.get('job')
    if (!jobId) return
    setActiveJobs(j => (j.includes(jobId) ? j : [...j, jobId]))
    // Drop the param, otherwise a refresh or a mode switch resurrects a job that has already finished.
    const next = new URLSearchParams(searchParams)
    next.delete('job')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const handleGenerateScenes = async () => {
    if (!topic.trim()) { toast.error('Enter a topic first'); return }
    setGeneratingScenes(true)
    try {
      const res = await shortsApi.scenePrompts({
        topic: topic.trim(),
        context: [context.trim(), continuity].filter(Boolean).join('\n') || undefined,
        channel_slug: selectedChannel || undefined,
        scene_count: targetSceneCount,
      })
      if (res.ok && res.prompts?.length) {
        setScenes(res.prompts)
      } else {
        toast.error(res.error ?? 'Scene generation failed')
      }
    } catch { toast.error('Scene generation failed') }
    finally { setGeneratingScenes(false) }
  }

  const handleGenerateClips = async () => {
    if (!topic.trim()) { toast.error('Enter a topic'); return }
    if (!selectedChannel) { toast.error('Choose a channel before generating character-based scenes'); return }
    if (!scenes.length) { toast.error('Generate or add at least one scene first'); return }
    setGeneratingClips(true)
    try {
      const res = await shortsApi.generateAnimated({
        topic: topic.trim(),
        hooks: scenes.map(s => continuity ? `${s.prompt}. ${continuity}` : s.prompt),
        aspect_ratio: aspect,
        resolution,
        channel_slug: selectedChannel || undefined,
      })
      if (res.ok && res.job_id) {
        setActiveJobs(j => [...j, res.job_id])
        toast.success(`Clip generation started - job ${res.job_id}`)
      } else {
        toast.error('Failed to start generation')
      }
    } catch (e) {
      // Surface the backend's own sentence. The 409 here is "You already have a video rendering —
      // wait for it to finish or cancel it first.", which is the difference between the user
      // understanding the refusal and reading it as a bug. A generic toast hid exactly that.
      toast.error(apiErrorMessage(e, 'Failed to start generation'))
    }
    finally { setGeneratingClips(false) }
  }

  const updateScene = (i: number, field: keyof ShortsScenePrompt, value: string | number) =>
    setScenes(ss => ss.map((s, idx) => idx === i ? { ...s, [field]: value } : s))

  const removeScene = (i: number) =>
    setScenes(ss => ss.filter((_, idx) => idx !== i))

  const addScene = () => {
    if (scenes.length >= 12) {
      toast.error('Animated Shorts support up to 12 five-second scenes.')
      return
    }
    setScenes(ss => [...ss, { scene: ss.length + 1, prompt: '', duration_sec: 5 }])
  }

  const handleJobDone = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['shorts-library'], exact: false })
    queryClient.invalidateQueries({ queryKey: ['billing-usage'] })
    queryClient.invalidateQueries({ queryKey: ['byok', 'animated-short-quote'] })
  }, [queryClient])

  return (
    <div className="space-y-4">
      <div className={`rounded-md border px-3 py-2.5 ${provider?.ready ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium text-[#0A0A0A]">
              {provider
                ? `${provider.provider === 'kling' ? 'Kling' : 'MiniMax'} · ${provider.model} · ${provider.resolution}`
                : 'Checking animation provider…'}
            </p>
            <p className="text-[11px] text-[#525252] mt-1">
              {provider
                ? `${provider.funding === 'byok' ? 'Your provider key' : 'Plotfinch credits'} — ${provider.message}`
                : 'The best available provider is selected automatically.'}
            </p>
            {provider && !provider.ready && (
              <p className="text-[11px] text-amber-900 mt-1">{provider.action}</p>
            )}
          </div>

          <button
            type="button"
            onClick={() => checkProvider()}
            disabled={checkingProvider}
            className="h-7 px-2.5 text-[10px] font-medium border border-[#D4D4D4] rounded bg-white disabled:opacity-50"
          >
            {checkingProvider ? 'Checking…' : 'Refresh'}
          </button>
        </div>
      </div>

      {quality && (
        <div className={`rounded-md border p-3 ${quality.ready ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className={`text-[12px] font-semibold ${quality.ready ? 'text-emerald-900' : 'text-red-900'}`}>
                {checkingQuality ? 'Checking scene quality…' : quality.summary}
              </p>
              <p className="text-[11px] text-[#525252] mt-1">
                {quality.scene_count} scenes · {Math.round(quality.duration_seconds)} seconds ·{' '}
                {quality.characters.length > 0 ? `${quality.characters.join(', ')} locked` : 'No character cast selected'}
              </p>
            </div>
            <span className="rounded-full bg-white/80 border border-current px-2 py-1 text-[10px] font-semibold text-[#525252]">
              {quality.score}/100
            </span>
          </div>
          {(quality.blockers.length > 0 || quality.warnings.length > 0) && (
            <div className="mt-2 space-y-1.5">
              {[...quality.blockers, ...quality.warnings].slice(0, 4).map((issue, i) => (
                <p key={`${issue.code}-${issue.scene ?? i}`} className="text-[10px] text-[#525252]">
                  <strong>{issue.scene ? `Scene ${issue.scene}: ` : ''}{issue.message}</strong>{' '}
                  {issue.action}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Topic + Aspect */}
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px_140px] gap-3">
        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Topic <span className="text-[#DC2626]">*</span></label>
          <input
            value={topic}
            onChange={e => setTopic(e.target.value)}
            placeholder="e.g. The Power of Compound Interest"
            className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
          />
        </div>
        <div>
          <label htmlFor="shorts-animation-channel" className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Channel style</label>
          <select
            id="shorts-animation-channel"
            value={selectedChannel}
            onChange={e => setChannel(e.target.value)}
            disabled={channels.length === 0}
            className="w-full h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded"
          >
            {channels.length === 0 && <option value="">Loading channels…</option>}
            {channels.map(item => (
              <option key={item.slug} value={item.slug}>{item.name ?? item.slug}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="shorts-aspect" className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Aspect Ratio</label>
          <select
            id="shorts-aspect"
            value={aspect}
            onChange={e => {
              if (e.target.value === '16:9') {
                navigate('/app/kids', { state: { widescreenBrief: {
                  title: topic, channel: selectedChannel,
                  outline: [context, ...scenes.map(scene => scene.prompt)].filter(Boolean).join('\n'),
                } } })
              } else setAspect(e.target.value)
            }}
            className="w-full h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors"
          >
            {ASPECT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>

        {channels.length === 0 ? (
          <div className="sm:col-span-3 rounded-md border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-2.5 text-[11px] text-[#737373]">
            Loading the selected channel and its active characters…
          </div>
        ) : activeCast.length > 0 ? (
          <div className="sm:col-span-3 rounded-md border border-purple-200 bg-purple-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-purple-800">
              Character locks applied to every scene: {activeCast.map(profile => profile.profile_name).join(', ')}
            </p>
            <p className="text-[10px] text-purple-700 mt-1">
              Appearance, animation style, world, and continuity notes come from the selected channel.
            </p>
          </div>
        ) : (
          <div className="sm:col-span-3 rounded-md border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-2.5 text-[11px] text-[#737373]">
            No active character locks for this channel. Create one in Kids Studio → Characters to keep recurring characters consistent.
          </div>
        )}
      </div>

      {/* Context hint */}
      <div>
        <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Context <span className="font-normal normal-case tracking-normal">(optional - improves scene quality)</span></label>
        <input
          value={context}
          onChange={e => setContext(e.target.value)}
          placeholder="e.g. targeting 18-35 year-olds interested in personal finance"
          className="w-full h-8 px-3 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
        />
      </div>

      {/* Scene generator */}
      <div>
        <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">
          Short length
        </label>
        <div className="grid grid-cols-4 gap-2">
          {([
            [2, '10 sec'],
            [4, '20 sec'],
            [6, '30 sec'],
            [12, '60 sec'],
          ] as const).map(([count, label]) => (
            <button
              key={count}
              type="button"
              onClick={() => setTargetSceneCount(count)}
              className={`h-9 rounded border text-[11px] font-medium ${
                targetSceneCount === count
                  ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                  : 'bg-white text-[#525252] border-[#E5E5E5]'
              }`}
            >
              {label} · {count} scenes
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={handleGenerateScenes}
          disabled={generatingScenes || !topic.trim()}
          className="h-8 px-3.5 text-[12px] font-medium flex items-center gap-1.5 border border-[#E5E5E5] rounded bg-white text-[#525252] hover:border-[#0A0A0A] hover:text-[#0A0A0A] transition-colors disabled:opacity-40"
        >
          {generatingScenes
            ? <><Loader2 size={11} strokeWidth={1.5} className="animate-spin" /> Generating…</>
            : <><Sparkles size={11} strokeWidth={1.5} /> Generate Scenes with AI</>
          }
        </button>
        <span className="text-[11px] text-[#A3A3A3]">or add scenes manually below</span>
      </div>

      {/* Scene cards */}
      {(scenes.length > 0 || true) && (
        <div className="border border-[#E5E5E5] rounded-lg overflow-hidden">
          {scenes.length === 0 ? (
            <div className="py-8 text-center text-[12px] text-[#A3A3A3]">
              No scenes yet - click "Generate Scenes with AI" or add manually
            </div>
          ) : (
            <div className="divide-y divide-[#F5F5F5]">
              {scenes.map((s, i) => (
                <div key={i} className="flex items-start gap-3 px-4 py-3">
                  <span className="text-[10px] font-mono text-[#A3A3A3] mt-2 w-4 shrink-0">{i + 1}</span>
                  <input
                    value={s.prompt}
                    onChange={e => updateScene(i, 'prompt', e.target.value)}
                    placeholder="Describe this scene…"
                    className="flex-1 h-8 px-2.5 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
                    aria-label={`Scene ${i + 1} prompt`}
                  />
                  <span className="shrink-0 text-[10px] text-[#A3A3A3] mt-2">5s clip</span>
                  <button
                    onClick={() => removeScene(i)}
                    aria-label={`Remove scene ${i + 1}`}
                    className="h-8 w-7 flex items-center justify-center text-[#A3A3A3] hover:text-[#DC2626] transition-colors"
                  >
                    <Trash2 size={12} strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="border-t border-[#F5F5F5] px-4 py-2">
            <button
              onClick={addScene}
              className="text-[11px] text-[#525252] flex items-center gap-1 hover:text-[#0A0A0A] transition-colors"
            >
              <Plus size={11} strokeWidth={1.5} /> Add Scene
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Quality</label>
          <select
            value={resolution}
            onChange={e => setResolution(e.target.value as '720p' | '1080p')}
            className="h-8 px-3 text-[12px] bg-white border border-[#E5E5E5] rounded"
          >
            <option value="720p">720p · Faster, lower cost</option>
            <option value="1080p">1080p · Sharper, higher cost</option>
          </select>
        </div>
        <p className="text-[11px] text-[#737373] max-w-[240px]">
          Generate clips first. Add metadata and publish after you review the result.
        </p>
      </div>

      {scenes.length > 0 && (
        <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-2.5 text-xs text-[#525252]" role="status">
          {pricing ? 'Checking clip price…' : !hasQuote ? (
            <>Could not load the clip price. <button className="underline" onClick={() => retryQuote()}>Retry quote</button></>
          ) : (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-[#0A0A0A]">
                  {animationQuote.clips} {animationQuote.clips === 1 ? 'clip' : 'clips'} · {Math.round(animationQuote.duration_seconds)} seconds
                </p>
                <p className="mt-1">
                  {animationQuote.video_provider === 'kling'
                    ? (animationQuote.video_model === 'kling-4.0' ? 'Kling 4.0 character reference' : 'Kling 4.0 Flash')
                    : 'MiniMax H3'} · {animationQuote.resolution} · Plotfinch charge: {animationQuote.credits} credits
                </p>
                {ownVideoKey && <p className="mt-1">
                  Your provider bills you separately (about ${animationQuote.cost_usd.toFixed(2)}).
                  {animationQuote.credits > 0 && ` The Plotfinch charge is a ${animationQuote.credits}-credit platform fee.`}
                </p>}
              </div>
              <div>
                {atRenderLimit ? <p>Monthly render limit reached.</p>
                  : !animationQuote.affordable ? <p className="font-medium text-red-700">Not enough credits</p>
                  : animationQuote.credits === 0 ? <p>No Plotfinch credits needed</p> : null}
                {animationQuote.credits_remaining != null && animationQuote.credits > 0 && (
                  <p>{animationQuote.credits_remaining} {animationQuote.credits_remaining === 1 ? 'credit' : 'credits'} available</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <button
        onClick={handleGenerateClips}
        disabled={atRenderLimit || generatingClips || checkingQuality || !selectedChannel || !topic.trim() || !scenes.length || provider?.ready === false || quality?.ready === false || pricing || !hasQuote || !animationQuote.affordable}
        className="h-9 px-5 text-[13px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center gap-2"
      >
        {generatingClips
          ? <><Loader2 size={13} strokeWidth={1.5} className="animate-spin" /> Starting…</>
          : <><Clapperboard size={13} strokeWidth={1.5} /> Generate Preview Clips</>
        }
      </button>

      {/* Active jobs */}
      {activeJobs.map(jid => (
        <AnimatedJobStrip
          key={jid}
          jobId={jid}
          onDone={handleJobDone}
          onPublishLater={() => setActiveJobs(jobs => jobs.filter(job => job !== jid))}
        />
      ))}
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

type Mode = 'script' | 'animated'

export default function ShortsPage() {
  const { data: channels = [] } = useChannels()
  const navigate = useNavigate()
  const creator = useRef<HTMLElement>(null)
  const { data: usage } = useQuery({
    queryKey: ['billing-usage'],
    queryFn: billingApi.usage,
    staleTime: 30_000,
  })
  const free = usage?.plan === 'free'
  const atRenderLimit = renderLimitReached(usage)
  const [selectedMode, setMode] = useState<Mode>('animated')
  const mode = free ? 'script' : selectedMode
  const [distributeItem, setDistributeItem] = useState<ShortsLibraryItem | null>(null)
  const [audioItem, setAudioItem] = useState<ShortsLibraryItem | null>(null)

  const { data: libraryData, isLoading: libraryLoading, refetch: refetchLibrary } = useQuery({
    queryKey: ['shorts-library'],
    queryFn: () => shortsApi.list(),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  })

  const library = libraryData?.shorts ?? []

  return (
    <div className="px-4 md:px-6 max-w-3xl">

      {/* ── Page header ───────────────────────────────────────────────────── */}
      <div className="mb-6">
        <h1 className="text-[18px] font-semibold text-[#0A0A0A]">Shorts Studio</h1>
        <p className="text-[13px] text-[#525252] mt-0.5">
          Create a reviewed vertical short, then add metadata and publish when the output is ready.
        </p>
      </div>

      {/* ── Mode toggle ───────────────────────────────────────────────────── */}
      {free && <p className="text-sm mb-4">
        Stock Shorts cost {UNIT_CREDITS.shortStock} credits.{' '}
        <Link to={upgradeHref('starter')} target="_blank" rel="noopener" className="text-sky-800 underline">
          Compare Creator for animation <ExternalLink className="inline" size={12} aria-label="opens in a new tab" />
        </Link>. Animation costs depend on the clips and provider.
      </p>}
      {usage?.plan === 'own_keys' && <p className="text-sm mb-4">
        {atRenderLimit ? <>Monthly render limit reached. Top-ups do not add renders. Wait for renewal or <Link className="underline" to="/app/billing">switch plans</Link>.</>
          : 'Each completed Short uses one render. Your provider bills you separately for work on your keys.'}
      </p>}
      <div className="flex gap-1 border border-[#E5E5E5] rounded-lg p-1 mb-6 bg-[#FAFAFA] w-fit">
        {([
          { id: 'animated', label: '🎬  Animated Short', desc: 'Review scenes · generate preview clips' },
          { id: 'script',   label: '📜  Script Short · Stock', desc: 'Voice narration · stock visuals' },
        ] as { id: Mode; label: string; desc: string }[]).map(m => (
          <button
            key={m.id}
            disabled={free && m.id === 'animated'}
            onClick={() => setMode(m.id)}
            className={`px-4 py-2 rounded text-left transition-colors ${
              mode === m.id
                ? 'bg-white text-[#0A0A0A] shadow-sm border border-[#E5E5E5]'
                : 'text-[#525252] hover:text-[#0A0A0A]'
            }`}
          >
            <div className="text-[12px] font-medium">{m.label}</div>
            <div className="text-[11px] text-[#525252] mt-0.5">{free && m.id === 'animated' ? 'Available on paid plans' : m.desc}</div>
          </button>
        ))}
      </div>

      {/* ── Creator panel ─────────────────────────────────────────────────── */}
      <section ref={creator} tabIndex={-1} className="border border-[#E5E5E5] rounded-lg bg-white mb-8" aria-label={mode === 'script' ? 'Script Short creator' : 'Animated Short creator'}>
        <div className="px-5 py-3.5 border-b border-[#E5E5E5] flex items-center gap-2">
          {mode === 'animated'
            ? <Clapperboard size={13} strokeWidth={1.5} className="text-[#7C3AED]" />
            : <Play size={13} strokeWidth={1.5} className="text-[#0369A1]" />
          }
          <h2 className="text-[13px] font-semibold text-[#0A0A0A]">
            {mode === 'animated' ? 'Animated Short' : 'Stock Short'}
          </h2>
          {mode === 'animated' && (
            <span className="ml-auto text-[10px] text-[#A3A3A3]">
              Powered by Kling AI / Minimax
            </span>
          )}
          {mode === 'script' && (
            <span className="ml-auto text-[10px] text-[#A3A3A3]">
              Stock visuals → 9:16 preview → optional upload
            </span>
          )}
        </div>
        <div className="p-5">
          {mode === 'script'
            ? <ScriptMode channels={channels} usage={usage} />
            : <AnimatedMode channels={channels} atRenderLimit={atRenderLimit} />
          }
        </div>
      </section>

      {/* ── Shorts Library ────────────────────────────────────────────────── */}
      <section aria-label="Shorts library">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[15px] font-semibold text-[#0A0A0A]">Shorts Library</h2>
          <button
            onClick={() => refetchLibrary()}
            aria-label="Refresh shorts library"
            className="h-7 w-7 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded transition-colors"
          >
            <RefreshCw size={12} strokeWidth={1.5} />
          </button>
        </div>

        {libraryLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[1, 2, 3].map(i => <div key={i} className="h-40 bg-[#F5F5F5] rounded-lg animate-pulse" />)}
          </div>
        ) : library.length === 0 ? (
          <div className="border border-dashed border-[#E5E5E5] rounded-lg py-16 text-center">
            <Clapperboard size={24} strokeWidth={1} className="text-[#D4D4D4] mx-auto mb-3" />
            <p className="text-[13px] font-medium text-[#525252]">No clips generated yet</p>
            <p className="text-[12px] text-[#525252] mt-1">
              {free ? 'Make a stock preview above. You can review it before publishing.' : 'Generate your first animated short above.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {library.map(item => (
              <LibraryCard
                key={item.job_id}
                item={item}
                onDistribute={setDistributeItem}
                onAudio={setAudioItem}
                onReview={reel => {
                  setMode('animated')
                  navigate({search: new URLSearchParams({job: reel.job_id}).toString()})
                  creator.current?.focus()
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* ── Distribute modal ──────────────────────────────────────────────── */}
      {distributeItem && (
        <DistributeModal
          item={distributeItem}
          channels={channels}
          onClose={() => setDistributeItem(null)}
        />
      )}
      {audioItem && (
        <AudioRemixModal
          item={audioItem}
          onClose={() => {
            setAudioItem(null)
            void refetchLibrary()
          }}
        />
      )}
    </div>
  )
}
