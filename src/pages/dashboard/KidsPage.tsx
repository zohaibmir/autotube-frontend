import React, { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Sparkles, ChevronRight, Loader2, Check, X, Plus, Trash2, Lock,
  ExternalLink, AlertCircle, Music2, Mic, User, Image, Download,
  ChevronDown, ChevronUp, Wand2,
} from 'lucide-react'
import {
  kidsApi, characterApi, channelsApi, billingApi, voiceApi, settingsApi, studioApi,
  type AnimationProviderReadiness, type AnimationQualityReport,
} from '@api/services'
import { apiErrorMessage } from '@lib/apiError'
import { useAuthStore } from '@store/auth'

// ── Types ─────────────────────────────────────────────────────────────────────

type Phase =
  | 'setup'
  | 'gen_loading'
  | 'review'
  | 'media_loading'
  | 'publish_form'
  | 'publishing'
  | 'done'

type PageTab = 'video' | 'characters'

interface GenData {
  status: string
  step: string
  message?: string
  title?: string
  suno_prompt?: string
  kling_prompt?: {
    consistency_lock?: string
    animation_style?: string
    main_character?: string
    world_description?: string
    segments?: SceneSegment[]
  }
  result?: Record<string, any>
  youtube_url?: string
  error?: string
  character_profile_name?: string
  character_profile_names?: string[]
  quality_report?: AnimationQualityReport
  channel?: string
  audio_mode?: string
  target_duration_seconds?: number
  visibility?: 'private' | 'unlisted' | 'public'
  publish_error?: string
}

/** Server-computed price for an animated episode (POST /animated/quote). */
type AnimationResolution = '720p' | '1080p'
const ANIMATION_RESOLUTIONS: AnimationResolution[] = ['720p', '1080p']

interface EpisodeQuote {
  video_provider?: 'kling' | 'minimax'
  video_model?: string
  segments: number
  clips: number
  picks?: number[]
  generated_seconds: number
  cost_usd: number
  video_cost_usd?: number
  kling_units?: number | null
  kling_units_per_clip?: number | null
  /** What THIS user pays, given their own keys and plan. */
  credits: number
  /** All-hosted price, with no own keys. */
  platform_credits: number
  /** Price with an own Kling key on this user's plan. */
  byok_credits: number
  /** BYOK platform fee included in `credits` (0 on Pro and above). */
  fee_credits: number
  byok_providers: string[]
  coverage_ratio: number
  /** Clip resolution this quote is priced at. */
  resolution: AnimationResolution
  /** The same choice priced at each resolution, for the 720p / 1080p toggle. */
  credits_by_resolution: Record<AnimationResolution, number>
  /** Resolutions the user's plan may order. */
  resolutions_allowed: AnimationResolution[]
  credits_remaining: number | null
  affordable: boolean
}

// Mirrors core/pricing.ANIMATION_DEFAULT_COVERAGE. The server remains the source
// of truth for the PRICE, which is what actually matters; this only decides which
// preset is highlighted before the first quote comes back.
const DEFAULT_COVERAGE = 0.3

interface SceneSegment {
  continue_from_previous?: boolean
  segment_number: number
  narration: string
  visual_keyword: string
  duration_seconds?: number
  rerolled?: boolean
  /** Which character speaks this scene; keys into the channel's voice_assignments. */
  speaker?: string
}

interface CharProfile {
  id: number
  channel_slug: string
  profile_name: string
  style_lock?: string
  world_lock?: string
  character_lock?: string
  continuity_notes?: string
  voice_assignments?: Record<string, string>
  kling_voice_id?: string
  image_data_url?: string
  is_active?: boolean
}

// ── Step indicator data ───────────────────────────────────────────────────────

const STEPS = [
  { label: 'Setup', phases: ['setup'] },
  { label: 'Review Prompts', phases: ['gen_loading', 'review'] },
  { label: 'Generate Media', phases: ['media_loading'] },
  { label: 'Publish', phases: ['publish_form', 'publishing', 'done'] },
]

const MEDIA_STEPS: Record<string, string> = {
  claude: 'Writing script & animation prompts',
  audio: 'Creating song / narration',
  kling: 'Generating animation (Kling AI)',
  compose: 'Composing final video',
  reel: 'Preparing vertical export',
  media_ready: 'Video ready!',
  upload: 'Uploading to YouTube',
  done: 'Published!',
}

const MEDIA_STEP_ORDER = ['audio', 'kling', 'compose', 'reel']

// ── Helpers ───────────────────────────────────────────────────────────────────

function stepIndex(phase: Phase): number {
  return STEPS.findIndex(s => s.phases.includes(phase))
}

function cn(...classes: (string | false | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

// ── Step Nav ─────────────────────────────────────────────────────────────────

function StepNav({ phase }: { phase: Phase }) {
  const current = stepIndex(phase)
  return (
    <div className="flex items-center gap-0 mb-5">
      {STEPS.map((step, i) => {
        const done    = i < current
        const active  = i === current
        const pending = i > current
        return (
          <React.Fragment key={step.label}>
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-semibold border transition-colors',
                  done    && 'bg-[#0A0A0A] border-[#0A0A0A] text-white',
                  active  && 'bg-white border-[#0A0A0A] text-[#0A0A0A]',
                  pending && 'bg-white border-[#D4D4D4] text-[#A3A3A3]',
                )}
              >
                {done ? <Check size={9} strokeWidth={2.5} /> : i + 1}
              </span>
              <span className={cn(
                'text-[11px] font-medium',
                active  && 'text-[#0A0A0A]',
                done    && 'text-[#525252]',
                pending && 'text-[#A3A3A3]',
              )}>
                {step.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={cn(
                'flex-1 h-px mx-2',
                i < current ? 'bg-[#0A0A0A]' : 'bg-[#E5E5E5]',
              )} />
            )}
          </React.Fragment>
        )
      })}
    </div>
  )
}

// ── Setup Form ────────────────────────────────────────────────────────────────

function SetupForm({
  channels,
  onSubmit,
  loading,
  readiness,
  checkingProvider,
  onCheckProvider,
}: {
  channels: any[]
  onSubmit: (form: SetupValues) => void
  loading: boolean
  readiness?: AnimationProviderReadiness
  checkingProvider: boolean
  onCheckProvider: () => void
}) {
  const [form, setForm] = useState<SetupValues>({
    title: '', style: 'bright kids-friendly animation',
    outline: '', channel: '', audioMode: 'native', targetDuration: 120,
  })

  const set = (k: keyof SetupValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))

  useEffect(() => {
    if (form.channel || channels.length === 0) return
    const preferred = channels.find(channel => channel.is_default) ?? channels[0]
    if (preferred?.slug) setForm(current => ({ ...current, channel: preferred.slug }))
  }, [channels, form.channel])

  const castQuery = useQuery<CharProfile[]>({
    queryKey: ['character-profiles', form.channel],
    queryFn: () => characterApi.list(form.channel),
    enabled: Boolean(form.channel),
  })
  const activeCast = (castQuery.data ?? []).filter(profile => profile.is_active)

  return (
    <div className="space-y-4">
      <ProviderReadinessCard
        readiness={readiness}
        checking={checkingProvider}
        onCheck={onCheckProvider}
      />
      <div className="grid grid-cols-2 gap-4">
        {/* Title */}
        <div className="col-span-2">
          <label className="block text-[11px] font-medium text-[#525252] mb-1">
            Video title <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={form.title}
            onChange={set('title')}
            placeholder="e.g. Wheels on the Bus, Old MacDonald, Twinkle Twinkle"
            className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder-[#A3A3A3]"
          />
        </div>

        {/* Style */}
        <div>
          <label className="block text-[11px] font-medium text-[#525252] mb-1">Animation style</label>
          <div className="grid grid-cols-2 gap-2 mb-2">
            {[
              ['bright kids-friendly animation', 'Storybook'],
              ['cinematic 3D animated film', 'Cinematic 3D'],
              ['soft watercolor animated illustration', 'Watercolor'],
              ['bold comic animation with clean shapes', 'Comic'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setForm(current => ({ ...current, style: value }))}
                className={cn(
                  'h-8 px-2.5 rounded-md border text-[11px] text-left transition-colors',
                  form.style === value
                    ? 'border-[#0A0A0A] bg-[#F5F5F5] text-[#0A0A0A]'
                    : 'border-[#E5E5E5] bg-white text-[#525252] hover:border-[#A3A3A3]',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={form.style}
            onChange={set('style')}
            placeholder="Custom style (optional)"
            className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder-[#A3A3A3]"
          />
        </div>

        {/* Channel */}
        <div>
          <label htmlFor="kids-video-channel" className="block text-[11px] font-medium text-[#525252] mb-1">Channel</label>
          <select
            id="kids-video-channel"
            value={form.channel}
            onChange={set('channel')}
            className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors"
          >
            <option value="">Default channel</option>
            {channels.map(c => <option key={c.slug} value={c.slug}>{c.name ?? c.slug}</option>)}
          </select>
          {form.channel && (
            <p className="mt-1.5 text-[11px] text-[#737373]">
              {castQuery.isError
                ? `Could not load character profiles: ${apiErrorMessage(castQuery.error, 'Try again.')}`
                : castQuery.isPending
                  ? 'Loading channel characters...'
                  : activeCast.length
                    ? `Active cast: ${activeCast.map(profile => profile.profile_name).join(', ')}.`
                    : 'No active characters on this channel. Names in the outline do not load saved profiles. Add or activate them in Characters before generating.'}
            </p>
          )}
        </div>

        {/* Audio mode */}
        <div className="col-span-2">
          <label className="block text-[11px] font-medium text-[#525252] mb-1">Audio type</label>
          <div className="flex gap-2">
            {[
              { value: 'native', icon: Sparkles, label: 'Kling sound', desc: 'Default: original singing, voices and lip movements; no repeated clips' },
              { value: 'music', icon: Music2, label: 'Song / Music', desc: 'Create a soundtrack, then compare versions after preview' },
              { value: 'voice', icon: Mic,    label: 'Narrator', desc: 'One scene-locked voice across the story' },
              { value: 'dialogue', icon: User, label: 'Character dialogue', desc: 'Replace Kling sound using saved TTS character voice IDs' },
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => setForm(p => ({ ...p, audioMode: opt.value }))}
                aria-pressed={form.audioMode === opt.value}
                className={cn(
                  'flex-1 flex items-center gap-2.5 p-3 rounded-md border text-left transition-colors',
                  form.audioMode === opt.value
                    ? 'border-[#0A0A0A] bg-[#F5F5F5]'
                    : 'border-[#E5E5E5] bg-white hover:border-[#D4D4D4]',
                )}
              >
                <opt.icon size={14} strokeWidth={1.5} className={form.audioMode === opt.value ? 'text-[#0A0A0A]' : 'text-[#A3A3A3]'} />
                <div>
                  <p className="text-[12px] font-medium text-[#0A0A0A]">{opt.label}</p>
                  <p className="text-[10px] text-[#A3A3A3]">{opt.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Outline */}
        <div className="col-span-2">
          <label className="block text-[11px] font-medium text-[#525252] mb-1">
            Outline <span className="text-[#A3A3A3] font-normal">(optional - helps AI include all animals/verses)</span>
          </label>
          <textarea
            value={form.outline}
            onChange={set('outline')}
            rows={2}
            placeholder="e.g. Old MacDonald with cow (moo), pig (oink), duck (quack), sheep (baa), horse (neigh), chicken (cluck)"
            className="w-full px-3 py-2 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder-[#A3A3A3] resize-none"
          />
        </div>

        <div className="col-span-2">
          <label htmlFor="kids-target-duration" className="block text-[11px] font-medium text-[#525252] mb-1">
            Video length
          </label>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {[
              { seconds: 10, label: '10 sec', note: '2 scenes' },
              { seconds: 20, label: '20 sec', note: '4 scenes' },
              { seconds: 30, label: '30 sec', note: '6 scenes' },
              { seconds: 60, label: '1 min', note: '12 scenes' },
              { seconds: 120, label: '2 min', note: '24 scenes' },
              { seconds: 180, label: '3 min', note: '36 scenes' },
            ].map(option => (
              <button
                key={option.seconds}
                type="button"
                onClick={() => setForm(current => ({ ...current, targetDuration: option.seconds }))}
                className={cn(
                  'h-11 rounded-md border px-2 text-center transition-colors',
                  form.targetDuration === option.seconds
                    ? 'border-[#0A0A0A] bg-[#F5F5F5]'
                    : 'border-[#E5E5E5] bg-white hover:border-[#A3A3A3]',
                )}
              >
                <span className="block text-[11px] font-medium text-[#0A0A0A]">{option.label}</span>
                <span className="block text-[9px] text-[#737373]">{option.note}</span>
              </button>
            ))}
          </div>
          <p className="text-[10px] text-[#737373] mt-1.5">
            Short rhyme previews are cheaper and let you validate voices and character continuity before a full episode.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <p className="text-[11px] text-[#A3A3A3]">
          AI will generate {form.targetDuration / 5} exact 5-second animation scenes
        </p>
        <button
          onClick={() => form.title.trim() && onSubmit(form)}
          disabled={loading || !form.title.trim() || readiness?.ready === false}
          className="flex items-center gap-2 h-9 px-5 bg-[#0A0A0A] text-white text-[13px] font-medium rounded-md hover:bg-[#262626] disabled:opacity-40 transition-colors"
        >
          {loading
            ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
            : <Sparkles size={13} strokeWidth={1.5} />
          }
          Generate Prompts
        </button>
      </div>
    </div>
  )
}

interface SetupValues {
  title: string
  style: string
  outline: string
  channel: string
  audioMode: string
  targetDuration: number
}

function ProviderReadinessCard({
  readiness,
  checking,
  onCheck,
}: {
  readiness?: AnimationProviderReadiness
  checking: boolean
  onCheck: () => void
}) {
  const ready = readiness?.ready === true
  return (
    <div className={cn(
      'rounded-md border px-3 py-2.5',
      ready ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50',
    )}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={cn('text-[12px] font-medium', ready ? 'text-emerald-800' : 'text-amber-900')}>
            {readiness
              ? `${readiness.provider === 'kling' ? 'Kling' : 'MiniMax'} · ${readiness.model} · ${readiness.resolution}`
              : 'Checking animation provider…'}
          </p>
          <p className={cn('text-[11px] mt-1', ready ? 'text-emerald-700' : 'text-amber-800')}>
            {readiness
              ? `${readiness.funding === 'byok' ? 'Your provider key' : 'Vidora credits'} — ${readiness.message}`
              : 'We select the best available provider for your account.'}
          </p>
          {readiness && !ready && (
            <p className="text-[11px] text-amber-900 mt-1">{readiness.action}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onCheck}
          disabled={checking}
          className="shrink-0 h-7 px-2.5 rounded border border-current text-[10px] font-medium disabled:opacity-50"
        >
          {checking ? 'Checking…' : 'Check provider'}
        </button>
      </div>
    </div>
  )
}

// ── Loading Card ──────────────────────────────────────────────────────────────

function LoadingCard({ message, onCancel }: { message: string; onCancel?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 gap-3">
      <Loader2 size={24} strokeWidth={1.5} className="animate-spin text-[#525252]" />
      <p className="text-[13px] text-[#525252]">{message}</p>
      {onCancel && (
        <button onClick={onCancel} className="text-[11px] text-[#A3A3A3] hover:text-[#525252] mt-1">
          Cancel
        </button>
      )}
    </div>
  )
}

// ── Review Card ───────────────────────────────────────────────────────────────

// Animation coverage presets — the cost/quality dial (core/animation_coverage.py).
// Every video model bills per SECOND generated, so generating a unique clip for
// every scene of a 3-minute episode is ~$12.60. Lower coverage renders faster.
const COVERAGE_PRESETS = [
  { label: 'Efficient', detail: 'Key moments', ratio: 0.15 },
  { label: 'Recommended', detail: 'Balanced', ratio: 0.3 },
  { label: 'More motion', detail: 'More clips', ratio: 0.5 },
  { label: 'Every scene', detail: 'Maximum detail', ratio: 1.0 },
]

function ReviewCard({
  genData,
  genId,
  onApprove,
  onBack,
  approving,
  creditsRemaining,
  creditsCost,
  coverage,
  onCoverageChange,
  resolution,
  onResolutionChange,
  quote,
}: {
  genData: GenData
  genId: string
  onApprove: (coverageRatio?: number) => void
  onBack: () => void
  approving: boolean
  creditsRemaining?: number | null
  creditsCost?: number | null
  coverage: number
  onCoverageChange: (ratio: number) => void
  resolution: AnimationResolution
  onResolutionChange: (res: AnimationResolution) => void
  quote: EpisodeQuote | null
}) {
  const [showSegments, setShowSegments] = useState(true)
  const kp = genData.kling_prompt

  // Local copy so edits and reorders render immediately. The backend persists
  // the same values and the render worker reads them from there, so this state
  // is for display only -- it does not need to be re-polled.
  const [segments, setSegments] = useState<SceneSegment[]>(
    () => genData.kling_prompt?.segments ?? [],
  )
  const [busyScene, setBusyScene] = useState<number | null>(null)
  const [savedScene, setSavedScene] = useState<number | null>(null)
  const [sceneError, setSceneError] = useState<string | null>(null)
  const [quality, setQuality] = useState<AnimationQualityReport | undefined>(genData.quality_report)

  // Coverage lives in the parent so the dial and the pre-render confirm share a
  // single source. The clip count and the price come back from the server's
  // quote, because the charge is derived from the measured Kling cost.
  const coverageClips = quote?.clips
    ?? Math.max(1, Math.ceil(segments.length * coverage))

  // Character names available for per-character voice. Purely a convenience for
  // the datalist -- the speaker stays free text, and a name with no voice
  // assignment simply falls back to the episode voice.
  const [speakers, setSpeakers] = useState<string[]>([])
  useEffect(() => {
    const ch = genData.channel
    if (!ch) return
    let cancelled = false
    characterApi.list(ch)
      .then((profiles: any[]) => {
        if (cancelled) return
        setSpeakers(
          Array.from(new Set(
            (profiles ?? []).map(p => p?.profile_name).filter(Boolean),
          )),
        )
      })
      .catch(() => { /* no profiles is fine -- speaker stays free text */ })
    return () => { cancelled = true }
  }, [genData.channel])

  // Animated episodes are gated by require_credits("anime_episode"), so these
  // catches receive a *structured* 402 whose `detail` is an object. Passing it
  // into setError() rendered it and React threw "Objects are not valid as a React
  // child" -- so the low-balance user, the exact person this message is for, got a
  // crash instead of "you need N credits, you have M".
  const sceneErrorText = (e: any) => apiErrorMessage(e, 'Something went wrong')

  useEffect(() => {
    let cancelled = false
    kidsApi.quality(genId)
      .then(report => { if (!cancelled) setQuality(report) })
      .catch(e => { if (!cancelled) setSceneError(sceneErrorText(e)) })
    return () => { cancelled = true }
  }, [genId])

  const replaceScene = (scene: SceneSegment) =>
    setSegments(prev =>
      prev.map(s => (s.segment_number === scene.segment_number ? scene : s)))

  const flashSaved = (n: number) => {
    setSavedScene(n)
    setTimeout(() => setSavedScene(null), 1500)
  }

  /** Persist an edit. Free -- no Kling or Claude spend. */
  const saveScene = async (seg: SceneSegment, patch: Partial<SceneSegment>) => {
    setBusyScene(seg.segment_number); setSceneError(null)
    try {
      const res = await kidsApi.editScene({
        genId,
        sceneIndex: seg.segment_number,
        narration: patch.narration,
        visualKeyword: patch.visual_keyword,
        continueFromPrevious: patch.continue_from_previous,
        speaker: patch.speaker,
      })
      replaceScene(res.scene)
      setQuality(res.quality)
      flashSaved(seg.segment_number)
    } catch (e) {
      setSceneError(sceneErrorText(e))
    } finally {
      setBusyScene(null)
    }
  }

  /** Rewrite this one scene with Claude. 1 utility credit, no Kling spend. */
  const rerollScene = async (seg: SceneSegment) => {
    setBusyScene(seg.segment_number); setSceneError(null)
    try {
      const res = await kidsApi.rerollScene({ genId, sceneIndex: seg.segment_number })
      replaceScene(res.scene)
      setQuality(res.quality)
      flashSaved(seg.segment_number)
    } catch (e) {
      setSceneError(sceneErrorText(e))
    } finally {
      setBusyScene(null)
    }
  }

  /** Swap this scene with its neighbour. Free. */
  const moveScene = async (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= segments.length) return
    const order = segments.map(s => s.segment_number)
    ;[order[index], order[target]] = [order[target], order[index]]
    setBusyScene(segments[index].segment_number); setSceneError(null)
    try {
      const res = await kidsApi.reorderScenes({ genId, order })
      setSegments(res.segments)
      setQuality(res.quality)
    } catch (e) {
      setSceneError(sceneErrorText(e))
    } finally {
      setBusyScene(null)
    }
  }

  // W8: block approval up front when the balance can't cover the episode; the
  // backend would 402 anyway -- this avoids a pointless click.
  const cannotAfford =
    creditsRemaining != null && creditsCost != null && creditsRemaining < creditsCost

  return (
    <div className="space-y-4">
      {/* Character profile used */}
      {(genData.character_profile_names?.length || genData.character_profile_name) && (
        <div className="flex items-center gap-2 px-3 py-2 bg-purple-50 border border-purple-100 rounded-md">
          <User size={12} strokeWidth={1.5} className="text-purple-600" />
          <p className="text-[11px] text-purple-700 font-medium">
            Active character cast applied:{' '}
            <span className="font-semibold">
              {(genData.character_profile_names?.length
                ? genData.character_profile_names
                : [genData.character_profile_name]).filter(Boolean).join(', ')}
            </span>
          </p>
        </div>
      )}
      {!genData.character_profile_name && !genData.character_profile_names?.length && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
          No saved character profiles were applied. Named characters will be generated from text, not your saved cast.
          To use saved characters, activate them on this channel and regenerate the storyboard before rendering.
        </p>
      )}

      {quality && (
        <QualitySummaryCard
          quality={quality}
          provider={quote?.video_provider}
          providerModel={quote?.video_model}
          providerCost={quote?.video_cost_usd}
          klingUnits={quote?.kling_units}
          klingUnitsPerClip={quote?.kling_units_per_clip}
          generatedClips={quote?.clips}
          outputDuration={genData.audio_mode === 'native' ? quote?.generated_seconds : undefined}
          byokProviders={quote?.byok_providers}
          resolution={quote?.resolution ?? resolution}
          credits={quote?.credits ?? creditsCost ?? null}
        />
      )}

      {/* Song / Narration prompt */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-[11px] font-medium text-[#525252] uppercase tracking-wide">
            {genData.audio_mode === 'dialogue'
              ? 'Character Dialogue'
              : genData.audio_mode === 'voice'
                ? 'Narration Script'
                : genData.audio_mode === 'native'
                  ? 'Kling Native Audio Direction'
                  : 'Song / Music Prompt'}
          </p>
          <span className="text-[10px] text-[#A3A3A3]">{segments.length} animation segments</span>
        </div>
        <textarea
          readOnly
          value={genData.suno_prompt ?? ''}
          rows={6}
          className="w-full px-3 py-2 text-[12px] text-[#0A0A0A] bg-[#FAFAFA] border border-[#E5E5E5] rounded-md resize-none font-mono leading-relaxed"
        />
        <p className="text-[10px] text-[#A3A3A3] mt-1">
          {genData.audio_mode === 'voice'
            ? 'Narration is synchronized one line per scene. Read-only - edit individual scene lines below.'
            : genData.audio_mode === 'dialogue'
              ? 'Each scene names the speaking character and uses their saved voice ID.'
              : genData.audio_mode === 'native'
                ? 'Kling generates dialogue, expressions, ambience, and music. The original provider video is retained.'
            : 'This replaces the soundtrack; it does not lip-sync existing mouth movements. Kling native sound is also preserved for comparison.'}
        </p>
      </div>

      {/* Animation info */}
      {kp && (
        <div className="border border-[#E5E5E5] rounded-md overflow-hidden">
          <div className="px-3 py-2.5 bg-[#FAFAFA] border-b border-[#E5E5E5]">
            <p className="text-[11px] font-medium text-[#525252] uppercase tracking-wide">Animation Plan</p>
          </div>
          <div className="p-3 space-y-2 text-[12px]">
            {kp.animation_style && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-[#A3A3A3] w-20 flex-shrink-0">Style</span>
                <span className="text-[#0A0A0A]">{kp.animation_style}</span>
              </div>
            )}
            {kp.main_character && (
              <div className="flex gap-2">
                <span className="text-[#A3A3A3] w-20 flex-shrink-0">Characters</span>
                <span className="text-[#0A0A0A]">{kp.main_character}</span>
              </div>
            )}
            {kp.world_description && (
              <div className="flex gap-2">
                <span className="text-[#A3A3A3] w-20 flex-shrink-0">World</span>
                <span className="text-[#0A0A0A]">{kp.world_description}</span>
              </div>
            )}
            {segments.length > 0 && (
              <div>
                <button
                  onClick={() => setShowSegments(v => !v)}
                  className="flex items-center gap-1 text-[#525252] hover:text-[#0A0A0A] transition-colors mt-1"
                >
                  {showSegments ? <ChevronUp size={12} strokeWidth={1.5} /> : <ChevronDown size={12} strokeWidth={1.5} />}
                  {showSegments ? 'Hide' : 'Edit'} the {segments.length} scenes
                </button>
                <p className="text-[10px] text-[#A3A3A3] mt-0.5">
                  Editing and reordering are free. The render uses exactly what you leave here.
                </p>

                {sceneError && (
                  <p className="text-[10px] text-red-600 mt-1">{sceneError}</p>
                )}

                {showSegments && (
                  <div className="mt-2 max-h-96 overflow-y-auto space-y-2 pr-1">
                    {segments.map((seg, i) => (
                      <div key={seg.segment_number}
                           className="border border-[#E5E5E5] rounded p-2 space-y-1.5 bg-white">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-[#A3A3A3] w-5 flex-shrink-0">
                            {seg.segment_number}.
                          </span>
                          {seg.rerolled && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-50 text-purple-700">
                              re-rolled
                            </span>
                          )}
                          {busyScene === seg.segment_number && (
                            <Loader2 size={10} className="animate-spin text-[#A3A3A3]" />
                          )}
                          {savedScene === seg.segment_number && (
                            <span className="text-[9px] text-green-600">Saved</span>
                          )}
                          <div className="ml-auto flex items-center gap-1">
                            <button
                              onClick={() => moveScene(i, -1)}
                              disabled={i === 0 || busyScene !== null}
                              title="Move earlier"
                              className="h-5 w-5 flex items-center justify-center border border-[#E5E5E5] rounded text-[#525252] disabled:opacity-30 hover:border-[#D4D4D4]"
                            >
                              <ChevronUp size={10} strokeWidth={2} />
                            </button>
                            <button
                              onClick={() => moveScene(i, 1)}
                              disabled={i === segments.length - 1 || busyScene !== null}
                              title="Move later"
                              className="h-5 w-5 flex items-center justify-center border border-[#E5E5E5] rounded text-[#525252] disabled:opacity-30 hover:border-[#D4D4D4]"
                            >
                              <ChevronDown size={10} strokeWidth={2} />
                            </button>
                            <button
                              onClick={() => rerollScene(seg)}
                              disabled={busyScene !== null}
                              title="Rewrite this scene with Claude (1 credit)"
                              className="h-5 px-1.5 flex items-center gap-1 border border-[#E5E5E5] rounded text-[9px] text-[#525252] disabled:opacity-30 hover:border-[#D4D4D4]"
                            >
                              <Wand2 size={9} strokeWidth={1.5} /> Re-roll
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Mic size={10} strokeWidth={1.5} className="text-[#A3A3A3] flex-shrink-0" />
                          <input
                            list="kids-scene-speakers"
                            value={seg.speaker ?? ''}
                            onChange={e => setSegments(prev => prev.map(s =>
                              s.segment_number === seg.segment_number
                                ? { ...s, speaker: e.target.value } : s))}
                            onBlur={e => saveScene(seg, { speaker: e.target.value })}
                            placeholder="Speaker (optional) — assign a per-character voice"
                            className="flex-1 px-2 py-1 text-[10px] text-[#525252] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]"
                          />
                          <datalist id="kids-scene-speakers">
                            {speakers.map(s => <option key={s} value={s} />)}
                          </datalist>
                        </div>
                        {i > 0 && quote?.video_provider === 'kling' &&
                          ['kling-4.0', 'kling-4.0-flash'].includes(quote.video_model ?? '') && (
                            <label className="flex items-center gap-2 text-[11px] text-[#525252]">
                              <input type="checkbox" checked={!!seg.continue_from_previous}
                                disabled={busyScene !== null || !quote.picks?.includes(i)}
                                onChange={e => saveScene(seg, { continue_from_previous: e.target.checked })} />
                              {quote.picks?.includes(i)
                                ? 'Continue from the previous shot’s final frame'
                                : 'Held shot at this coverage'}
                            </label>
                          )}
                        <textarea
                          value={seg.narration}
                          onChange={e => setSegments(prev => prev.map(s =>
                            s.segment_number === seg.segment_number
                              ? { ...s, narration: e.target.value } : s))}
                          onBlur={e => saveScene(seg, { narration: e.target.value })}
                          rows={2}
                          placeholder="Narration"
                          className="w-full px-2 py-1 text-[11px] italic text-[#525252] bg-white border border-[#E5E5E5] rounded resize-none focus:outline-none focus:border-[#0A0A0A]"
                        />
                        <textarea
                          value={seg.visual_keyword}
                          onChange={e => setSegments(prev => prev.map(s =>
                            s.segment_number === seg.segment_number
                              ? { ...s, visual_keyword: e.target.value } : s))}
                          onBlur={e => saveScene(seg, { visual_keyword: e.target.value })}
                          rows={2}
                          placeholder="What is on screen"
                          className="w-full px-2 py-1 text-[11px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded resize-none focus:outline-none focus:border-[#0A0A0A]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cost warning (W8: real credit numbers from /api/billing/usage) */}
      <div className={`flex items-start gap-2 px-3 py-2.5 border rounded-md ${
        cannotAfford
          ? 'bg-red-50 border-red-100'
          : 'bg-amber-50 border-amber-100'
      }`}>
        <AlertCircle size={12} strokeWidth={1.5} className={`mt-0.5 flex-shrink-0 ${cannotAfford ? 'text-red-600' : 'text-amber-600'}`} />
        <p className={`text-[11px] ${cannotAfford ? 'text-red-700' : 'text-amber-700'}`}>
          {cannotAfford ? (
            <>This animation needs <strong>{creditsCost} credits</strong> and you have <strong>{creditsRemaining}</strong>. <Link to="/app/billing" className="underline font-medium hover:opacity-80">Upgrade or top up</Link> to render it.</>
          ) : creditsRemaining != null && creditsCost != null ? (
            <>Rendering uses <strong>{creditsCost} credits</strong> from your <strong>{creditsRemaining}</strong>. It creates a private preview and does not publish anything.</>
          ) : (
            <>This creates a private preview and consumes animation credits. Nothing is published automatically.</>
          )}
        </p>
      </div>

      {/* Animation coverage — the cost dial. The price shown comes from the
          server (POST /animated/quote), because the charge is derived from the
          measured Kling cost; a hard-coded number drifts from it. */}
      {segments.length > 1 && (
        <div className="border border-[#E5E5E5] rounded-md p-3 space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11px] font-medium text-[#525252] uppercase tracking-wide">
              {genData.audio_mode === 'native' ? 'Generated scenes / length' : 'Animation quality'}
            </p>
            <span className="text-[10px] text-[#525252]">
              {coverageClips} of {segments.length} scenes
              {quote ? <> · <span className="text-[#0A0A0A] font-medium">{quote.credits} credits</span></> : null}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {COVERAGE_PRESETS.map(p => (
              <button
                key={p.label}
                onClick={() => onCoverageChange(p.ratio)}
                disabled={busyScene !== null || approving}
                className={`h-8 text-[10px] rounded border transition-colors disabled:opacity-40 ${
                  coverage === p.ratio
                    ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                    : 'border-[#E5E5E5] text-[#525252] hover:border-[#D4D4D4]'
                }`}
              >
                <span>{p.label}</span>
                <span className="block text-[9px] opacity-70">{p.detail}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {ANIMATION_RESOLUTIONS.map(res => {
              const allowed = !quote || quote.resolutions_allowed.includes(res)
              const price = quote?.credits_by_resolution?.[res]
              return (
                <button
                  key={res}
                  onClick={() => onResolutionChange(res)}
                  disabled={!allowed || busyScene !== null || approving}
                  title={allowed ? undefined : 'Not included in your plan'}
                  className={`h-8 text-[10px] rounded border transition-colors disabled:opacity-40 ${
                    resolution === res
                      ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                      : 'border-[#E5E5E5] text-[#525252] hover:border-[#D4D4D4]'
                  }`}
                >
                  {res}{price != null ? ` · ${price} credits` : ''}
                </button>
              )
            })}
          </div>
          <p className="text-[10px] text-[#A3A3A3]">
            {genData.audio_mode === 'native'
              ? `Native output: ${quote?.generated_seconds ?? coverageClips * 5} seconds from ${coverageClips} generated clips, played once with their original sound. No repeats, holds or soundtrack replacement.`
              : 'Scenes without their own clip hold the previous one for the full scene duration.'}
            {' '}1080p clips cost more to generate than 720p.
            {quote && quote.byok_providers.length > 0 && (
              <> Runs on your own {quote.byok_providers.join(', ')} key
                {quote.byok_providers.length > 1 ? 's' : ''}; the{' '}
                <strong className="text-[#525252]">{quote.credits} credits</strong> cover what still runs on ours
                {quote.fee_credits > 0 ? `, including a ${quote.fee_credits}-credit platform fee` : ''}
                {' '}(all-hosted: {quote.platform_credits}).</>
            )}
            {quote && quote.byok_providers.length === 0 && quote.byok_credits < quote.credits && (
              <> With your own Kling key this episode costs{' '}
                <strong className="text-[#525252]">{quote.byok_credits} credits</strong>{' '}
                instead of {quote.credits}.</>
            )}
          </p>
        </div>
      )}

      <div className="flex items-center justify-between pt-1">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-[12px] text-[#A3A3A3] hover:text-[#525252] transition-colors"
        >
          <ChevronRight size={12} strokeWidth={1.5} className="rotate-180" /> Regenerate
        </button>
        <button
          onClick={() => onApprove(coverage)}
          disabled={approving || cannotAfford || quality?.ready === false}
          className="flex items-center gap-2 h-9 px-5 bg-[#0A0A0A] text-white text-[13px] font-medium rounded-md hover:bg-[#262626] disabled:opacity-40 transition-colors"
        >
          {approving
            ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
            : <Check size={13} strokeWidth={1.5} />
          }
          Approve & Render Private Preview
        </button>
      </div>
    </div>
  )
}

function QualitySummaryCard({
  quality,
  provider,
  providerModel,
  resolution,
  credits,
  providerCost,
  byokProviders,
  klingUnits,
  klingUnitsPerClip,
  generatedClips,
  outputDuration,
}: {
  quality: AnimationQualityReport
  provider?: string
  providerModel?: string
  resolution: AnimationResolution
  credits: number | null
  providerCost?: number
  byokProviders?: string[]
  klingUnits?: number | null
  klingUnitsPerClip?: number | null
  generatedClips?: number
  outputDuration?: number
}) {
  const duration = Math.round(outputDuration ?? quality.duration_seconds)
  const minutes = Math.floor(duration / 60)
  const seconds = duration % 60
  return (
    <div className={cn(
      'rounded-md border p-3',
      quality.ready ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50',
    )}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={cn('text-[12px] font-semibold', quality.ready ? 'text-emerald-900' : 'text-red-900')}>
            {quality.ready ? 'Storyboard ready for approval' : 'Fix the storyboard before rendering'}
          </p>
          <p className="text-[11px] text-[#525252] mt-1">
            {outputDuration != null && generatedClips != null
              ? `${generatedClips} of ${quality.scene_count}`
              : quality.scene_count} scenes · {minutes}:{String(seconds).padStart(2, '0')} ·{' '}
            {provider
              ? `${provider === 'kling'
                  ? (providerModel === 'kling-4.0' ? 'Kling 4.0 character reference' : 'Kling Flash')
                  : 'MiniMax'} at ${resolution}`
              : resolution}
            {credits != null ? ` · ${credits} Vidora credits` : ''}
          </p>
          {provider === 'kling' && klingUnits != null && (
            <p className="text-[11px] text-[#525252] mt-1">
              Estimated Kling usage: {klingUnits} resource units
              {generatedClips != null && klingUnitsPerClip != null
                ? ` (${generatedClips} clips × ${klingUnitsPerClip} units per 5s clip).`
                : '.'}
              {' '}Separate from Vidora credits; retries or changed settings may use more.
            </p>
          )}
          {provider
            && byokProviders?.includes(provider)
            && providerCost != null && (
              <p className="text-[10px] text-[#737373] mt-1">
                Video-only cost estimate: ${providerCost.toFixed(2)} at the configured provider rate,
                not your package invoice. Audio and script are separate; Vidora credits cover platform usage and applicable fees.
              </p>
            )}
          <p className="text-[11px] text-[#737373] mt-1">{quality.summary}</p>
        </div>
        <span className={cn(
          'rounded-full px-2 py-1 text-[10px] font-semibold',
          quality.ready ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800',
        )}>
          {quality.score}/100
        </span>
      </div>
      {(quality.blockers.length > 0 || quality.warnings.length > 0) && (
        <div className="mt-3 space-y-1.5">
          {[...quality.blockers, ...quality.warnings].slice(0, 5).map((issue, index) => (
            <div
              key={`${issue.code}-${issue.scene ?? index}`}
              className={cn(
                'rounded px-2.5 py-2 text-[10px]',
                quality.blockers.includes(issue)
                  ? 'bg-red-100 text-red-800'
                  : 'bg-amber-100 text-amber-800',
              )}
            >
              <strong>{issue.scene ? `Scene ${issue.scene}: ` : ''}{issue.message}</strong>
              <span className="ml-1">{issue.action}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Media Progress Card ───────────────────────────────────────────────────────

function MediaProgressCard({ genData }: { genData: GenData }) {
  const currentStep = genData.step ?? ''
  const currentIdx = MEDIA_STEP_ORDER.indexOf(currentStep)

  return (
    <div className="py-4 space-y-5">
      <div className="flex flex-col gap-3">
        {MEDIA_STEP_ORDER.map((step, i) => {
          const done    = i < currentIdx || currentStep === 'media_ready'
          const active  = step === currentStep
          const pending = !done && !active
          return (
            <div key={step} className="flex items-center gap-3">
              <span className={cn(
                'inline-flex items-center justify-center w-6 h-6 rounded-full border transition-colors',
                done    && 'bg-[#0A0A0A] border-[#0A0A0A]',
                active  && 'border-[#0A0A0A] bg-white',
                pending && 'border-[#E5E5E5] bg-white',
              )}>
                {done
                  ? <Check size={11} strokeWidth={2.5} className="text-white" />
                  : active
                  ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin text-[#0A0A0A]" />
                  : <span className="w-1.5 h-1.5 rounded-full bg-[#D4D4D4]" />
                }
              </span>
              <span className={cn(
                'text-[13px]',
                done    && 'text-[#525252]',
                active  && 'text-[#0A0A0A] font-medium',
                pending && 'text-[#A3A3A3]',
              )}>
                {MEDIA_STEPS[step] ?? step}
              </span>
            </div>
          )
        })}
      </div>

      {genData.message && (
        <p className="text-[12px] text-[#A3A3A3] text-center">{genData.message}</p>
      )}
      <p className="text-[11px] text-[#A3A3A3] text-center">
        This can take 3–8 minutes. You can leave this page - the job runs in the background.
      </p>
      <p className="text-[11px] text-[#A3A3A3] text-center">
        The vertical export reuses the rendered animation and soundtrack; it does not generate more Kling clips.
      </p>
    </div>
  )
}

// ── Publish Form ──────────────────────────────────────────────────────────────

function PublishForm({
  genData,
  genId,
  channels,
  onPublish,
  onPublishLater,
  onAudioRemixed,
  publishing,
}: {
  genData: GenData
  genId: string
  channels: any[]
  onPublish: (form: PublishValues) => void
  onPublishLater: () => void
  onAudioRemixed: (generation: GenData) => void
  publishing: boolean
}) {
  const result = genData.result ?? {}
  const [form, setForm] = useState<PublishValues>({
    title: genData.title ?? result.title ?? '',
    description: result.description ?? '',
    tags: result.tags ?? '',
    channel: genData.channel ?? genData.result?.channel ?? '',
    visibility: genData.visibility ?? 'private',
  })
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [generatingMetadata, setGeneratingMetadata] = useState(false)
  const [metadataError, setMetadataError] = useState<string | null>(null)
  const [metadataWarning, setMetadataWarning] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    kidsApi.preview(genId)
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setPreviewUrl(objectUrl)
      })
      .catch(() => {
        if (active) setPreviewError('Preview could not be loaded.')
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [genId, genData.result?.video?.path])

  const set = (k: keyof PublishValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))

  const generateMetadata = async () => {
    if (!form.title.trim()) return
    if ((form.description.trim() || form.tags.trim()) &&
      !window.confirm('Replace the current description and tags with AI suggestions?')) return

    setGeneratingMetadata(true)
    setMetadataError(null)
    setMetadataWarning(null)
    try {
      const result = await studioApi.generateMetadata(form.title.trim(), form.channel || undefined)
      if (!result?.ok) throw new Error(result?.error || 'Could not generate metadata')
      if (typeof result.description !== 'string' || !result.description.trim() ||
        !Array.isArray(result.tags) || !result.tags.length ||
        !result.tags.every((tag: unknown) => typeof tag === 'string' && tag.trim())) {
        throw new Error('AI did not return a description and tags. Please try again.')
      }
      setForm(prev => ({ ...prev, description: result.description, tags: result.tags.join(', ') }))
      setMetadataWarning(result.warning || null)
    } catch (error) {
      setMetadataError(apiErrorMessage(error, 'Could not generate metadata'))
    } finally {
      setGeneratingMetadata(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 px-3 py-2.5 bg-green-50 border border-green-100 rounded-md">
        <Check size={12} strokeWidth={1.5} className="text-green-600 mt-0.5 flex-shrink-0" />
        <p className="text-[11px] text-green-700 font-medium">
          {genData.status === 'published'
            ? 'This video was uploaded to YouTube. Select or create an audio version to prepare a separate upload.'
            : 'Your private video preview is ready. Review it now and publish later when you are ready.'}
        </p>
      </div>

      {previewUrl ? (
        <div className="rounded-lg overflow-hidden bg-black">
          <video
            src={previewUrl}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[420px]"
          />
        </div>
      ) : (
        <div className="h-28 flex items-center justify-center border border-[#E5E5E5] rounded-md bg-[#FAFAFA]">
          {previewError
            ? <span className="text-[11px] text-red-600">{previewError}</span>
            : <Loader2 size={16} className="animate-spin text-[#A3A3A3]" />}
        </div>
      )}

      {genData.publish_error && (
        <div className="flex items-start gap-2 px-3 py-2.5 bg-red-50 border border-red-100 rounded-md">
          <AlertCircle size={12} className="text-red-500 mt-0.5" />
          <p className="text-[11px] text-red-700">
            Publishing failed, but the video is still ready and no credits were charged again. {genData.publish_error}
          </p>
        </div>
      )}

      <AudioRemixPanel
        genId={genId}
        versions={(genData.result?.audio_versions ?? []) as Array<{
          id: string
          audio_mode: 'voice' | 'dialogue' | 'music' | 'native'
          created_at?: string
          audio?: { provider?: string; model?: string }
        }>}
        onRemixed={onAudioRemixed}
      />

      <div>
        <label htmlFor="kids-review-title" className="block text-[11px] font-medium text-[#525252] mb-1">YouTube Title</label>
        <input
          id="kids-review-title"
          type="text"
          value={form.title}
          onChange={set('title')}
          disabled={generatingMetadata}
          className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors"
        />
      </div>

      <div>
        <button
          type="button"
          onClick={() => void generateMetadata()}
          disabled={generatingMetadata || !form.title.trim()}
          className="flex items-center gap-2 h-9 px-3 border border-[#D4D4D4] text-[#525252] text-[12px] font-medium rounded-md hover:border-[#0A0A0A] disabled:opacity-40"
        >
          {generatingMetadata ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
          {generatingMetadata ? 'Generating description and tags…' : 'Generate description and tags with AI'}
        </button>
        <p className="mt-1 text-[10px] text-[#737373]">Uses the title and selected channel. Review the suggestions before publishing.</p>
        {metadataError && <p role="alert" className="mt-1 text-[11px] text-red-700">{metadataError}</p>}
        {metadataWarning && <p role="status" className="mt-1 text-[11px] text-amber-700">{metadataWarning}</p>}
      </div>

      <div>
        <label htmlFor="kids-review-description" className="block text-[11px] font-medium text-[#525252] mb-1">Description</label>
        <textarea
          id="kids-review-description"
          value={form.description}
          onChange={set('description')}
          disabled={generatingMetadata}
          rows={4}
          className="w-full px-3 py-2 text-[12px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors resize-none"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="kids-review-tags" className="block text-[11px] font-medium text-[#525252] mb-1">Tags (comma-separated)</label>
          <input
            id="kids-review-tags"
            type="text"
            value={form.tags}
            onChange={set('tags')}
            disabled={generatingMetadata}
            className="w-full h-9 px-3 text-[12px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors"
          />
        </div>
        <div>
          <label htmlFor="kids-review-channel" className="block text-[11px] font-medium text-[#525252] mb-1">Channel</label>
          <select
            id="kids-review-channel"
            value={form.channel}
            onChange={set('channel')}
            disabled={generatingMetadata}
            className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors"
          >
            <option value="">Default channel</option>
            {channels.map(c => <option key={c.slug} value={c.slug}>{c.name ?? c.slug}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="kids-review-visibility" className="block text-[11px] font-medium text-[#525252] mb-1">YouTube visibility</label>
          <select
            id="kids-review-visibility"
            value={form.visibility}
            onChange={set('visibility')}
            className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors"
          >
            <option value="private">Private — recommended for review</option>
            <option value="unlisted">Unlisted</option>
            <option value="public">Public</option>
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          {previewUrl && (
            <a
              href={previewUrl}
              download
              className="flex items-center gap-2 h-9 px-4 border border-[#E5E5E5] text-[#525252] text-[12px] font-medium rounded-md hover:border-[#A3A3A3] transition-colors"
            >
              <Download size={13} strokeWidth={1.5} /> Download
            </a>
          )}
          <button
            type="button"
            onClick={onPublishLater}
            disabled={generatingMetadata}
            className="h-9 px-3 text-[12px] font-medium text-[#525252] hover:text-[#0A0A0A] transition-colors"
          >
            Publish later
          </button>
        </div>
        <button
          onClick={() => onPublish(form)}
          disabled={publishing || generatingMetadata || genData.status === 'published' || !form.title.trim()}
          className="flex items-center gap-2 h-9 px-6 bg-[#0A0A0A] text-white text-[13px] font-medium rounded-md hover:bg-[#262626] disabled:opacity-40 transition-colors"
        >
          {publishing
            ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
            : <ChevronRight size={13} strokeWidth={1.5} />
          }
          Publish to YouTube
        </button>
      </div>
    </div>
  )
}

function AudioRemixPanel({
  genId,
  versions,
  onRemixed,
}: {
  genId: string
  versions: Array<{
    id: string
    audio_mode: 'voice' | 'dialogue' | 'music' | 'native'
    created_at?: string
    audio?: { provider?: string; model?: string }
  }>
  onRemixed: (generation: GenData) => void
}) {
  const [mode, setMode] = useState<'voice' | 'dialogue' | 'music' | 'native'>('native')
  const [voiceId, setVoiceId] = useState('')
  const [musicPrompt, setMusicPrompt] = useState('Warm, playful instrumental story music with a gentle uplifting ending')
  const [musicSyncMode, setMusicSyncMode] = useState<'trim' | 'loop'>('trim')
  const [musicProvider, setMusicProvider] = useState<'auto' | 'elevenlabs' | 'suno'>('auto')
  const [quote, setQuote] = useState<{ credits: number; duration_seconds: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const musicSetting = useQuery({
    queryKey: ['music-provider'],
    queryFn: settingsApi.getMusicProvider,
    enabled: mode === 'music',
  })
  const effectiveMusicProvider = musicProvider === 'auto' ? musicSetting.data?.provider : musicProvider
  const { data: voices } = useQuery({
    queryKey: ['voices-for-animation-remix'],
    queryFn: () => voiceApi.list(),
    staleTime: 300_000,
  })
  const voiceOptions = (voices?.groups ?? []).flatMap(group =>
    group.voices.map(voice => ({ ...voice, group: group.label })),
  )

  useEffect(() => {
    let cancelled = false
    kidsApi.audioQuote(genId, mode)
      .then(result => { if (!cancelled) setQuote(result) })
      .catch(error => { if (!cancelled) setError(apiErrorMessage(error, 'Could not quote audio remix')) })
    return () => { cancelled = true }
  }, [genId, mode])

  const previewVoice = async () => {
    if (!voiceId) return
    setPreviewing(true)
    try {
      const url = await voiceApi.preview(voiceId)
      const audio = new Audio(url)
      audio.onended = () => URL.revokeObjectURL(url)
      await audio.play()
    } catch {
      setError('Could not play this voice preview.')
    } finally {
      setPreviewing(false)
    }
  }

  const remix = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await kidsApi.audioRemix({
        genId,
        audioMode: mode,
        voiceId: mode === 'voice' ? voiceId || undefined : undefined,
        prompt: mode === 'music' ? musicPrompt : undefined,
        syncMode: mode === 'music' ? musicSyncMode : undefined,
        musicProvider: mode === 'music' ? musicProvider : undefined,
      })
      onRemixed(result.generation)
    } catch (remixError: any) {
      setError(apiErrorMessage(remixError, 'Could not create the audio remix'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-[#E5E5E5] p-4 space-y-3 bg-[#FAFAFA]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold text-[#0A0A0A]">Change video audio</p>
          <p className="text-[10px] text-[#737373] mt-0.5">
            Reuses the finished animation. No Kling render or visual credits are spent again.
            {' '}Native sound plays the original generated clips once, at their original length.
            Other audio options replace the soundtrack without lip-syncing the mouth movements.
          </p>
        </div>
        {quote && (
          <span className="shrink-0 rounded-full border border-[#E5E5E5] bg-white px-2 py-1 text-[10px] text-[#525252]">
            {quote.credits} audio credits
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(['voice', 'dialogue', 'music', 'native'] as const).map(value => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            className={cn(
              'h-8 rounded border text-[11px] font-medium transition-colors',
              mode === value
                ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                : 'bg-white text-[#525252] border-[#E5E5E5]',
            )}
          >
            {value === 'voice'
              ? 'Voice narration'
              : value === 'dialogue'
                ? 'Character dialogue'
                : value === 'music'
                  ? 'Music soundtrack'
                  : 'Kling native sound'}
          </button>
        ))}
      </div>
      {versions.length > 0 && (
        <div className="rounded-md border border-[#E5E5E5] bg-white p-2.5">
          <p className="text-[10px] font-medium text-[#737373] uppercase tracking-wide mb-2">
            Saved audio versions
          </p>
          <div className="flex flex-wrap gap-2">
            {versions.map(version => (
              <button
                key={version.id}
                type="button"
                onClick={async () => {
                  setBusy(true)
                  try {
                    const result = await kidsApi.audioSelect(genId, version.id)
                    onRemixed(result.generation)
                  } catch (selectionError: any) {
                    setError(apiErrorMessage(selectionError, 'Could not select that audio version'))
                  } finally {
                    setBusy(false)
                  }
                }}
                className="h-7 px-2.5 rounded border border-[#D4D4D4] text-[10px] text-[#525252] hover:border-[#0A0A0A] disabled:opacity-40"
                disabled={busy}
              >
                {version.audio_mode === 'dialogue'
                  ? 'Character dialogue'
                  : version.audio_mode === 'native'
                    ? 'Kling native sound'
                    : version.audio_mode === 'music'
                      ? 'Music soundtrack'
                      : 'Voice narration'}
                {version.audio?.provider ? ` · ${version.audio.provider}` : ''}
                {version.audio?.model ? ` · ${version.audio.model}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}
      {mode === 'voice' ? (
        <div className="flex gap-2">
          <select
            value={voiceId}
            onChange={event => setVoiceId(event.target.value)}
            className="min-w-0 flex-1 h-8 px-2 text-[11px] border border-[#E5E5E5] rounded bg-white"
          >
            <option value="">Use channel voice</option>
            {voiceOptions.slice(0, 80).map((voice, index) => (
              <option key={`${voice.id}-${index}`} value={voice.id}>
                {voice.name} · {voice.group}{voice.gender ? ` · ${voice.gender}` : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={previewVoice}
            disabled={!voiceId || previewing}
            className="h-8 px-3 text-[11px] border border-[#D4D4D4] rounded bg-white disabled:opacity-40"
          >
            {previewing ? 'Playing…' : 'Preview voice'}
          </button>
        </div>
      ) : mode === 'dialogue' ? (
        <div className="rounded-md border border-[#D4D4D4] bg-white px-3 py-2.5">
          <p className="text-[11px] text-[#525252]">
            Vidora uses each character's saved voice ID on their speaking scenes. If a provider
            voice is unavailable, only that line falls back to Edge-TTS; the other characters keep
            their assigned voices.
          </p>
          <p className="text-[10px] text-[#A3A3A3] mt-1">
            Best for natural turn-taking, one character voice per 5-second scene.
          </p>
        </div>
      ) : mode === 'music' ? (
        <div className="space-y-2">
          <select
            value={musicProvider}
            onChange={event => setMusicProvider(event.target.value as typeof musicProvider)}
            className="w-full h-8 px-2 text-[11px] border border-[#E5E5E5] rounded bg-white"
          >
            <option value="auto">Account default{musicSetting.data ? ` (${musicSetting.data.provider === 'suno' ? 'Suno' : 'ElevenLabs Music'})` : ''}</option>
            <option value="elevenlabs">ElevenLabs Music</option>
            <option value="suno">Suno</option>
          </select>
          <textarea
            value={musicPrompt}
            onChange={event => setMusicPrompt(event.target.value)}
            rows={2}
            placeholder={effectiveMusicProvider === 'suno' ? 'Enter song lyrics…' : 'Describe the music mood…'}
            className="w-full px-3 py-2 text-[11px] border border-[#E5E5E5] rounded bg-white resize-none"
          />
          {effectiveMusicProvider === 'suno' && (
            <p className="text-[10px] text-[#737373]">Suno uses this text as lyrics. Use only material you have the right to use.</p>
          )}
          {musicProvider === 'auto' && musicSetting.isError && (
            <p className="text-[10px] text-red-600">Could not load the account default. Select a provider explicitly.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMusicSyncMode('trim')}
              className={cn(
                'rounded border px-2.5 py-2 text-left',
                musicSyncMode === 'trim'
                  ? 'border-[#0A0A0A] bg-white'
                  : 'border-[#E5E5E5] bg-white',
              )}
            >
              <span className="block text-[10px] font-medium text-[#262626]">Fit music to video</span>
              <span className="block text-[9px] text-[#737373]">Keep the rendered story length; trim or fade the track.</span>
            </button>
            <button
              type="button"
              onClick={() => setMusicSyncMode('loop')}
              className={cn(
                'rounded border px-2.5 py-2 text-left',
                musicSyncMode === 'loop'
                  ? 'border-[#0A0A0A] bg-white'
                  : 'border-[#E5E5E5] bg-white',
              )}
            >
              <span className="block text-[10px] font-medium text-[#262626]">Extend video to song</span>
              <span className="block text-[9px] text-[#737373]">Repeat visuals to the generated music length. Preview for obvious loops.</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-[#D4D4D4] bg-white px-3 py-2.5">
          <p className="text-[11px] text-[#525252]">
            Use the sound already returned with the Kling clips: ambience, expressions, music, and
            generated vocal sounds. This variant costs 0 extra credits and does not rerender video.
          </p>
          <p className="text-[10px] text-[#A3A3A3] mt-1">
            Best for expressive mini-clips. Review it first; Vidora scene-locked narration remains safer for precise stories and rhymes.
          </p>
        </div>
      )}
      {error && <p className="text-[10px] text-red-600">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] text-[#737373]">
          Previous audio versions are preserved; the newest remix becomes the active preview.
        </p>
        <button
          type="button"
          onClick={remix}
          disabled={busy || (mode === 'music' && (!musicPrompt.trim() || (musicProvider === 'auto' && !musicSetting.data)))}
          className="shrink-0 h-8 px-3 bg-[#0A0A0A] text-white text-[11px] rounded disabled:opacity-40 flex items-center gap-1.5"
        >
          {busy ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
          Create remix
        </button>
      </div>
    </div>
  )
}

interface PublishValues {
  title: string
  description: string
  tags: string
  channel: string
  visibility: 'private' | 'unlisted' | 'public'
}

// ── Success Card ──────────────────────────────────────────────────────────────

function SuccessCard({ genData, onNew, onReviewAudio }: {
  genData: GenData
  onNew: () => void
  onReviewAudio: () => void
}) {
  return (
    <div className="flex flex-col items-center py-10 gap-4">
      <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
        <Check size={18} strokeWidth={2} className="text-green-600" />
      </div>
      <div className="text-center">
        <p className="text-[15px] font-semibold text-[#0A0A0A]">Published to YouTube!</p>
        <p className="text-[12px] text-[#A3A3A3] mt-1">{genData.title}</p>
      </div>
      {genData.youtube_url && (
        <a
          href={genData.youtube_url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 h-8 px-4 border border-[#E5E5E5] text-[12px] text-[#525252] rounded-md hover:border-[#D4D4D4] transition-colors"
        >
          <ExternalLink size={12} strokeWidth={1.5} /> View on YouTube
        </a>
      )}
      <button
        onClick={onReviewAudio}
        className="h-8 px-4 border border-[#E5E5E5] text-[12px] text-[#525252] rounded-md hover:border-[#D4D4D4] transition-colors"
      >
        Review audio versions
      </button>
      <button
        onClick={onNew}
        className="flex items-center gap-1.5 h-8 px-4 bg-[#0A0A0A] text-white text-[12px] rounded-md hover:bg-[#262626] transition-colors"
      >
        <Plus size={12} strokeWidth={1.5} /> New Video
      </button>
    </div>
  )
}

// ── Character Card ────────────────────────────────────────────────────────────

function CharCard({
  profile,
  onEdit,
  onToggleActive,
  onDelete,
  isActive,
}: {
  profile: CharProfile
  onEdit: () => void
  onToggleActive: () => void
  onDelete: () => void
  isActive: boolean
}) {
  return (
    <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-hidden hover:border-[#D4D4D4] transition-colors">
      {/* Image */}
      <div className="relative w-full aspect-square bg-[#F5F5F5] flex items-center justify-center overflow-hidden">
        {profile.image_data_url ? (
          <img src={profile.image_data_url} alt={profile.profile_name} className="w-full h-full object-cover" />
        ) : (
          <User size={28} strokeWidth={1} className="text-[#D4D4D4]" />
        )}
        {isActive && (
          <span className="absolute top-1.5 right-1.5 bg-green-500 text-white text-[9px] font-medium px-1.5 py-0.5 rounded-full">
            Active
          </span>
        )}
      </div>

      {/* Info */}
      <div className="p-2.5">
        <p className="text-[12px] font-semibold text-[#0A0A0A] truncate">{profile.profile_name}</p>
        {profile.character_lock && (
          <p className="text-[10px] text-[#A3A3A3] truncate mt-0.5">{profile.character_lock}</p>
        )}
      </div>

      {/* Actions */}
      <div className="flex border-t border-[#F5F5F5]">
        <button
          onClick={onToggleActive}
          title={isActive ? 'Deactivate' : 'Set as active'}
          className={cn(
            'flex-1 py-1.5 text-[10px] font-medium transition-colors',
            isActive
              ? 'text-green-600 hover:bg-green-50'
              : 'text-[#A3A3A3] hover:bg-[#F5F5F5] hover:text-[#525252]',
          )}
        >
          {isActive ? 'Active' : 'Activate'}
        </button>
        <button
          onClick={onEdit}
          className="flex-1 py-1.5 text-[10px] text-[#525252] hover:bg-[#F5F5F5] transition-colors border-l border-[#F5F5F5]"
        >
          Edit
        </button>
        <button
          onClick={onDelete}
          className="py-1.5 px-2.5 text-[#A3A3A3] hover:bg-red-50 hover:text-red-600 transition-colors border-l border-[#F5F5F5]"
        >
          <Trash2 size={10} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  )
}

// ── Character Edit Panel ──────────────────────────────────────────────────────

function CharEditPanel({
  profile,
  onSave,
  onClose,
  onGenerateImage,
  onAnalyzeImage,
  saving,
  generatingImage,
  analyzingImage,
}: {
  profile: CharProfile | null
  onSave: (data: Partial<CharProfile>) => void
  onClose: () => void
  onGenerateImage: (characterLock: string, styleLock: string) => Promise<string | null>
  onAnalyzeImage: (imageDataUrl: string, characterName: string) => Promise<Record<string, string> | null>
  saving: boolean
  generatingImage: boolean
  analyzingImage: boolean
}) {
  const isNew = !profile?.id
  const voiceOwner = useAuthStore(state => state.user?.id)
  const { data: klingVoices = [], isFetching: loadingKlingVoices, error: klingVoiceError, refetch: refetchKlingVoices } = useQuery({
    queryKey: ['kling-character-voices', voiceOwner],
    queryFn: characterApi.klingVoices,
    enabled: false,
    retry: false,
  })
  const [form, setForm] = useState({
    profile_name: profile?.profile_name ?? '',
    character_lock: profile?.character_lock ?? '',
    style_lock: profile?.style_lock ?? '',
    world_lock: profile?.world_lock ?? '',
    continuity_notes: profile?.continuity_notes ?? '',
    voice_id: profile?.voice_assignments?.[profile.profile_name ?? ''] ?? '',
    kling_voice_id: profile?.kling_voice_id ?? '',
    reference_image_data_url: '',
    generated_image_data_url: profile?.image_data_url ?? '',
  })

  // Reset form when profile changes
  useEffect(() => {
    setForm({
      profile_name: profile?.profile_name ?? '',
      character_lock: profile?.character_lock ?? '',
      style_lock: profile?.style_lock ?? '',
      world_lock: profile?.world_lock ?? '',
      continuity_notes: profile?.continuity_notes ?? '',
      voice_id: profile?.voice_assignments?.[profile.profile_name ?? ''] ?? '',
      kling_voice_id: profile?.kling_voice_id ?? '',
      reference_image_data_url: '',
      generated_image_data_url: profile?.image_data_url ?? '',
    })
  }, [profile?.id])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))

  const handleReferenceUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      window.alert('Use a JPEG, PNG, GIF, or WebP image.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      window.alert('Reference images must be 5 MB or smaller.')
      return
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
    setForm(prev => ({ ...prev, reference_image_data_url: dataUrl }))
  }

  return (
    <aside className="w-[280px] flex-shrink-0 bg-white border-l border-[#E5E5E5] flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E5E5]">
        <p className="text-[11px] font-semibold text-[#0A0A0A]">
          {isNew ? 'New Character' : 'Edit Character'}
        </p>
        <button
          onClick={onClose}
          className="w-6 h-6 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] rounded transition-colors"
        >
          <X size={13} strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {/* Character image preview */}
        {form.generated_image_data_url || form.reference_image_data_url ? (
          <div className="w-full aspect-square rounded-md overflow-hidden bg-[#F5F5F5]">
            <img
              src={form.generated_image_data_url || form.reference_image_data_url}
              alt={form.generated_image_data_url ? 'Generated character' : 'Uploaded reference'}
              className="w-full h-full object-cover"
            />
          </div>
        ) : null}
        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">
            Reference picture
          </label>
          <input
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={handleReferenceUpload}
            className="block w-full text-[10px] text-[#525252] file:mr-2 file:rounded file:border-0 file:bg-[#F5F5F5] file:px-2 file:py-1.5"
          />
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              onClick={async () => {
                if (!form.reference_image_data_url) return
                const locks = await onAnalyzeImage(form.reference_image_data_url, form.profile_name)
                if (locks) setForm(prev => ({ ...prev, ...locks }))
              }}
              disabled={!form.reference_image_data_url || analyzingImage || !form.profile_name.trim()}
              className="flex-1 flex items-center justify-center gap-1 h-7 border border-[#E5E5E5] rounded text-[10px] text-[#525252] disabled:opacity-40"
            >
              {analyzingImage
                ? <Loader2 size={10} className="animate-spin" />
                : <Sparkles size={10} />}
              Analyze reference
            </button>
            {form.reference_image_data_url && (
              <button
                type="button"
                onClick={() => setForm(prev => ({ ...prev, reference_image_data_url: '' }))}
                className="h-7 px-2 border border-[#E5E5E5] rounded text-[10px] text-[#525252]"
              >
                Remove
              </button>
            )}
          </div>
          <p className="text-[9px] text-[#A3A3A3] mt-1">
            Upload is analysis-only. It fills editable locks and is not saved as the character image.
          </p>
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">Name</label>
          <input
            type="text"
            value={form.profile_name}
            onChange={set('profile_name')}
            placeholder="e.g. Ayra"
            className="w-full h-8 px-2.5 text-[12px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">Character appearance</label>
          <textarea
            value={form.character_lock}
            onChange={set('character_lock')}
            rows={3}
            placeholder="e.g. 3-year-old girl, curly brown hair, coral sweater, bright eyes"
            className="w-full px-2.5 py-1.5 text-[11px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors resize-none"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">Animation style</label>
          <textarea
            value={form.style_lock}
            onChange={set('style_lock')}
            rows={2}
            placeholder="e.g. Pixar-style 3D animation, warm lighting, bright colors"
            className="w-full px-2.5 py-1.5 text-[11px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors resize-none"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">World / setting</label>
          <textarea
            value={form.world_lock}
            onChange={set('world_lock')}
            rows={2}
            placeholder="e.g. colorful classroom, sunny playground, magical forest"
            className="w-full px-2.5 py-1.5 text-[11px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors resize-none"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">Continuity notes</label>
          <textarea
            value={form.continuity_notes}
            onChange={set('continuity_notes')}
            rows={2}
            placeholder="e.g. always wears red shoes, has a pet dog named Biscuit"
            className="w-full px-2.5 py-1.5 text-[11px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors resize-none"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">
            Character voice ID (replacement TTS only)
          </label>
          <input
            value={form.voice_id}
            onChange={set('voice_id')}
            placeholder="Optional — uses channel/episode voice when empty"
            className="w-full h-8 px-2.5 text-[12px] border border-[#E5E5E5] rounded"
          />
        </div>

        <div>
          <label htmlFor="character-kling-voice" className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide mb-1">
            Kling native character voice
          </label>
          <select
            id="character-kling-voice"
            value={form.kling_voice_id}
            onChange={set('kling_voice_id')}
            className="w-full h-8 px-2.5 text-[12px] border border-[#E5E5E5] rounded"
          >
            <option value="">Automatic Kling voice (not locked)</option>
            {form.kling_voice_id && !klingVoices.some(voice => voice.voice_id === form.kling_voice_id) && (
              <option value={form.kling_voice_id}>Saved voice: {form.kling_voice_id}</option>
            )}
            {klingVoices.map(voice => (
              <option key={voice.voice_id} value={voice.voice_id}>
                {voice.name} ({voice.source === 'preset' ? 'preset' : 'existing custom'})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={loadingKlingVoices}
            onClick={() => void refetchKlingVoices()}
            className="mt-1 text-[11px] underline disabled:opacity-40"
          >
            {loadingKlingVoices ? 'Loading voices...' : 'Load / refresh Kling voices'}
          </button>
          {klingVoiceError && (
            <p role="alert" className="mt-1 text-[11px] text-red-600">
              {apiErrorMessage(klingVoiceError, 'Could not load Kling voices')}
            </p>
          )}
          {klingVoices.find(voice => voice.voice_id === form.kling_voice_id)?.preview_url && (
            <audio
              controls
              preload="none"
              src={klingVoices.find(voice => voice.voice_id === form.kling_voice_id)?.preview_url}
              className="mt-2 w-full h-8"
            />
          )}
          <p className="mt-1 text-[10px] text-[#737373]">
            Uses presets or existing Kling voices in new Kids and animated Shorts storyboards.
            No voice is cloned or generated here. Regular Kling 4.0/Flash video charges still apply.
            Up to three distinct voices per clip. Audition voices before using them for children.
            Replacement music or TTS replaces this voice; singing consistency is not guaranteed.
          </p>
        </div>

        {/* Generate a reference only when the customer did not upload one. */}
        {form.character_lock && (
          <button
            onClick={async () => {
              const imageDataUrl = await onGenerateImage(form.character_lock, form.style_lock)
              if (imageDataUrl) setForm(prev => ({ ...prev, generated_image_data_url: imageDataUrl }))
            }}
            disabled={generatingImage}
            className="w-full flex items-center justify-center gap-1.5 h-8 border border-[#E5E5E5] text-[11px] text-[#525252] rounded hover:border-[#D4D4D4] disabled:opacity-40 transition-colors"
          >
            {generatingImage
              ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin" />
              : <Image size={11} strokeWidth={1.5} />
            }
            Generate character image
          </button>
        )}
        {form.generated_image_data_url && (
          <p className="text-[9px] text-[#A3A3A3]">
            The generated character image will be saved. The uploaded picture is only used as analysis input.
          </p>
        )}
      </div>

      <div className="px-4 py-3 border-t border-[#E5E5E5]">
        <button
          onClick={() => onSave({
            ...form,
            image_data_url: form.generated_image_data_url,
          })}
          disabled={saving || !form.profile_name.trim()}
          className="w-full flex items-center justify-center gap-1.5 h-8 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] disabled:opacity-40 transition-colors"
        >
          {saving
            ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin" />
            : <Check size={11} strokeWidth={1.5} />
          }
          {isNew ? 'Create Character' : 'Save Changes'}
        </button>
      </div>
    </aside>
  )
}

// ── AI Generate Character Modal ───────────────────────────────────────────────

function AIGenerateModal({
  onGenerate,
  onClose,
  loading,
}: {
  onGenerate: (params: any) => void
  onClose: () => void
  loading: boolean
}) {
  const [form, setForm] = useState({ characterName: '', characterDescription: '', age: '', personality: '' })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-2xl w-[400px] max-w-[90vw]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E5E5E5]">
          <p className="text-[14px] font-semibold text-[#0A0A0A]">AI Generate Character</p>
          <button onClick={onClose} className="text-[#A3A3A3] hover:text-[#0A0A0A]">
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <label className="block text-[11px] text-[#525252] mb-1">Name <span className="text-red-500">*</span></label>
            <input type="text" value={form.characterName} onChange={set('characterName')}
              placeholder="e.g. Ayra"
              className="w-full h-8 px-2.5 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]" />
          </div>
          <div>
            <label className="block text-[11px] text-[#525252] mb-1">Description <span className="text-red-500">*</span></label>
            <textarea value={form.characterDescription} onChange={set('characterDescription')} rows={2}
              placeholder="e.g. A curious 3-year-old girl who loves animals and singing"
              className="w-full px-2.5 py-1.5 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] resize-none" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#525252] mb-1">Age</label>
              <input type="text" value={form.age} onChange={set('age')} placeholder="e.g. 3 years"
                className="w-full h-8 px-2.5 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]" />
            </div>
            <div>
              <label className="block text-[11px] text-[#525252] mb-1">Personality</label>
              <input type="text" value={form.personality} onChange={set('personality')} placeholder="e.g. playful, brave"
                className="w-full h-8 px-2.5 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]" />
            </div>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#E5E5E5]">
          <button onClick={onClose} className="h-8 px-4 text-[12px] text-[#525252] border border-[#E5E5E5] rounded hover:border-[#D4D4D4] transition-colors">
            Cancel
          </button>
          <button
            onClick={() => onGenerate(form)}
            disabled={loading || !form.characterName.trim() || !form.characterDescription.trim()}
            className="flex items-center gap-1.5 h-8 px-4 bg-[#0A0A0A] text-white text-[12px] rounded hover:bg-[#262626] disabled:opacity-40 transition-colors"
          >
            {loading ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin" /> : <Wand2 size={11} strokeWidth={1.5} />}
            Generate with AI
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function KidsPage() {
  const qc = useQueryClient()
  const user = useAuthStore(state => state.user)

  // ── Tab state ──────────────────────────────────────────────────────────────
  const [tab, setTab] = useState<PageTab>('video')

  // ── Video wizard state ─────────────────────────────────────────────────────
  const [phase, setPhase] = useState<Phase>('setup')
  const [genId, setGenId] = useState<string | null>(null)
  const [genData, setGenData] = useState<GenData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [approving, setApproving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [savedForLater, setSavedForLater] = useState(false)
  const animationStorageKey = user?.id ? `vidora.animation.generation.${user.id}` : null

  useEffect(() => {
    if (!animationStorageKey || genId) return
    const stored = window.localStorage.getItem(animationStorageKey)
    if (!stored) return
    setGenId(stored)
    setPhase('gen_loading')
  }, [animationStorageKey, genId])

  // ── Characters state ───────────────────────────────────────────────────────
  const [charChannel, setCharChannel] = useState('')
  const [editChar, setEditChar] = useState<CharProfile | null | 'new'>('new' as any)
  const [showEditPanel, setShowEditPanel] = useState(false)
  const [charSaving, setCharSaving] = useState(false)
  const [charGeneratingImage, setCharGeneratingImage] = useState(false)
  const [charAnalyzingImage, setCharAnalyzingImage] = useState(false)
  const [showAIModal, setShowAIModal] = useState(false)
  const [aiGenerating, setAIGenerating] = useState(false)

  // ── Shared data ────────────────────────────────────────────────────────────
  const { data: channelsData } = useQuery({ queryKey: ['channels'], queryFn: () => channelsApi.list() })
  const channels: any[] = channelsData ?? []
  useEffect(() => {
    if (charChannel || channels.length === 0) return
    const preferred = channels.find(channel => channel.is_default) ?? channels[0]
    if (preferred?.slug) setCharChannel(preferred.slug)
  }, [channels, charChannel])

  // W8: credit balance + recipe costs for the pre-render confirm in the review
  // step (an animated episode is the most expensive thing a user can click).
  const { data: usageData } = useQuery({
    queryKey: ['billing-usage'],
    queryFn: () => billingApi.usage(),
    staleTime: 30_000,
    retry: false,
  })
  const creditsRemaining = usageData?.credits_remaining ?? null
  const { data: recentGenerations } = useQuery({
    queryKey: ['kids-audio-ready-generations'],
    queryFn: () => kidsApi.generations(),
    staleTime: 30_000,
    retry: false,
  })

  // Episode price + animation coverage. BOTH come from the server: the charge is
  // derived from the measured Kling cost, so a hard-coded number here drifts
  // from what the customer actually pays -- the old flat `anime_episode` recipe
  // was 6-13x below the real charge.
  const [preferredCoverage, setCoverage] = useState(DEFAULT_COVERAGE)
  const coverage = preferredCoverage
  const [resolution, setResolution] = useState<AnimationResolution>('720p')
  const [quote, setQuote] = useState<EpisodeQuote | null>(null)
  const episodeCost = quote?.credits ?? null
  const [checkingProvider, setCheckingProvider] = useState(false)
  const [providerReadiness, setProviderReadiness] = useState<AnimationProviderReadiness>()

  const checkProvider = useCallback(async (probe = false) => {
    setCheckingProvider(true)
    try {
      const result = await kidsApi.readiness(resolution, probe)
      setProviderReadiness(result)
      return result
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Could not check the animation provider'))
      return undefined
    } finally {
      setCheckingProvider(false)
    }
  }, [resolution])

  useEffect(() => {
    void checkProvider(false)
  }, [checkProvider])

  useEffect(() => {
    if (phase !== 'review' || !genId) return
    let cancelled = false
    kidsApi.quote(genId, coverage, resolution)
      .then((q: EpisodeQuote) => { if (!cancelled) setQuote(q) })
      .catch(() => { if (!cancelled) setQuote(null) })
    return () => { cancelled = true }
  }, [phase, genId, coverage, resolution])

  useEffect(() => {
    if (!genData || phase !== 'review') return
    const sceneCount = genData.kling_prompt?.segments?.length ?? 0
    if (sceneCount > 0 && sceneCount <= 6 && genData.audio_mode !== 'native') setCoverage(1)
  }, [genData, phase])

  const { data: charData, refetch: refetchChars } = useQuery({
    queryKey: ['character-profiles', charChannel],
    queryFn: () => characterApi.list(charChannel || ''),
    enabled: tab === 'characters',
  })
  const profiles: CharProfile[] = charData ?? []

  // ── Polling ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!genId) return
    if (phase !== 'gen_loading' && phase !== 'media_loading' && phase !== 'publishing') return

    const interval = setInterval(async () => {
      try {
        const data: GenData = await kidsApi.poll(genId)
        setGenData(data)

        if (data.status === 'failed') {
          setError(data.message ?? data.error ?? 'Generation failed')
          setPhase('setup')
          clearInterval(interval)
          return
        }
        if (data.status === 'prompts_ready') {
          setPhase('review')
          clearInterval(interval)
        } else if (data.status === 'media_ready') {
          setPhase('publish_form')
          clearInterval(interval)
        } else if (data.status === 'published') {
          setPhase('done')
          clearInterval(interval)
        } else if (data.status === 'generating_media') {
          setPhase('media_loading')
        } else if (data.status === 'interrupted' || data.status === 'failed') {
          setPhase('setup')
        } else if (data.status === 'generating') {
          setPhase('gen_loading')
        }
      } catch (e) {
        // transient - keep polling
      }
    }, 3000)

    return () => clearInterval(interval)
  }, [genId, phase])

  // ── Handlers - Video ───────────────────────────────────────────────────────
  const handleGenerate = useCallback(async (form: SetupValues) => {
    setError(null)
    setPhase('gen_loading')
    try {
      const res = await kidsApi.generate({
        title: form.title,
        style: form.style,
        outline: form.outline,
        channel: form.channel,
        audioMode: form.audioMode,
        targetDurationSeconds: form.targetDuration,
      })
      if (!res.ok || !res.gen_id) throw new Error(res.error ?? 'No gen_id returned')
      setGenId(res.gen_id)
      if (animationStorageKey) window.localStorage.setItem(animationStorageKey, res.gen_id)
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Failed to start generation'))
      setPhase('setup')
    }
  }, [animationStorageKey])

  const handleApprove = useCallback(async (coverageRatio?: number) => {
    if (!genId) return
    setApproving(true)
    try {
      const provider = await checkProvider(true)
      if (!provider?.ready) return
      await kidsApi.approve(genId, coverageRatio, resolution)
      setPhase('media_loading')
      // W8: the episode charge happens in the worker; refresh the sidebar chip.
      qc.invalidateQueries({ queryKey: ['billing-usage'] })
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Approve failed'))
    } finally {
      setApproving(false)
    }
  }, [checkProvider, genId, qc, resolution])

  const handlePublish = useCallback(async (form: PublishValues) => {
    if (!genId) return
    setPublishing(true)
    try {
      await kidsApi.publish({ genId, ...form })
      setPhase('publishing')
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Publish failed'))
    } finally {
      setPublishing(false)
    }
  }, [genId])

  const handleReset = useCallback(() => {
    setPhase('setup')
    setGenId(null)
    setGenData(null)
    setError(null)
    setSavedForLater(false)
    if (animationStorageKey) window.localStorage.removeItem(animationStorageKey)
  }, [animationStorageKey])

  const handlePublishLater = useCallback(() => {
    setSavedForLater(true)
    setPhase('setup')
  }, [])

  const handleOpenSavedPreview = useCallback(async () => {
    if (!genId) return
    try {
      const data: GenData = await kidsApi.poll(genId)
      setGenData(data)
      setSavedForLater(false)
      setPhase(data.status === 'published' ? 'done' : 'publish_form')
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Could not open the saved preview'))
    }
  }, [genId])

  const handleOpenGeneration = useCallback(async (generationId: string) => {
    try {
      const data: GenData = await kidsApi.poll(generationId)
      setGenId(generationId)
      setGenData(data)
      setSavedForLater(false)
      setPhase(data.status === 'published' ? 'done' : 'publish_form')
      if (animationStorageKey) window.localStorage.setItem(animationStorageKey, generationId)
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Could not open this animation'))
    }
  }, [animationStorageKey])

  const handleResume = useCallback(async () => {
    if (!genId) return
    try {
      const result = await kidsApi.resume(genId)
      setGenData(result.generation)
      setPhase('review')
      setError(null)
    } catch (e) {
      setError(apiErrorMessage(e, 'Could not restore this animation'))
    }
  }, [genId])

  // ── Handlers - Characters ──────────────────────────────────────────────────
  const handleSaveChar = useCallback(async (data: any) => {
    const isNew = !(editChar as CharProfile)?.id
    setCharSaving(true)
    try {
      if (isNew) {
        await characterApi.create({
          channelSlug: charChannel,
          profileName: data.profile_name,
          characterLock: data.character_lock,
          styleLock: data.style_lock,
          worldLock: data.world_lock,
          continuityNotes: data.continuity_notes,
          voiceAssignments: data.voice_id
            ? { [data.profile_name]: data.voice_id }
            : {},
          imageDataUrl: data.image_data_url,
          klingVoiceId: data.kling_voice_id,
        })
      } else {
        const previous = editChar as CharProfile
        const ttsUnchanged = data.profile_name === previous.profile_name
          && data.voice_id === (previous.voice_assignments?.[previous.profile_name] ?? '')
        await characterApi.update((editChar as CharProfile).id, {
          profileName: data.profile_name,
          characterLock: data.character_lock,
          styleLock: data.style_lock,
          worldLock: data.world_lock,
          continuityNotes: data.continuity_notes,
          voiceAssignments: ttsUnchanged ? undefined : data.voice_id
            ? { [data.profile_name]: data.voice_id }
            : {},
          imageDataUrl: data.image_data_url,
          klingVoiceId: data.kling_voice_id,
        })
      }
      refetchChars()
      setShowEditPanel(false)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setCharSaving(false)
    }
  }, [editChar, charChannel, refetchChars])

  const handleToggleActive = useCallback(async (profile: CharProfile) => {
    try {
      await characterApi.activate(profile.id, charChannel, !profile.is_active)
      refetchChars()
    } catch (e: any) {
      setError(e.message)
    }
  }, [charChannel, refetchChars])

  const handleDeleteChar = useCallback(async (profile: CharProfile) => {
    if (!window.confirm(`Delete "${profile.profile_name}"?`)) return
    try {
      await characterApi.delete(profile.id)
      refetchChars()
      if ((editChar as CharProfile)?.id === profile.id) setShowEditPanel(false)
    } catch (e: any) {
      setError(e.message)
    }
  }, [editChar, refetchChars])

  const handleGenerateImage = useCallback(async (characterLock: string, styleLock: string) => {
    setCharGeneratingImage(true)
    try {
      const res = await characterApi.generateImage({
        characterLock,
        styleLock,
        characterName: (editChar as CharProfile)?.profile_name,
        profileId: (editChar as CharProfile)?.id,
      })
      if (res.image_data_url && (editChar as CharProfile)?.id) {
        await characterApi.update((editChar as CharProfile).id, { imageDataUrl: res.image_data_url })
        refetchChars()
      }
      return res.image_data_url ?? null
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Could not generate the character image'))
      return null
    } finally {
      setCharGeneratingImage(false)
    }
  }, [editChar, refetchChars])

  const handleAnalyzeImage = useCallback(async (imageDataUrl: string, characterName: string) => {
    setCharAnalyzingImage(true)
    try {
      const result = await characterApi.analyzeReferenceImage({
        imageDataUrl,
        characterName,
      })
      return result.locks ?? null
    } catch (e) {
      setError(apiErrorMessage(e, 'Could not analyze this reference image'))
      return null
    } finally {
      setCharAnalyzingImage(false)
    }
  }, [])

  const handleAIGenerate = useCallback(async (params: any) => {
    setAIGenerating(true)
    try {
      const res = await characterApi.generateWithClaude({
        characterName: params.characterName,
        characterDescription: params.characterDescription,
        storyContext: params.storyContext,
        age: params.age,
        personality: params.personality,
      })
      // Pre-fill the edit panel with AI-generated values
      const generated = res.profile ?? res.locks ?? res
      setEditChar({
        id: 0,
        channel_slug: charChannel,
        profile_name: params.characterName,
        character_lock: generated.character_lock ?? '',
        style_lock: generated.style_lock ?? '',
        world_lock: generated.world_lock ?? '',
        continuity_notes: generated.continuity_notes ?? '',
      } as CharProfile)
      setShowEditPanel(true)
      setShowAIModal(false)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setAIGenerating(false)
    }
  }, [charChannel])

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="px-4 md:px-6 flex flex-col h-full bg-[#FAFAFA]">

      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="flex-shrink-0 bg-white border-b border-[#E5E5E5] px-4 md:px-5 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-md bg-[#F5F5F5] border border-[#E5E5E5] flex items-center justify-center">
              <Sparkles size={13} strokeWidth={1.5} className="text-[#525252]" />
            </div>
            <div>
              <h1 className="text-[14px] font-semibold text-[#0A0A0A]">Kids Studio</h1>
              <p className="text-[11px] text-[#A3A3A3]">              Animated video pipeline - Kling + voice, music & AI</p>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex self-start gap-1 p-1 bg-[#F5F5F5] rounded-md">
            {(['video', 'characters'] as PageTab[]).map(t => (
              <button
                key={t}
                onClick={() => {
                  if (t === 'video' && tab === 'video') handleReset()
                  setTab(t)
                }}
                className={cn(
                  'h-7 px-3 text-[12px] font-medium rounded transition-colors',
                  tab === t ? 'bg-white text-[#0A0A0A] shadow-sm' : 'text-[#A3A3A3] hover:text-[#525252]',
                )}
              >
                {t === 'video' ? 'New Video' : 'Characters'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {usageData?.plan === 'free' && (
        <div className="flex-shrink-0 flex items-center justify-between gap-3 px-5 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] text-[12px] text-[#B45309]">
          <span className="flex items-center gap-2">
            <Lock size={12} strokeWidth={1.5} />
            Animated episodes are not included in the Free plan. Upgrade to Own Keys (with your own Kling or MiniMax key) or any credit plan.
          </span>
          <Link to="/app/billing" className="font-medium underline hover:opacity-80 whitespace-nowrap">See plans</Link>
        </div>
      )}

      {/* ── Content ─────────────────────────────────────────────────────── */}
      {tab === 'video' ? (
        <div className="flex-1 overflow-auto p-5">
          {/* Wizard card */}
          <div className="max-w-2xl mx-auto">
            <StepNav phase={phase} />

            <div className="bg-white border border-[#E5E5E5] rounded-xl p-5">
              {error && phase === 'setup' && (
                <div className="flex items-start gap-2 mb-4 px-3 py-2.5 bg-red-50 border border-red-100 rounded-md">
                  <AlertCircle size={12} strokeWidth={1.5} className="text-red-500 mt-0.5 flex-shrink-0" />
                  <p className="text-[11px] text-red-700">{error}</p>
                  {genId && (
                    <button
                      type="button"
                      onClick={handleResume}
                      className="ml-auto shrink-0 underline font-medium"
                    >
                      Restore animation
                    </button>
                  )}
                </div>
              )}

              {phase === 'setup' && (
                <>
                  {(recentGenerations?.generations?.length ?? 0) > 0 && (
                    <div className="mb-4 rounded-md border border-[#E5E5E5] bg-[#FAFAFA] p-3">
                      <p className="text-[11px] font-medium text-[#525252] mb-2">
                        Completed videos · change audio or publish
                      </p>
                      <div className="space-y-1.5">
                        {recentGenerations?.generations.map(generation => (
                          <button
                            key={generation.gen_id}
                            type="button"
                            onClick={() => void handleOpenGeneration(generation.gen_id)}
                            className="w-full flex items-center justify-between gap-3 rounded border border-[#E5E5E5] bg-white px-3 py-2 text-left hover:border-[#A3A3A3]"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[11px] font-medium text-[#0A0A0A]">
                                {generation.title || `Animation ${generation.gen_id}`}
                              </span>
                              <span className="block text-[10px] text-[#737373]">
                                Open preview and audio versions
                              </span>
                            </span>
                            <span className="shrink-0 text-[10px] font-medium text-[#525252]">
                              Change audio
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {savedForLater && genData && (
                    <div className="flex items-center justify-between gap-3 mb-4 px-3 py-2.5 bg-[#F5F5F5] border border-[#E5E5E5] rounded-md">
                      <p className="text-[11px] text-[#525252]">
                        <strong className="text-[#0A0A0A]">{genData.title ?? 'Your animation'}</strong> is saved privately and ready to publish later.
                      </p>
                      <button
                        type="button"
                        onClick={handleOpenSavedPreview}
                        className="shrink-0 text-[11px] font-medium underline text-[#0A0A0A]"
                      >
                        Open preview
                      </button>
                    </div>
                  )}
                  <SetupForm
                    channels={channels}
                    onSubmit={handleGenerate}
                    loading={false}
                    readiness={providerReadiness}
                    checkingProvider={checkingProvider}
                    onCheckProvider={() => void checkProvider(true)}
                  />
                </>
              )}

              {phase === 'gen_loading' && (
                <LoadingCard
                  message={genData?.message ?? 'AI is writing the script and animation plan…'}
                  onCancel={handleReset}
                />
              )}

              {phase === 'review' && genData && (
                <ReviewCard
                  genData={genData}
                  genId={genId ?? ''}
                  onApprove={handleApprove}
                  onBack={handleReset}
                  approving={approving}
                  creditsRemaining={creditsRemaining}
                  creditsCost={episodeCost}
                  coverage={coverage}
                  onCoverageChange={setCoverage}
                  resolution={resolution}
                  onResolutionChange={setResolution}
                  quote={quote}
                />
              )}

              {phase === 'media_loading' && genData && (
                <MediaProgressCard genData={genData} />
              )}

              {phase === 'publish_form' && genData && (
                <PublishForm
                  genData={genData}
                  genId={genId ?? ''}
                  channels={channels}
                  onPublish={handlePublish}
                  onPublishLater={handlePublishLater}
                  onAudioRemixed={data => {
                    setGenData(data)
                    setError(null)
                  }}
                  publishing={publishing}
                />
              )}

              {phase === 'publishing' && (
                <LoadingCard message="Uploading to YouTube…" />
              )}

              {phase === 'done' && genData && (
                <SuccessCard genData={genData} onNew={handleReset} onReviewAudio={() => setPhase('publish_form')} />
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ── Characters Tab ────────────────────────────────────────────── */
        <div className="flex flex-1 overflow-hidden">
          {/* Left: grid */}
          <div className="flex-1 overflow-auto p-5">
            {/* Controls */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter characters by channel"
                  value={charChannel}
                  onChange={e => setCharChannel(e.target.value)}
                  className="h-8 pl-2 pr-6 text-[12px] text-[#525252] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]"
                >
                  {channels.map(c => <option key={c.slug} value={c.slug}>{c.name ?? c.slug}</option>)}
                </select>
                <span className="text-[11px] text-[#A3A3A3]">{profiles.length} character{profiles.length !== 1 ? 's' : ''}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowAIModal(true)}
                  disabled={!charChannel}
                  className="flex items-center gap-1.5 h-8 px-3 border border-[#E5E5E5] bg-white text-[12px] text-[#525252] rounded hover:border-[#D4D4D4] transition-colors"
                >
                  <Wand2 size={12} strokeWidth={1.5} /> AI Generate
                </button>
                <button
                  onClick={() => {
                    setEditChar({ id: 0, channel_slug: charChannel, profile_name: '' } as CharProfile)
                    setShowEditPanel(true)
                  }}
                  disabled={!charChannel}
                  className="flex items-center gap-1.5 h-8 px-3 bg-[#0A0A0A] text-white text-[12px] rounded hover:bg-[#262626] transition-colors"
                >
                  <Plus size={12} strokeWidth={1.5} /> New Character
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 mb-3 px-3 py-2 bg-red-50 border border-red-100 rounded text-[11px] text-red-700">
                <AlertCircle size={11} strokeWidth={1.5} className="flex-shrink-0" />
                {error}
                <button onClick={() => setError(null)} className="ml-auto"><X size={11} /></button>
              </div>
            )}

            {/* Grid */}
            {profiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3">
                <div className="w-12 h-12 rounded-full bg-[#F5F5F5] flex items-center justify-center">
                  <User size={20} strokeWidth={1} className="text-[#D4D4D4]" />
                </div>
                <p className="text-[13px] text-[#525252]">No characters yet</p>
                <p className="text-[11px] text-[#A3A3A3]">Create characters to maintain visual consistency across videos</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {profiles.map(p => (
                  <CharCard
                    key={p.id}
                    profile={p}
                    isActive={p.is_active ?? false}
                    onEdit={() => { setEditChar(p); setShowEditPanel(true) }}
                    onToggleActive={() => handleToggleActive(p)}
                    onDelete={() => handleDeleteChar(p)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Right: edit panel */}
          {showEditPanel && (
            <CharEditPanel
              profile={editChar as CharProfile}
              onSave={handleSaveChar}
              onClose={() => setShowEditPanel(false)}
              onGenerateImage={handleGenerateImage}
              onAnalyzeImage={handleAnalyzeImage}
              saving={charSaving}
              generatingImage={charGeneratingImage}
              analyzingImage={charAnalyzingImage}
            />
          )}
        </div>
      )}

      {/* AI Generate Modal */}
      {showAIModal && (
        <AIGenerateModal
          onGenerate={handleAIGenerate}
          onClose={() => setShowAIModal(false)}
          loading={aiGenerating}
        />
      )}
    </div>
  )
}
