import React, { useState, useEffect, useCallback, useRef } from 'react'
import { FrameCover } from '@components/studio/FrameCover'
import { CaptionWaveform, useCaptionWaveform } from '@components/studio/CaptionWaveform'
import { suggestCaptionTiming, suggestTimingFromTranscript, type CaptionTimingSuggestion } from '@lib/captionTimingSuggestions'
import { isAxiosError } from 'axios'
import { Link, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Sparkles, ChevronRight, Loader2, Check, X, Plus, Trash2, Lock,
  ExternalLink, AlertCircle, Music2, Mic, User, Image, Download,
  ChevronDown, ChevronUp, Wand2, Play,
} from 'lucide-react'
import {
  kidsApi, characterApi, channelsApi, billingApi, voiceApi, settingsApi, studioApi,
  type AnimationProviderReadiness, type AnimationQualityReport, type SceneCorrection, type SeriesCard, type SeriesCardContent, type SavedPortrait, type CropPosition, type PortraitSettings, type PortraitPublishForm, type PortraitPublication, type SavedChorus, type CaptionTimingVersion,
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
  character_profile?: CharProfile | CharProfile[]
  series_card?: SeriesCard
  episode_setting?: string
  series_card_versions?: Record<string, SeriesCard[]>
  character_profile_name?: string
  character_profile_names?: string[]
  quality_report?: AnimationQualityReport
  channel?: string
  audio_mode?: string
  purpose?: string
  style?: string
  caption_versions?: Record<string, CaptionTimingVersion>
  chorus_versions?: Record<string, SavedChorus>
  correction_notes?: Record<string, SceneCorrection>
  correction_of?: string
  chorus_repeat_of?: string
  approved_cut?: string
  story_summaries?: Record<string, { revision: number; text: string }>
  story_history?: { episode: number; title: string; text: string }[]
  episode_number?: number
  locked_lyrics?: string
  aspect_ratio?: string
  target_duration_seconds?: number
  visibility?: 'private' | 'unlisted' | 'public'
  cover_delivery?: { ok?: boolean; detail?: string; message?: string }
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
  performance_note?: string
  performance_type?: string
  visible_cast?: string[]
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
  { label: 'Review storyboard', phases: ['gen_loading', 'review'] },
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

const RHYME_VERSES: Record<string, string> = {
  'Twinkle, Twinkle, Little Star': `Twinkle, twinkle, little star,
How I wonder what you are!
Up above the world so high,
Like a diamond in the sky.
Twinkle, twinkle, little star,
How I wonder what you are!`,
  'Baa, Baa, Black Sheep': `Baa, baa, black sheep, have you any wool?
Yes sir, yes sir, three bags full.
One for the master,
And one for the dame,
And one for the little boy
Who lives down the lane.`,
}

function CastVoiceAuditions({cast, audioMode, onEdit}: {
  cast: CharProfile[]
  audioMode: string
  onEdit: (profile: CharProfile) => void
}) {
  const owner = useAuthStore(state => state.user?.id)
  const native = audioMode === 'native'
  const voices = useQuery({queryKey: ['kids-kling-voices', owner],
    enabled: native && !!owner && cast.some(profile => profile.kling_voice_id),
    queryFn: characterApi.klingVoices, retry: false})
  if (!cast.length) return null
  if (audioMode === 'music') return <p className="text-xs">The cast appears on screen. Audio comes from the song soundtrack.</p>
  if (audioMode === 'voice') return <p className="text-xs">One narrator speaks across the scenes.</p>

  return <div aria-label="Cast voices" className="space-y-2 text-xs">
    {cast.map(profile => {
      const id = native ? profile.kling_voice_id : profile.voice_assignments?.[profile.profile_name]
      const voice = native && id ? voices.data?.find(item => item.voice_id === id) : undefined
      return <div key={profile.id} className="space-y-1 rounded-md border p-2">
        <p><strong>{profile.profile_name}</strong> · {native ? 'Kling voice' : 'Dialogue voice'}</p>
        <button type="button" className="underline" onClick={() => onEdit(profile)}>
          {id ? voice?.name || (native ? 'Saved Kling voice' : id) : 'Choose voice'}
          <span className="sr-only"> for {profile.profile_name}</span>
        </button>
        {voice?.preview_url && <audio controls preload="none" src={voice.preview_url}
          aria-label={`Voice preview for ${profile.profile_name}`} className="w-full" />}
        {native && id && voices.isSuccess && !voice?.preview_url && <p>No sample available.</p>}
      </div>
    })}
    {native && voices.isFetching && <p role="status">Loading voice samples…</p>}
    {native && voices.isError && <p role="alert">Could not load voice samples.{' '}
      <button type="button" className="underline" onClick={() => void voices.refetch()}>Retry</button>
    </p>}
  </div>
}

function SetupForm({
  channels,
  onSubmit,
  onAddCharacter,
  onEditCharacter,
  onOpenEpisode,
  loading,
  readiness,
  checkingProvider,
  onCheckProvider,
}: {
  channels: any[]
  onSubmit: (form: SetupValues) => void
  onEditCharacter: (channel: string, profile: CharProfile) => void
  onOpenEpisode: (id: string, continueSeries?: boolean) => Promise<void>
  onAddCharacter: (channel: string) => void
  loading: boolean
  readiness?: AnimationProviderReadiness
  checkingProvider: boolean
  onCheckProvider: () => void
}) {
  const location = useLocation()
  const handoff = location.state?.widescreenBrief
  const ownerId = useAuthStore(state => state.user?.id)
  const draftStorage = `vidora.kids.brief.${ownerId}.${handoff ? location.key : 'new'}`
  const [form, setForm] = useState<SetupValues>(() => {
    const initial: SetupValues = {
      title: handoff?.title ?? '', style: 'bright kids-friendly animation',
      lyricChoice: '', lyrics: '', aspectRatio: '16:9', purpose: 'movie', tempoBpm: 96,
      outline: handoff?.outline ?? '', channel: handoff?.channel ?? '', audioMode: 'native', targetDuration: 20,
    }
    try { return { ...initial, ...JSON.parse(localStorage.getItem(draftStorage) || '{}') } }
    catch { return initial }
  })
  const [saveError, setSaveError] = useState(false)
  useEffect(() => {
    if (!ownerId) return
    try {
      localStorage.setItem(draftStorage, JSON.stringify(form))
      setSaveError(false)
    } catch { setSaveError(true) }
  }, [ownerId, draftStorage, form])

  const exactLyrics = form.purpose === 'rhyme' && Boolean(form.lyricChoice)
  const lines = form.lyrics.split(/\r?\n/).filter(line => line.trim())
  const validLyrics = !exactLyrics || (lines.length >= 2 && lines.length <= 36 &&
    lines.every(line => line.trim().split(/\s+/).length <= 14))

  const set = (k: keyof SetupValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))

  useEffect(() => {
    if (!channels.length || channels.some(channel => channel.slug === form.channel)) return
    const preferred = channels.find(channel => channel.is_default) ?? channels[0]
    if (preferred?.slug) setForm(current => ({ ...current, channel: preferred.slug }))
  }, [channels, form.channel])

  const castQuery = useQuery<CharProfile[]>({
    queryKey: ['character-profiles', ownerId, form.channel],
    queryFn: () => characterApi.list(form.channel),
    enabled: !!ownerId && channels.some(channel => channel.slug === form.channel),
  })
  const activeCast = (castQuery.data ?? []).filter(profile => profile.is_active)

  const titleInput = useRef<HTMLInputElement>(null)
  function chooseProduction(purpose: SetupValues['purpose']) {
    setForm(current => current.purpose === purpose ? current : {...current, purpose, audioMode: 'native'})
    titleInput.current?.focus()
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Production type" className="grid gap-3 sm:grid-cols-2">
        {([
          {purpose: 'rhyme', label: 'Create a song', icon: Music2, description: 'Use a known rhyme or write an original sing-along.'},
          {purpose: 'movie', label: 'Start a movie', icon: Play, description: 'Tell a story with your characters.'},
        ] as const).map(choice => <button key={choice.purpose} type="button" aria-pressed={form.purpose === choice.purpose}
          aria-label={choice.label} onClick={() => chooseProduction(choice.purpose)}
          className={cn('flex min-w-0 items-start gap-3 rounded-lg border p-3 text-left hover:border-neutral-700',
            form.purpose === choice.purpose ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-200 bg-white')}>
          <choice.icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            <span className="block text-sm font-semibold">{choice.label}</span>
            <span className="mt-0.5 block text-xs text-neutral-600">{choice.description}</span>
          </span>
        </button>)}
      </div>
      <StorySeriesLibrary onOpen={onOpenEpisode} />
      <div className="grid grid-cols-2 gap-4">
        {/* Title */}
        <div className="col-span-2">
          <label htmlFor="kids-video-title" className="block text-[11px] font-medium text-[#525252] mb-1">
            Video title <span className="text-red-500">*</span>
          </label>
          <input
            ref={titleInput}
            id="kids-video-title"
            type="text"
            value={form.title}
            onChange={set('title')}
            placeholder={form.purpose === 'movie' ? 'e.g. First day at school' : 'e.g. Wheels on the Bus'}
            className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder-[#A3A3A3]"
          />
        </div>

        {/* Channel */}
        <div className="col-span-2 sm:col-span-1">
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
          {form.channel && <div className="mt-2 space-y-2">
            {activeCast.some(profile => profile.image_data_url) && <div aria-hidden="true" className="flex flex-wrap gap-1">
              {activeCast.filter(profile => profile.image_data_url).map(profile => <img key={profile.id}
                src={profile.image_data_url} alt="" className="h-8 w-8 rounded-md border object-cover" />)}
            </div>}
            <p className="text-xs text-neutral-600">
              {castQuery.isError
                ? `Could not load character profiles: ${apiErrorMessage(castQuery.error, 'Try again.')}`
                : castQuery.isPending
                  ? 'Loading channel characters…'
                  : activeCast.length
                    ? `Active cast: ${activeCast.map(profile => profile.profile_name).join(', ')}.`
                    : 'No active characters on this channel.'}
            </p>
            <CastVoiceAuditions cast={activeCast} audioMode={form.audioMode} onEdit={profile => onEditCharacter(form.channel, profile)} />
            <button type="button" className="text-xs underline" onClick={() => onAddCharacter(form.channel)}>Add character to cast</button>
          </div>}
        </div>

        <label className="col-span-2 text-sm">Video format
          <select value={form.aspectRatio} onChange={set('aspectRatio')} className="block border rounded p-2">
            <option value="16:9">Widescreen · 16:9</option>
            <option value="9:16">Vertical · 9:16</option>
          </select>
        </label>
        {form.purpose === 'rhyme' && <div className="col-span-2 space-y-2 text-sm">
          <label>Song lyrics<select className="block border rounded p-2" value={form.lyricChoice}
            onChange={event => {
              const choice = event.target.value
              setForm(previous => ({ ...previous, lyricChoice: choice, lyrics: RHYME_VERSES[choice] ?? '',
                audioMode: choice ? 'native' : previous.audioMode,
                title: previous.title || (RHYME_VERSES[choice] ? choice : '') }))
            }}>
            <option value="">Write an original song</option>
            {Object.keys(RHYME_VERSES).map(title => <option key={title}>{title}</option>)}
            <option value="custom">Paste my lyrics</option>
          </select></label>
          {exactLyrics && <label className="block">Confirm the words to sing
            <textarea value={form.lyrics} maxLength={6000} onChange={set('lyrics')} rows={6}
              className="block w-full rounded border p-2" />
            <span className="text-xs">One five-second shot per line. Use 2–36 lines of up to 14 words each. Generating locks these lyrics.</span>
          </label>}
        </div>}
        {/* Outline */}
        <div className="col-span-2">
          <label htmlFor="kids-outline" className="block text-[11px] font-medium text-[#525252] mb-1">
            {form.purpose === 'movie' ? 'What happens in this episode?' : 'What happens during the song?'} <span className="text-[#A3A3A3] font-normal">(optional)</span>
          </label>
          <textarea
            id="kids-outline"
            value={form.outline}
            onChange={set('outline')}
            rows={2}
            placeholder={form.purpose === 'movie' ? 'Ayra hands a red kite to Arham. He untangles the string and returns it.' : 'One chorus about five ducks, with one counting gesture per line.'}
            className="w-full px-3 py-2 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder-[#A3A3A3] resize-none"
          />
        </div>

        <div className="col-span-2">
          {exactLyrics ? <p className="text-sm">Song length · {lines.length * 5} seconds</p> : <>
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
            {form.purpose === 'movie' ? 'Try a short scene to check the cast and dialogue.' : 'Try a short verse to check the singing and timing.'}
          </p></>}
        </div>
      </div>

      <details className="space-y-3 rounded-md border bg-neutral-50 p-3 text-sm">
        <summary className="cursor-pointer font-medium">Render settings</summary>
        <ProviderReadinessCard readiness={readiness} checking={checkingProvider} onCheck={onCheckProvider} />
        <div className="grid grid-cols-2 gap-3">
          {/* Style */}
          <div className="col-span-2">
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

          {form.purpose === 'rhyme' && <label className="text-sm">Song tempo (BPM)
            <input type="number" min={50} max={180} value={form.tempoBpm} className="block border rounded p-2"
              onChange={event => setForm(current => ({ ...current, tempoBpm: Number(event.target.value) }))}
              onBlur={() => setForm(current => ({ ...current, tempoBpm: Math.min(180, Math.max(50, current.tempoBpm || 96)) }))} />
          </label>}
          {/* Audio mode */}
          <div className="col-span-2">
            <label className="block text-[11px] font-medium text-[#525252] mb-1">Audio type</label>
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                { value: 'native', icon: Sparkles, label: 'Kling sound', desc: 'Default: original singing, voices and lip movements; no repeated clips' },
                { value: 'music', icon: Music2, label: 'Song / Music', desc: 'Create a soundtrack, then compare versions after preview' },
                { value: 'voice', icon: Mic,    label: 'Narrator', desc: 'One scene-locked voice across the story' },
                { value: 'dialogue', icon: User, label: 'Character dialogue', desc: 'Replace Kling sound using saved TTS character voice IDs' },
              ].map(opt => (
                <button
                  key={opt.value}
                  disabled={exactLyrics && opt.value !== 'native'}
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
        </div>
      </details>

      {readiness?.ready === false && <p role="status" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {readiness.action || readiness.message || 'Check the animation provider in Render settings before generating.'}
      </p>}
      <div className="flex items-center justify-between pt-1">
        <p className="text-[11px] text-[#A3A3A3]">
          {saveError && <span role="alert" className="block text-red-700">This browser could not save the brief.</span>}
          AI will generate {exactLyrics ? lines.length : form.targetDuration / 5} exact 5-second animation scenes
        </p>
        <button
          onClick={() => form.title.trim() && onSubmit(form)}
          disabled={loading || !validLyrics || !form.title.trim() || readiness?.ready === false}
          className="flex items-center gap-2 h-9 px-5 bg-[#0A0A0A] text-white text-[13px] font-medium rounded-md hover:bg-[#262626] disabled:opacity-40 transition-colors"
        >
          {loading
            ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
            : <Sparkles size={13} strokeWidth={1.5} />
          }
          Create storyboard
        </button>
      </div>
    </div>
  )
}

interface SetupValues {
  lyricChoice: string
  lyrics: string
  aspectRatio: '16:9' | '9:16'
  purpose: string
  tempoBpm: number
  title: string
  style: string
  outline: string
  channel: string
  audioMode: string
  targetDuration: number
}

type PreviewRange = {start: number; end: number}
type CaptionCue = PreviewRange & {text: string}

function captionTimestamp(seconds: number) {
  return new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23)
}

function renderedStoryboardScenes(data: GenData) {
  const segments = data.kling_prompt?.segments ?? []
  const indices = data.result?.animation?.scene_indices as number[] | undefined
  return Array.isArray(indices) ? indices.map(index => segments[index]).filter(Boolean) : segments
}

type PlayPreviewRange = (range: PreviewRange, plays?: number) => Promise<void>

function usePreviewRangePlayback(player: React.RefObject<HTMLVideoElement | null>, previewUrl: string | null): PlayPreviewRange {
  const phrase = useRef<(PreviewRange & {plays: number}) | null>(null)
  useEffect(() => {
    const media = player.current
    if (!previewUrl || !media) return
    const stopAtEnd = () => {
      const current = phrase.current
      if (!current || (!media.ended && media.currentTime < current.end)) return
      if (current.plays > 1) {
        current.plays--
        media.currentTime = current.start
        if (media.paused) void media.play().catch(() => { phrase.current = null })
        return
      }
      phrase.current = null
      media.pause()
      media.currentTime = Math.min(media.duration, current.end)
    }
    media.addEventListener('timeupdate', stopAtEnd)
    media.addEventListener('ended', stopAtEnd)
    return () => {
      media.removeEventListener('timeupdate', stopAtEnd)
      media.removeEventListener('ended', stopAtEnd)
    }
  }, [player, previewUrl])

  return async (range: PreviewRange, plays = 1) => {
    const media = player.current
    if (!media) return
    const activeRange = {...range, plays}
    media.currentTime = range.start
    phrase.current = activeRange
    try {
      await media.play()
    } catch (error) {
      if (phrase.current === activeRange) phrase.current = null
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
  }
}

function CaptionEditor({ genId, data, duration, player, previewUrl, onPlayRange, onSave, onKeepChorus, onRepeat, onMakeClip, onFixMoment }: {
  genId: string; data: GenData; duration: number; player: React.RefObject<HTMLVideoElement | null>
  previewUrl: string
  onPlayRange: PlayPreviewRange
  onSave: (version: CaptionTimingVersion) => void
  onKeepChorus: (chorus: SavedChorus) => void
  onRepeat: (id: string, time?: number) => void
  onMakeClip?: (range: PreviewRange) => void
  onFixMoment?: (time: number) => void
}) {
  const source = data.result?.video?.path
  const saved = data.caption_versions?.[source]
  const scenes = renderedStoryboardScenes(data)
  const [cues, setCues] = useState<CaptionCue[]>(() => {
    if (saved) return saved.cues
    let time = 0
    return scenes.map((scene, i) => {
      const start = time
      time = Math.min(duration, time + (scene.duration_seconds || 5))
      return { start, end: i === scenes.length - 1 ? duration : time, text: scene.narration }
    })
  })
  const [lyricMismatches, setLyricMismatches] = useState(saved?.lyric_mismatches ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(!saved)
  const [vttUrl, setVttUrl] = useState('')
  const [waveformRequested, setWaveformRequested] = useState(false)
  const [timingLine, setTimingLine] = useState<{index: number; start: number; end: number}>()
  const waveform = useCaptionWaveform(previewUrl, waveformRequested)
  const [analyzingTiming, setAnalyzingTiming] = useState(false)
  const [importingTiming, setImportingTiming] = useState(false)
  const [recognizingVocals, setRecognizingVocals] = useState(false)
  const [recognitionError, setRecognitionError] = useState('')
  const [timingReview, setTimingReview] = useState<{base: CaptionCue[]; suggestions: CaptionTimingSuggestion[]; selected: number[]}>()
  const currentReview = timingReview?.base === cues ? timingReview : undefined

  async function recognizeVocals() {
    setRecognitionError('')
    setTimingReview(undefined)
    setRecognizingVocals(true)
    try {
      const transcript = await kidsApi.captionTranscript(genId, source)
      const suggestions = suggestTimingFromTranscript(transcript, duration, cues)
      setTimingReview({base: cues, suggestions, selected: suggestions.map(item => item.index)})
    } catch (e) {
      setRecognitionError(apiErrorMessage(e, 'Automatic word timing could not match this recording.'))
    } finally { setRecognizingVocals(false) }
  }

  async function importTimedWords(file?: File) {
    if (!file) return
    setError('')
    setTimingReview(undefined)
    setImportingTiming(true)
    try {
      if (file.size > 1_000_000) throw new Error('File is too large')
      const suggestions = suggestTimingFromTranscript(JSON.parse(await file.text()), duration, cues)
      setTimingReview({base: cues, suggestions, selected: suggestions.map(item => item.index)})
    } catch {
      setError('Choose a JSON file up to 1 MB with ordered word timestamps from this cut.')
    } finally { setImportingTiming(false) }
  }

  useEffect(() => {
    if (!analyzingTiming || !waveform) return
    if (waveform.waveform) {
      const suggestions = suggestCaptionTiming(waveform.waveform, duration, cues)
      setTimingReview({base: cues, suggestions, selected: suggestions.map(item => item.index)})
    }
    setAnalyzingTiming(false)
  }, [analyzingTiming, waveform, duration, cues])

  function applySuggestedTiming() {
    if (!currentReview?.selected.length) return
    const accepted = new Map(currentReview.suggestions
      .filter(item => currentReview.selected.includes(item.index))
      .map(item => [item.index, item]))
    setCues(current => current.map((cue, index) => {
      const timing = accepted.get(index)
      return timing ? {...cue, start: timing.start, end: timing.end} : cue
    }))
    setDirty(true)
    setTimingReview(undefined)
  }

  const kept = data.chorus_versions?.[source]
  const [firstLine, setFirstLine] = useState(kept?.first_line ?? 1)
  const [lastLine, setLastLine] = useState(kept?.last_line ?? cues.length)
  async function playPhrase(range: PreviewRange, plays = 1) {
    setError('')
    try { await onPlayRange(range, plays) }
    catch { setError('Could not play this phrase.') }
  }

  useEffect(() => {
    if (!saved) { setVttUrl(''); return }
    const body = saved.cues.map(cue => {
      const text = cue.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      return `${captionTimestamp(cue.start)} --> ${captionTimestamp(cue.end)}\n${text}\n`
    }).join('\n')
    const url = URL.createObjectURL(new Blob(['WEBVTT\n\n', body], {type:'text/vtt'}))
    setVttUrl(url)
    const track = document.createElement('track')
    track.kind = 'captions'
    track.label = 'Approved words'
    track.src = url
    player.current?.appendChild(track)
    track.track.mode = 'showing'
    return () => { track.remove(); URL.revokeObjectURL(url) }
  }, [saved, player])
  const update = (index: number, field: 'start' | 'end', value: number) => {
    setCues(current => current.map((cue, i) => i === index ? {...cue, [field]: value} : cue))
    setDirty(true)
  }
  function adjustTiming(index: number, cue: CaptionCue) {
    if (timingLine?.index === index) {
      setTimingLine(undefined)
      return
    }
    setWaveformRequested(true)
    setTimingLine({index, start: Math.max(0, Math.floor((cue.start - 2) * 1000) / 1000),
      end: Math.min(duration, Math.ceil((cue.end + 2) * 1000) / 1000)})
  }

  function moveTimingMarker(index: number, field: 'start' | 'end', time: number) {
    const cue = cues[index]
    const first = cues[index - 1]?.end ?? 0
    const last = Math.min(duration, cues[index + 1]?.start ?? duration)
    // Keep neighboring phrases untouched and leave at least one millisecond for this cue.
    const min = field === 'start' ? first : cue.start + 0.001
    const max = field === 'start' ? cue.end - 0.001 : last
    if (min <= max) {
      const bounded = Math.max(min, Math.min(max, time))
      if (bounded !== cue[field]) update(index, field, bounded)
    }
  }

  async function save() {
    setBusy(true); setError('')
    try {
      const version = await kidsApi.captionTiming(genId, source, saved?.revision ?? 0,
        cues.map(({start, end}) => ({start, end})), data.locked_lyrics ? lyricMismatches : undefined)
      setDirty(false)
      onSave(version)
    } catch (e) { setError(apiErrorMessage(e, 'Could not save caption timing.')) }
    finally { setBusy(false) }
  }
  async function keepChorus() {
    if (!saved || dirty || busy) return
    setBusy(true)
    setError('')
    try {
      const chorus = await kidsApi.keepChorus(genId, source, saved.revision, firstLine, lastLine)
      onKeepChorus(chorus)
    } catch (e) { setError(apiErrorMessage(e, 'Could not keep this chorus.')) }
    finally { setBusy(false) }
  }
  async function repeatChorus(chorus: SavedChorus) {
    setBusy(true)
    setError('')
    try {
      const result = await kidsApi.repeatChorus(genId, source, chorus)
      onRepeat(result.gen_id, chorus.end)
    } catch (e) { setError(apiErrorMessage(e, 'Could not create the cut with a repeated chorus.')) }
    finally { setBusy(false) }
  }
  if (!cues.length) return null
  const canMakeClip = !!saved && !dirty && !busy
  const keptCurrent = kept && kept.caption_revision === saved?.revision && !dirty
  const selection = cues.slice(firstLine - 1, lastLine)
  const validChorus = selection.length > 0 && lastLine <= cues.length && selection.every(cue => cue.text.trim())
  const sameChorus = keptCurrent && firstLine === kept.first_line && lastLine === kept.last_line
  return <details className="rounded border p-3 text-sm">
    <summary>Time captions to the recording</summary>
    <p className="my-2 text-neutral-600">Play one line at a time. Pause the video where the words begin or end, then use the playhead to set that time.</p>
    {data.purpose === 'rhyme' && data.status === 'media_ready' && <section aria-label="Lyric timing suggestions"
      className="mb-3 space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="font-semibold">Lyric timing suggestions</h3>
        <button type="button" className="underline disabled:opacity-40"
          disabled={busy || analyzingTiming || importingTiming || recognizingVocals || waveform?.unavailable}
          onClick={() => {
            setTimingReview(undefined)
            setAnalyzingTiming(true)
            setWaveformRequested(true)
          }}>Suggest lyric timing</button>
        <button type="button" className="underline disabled:opacity-40"
          disabled={busy || analyzingTiming || importingTiming || recognizingVocals}
          onClick={() => void recognizeVocals()}>{recognizingVocals ? 'Analyzing vocals…' : 'Match sung words'}</button>
      </div>
      <p className="text-xs text-neutral-600">Finds quiet breaks near the current timings. Listen to the suggestions before applying them, especially if the song has a loud backing track.</p>
      {recognitionError && <p role="alert" className="text-sm text-red-700">{recognitionError}</p>}
      <details>
        <summary>Import word timing</summary>
        <p className="my-2 text-xs text-neutral-600">Use a timed transcript from this cut. Choose a JSON file containing a words array with word, start and end for each entry. Times are in seconds. The editor uses exact lyric matches and keeps the original text.</p>
        <label className="block">Timed transcript (JSON)
          <input type="file" accept=".json,application/json" className="block w-full"
            disabled={busy || analyzingTiming || importingTiming || recognizingVocals}
            onChange={event => {
              void importTimedWords(event.target.files?.[0])
              event.target.value = ''
            }} />
        </label>
      </details>
      {analyzingTiming && <p role="status">Analyzing the saved recording…</p>}
      {waveform?.unavailable && <p role="status">Audio analysis is unavailable in this browser. You can adjust the timings manually.</p>}
      {currentReview && (currentReview.suggestions.length > 0 ? <>
        <ul className="space-y-2">
          {currentReview.suggestions.map(item => {
            const cue = cues[item.index]
            return <li key={item.index} className="flex flex-wrap items-center justify-between gap-2 rounded border bg-neutral-50 p-2">
              <label className="flex min-w-0 items-start gap-2">
                <input type="checkbox" className="mt-1 shrink-0" checked={currentReview.selected.includes(item.index)}
                  aria-label={`Use suggested timing for line ${item.index + 1}`}
                  onChange={event => {
                    const checked = event.target.checked
                    setTimingReview({...currentReview, selected: checked ? [...currentReview.selected, item.index] :
                      currentReview.selected.filter(index => index !== item.index)})
                  }} />
                <span className="min-w-0">
                  <span className="block font-medium">{item.index + 1}. {cue.text}</span>
                  <span className="block text-xs tabular-nums text-neutral-600">
                    Current {cue.start.toFixed(2)}–{cue.end.toFixed(2)} s · Suggested {item.start.toFixed(2)}–{item.end.toFixed(2)} s
                  </span>
                </span>
              </label>
              <button type="button" className="text-xs underline"
                aria-label={`Play suggested timing for line ${item.index + 1}`}
                onClick={() => void playPhrase(item)}>Play suggestion</button>
            </li>
          })}
        </ul>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="rounded bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-40"
            disabled={busy || !currentReview.selected.length} onClick={applySuggestedTiming}>Apply selected timings</button>
          <button type="button" className="text-xs underline" onClick={() => setTimingReview(undefined)}>Dismiss suggestions</button>
        </div>
      </> : <p role="status">No clear timing changes found. Use Adjust timing to fine-tune the lines.</p>)}
    </section>}
    {data.purpose === 'rhyme' && <section aria-label="Chorus" className="mb-3 space-y-3 rounded-md border bg-neutral-50 p-3">
      <h3 className="font-semibold">Chorus</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="min-w-0">First line
          <select className="mt-1 block w-full rounded border bg-white p-2" value={firstLine} disabled={busy}
            onChange={event => {
              const line = Number(event.target.value)
              setFirstLine(line)
              setLastLine(previous => Math.max(line, previous))
            }}>
            {cues.map((cue, index) => <option key={index} value={index + 1}>{index + 1}. {cue.text}</option>)}
          </select>
        </label>
        <label className="min-w-0">Last line
          <select className="mt-1 block w-full rounded border bg-white p-2" value={lastLine} disabled={busy}
            onChange={event => setLastLine(Number(event.target.value))}>
            {cues.map((cue, index) => <option key={index} value={index + 1} disabled={index + 1 < firstLine}>{index + 1}. {cue.text}</option>)}
          </select>
        </label>
      </div>
      {keptCurrent && <p role="status">Saved on this recording · Lines {kept.first_line}–{kept.last_line} · {kept.start.toFixed(2)}–{kept.end.toFixed(2)} s</p>}
      {!saved || dirty ? <p className="text-neutral-600">Save caption timing before keeping a chorus.</p>
        : kept && !keptCurrent && <p className="text-neutral-600">Caption timing changed. Keep the chorus again to use the new boundaries.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className="rounded bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-40"
          disabled={!canMakeClip || !validChorus || !!sameChorus} onClick={() => void keepChorus()}>Keep this chorus</button>
        {validChorus && <button type="button" className="underline" disabled={!canMakeClip}
          onClick={() => void playPhrase({start: selection[0].start, end: selection[selection.length - 1].end})}>Play selected lines</button>}
        {keptCurrent && <>
          <button type="button" className="underline" disabled={busy} onClick={() => void playPhrase(kept, 2)}>Play saved chorus twice</button>
          <button type="button" className="underline" disabled={busy || data.status === 'publishing'}
            onClick={() => void repeatChorus(kept)}>Add a repeat to a new private cut</button>
          {onMakeClip && <button type="button" className="underline" disabled={busy}
            onClick={() => onMakeClip(kept)}>Make a reel from this chorus</button>}
        </>}
      </div>
    </section>}
    {onMakeClip && !canMakeClip && <p className="mb-2 text-neutral-600">Save caption timing to make a vertical clip from a line.</p>}
    <div className="space-y-2">
      {cues.map((cue, index) => {
        const scene = scenes[index]
        const plan = data.purpose === 'rhyme' && scenes.length === cues.length &&
          scene?.narration?.trim() === cue.text.trim() ? scene : undefined
        return <div key={index} role="group" aria-label={`Line ${index + 1} · ${cue.text}`}
          className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="font-medium">{cue.text || `Scene ${index + 1}`}</p>
            <button type="button" className="underline disabled:opacity-40"
              aria-label={`Play line ${index + 1}`}
              disabled={cue.start < 0 || cue.end <= cue.start || cue.end > duration}
              onClick={() => void playPhrase(cue)}>Play line</button>
            {data.purpose === 'rhyme' && <button type="button" className="underline"
              aria-expanded={timingLine?.index === index} aria-label={`Adjust timing for line ${index + 1}`}
              onClick={() => adjustTiming(index, cue)}>Adjust timing</button>}
            {onFixMoment && <button type="button" className="underline disabled:opacity-40"
              aria-label={`Fix this moment, line ${index + 1}`}
              disabled={cue.start < 0 || cue.end <= cue.start || cue.end > duration}
              onClick={() => onFixMoment((cue.start + cue.end) / 2)}>Fix this moment</button>}
            {onMakeClip && <button type="button" className="underline disabled:opacity-40"
              aria-label={`Make a reel from this line, line ${index + 1}`}
              disabled={!canMakeClip || !cue.text.trim() || cue.start < 0 || cue.end <= cue.start || cue.end > duration}
              onClick={() => onMakeClip(cue)}>Make a reel from this line</button>}
          </div>
          {plan && (plan.speaker || plan.performance_note || plan.visual_keyword) &&
            <dl className="space-y-1 text-xs text-neutral-700">
              {plan.speaker && <div><dt className="inline font-medium">Planned performer</dt>{' '}
                <dd className="inline">{plan.speaker}</dd></div>}
              {plan.visual_keyword && <div><dt className="inline font-medium">Planned action</dt>{' '}
                <dd className="inline">{plan.visual_keyword}</dd></div>}
              {plan.performance_note && <div><dt className="inline font-medium">Performance cue</dt>{' '}
                <dd className="inline">{plan.performance_note}</dd></div>}
            </dl>}
          {data.locked_lyrics && <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={lyricMismatches.includes(index + 1)} disabled={busy || data.status === 'published'}
              aria-label={`Flag lyric mismatch on line ${index + 1}`}
              onChange={event => {
                const checked = event.target.checked
                setLyricMismatches(current => checked ? [...current, index + 1] : current.filter(line => line !== index + 1))
                setDirty(true)
              }} />
            Flag lyric mismatch
          </label>}
          {timingLine?.index === index && <CaptionWaveform waveform={waveform?.waveform} unavailable={waveform?.unavailable}
            viewStart={timingLine.start} viewEnd={timingLine.end} start={cue.start} end={cue.end}
            player={player} line={index + 1} disabled={busy || data.status === 'published'}
            onChange={(field, value) => moveTimingMarker(index, field, value)} />}
          <fieldset disabled={busy || data.status === 'published'} className="flex flex-wrap gap-3">
            {(['start', 'end'] as const).map(field => <div key={field} className="flex flex-wrap items-center gap-2">
              <label>{field === 'start' ? 'Start' : 'End'}
                <input type="number" step="0.01" min={0} max={duration} value={cue[field]} aria-label={`Line ${index + 1} ${field}`}
                  className="ml-1 w-20 rounded border px-1" onChange={event => update(index, field, Number(event.target.value))} />
              </label>
              <button type="button" className="text-xs underline" aria-label={`Set line ${index + 1} ${field} from playhead`}
                onClick={() => {
                  if (player.current) update(index, field, Math.min(duration, Math.round(player.current.currentTime * 100) / 100))
                }}>Use playhead</button>
            </div>)}
          </fieldset>
        </div>
      })}
      {data.status !== 'published' && <button type="button" disabled={!dirty || busy} className="underline disabled:opacity-40"
        onClick={() => void save()}>Save caption timing</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {vttUrl && <a className="mt-2 block underline" href={vttUrl} download={`${genId}.vtt`}>Download timed captions</a>}
  </details>
}

type PublishChannel = {slug: string; name?: string; is_default?: boolean}
type StudioWorkspace = 'review' | 'sound' | 'clips' | 'series' | 'publish'

const STUDIO_WORKSPACES: {id: StudioWorkspace; label: string; description: string}[] = [
  {id: 'review', label: 'Review', description: 'Picture, sound, captions and corrections'},
  {id: 'sound', label: 'Sound', description: 'Compare and save audio versions'},
  {id: 'clips', label: 'Clips & cover', description: 'Reframe, capture and package exports'},
  {id: 'series', label: 'Series', description: 'Confirm continuity and plan the next episode'},
  {id: 'publish', label: 'Publish', description: 'Metadata, destination and delivery'},
]

function PortraitPublishPanel({genId, version, item, video, channels, title, sourceChannel}: {
  genId: string; version: string; item: SavedPortrait; video: React.RefObject<HTMLVideoElement | null>
  channels: PublishChannel[]; title: string; sourceChannel?: string
}) {
  const hasTrack = item.captions !== 'off'
  const [form, setForm] = useState<PortraitPublishForm>(() => ({
    title: title.slice(0, 70), channel: channels.find(c => c.slug === sourceChannel)?.slug ??
      channels.find(c => c.is_default)?.slug ?? (channels.length === 1 ? channels[0].slug : ''),
    visibility: 'private', made_for_kids: true, caption_language: 'en', include_captions: hasTrack, cover_revision: '',
  }))
  const owner = useAuthStore(state => state.user?.id)
  const queryClient = useQueryClient()
  const key = ['portrait-publication', owner, genId, version, item.id]
  const [busy, setBusy] = useState(false)
  const review = useQuery({
    queryKey: key, queryFn: () => kidsApi.portraitReview(genId, version, item.id),
    refetchInterval: query => busy || ['uploading', 'preparing', 'delivering'].includes(query.state.data?.publication.status ?? '') ? 3000 : false,
  })
  const [error, setError] = useState('')
  const [customLanguage, setCustomLanguage] = useState(false)
  const [videoId, setVideoId] = useState('')
  const state = review.data?.publication
  async function submit(action: 'publish' | 'retry' | 'reconnect') {
    if (!review.data || busy) return
    setBusy(true)
    setError('')
    try {
      let publication: PortraitPublication
      if (action === 'publish') {
        publication = await kidsApi.publishPortrait(genId, version, item.id, {...form, cover_revision: review.data.cover_revision})
      } else if (action === 'retry') {
        publication = await kidsApi.retryPortraitAttachments(genId, version, item.id)
      } else {
        publication = await kidsApi.reconnectPortrait(genId, version, item.id, videoId.trim())
      }
      await queryClient.cancelQueries({queryKey: key})
      queryClient.setQueryData(key, {...review.data, publication})
      if (publication.video_id) {
        queryClient.setQueryData<SavedPortrait[]>(['portrait-exports', owner, genId, version], entries =>
          entries?.map(entry => entry.id === item.id ? {...entry, youtube_video_id: publication.video_id} : entry))
      }
    } catch (e) {
      setError(apiErrorMessage(e, 'Could not confirm delivery. Check the status before trying again.'))
      await review.refetch()
    } finally { setBusy(false) }
  }
  const inputStyle = 'mt-1 block w-full rounded-md border border-neutral-300 bg-white px-2 py-1.5'
  const buttonStyle = 'rounded-md bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50'
  return <section aria-label="YouTube publication" className="min-w-0 space-y-3 rounded-lg border bg-neutral-50 p-4 text-sm">
    <h3 className="font-semibold">Publish vertical clip to YouTube</h3>
    <p className="text-xs text-neutral-600">Portrait · {item.start_seconds}–{item.end_seconds}s of the widescreen master</p>
    {!state && (review.isError
      ? <button className="underline" onClick={() => void review.refetch()}>Reload publishing details</button>
      : <p role="status">Loading publishing details…</p>)}
    {state && ['ready', 'failed'].includes(state.status) && <fieldset disabled={busy} className="space-y-3">
      {state.status === 'failed' && <p role="alert">Upload failed. Check the channel connection and try again.</p>}
      <label className="block">Clip title<input className={inputStyle} value={form.title} maxLength={70}
        onChange={event => setForm({...form, title: event.target.value})} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Destination channel<select className={inputStyle} value={form.channel} onChange={e => setForm({...form, channel: e.target.value})}>
          <option value="">Select a channel</option>
          {channels.map(c => <option key={c.slug} value={c.slug}>{c.name || c.slug}</option>)}
        </select></label>
        <label>Clip visibility<select className={inputStyle} value={form.visibility}
          onChange={e => setForm({...form, visibility: e.target.value as PortraitPublishForm['visibility']})}>
          <option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option>
        </select></label>
      </div>
      <label className="block"><input type="checkbox" checked={form.made_for_kids}
        onChange={e => setForm({...form, made_for_kids: e.target.checked})} /> Made for kids</label>
      {hasTrack && <div>
        <label><input type="checkbox" checked={form.include_captions}
          onChange={e => setForm({...form, include_captions: e.target.checked})} /> Upload this clip’s timed captions</label>
        {form.include_captions && <div className="mt-2">
          <label>Caption language<select className={inputStyle} value={customLanguage ? 'other' : form.caption_language}
            onChange={event => {
              const value = event.target.value
              setCustomLanguage(value === 'other')
              setForm({...form, caption_language: value === 'other' ? '' : value})
            }}>
            {Object.entries({en: 'English', sv: 'Swedish', ur: 'Urdu', hi: 'Hindi', es: 'Spanish', ar: 'Arabic', other: 'Other language'}).map(
              ([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          {customLanguage && <label>Language code<input className={inputStyle} value={form.caption_language}
            placeholder="e.g. fr-CA" maxLength={35} onChange={e => setForm({...form, caption_language: e.target.value})} /></label>}
        </div>}
      </div>}
      {!review.data?.cover && <p className="text-xs text-neutral-600">Cover · YouTube chooses a frame unless you save one below.</p>}
      {review.data?.cover && <img className="max-h-28 rounded" alt="Cover selected for this portrait upload" src={review.data.cover} />}
      <FrameCover video={video} name={item.id} load={async () => review.data?.cover ?? null} save={async image => {
        const saved = await kidsApi.portraitCover(genId, version, item.id, image)
        queryClient.setQueryData(key, {...review.data, cover: image, cover_revision: saved.cover_revision})
      }} />
      {!channels.length && <p>Connect a YouTube channel to publish this clip.</p>}
      <button type="button" className={buttonStyle}
        disabled={busy || !form.channel || !form.title.trim() || (form.include_captions && !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(form.caption_language))}
        onClick={() => void submit('publish')}>{busy ? 'Uploading clip…' : `Upload ${form.visibility} clip`}</button>
    </fieldset>}
    {state && ['preparing', 'uploading'].includes(state.status) && <p role="status">Upload in progress for {state.channel}…</p>}
    {state?.status === 'unconfirmed' && <div className="space-y-2">
      <p>YouTube did not confirm the upload. Check {state.channel} in YouTube Studio and enter the video ID to reconnect it.</p>
      <label className="block">YouTube video ID<input className={inputStyle} value={videoId} maxLength={11} onChange={e => setVideoId(e.target.value)} /></label>
      <button type="button" className={buttonStyle} disabled={busy || !/^[\w-]{11}$/.test(videoId)} onClick={() => void submit('reconnect')}>Verify upload</button>
    </div>}
    {state?.video_id && <div className="space-y-2" aria-live="polite">
      <p className="font-medium">Uploaded · {state.visibility} · {channels.find(c => c.slug === state.channel)?.name || state.channel}</p>
      <a className="underline" href={`https://www.youtube.com/watch?v=${encodeURIComponent(state.video_id)}`} target="_blank" rel="noreferrer">Open vertical clip on YouTube</a>
      {state.channel && <Link className="block underline" to={'/app/analytics?' + new URLSearchParams({channel: state.channel, video: state.video_id})}>View performance</Link>}
      {(['cover', 'captions'] as const).map(asset => {
        const receipt = state[asset]
        if (!receipt || receipt.status === 'omitted') return null
        return <p key={asset}>{asset === 'cover' ? 'Cover' : 'Captions'} · {receipt.status}{receipt.message && ` · ${receipt.message}`}</p>
      })}
      {state.cover?.status === 'failed' && review.data?.cover && <div className="flex flex-wrap gap-3">
        <a className="underline" href={review.data.cover} download={`${item.id}-cover.jpg`}>Download saved cover</a>
        <a className="underline" href={`https://studio.youtube.com/video/${encodeURIComponent(state.video_id)}/edit`}
          target="_blank" rel="noreferrer">Open clip in YouTube Studio</a>
      </div>}
      {state.status === 'delivering' && <p role="status">Sending attachments…</p>}
      {state.status !== 'delivering' && [state.cover, state.captions].some(r => r && ['failed', 'pending'].includes(r.status)) &&
        <button type="button" className={buttonStyle} disabled={busy} onClick={() => void submit('retry')}>
          {busy ? 'Retrying…' : 'Retry remaining attachments'}</button>}
    </div>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </section>
}


function PortraitExport({genId, sourceVersion, duration, player, captionRevision, channels, title, sourceChannel, lineSelection, initialPortrait}: {
  genId: string; sourceVersion: string; duration: number; player: React.RefObject<HTMLVideoElement | null>; captionRevision: number
  channels: PublishChannel[]; title: string; sourceChannel?: string; lineSelection?: PreviewRange; initialPortrait?: string
}) {
  const portraitPlayer = useRef<HTMLVideoElement>(null)
  const editor = useRef<HTMLDetailsElement>(null)
  const startInput = useRef<HTMLInputElement>(null)
  const appliedLine = useRef<PreviewRange>(undefined)
  const openedPortrait = useRef(false)
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(Math.min(30, duration))
  const [framing, setFraming] = useState<PortraitSettings['framing']>('center')
  const [changes, setChanges] = useState<PortraitSettings['changes']>([])
  const [captions, setCaptions] = useState<PortraitSettings['captions']>('off')
  const [selected, setSelected] = useState<SavedPortrait>()
  const [urls, setUrls] = useState({video: '', captions: ''})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const owner = useAuthStore(state => state.user?.id)
  const queryClient = useQueryClient()
  const key = ['portrait-exports', owner, genId, sourceVersion]
  const library = useQuery({queryKey: key, queryFn: () => kidsApi.listPortraits(genId, sourceVersion)})
  const requested = initialPortrait && Array.isArray(library.data)
    ? library.data.find(entry => entry.id === initialPortrait)
    : undefined
  useEffect(() => {
    if (!requested || openedPortrait.current) return
    openedPortrait.current = true
    selectPortrait(requested)
  }, [requested])

  function selectPortrait(item?: SavedPortrait) {
    setError('')
    setSelected(item)
    if (!item) return
    setStart(item.start_seconds)
    setEnd(item.end_seconds)
    setFraming(item.framing)
    setChanges(item.changes)
    setCaptions(item.captions)
  }
  useEffect(() => {
    let active = true
    const created: string[] = []
    setUrls({video: '', captions: ''})
    if (!selected) return
    const assets: ('video' | 'captions')[] = selected.captions === 'off' ? ['video'] : ['video', 'captions']
    Promise.all(assets.map(asset => kidsApi.portraitAsset(genId, sourceVersion, selected.id, asset)))
      .then(blobs => {
        if (active) {
          created.push(...blobs.map(blob => URL.createObjectURL(blob)))
          setUrls({video: created[0], captions: created[1] ?? ''})
        }
      }).catch(e => { if (active) setError(apiErrorMessage(e, 'Could not load this saved clip.')) })
    return () => { active = false; created.forEach(url => URL.revokeObjectURL(url)) }
  }, [selected, genId, sourceVersion])
  useEffect(() => {
    if (!lineSelection || busy || appliedLine.current === lineSelection) return
    appliedLine.current = lineSelection
    setStart(lineSelection.start)
    setEnd(lineSelection.end)
    setCaptions(captionRevision > 0 ? 'bottom' : 'off')
    setSelected(undefined)
    setError('')
    if (player.current) {
      player.current.pause()
      player.current.currentTime = lineSelection.start
    }
    if (editor.current) editor.current.open = true
    startInput.current?.focus()
  }, [lineSelection, busy, player, captionRevision])

  const positionOptions = <><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></>
  const visibleChanges = framing === 'fit' ? [] : changes.filter(change => change.time > start && change.time < end)
  const hasUnsavedCrop = selected && (selected.start_seconds !== start || selected.end_seconds !== end ||
    selected.framing !== framing || selected.captions !== captions ||
    JSON.stringify(selected.changes) !== JSON.stringify(visibleChanges))
  function mark() {
    if (framing === 'fit') return
    const time = Math.round((player.current?.currentTime ?? 0) * 1000) / 1000
    if (time <= start || time >= end) {
      setError('Pause the widescreen preview inside the excerpt to mark a crop change.')
      return
    }
    setError('')
    if (!changes.some(change => change.time === time)) {
      setChanges([...changes, {time, framing}].sort((a, b) => a.time - b.time))
    }
  }
  async function save() {
    setBusy(true)
    setError('')
    try {
      const item = await kidsApi.savePortrait(genId, sourceVersion, {start_seconds: start, end_seconds: end,
        framing, changes: visibleChanges, captions, caption_revision: captions === 'off' ? 0 : captionRevision})
      await queryClient.cancelQueries({queryKey: key})
      queryClient.setQueryData<SavedPortrait[]>(key, old => [item, ...(old ?? []).filter(entry => entry.id !== item.id)])
      setSelected(item)
    } catch (e) { setError(apiErrorMessage(e, 'Could not save this vertical clip.')) }
    finally { setBusy(false) }
  }
  return <details ref={editor} open={initialPortrait ? true : undefined} className="space-y-3 rounded border bg-white p-3 text-sm">
    <summary>Make a vertical version · 0 additional Kling units</summary>
    <fieldset disabled={busy} className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-3">
        <label>Start (seconds)<input ref={startInput} type="number" step="0.001" min="0" max={duration} value={start}
          className="block rounded border p-1 w-24" onChange={e => setStart(Number(e.target.value))} /></label>
        <label>End (seconds)<input type="number" step="0.001" min="0" max={duration} value={end}
          className="block rounded border p-1 w-24" onChange={e => setEnd(Number(e.target.value))} /></label>
        <label>Opening crop<select className="block rounded border p-1" value={framing}
          onChange={e => setFraming(e.target.value as PortraitSettings['framing'])}>{positionOptions}
          <option value="fit">Fit full shot</option>
        </select></label>
      </div>
      {framing === 'fit'
        ? <p className="text-xs text-neutral-600">Keeps the entire widescreen shot inside the vertical frame with space above and below.</p>
        : <button type="button" className="underline" onClick={mark}>Add crop change at widescreen playhead</button>}
      {visibleChanges.map(change => <div className="flex gap-2" key={change.time}>
        <label>Crop at {change.time}s <select value={change.framing} onChange={event => {
          setChanges(changes.map(item => item.time === change.time ? {...item, framing: event.target.value as CropPosition} : item))
        }}>{positionOptions}</select></label>
        <button type="button" className="underline" aria-label={`Remove crop change at ${change.time}s`}
          onClick={() => setChanges(changes.filter(item => item.time !== change.time))}>Remove</button>
      </div>)}
      {captionRevision > 0 && <label className="block">Caption track <select value={captions}
        onChange={e => setCaptions(e.target.value as PortraitSettings['captions'])}>
        <option value="off">Off</option><option value="top">Top</option><option value="bottom">Bottom</option>
      </select></label>}
      <button type="button" className="underline" disabled={end <= start || start < 0 || end > duration}
        onClick={() => void save()}>{busy ? 'Preparing…' : 'Save and preview vertical clip'}</button>
    </fieldset>
    {library.isError && <p role="alert">Could not load saved exports. <button className="underline" onClick={() => void library.refetch()}>Retry</button></p>}
    {initialPortrait && library.isSuccess && !requested && <p role="status">This clip is no longer available for the saved master.</p>}
    {!!library.data?.length && <label className="block">Saved vertical clips <select value={selected?.id ?? ''}
      onChange={event => selectPortrait(library.data?.find(entry => entry.id === event.target.value))}>
      <option value="">Choose a clip</option>
      {library.data.map(item => <option key={item.id} value={item.id}>{item.youtube_video_id ? 'Uploaded · ' : ''}{item.start_seconds}–{item.end_seconds}s · {item.framing} · {item.changes.length} crop changes · captions {item.captions} · {new Date(item.created_at).toLocaleString()}</option>)}
    </select></label>}
    {error && <p role="alert">{error}</p>}
    {urls.video && selected && <div className="grid items-start gap-4 lg:grid-cols-[minmax(12rem,1fr)_minmax(18rem,2fr)]">
      <div className="space-y-2"><video ref={portraitPlayer} controls playsInline src={urls.video} className="mx-auto max-h-96 max-w-full rounded-lg bg-black">
      {urls.captions && <track default kind="captions" label="Timed words" src={urls.captions} />}
    </video>
      <a href={urls.video} download={`${genId}-portrait.mp4`} className="underline">Download vertical clip</a>
      {urls.captions && <a className="ml-3 underline" href={urls.captions} download={`${genId}-portrait.vtt`}>Download caption track</a>}
      </div>
      {hasUnsavedCrop ? <p role="status" className="rounded border bg-neutral-50 p-4 text-sm">
        This preview shows the saved clip. Save and preview your changes to publish the edited version.
      </p> : <PortraitPublishPanel key={selected.id} genId={genId} version={sourceVersion} item={selected}
        video={portraitPlayer} channels={channels} title={title} sourceChannel={sourceChannel} />}
    </div>}
  </details>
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
  channels,
  onApprove,
  onBack,
  approving,
  creditsRemaining,
  creditsCost,
  coverage,
  onCoverageChange,
  onStoryboardChanged,
  resolution,
  onResolutionChange,
  quote,
}: {
  genData: GenData
  genId: string
  channels: PublishChannel[]
  onApprove: (coverageRatio?: number) => void
  onBack: () => void
  approving: boolean
  creditsRemaining?: number | null
  creditsCost?: number | null
  coverage: number
  onStoryboardChanged: (data: GenData) => void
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

  const [castChannel, setCastChannel] = useState(genData.channel || channels.find(channel => channel.is_default)?.slug || channels[0]?.slug || '')
  const [castProfile, setCastProfile] = useState('')
  const [castScene, setCastScene] = useState(1)
  const [castMessage, setCastMessage] = useState('')
  const ownerId = useAuthStore(state => state.user?.id)
  const castQuery = useQuery<CharProfile[]>({
    queryKey: ['character-profiles', ownerId, castChannel],
    queryFn: () => characterApi.list(castChannel),
    enabled: !!ownerId && genData.purpose === 'rhyme' && !!castChannel,
    retry: false,
  })
  const availableCast = castQuery.data ?? []
  async function addSongCast() {
    const profile = availableCast.find(item => String(item.id) === castProfile)
    if (!profile || busyScene !== null) return
    setBusyScene(castScene)
    setSceneError(null)
    setCastMessage('')
    try {
      const updated: GenData = await kidsApi.addSongCast(genId, castChannel, profile.id, castScene)
      setSegments(updated.kling_prompt?.segments ?? [])
      setQuality(updated.quality_report)
      onStoryboardChanged(updated)
      setCastMessage(`${profile.profile_name} added to scene ${castScene}.`)
      setSpeakers(previous => Array.from(new Set([...previous, profile.profile_name])))
    } catch (e) { setSceneError(apiErrorMessage(e, 'Could not add that character.')) }
    finally { setBusyScene(null) }
  }

  const [newLine, setNewLine] = useState('')
  const [newAction, setNewAction] = useState('')
  const [newSpeaker, setNewSpeaker] = useState('')
  async function appendScene() {
    setBusyScene(segments.length + 1)
    setSceneError(null)
    try {
      const updated: GenData = await kidsApi.appendScene(genId, segments.length, newLine, newAction, newSpeaker)
      setSegments(updated.kling_prompt?.segments ?? [])
      setQuality(updated.quality_report)
      onStoryboardChanged(updated)
      setNewLine('')
      setNewAction('')
      setNewSpeaker('')
    } catch (e) { setSceneError(apiErrorMessage(e, 'Could not add the scene.')) }
    finally { setBusyScene(null) }
  }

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
    if (genData.series_card) {
      setSpeakers(genData.series_card.cast.map(member => member.name))
      return
    }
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
  }, [genData.channel, genData.series_card])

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
    if (patch.visible_cast !== undefined) replaceScene({...seg, visible_cast: patch.visible_cast})
    try {
      const res = await kidsApi.editScene({
        genId,
        sceneIndex: seg.segment_number,
        narration: patch.narration,
        visualKeyword: patch.visual_keyword,
        performanceNote: patch.performance_note,
        visibleCast: patch.visible_cast,
        continueFromPrevious: patch.continue_from_previous,
        speaker: patch.speaker,
      })
      replaceScene(res.scene)
      if (patch.visible_cast !== undefined) {
        const updated = segments.map(scene => scene.segment_number === res.scene.segment_number ? res.scene : scene)
        onStoryboardChanged({...genData, kling_prompt: {...kp, segments: updated}, quality_report: res.quality})
      }
      setQuality(res.quality)
      flashSaved(seg.segment_number)
    } catch (e) {
      if (patch.visible_cast !== undefined) replaceScene(seg)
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
      {genData.series_card && <details className="rounded border p-3 text-sm">
        <summary>Series card used for this storyboard · version {genData.series_card.revision}</summary>
        <p className="mt-2">{genData.series_card.setting}</p>
        {!genData.episode_setting && genData.series_card.setting_artwork &&
          <img className="mt-2 h-24 rounded object-contain" src={genData.series_card.setting_artwork} alt="Recurring setting reference" />}
        {genData.series_card.cast.map((member, index) => <div key={index} className="mt-2">
          <p><strong>{member.name}</strong>{' '}
            {[member.outfit, member.height, member.personality].filter(Boolean).join(' · ')}</p>
          {member.pronunciation && <p>Say the name as “{member.pronunciation}”</p>}
          {member.pronunciation_audio && <audio controls preload="none" src={member.pronunciation_audio}
            aria-label={member.name + ' pronunciation sample'} />}
        </div>)}
      </details>}
      {!!genData.story_history?.length && <details className="rounded border p-3 text-sm">
        <summary>Story so far</summary>
        {genData.story_history.map(item => <p className="mt-2" key={item.episode}>
          <strong>Episode {item.episode} · {item.title}</strong><br />{item.text}
        </p>)}
      </details>}
      {/* Character profile used */}
      {(genData.character_profile_names?.length || genData.character_profile_name) && (
        <div className="flex items-center gap-2 px-3 py-2 bg-purple-50 border border-purple-100 rounded-md">
          <User size={12} strokeWidth={1.5} className="text-purple-600" />
          <p className="text-[11px] text-purple-700 font-medium">
            Saved characters in this draft:{' '}
            <span className="font-semibold">
              {(genData.character_profile_names?.length
                ? genData.character_profile_names
                : [genData.character_profile_name]).filter(Boolean).join(', ')}
            </span>
          </p>
        </div>
      )}
      {genData.purpose === 'rhyme' && <details className="space-y-3 rounded border bg-white p-3 text-sm">
        <summary className="cursor-pointer font-medium">Add saved characters</summary>
        <p className="text-xs text-neutral-600">Add a saved character to a song shot alongside its planned cast. The lyric and singer stay the same.</p>
        <fieldset disabled={busyScene !== null || approving} className="grid gap-2 sm:grid-cols-3">
          <label className="min-w-0">Character channel
            <select className="mt-1 block w-full rounded border p-2" value={castChannel} onChange={event => {
              setCastChannel(event.target.value)
              setCastProfile('')
              setCastMessage('')
            }}>
              <option value="">Select a channel</option>
              {channels.map(channel => <option key={channel.slug} value={channel.slug}>{channel.name || channel.slug}</option>)}
            </select>
          </label>
          <label className="min-w-0">Saved character
            <select className="mt-1 block w-full rounded border p-2" value={castProfile}
              onChange={event => setCastProfile(event.target.value)}>
              <option value="">Select a character</option>
              {availableCast.map(profile => <option key={profile.id} value={profile.id}>
                {profile.profile_name}{profile.image_data_url ? '' : ' · text reference'}
              </option>)}
            </select>
          </label>
          <label className="min-w-0">Add to scene
            <select className="mt-1 block w-full rounded border p-2" value={castScene}
              onChange={event => setCastScene(Number(event.target.value))}>
              {segments.map((scene, index) => <option key={scene.segment_number} value={scene.segment_number}>
                Scene {scene.segment_number}{quote?.picks && !quote.picks.includes(index) ? ' · outside current render' : ''}
              </option>)}
            </select>
          </label>
        </fieldset>
        {!!castChannel && (castQuery.isError
          ? <p role="alert">Could not load characters. <button type="button" className="underline" onClick={() => void castQuery.refetch()}>Retry</button></p>
          : castQuery.isPending ? <p role="status">Loading characters…</p>
          : !availableCast.length && <p>Add a character to this channel in the Characters tab.</p>)}
        {quote?.video_provider === 'minimax' && <p className="text-xs text-neutral-600">
          This MiniMax workflow uses character descriptions. Kling can also use the saved artwork.
        </p>}
        <button type="button" className="rounded-md bg-neutral-900 px-3 py-2 text-white disabled:opacity-50"
          disabled={busyScene !== null || approving || !castProfile || !segments.length} onClick={() => void addSongCast()}>Add to shot</button>
        {castMessage && <p role="status">{castMessage}</p>}
      </details>}
      {!genData.character_profile_name && !genData.character_profile_names?.length && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
          No saved character profiles were applied. Named characters will be generated from text, not your saved cast.
          {genData.purpose === 'rhyme' ? ' Use Add saved characters to include them in this draft.' :
            ' To use saved characters, activate them on this channel and regenerate the storyboard before rendering.'}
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
                              disabled={!!genData.locked_lyrics || i === 0 || busyScene !== null}
                              title="Move earlier"
                              className="h-5 w-5 flex items-center justify-center border border-[#E5E5E5] rounded text-[#525252] disabled:opacity-30 hover:border-[#D4D4D4]"
                            >
                              <ChevronUp size={10} strokeWidth={2} />
                            </button>
                            <button
                              onClick={() => moveScene(i, 1)}
                              disabled={!!genData.locked_lyrics || i === segments.length - 1 || busyScene !== null}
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
                        {seg.performance_type && <label className="block text-xs">Performance direction
                          <input className="block w-full border rounded p-2" value={seg.performance_note ?? ''} maxLength={300}
                            placeholder={seg.performance_type === 'sing' ? 'Joyful lift; clap on the word “four”' : 'Quiet surprise; pause before the reply'}
                            onChange={event => setSegments(current => current.map(s => s.segment_number === seg.segment_number ? {...s, performance_note: event.target.value} : s))}
                            onBlur={() => saveScene(seg, {performance_note: seg.performance_note || ''})} />
                        </label>}
                        {!!genData.character_profile_names?.length && <fieldset className="flex flex-wrap gap-3 text-xs">
                          <legend>Characters visible in this shot</legend>
                          {genData.purpose === 'rhyme' && <p className="w-full text-neutral-600">
                            Unchecked characters stay off screen. The singer can still be heard.
                          </p>}
                          {genData.character_profile_names.map(name => {
                            const cast = seg.visible_cast ?? genData.character_profile_names ?? []
                            return <label key={name}><input type="checkbox" checked={cast.includes(name)}
                              disabled={busyScene !== null}
                              onChange={event => saveScene(seg, { visible_cast: event.target.checked
                                ? [...cast, name] : cast.filter(member => member !== name) })} /> {name}</label>
                          })}
                        </fieldset>}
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
                          readOnly={!!genData.locked_lyrics}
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

      {!genData.locked_lyrics && segments.length < 36 && <details className="rounded border p-3 text-sm">
        <summary>Add scene to this draft</summary>
        <label className="block">Line<textarea value={newLine} maxLength={500}
          onChange={event => setNewLine(event.target.value)} className="block w-full border rounded p-2" /></label>
        <label className="block">Visible action<textarea value={newAction} maxLength={1800}
          onChange={event => setNewAction(event.target.value)} className="block w-full border rounded p-2" /></label>
        <label className="block">Speaker<input value={newSpeaker} list="kids-scene-speakers" maxLength={100}
          onChange={event => setNewSpeaker(event.target.value)} className="block border rounded p-2" /></label>
        <button type="button" className="mt-2 underline"
          disabled={busyScene !== null || approving || !newLine.trim() || !newAction.trim()}
          onClick={() => void appendScene()}>Add five-second scene and update quote</button>
      </details>}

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
                disabled={(!!genData.locked_lyrics && p.ratio !== 1) || busyScene !== null || approving}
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
          disabled={approving || busyScene !== null || !quote || cannotAfford || quality?.ready === false}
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

function SceneCorrectionEditor({genId, source, player, saved, lockByDefault, pictureOnly, onOpen, moment}: {
  genId: string
  source: string
  player: React.RefObject<HTMLVideoElement | null>
  lockByDefault: boolean
  pictureOnly: boolean
  saved?: Record<string, SceneCorrection>
  onOpen: (id: string, time?: number) => void
  moment?: {time: number}
}) {
  const editor = useRef<HTMLDetailsElement>(null)
  const noteInput = useRef<HTMLTextAreaElement>(null)
  const [notes, setNotes] = useState(() => Object.values(saved ?? {}).filter(note => note.source === source))
  const [selected, setSelected] = useState('')
  const [lockRecording, setLockRecording] = useState(lockByDefault || pictureOnly)
  const [direction, setDirection] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [clips, setClips] = useState<string[]>([])
  const note = notes.find(item => item.id === selected)
  useEffect(() => {
    setClips([])
    if (!note?.candidate) return
    let active = true
    let urls: string[] = []
    Promise.all([false, true].map(replacement => kidsApi.sceneTakeClip(genId, note.id, replacement)))
      .then(blobs => {
        if (active) {
          urls = blobs.map(blob => URL.createObjectURL(blob))
          setClips(urls)
        }
      }).catch(e => { if (active) setError(apiErrorMessage(e, 'Could not load the takes.')) })
    return () => { active = false; urls.forEach(url => URL.revokeObjectURL(url)) }
  }, [genId, note?.id, note?.candidate])

  useEffect(() => {
    if (!moment || !player.current) return
    player.current.pause()
    player.current.currentTime = moment.time
    if (editor.current) editor.current.open = true
    noteInput.current?.focus()
  }, [moment, player])

  async function act(action: 'note' | 'render' | 'apply') {
    setBusy(true)
    setError('')
    try {
      if (action === 'note' && player.current) {
        player.current.pause()
        const next = await kidsApi.saveSceneNote(genId, source, player.current.currentTime, direction, crypto.randomUUID(), lockRecording)
        setNotes(prev => [...prev, next])
        setSelected(next.id)
        setDirection('')
      } else if (action === 'render' && note) {
        const next = await kidsApi.renderSceneTake(genId, note.id)
        setNotes(prev => prev.map(item => item.id === next.id ? next : item))
      } else if (action === 'apply' && note) {
        onOpen((await kidsApi.applySceneTake(genId, note.id)).gen_id, note.time)
      }
    } catch (e) { setError(apiErrorMessage(e, 'Could not complete the scene correction.')) }
    finally { setBusy(false) }
  }
  return <details ref={editor} className="space-y-3 rounded border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Correct one scene</summary>
    <label className="block"><input type="checkbox" checked={lockRecording} disabled={busy || pictureOnly}
      onChange={event => setLockRecording(event.target.checked)} /> Lock this recording for the visual correction</label>
    <label className="block">Pause the preview where the change is needed. What should happen here?
      <textarea ref={noteInput} className="mt-1 block w-full rounded border p-2" maxLength={400} value={direction}
        onChange={event => setDirection(event.target.value)} />
    </label>
    <button type="button" className="underline" disabled={busy || !direction.trim()} onClick={() => void act('note')}>
      Save note at playhead and get quote
    </button>
    {notes.length > 0 && <label className="block">Saved scene notes
      <select className="block w-full rounded border p-1" value={selected} disabled={busy}
        onChange={event => setSelected(event.target.value)}>
        <option value="">Select a note</option>
        {notes.map(item => <option key={item.id} value={item.id}>Scene {item.index + 1} · {item.time.toFixed(1)}s · {item.direction}</option>)}
      </select>
    </label>}
    {note && <div className="space-y-2">
      <p>Scene {note.index + 1}{note.occurrence_count ? ` · Occurrence ${note.occurrence} of ${note.occurrence_count}` : ''} · {note.direction}</p>
      <p>{note.lock_recording
        ? 'One Kling take replaces the picture in this occurrence. Both previews use the selected recording. Saved caption times carry over.'
        : 'One five-second Kling take replaces the picture and sound in this scene. The remaining shots use their saved clips.'}</p>
      {note.linked_next && <p>The following shot continues from the old ending. Check that transition in the corrected preview.</p>}
      {!note.candidate && <button type="button" className="underline" disabled={busy} onClick={() => void act('render')}>
        {busy ? 'Working…' : `Generate replacement · ${note.credits} credits`}
      </button>}
      {clips.length === 2 && <>
        <div className="grid gap-2 sm:grid-cols-2">{clips.map((url, i) => <figure key={url}>
          <figcaption>{i ? 'Replacement take' : 'Original take'}</figcaption>
          <video src={url} controls playsInline className="max-h-64 w-full bg-black" />
        </figure>)}</div>
        <button type="button" disabled={busy} className="underline" onClick={() => void act('apply')}>
          {busy ? 'Assembling…' : 'Use replacement in a new private cut'}
        </button>
      </>}
    </div>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </details>
}

function episodeProfiles(data: GenData) {
  const profiles = data.character_profile
  return Array.isArray(profiles) ? profiles : profiles ? [profiles] : []
}

function initialCard(data: GenData, saved?: SeriesCard): SeriesCardContent {
  if (saved) return { setting: saved.setting, setting_artwork: saved.setting_artwork, cast: saved.cast }
  const profiles = episodeProfiles(data)
  return {
    setting: data.kling_prompt?.world_description || profiles.find(profile => profile.world_lock)?.world_lock || '',
    cast: profiles.map(profile => ({ name: profile.profile_name, outfit: '', height: '', personality: '' })),
  }
}

function closingSceneDraft(data: GenData) {
  return renderedStoryboardScenes(data).slice(-2).map(scene => scene.visual_keyword || scene.narration).filter(Boolean).join(' ').slice(0, 1600)
}

function StorySeriesLibrary({onOpen}: {onOpen: (id: string, continueSeries?: boolean) => Promise<void>}) {
  const owner = useAuthStore(state => state.user?.id)
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState(0)
  const [series, setSeries] = useState<{gen_id: string; title?: string}>()
  const [opening, setOpening] = useState(false)
  const directory = useQuery({queryKey: ['kids-series', owner, offset], enabled: open && !!owner,
    queryFn: () => kidsApi.storySeries(offset), retry: false})
  const history = useQuery({queryKey: ['kids-series-episodes', owner, series?.gen_id], enabled: open && !!owner && !!series,
    queryFn: () => kidsApi.storyEpisodes(series!.gen_id), retry: false})
  const previousOffset = directory.data?.previous_offset
  const nextOffset = directory.data?.next_offset
  const latest = history.data?.episodes.find(episode => episode.gen_id === history.data?.latest_approved_id)
  const approvedVersion = latest?.approved_version
  const latestCover = useQuery({queryKey: ['kids-series-cover', owner, latest?.gen_id, approvedVersion],
    enabled: open && !!owner && !!latest && !!approvedVersion,
    queryFn: () => kidsApi.loadCover(latest!.gen_id, approvedVersion!),
    retry: false})
  const active = series ? history : directory

  async function openEpisode(id: string, continueSeries = false) {
    setOpening(true)
    try { await onOpen(id, continueSeries) }
    finally { setOpening(false) }
  }

  return <details onToggle={event => setOpen(event.currentTarget.open)} className="mb-4 space-y-3 rounded-md border bg-white p-3 text-sm">
    <summary className="cursor-pointer font-medium">Continue a story series</summary>
    {series && <div className="space-y-2">
      <button type="button" className="underline" onClick={() => setSeries(undefined)}>Back to all series</button>
      <h3 className="font-semibold">{series.title || 'Story series'}</h3>
    </div>}
    {open && active.isPending && <p role="status">Loading {series ? 'episodes' : 'series'}…</p>}
    {active.isError && <p role="alert">Could not load {series ? 'episodes' : 'series'}.{' '}
      <button type="button" className="underline" onClick={() => void active.refetch()}>Retry</button>
    </p>}
    {!series && directory.data && <>
      {directory.data.series.length === 0 && <p>{offset === 0 ? 'Your story series will appear here.' : 'No series on this page.'}</p>}
      <ul className="space-y-2">{directory.data.series.map(item => <li key={item.gen_id}>
        <button type="button" className="w-full rounded border px-3 py-2 text-left hover:border-neutral-500"
          onClick={() => setSeries(item)}>{item.title || 'Untitled story series'}</button>
      </li>)}</ul>
      <div className="flex flex-wrap gap-4">
        {typeof previousOffset === 'number' && <button type="button" className="underline" onClick={() => setOffset(previousOffset)}>Previous series</button>}
        {typeof nextOffset === 'number' && <button type="button" className="underline"
          onClick={() => setOffset(nextOffset)}>More series</button>}
      </div>
    </>}
    {series && history.data && <>
      {latest && <div className="flex flex-wrap items-start gap-3">
        {latestCover.data && <img className="max-h-24 max-w-36 rounded border" alt="Cover for the latest approved episode"
          src={latestCover.data} />}
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium">Episode {latest.episode_number} · {latest.title || 'Untitled episode'}</p>
          {latest.recap && <p className="text-xs text-neutral-600">{latest.recap}</p>}
          <button type="button" disabled={opening}
            className="rounded-md bg-neutral-900 px-3 py-2 font-medium text-white disabled:opacity-50"
            onClick={() => void openEpisode(latest.gen_id, true)}>Continue series</button>
        </div>
      </div>}
      <ol aria-label="Episodes" className="space-y-2">{history.data.episodes.map(episode => <li key={episode.gen_id}>
        <button type="button" disabled={opening} className="w-full rounded border px-3 py-2 text-left hover:border-neutral-500"
          onClick={() => void openEpisode(episode.gen_id)}>
          <span className="block font-medium">Episode {episode.episode_number} · {episode.title || 'Untitled episode'}</span>
          <span className="text-xs text-neutral-600">{episode.correction_of ? 'Corrected cut · ' : ''}
            {episode.approved ? 'Approved cut' : episode.status === 'prompts_ready' ? 'Storyboard draft' : episode.status.replace(/_/g, ' ')}
          </span>
        </button>
      </li>)}</ol>
    </>}
  </details>
}

function MovieShotReview({genId, sourceVersion, player, hasInitialSeek, scenes, duration, playRange, makeClip, onRepair, isMovie}: {
  genId: string; sourceVersion: string; player: React.RefObject<HTMLVideoElement | null>
  hasInitialSeek: boolean; scenes: SceneSegment[]; duration: number; playRange: PlayPreviewRange
  makeClip?: (range: PreviewRange) => void
  onRepair?: (id: string, time?: number) => void
  isMovie: boolean
}) {
  const owner = useAuthStore(state => state.user?.id)
  const storageKey = owner ? `vidora.movie-shot.${owner}.${genId}.${sourceVersion}` : undefined
  const [storedIndex] = useState(() => {
    if (!storageKey) return undefined
    try {
      const value = localStorage.getItem(storageKey)
      return value && /^\d+$/.test(value) ? Number(value) : undefined
    } catch { return undefined }
  })
  const [open, setOpen] = useState(storedIndex !== undefined)
  const [manualRange, setManualRange] = useState<PreviewRange>(() => {
    const initial = {start: 0, end: Math.min(5, duration)}
    if (!storageKey) return initial
    try {
      const saved = JSON.parse(localStorage.getItem(`${storageKey}.range`) || 'null')
      return Number.isFinite(saved?.start) && Number.isFinite(saved?.end) &&
        saved.start >= 0 && saved.end > saved.start && saved.end <= duration ? saved : initial
    } catch { return initial }
  })
  const [replacement, setReplacement] = useState<File>()
  const [repairing, setRepairing] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [selected, setSelected] = useState(storedIndex ?? 0)
  const [error, setError] = useState('')
  const restored = useRef(false)
  const timeline = useQuery({queryKey: ['movie-shot-timeline', owner, genId, sourceVersion], enabled: open && !!owner && isMovie,
    queryFn: () => kidsApi.shotTimeline(genId, sourceVersion), retry: false})
  const shots = isMovie ? timeline.data : []
  const index = shots?.[selected] ? selected : 0
  const shot = shots?.[index]

  useEffect(() => {
    const media = player.current
    if (restored.current || !shot || !media) return
    restored.current = true
    if (storedIndex !== undefined && !hasInitialSeek && media.paused && media.currentTime < 0.01) {
      media.currentTime = shot.start
    }
  }, [shot, player, storedIndex, hasInitialSeek])

  function remember(next: number) {
    setSelected(next)
    if (storageKey) {
      try { localStorage.setItem(storageKey, String(next)) }
      catch { /* Playback is available when browser storage is disabled. */ }
    }
  }

  function updateManualRange(field: 'start' | 'end', value: number) {
    const updated = {...manualRange, [field]: value}
    setManualRange(updated)
    if (storageKey) {
      try { localStorage.setItem(`${storageKey}.range`, JSON.stringify(updated)) }
      catch { /* Playback is available when browser storage is disabled. */ }
    }
  }

  const validRange = manualRange.start >= 0 && manualRange.end > manualRange.start && manualRange.end <= duration
  async function playManualRange() {
    setError('')
    try { await playRange(manualRange) }
    catch { setError('Could not play this range.') }
  }

  async function repairPicture() {
    if (!replacement || !validRange || !onRepair || repairing) return
    setError('')
    if (replacement.size > 64 * 1024 * 1024 || !replacement.name.toLowerCase().endsWith('.mp4')) {
      setError('Choose an MP4 up to 64 MB.')
      return
    }
    setRepairing(true)
    try {
      const result = await kidsApi.repairPicture(genId, sourceVersion, manualRange, replacement)
      onRepair(result.gen_id, manualRange.start)
    } catch (e) { setError(apiErrorMessage(e, 'Could not save this picture repair.')) }
    finally { setRepairing(false) }
  }

  async function playWith(neighbor: number) {
    if (!shots || !shots[neighbor]) return
    remember(index)
    setError('')
    try {
      await playRange({start: shots[Math.min(index, neighbor)].start, end: shots[Math.max(index, neighbor)].end})
    } catch { setError('Could not play this cut.') }
  }

  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="space-y-3 rounded border p-3 text-sm">
    <summary className="cursor-pointer font-medium">{isMovie ? 'Review shot transitions' : 'Review or repair a time range'}</summary>
    {open && isMovie && timeline.isPending && <p role="status">Loading shot timings…</p>}
    {timeline.isError && <p role="alert">Could not load shot timings.{' '}
      <button type="button" className="underline" onClick={() => void timeline.refetch()}>Retry</button>
    </p>}
    {onRepair && shots && shots.length >= 2 && <button type="button" className="underline" aria-expanded={manualOpen}
      onClick={() => setManualOpen(current => !current)}>Repair a time range</button>}
    {((shots && shots.length < 2) || manualOpen || (timeline.isError && onRepair)) && <div className="space-y-2">
      <p className="text-neutral-600">{isMovie && shots && shots.length < 2
        ? 'This cut has no neighboring shot timings. Choose a time range to review it.'
        : 'Choose the part of the cut to review or repair.'}</p>
      <div className="flex flex-wrap gap-3">
        {(['start', 'end'] as const).map(field => <label key={field}>
          {field === 'start' ? 'Review start (seconds)' : 'Review end (seconds)'}
          <input type="number" min={0} max={duration} step="0.001" value={manualRange[field]}
            disabled={repairing} className="block w-28 rounded border px-2 py-1" onChange={event => updateManualRange(field, Number(event.target.value))} />
        </label>)}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="underline disabled:opacity-40" disabled={!validRange}
          onClick={() => void playManualRange()}>Play review range</button>
        {makeClip && <button type="button" className="underline disabled:opacity-40" disabled={!validRange}
          onClick={() => makeClip(manualRange)}>Make a reel of this range</button>}
      </div>
      {onRepair && <div className="space-y-2 border-t pt-3">
        <p className="text-xs text-neutral-600">Use an MP4 at least as long as this range. Its picture is center-cropped to match your cut. The original recording and captions carry over.</p>
        <label className="block">Replacement MP4
          <input type="file" accept=".mp4,video/mp4" disabled={repairing}
            className="mt-1 block w-full text-sm" onChange={event => {
              setReplacement(event.currentTarget.files?.[0])
              setError('')
            }} />
        </label>
        <button type="button" className="underline disabled:opacity-40"
          disabled={repairing || !validRange || !replacement}
          onClick={() => void repairPicture()}>{repairing ? 'Saving repaired cut…' : 'Save new private cut'}</button>
      </div>}
    </div>}
    {shots && shots.length < 2 && <p className="text-neutral-600">This cut needs at least two shots with saved timings.</p>}
    {shots && shot && shots.length >= 2 && <>
      <label className="block">Shot to review
        <select className="mt-1 block w-full rounded border p-2" value={index} onChange={event => {
          const next = Number(event.target.value)
          remember(next)
          if (player.current) {
            player.current.pause()
            player.current.currentTime = shots[next].start
          }
        }}>
          {shots.map((item, position) => <option key={position} value={position}>
            {position + 1}. Scene {item.scene_index + 1}{scenes[item.scene_index]?.narration ? ` · ${scenes[item.scene_index].narration}` : ''}
          </option>)}
        </select>
      </label>
      <p className="text-xs text-neutral-600">Scene {shot.scene_index + 1} · {shot.start.toFixed(2)}–{shot.end.toFixed(2)} s</p>
      <div className="flex flex-wrap gap-3">
        {index > 0 && <button type="button" className="underline" onClick={() => void playWith(index - 1)}>Play with previous shot</button>}
        {index + 1 < shots.length && <button type="button" className="underline" onClick={() => void playWith(index + 1)}>Play with next shot</button>}
        {makeClip && <button type="button" className="underline" onClick={() => {
          remember(index)
          const neighbor = index + 1 < shots.length ? index + 1 : index - 1
          makeClip({start: shots[Math.min(index, neighbor)].start, end: shots[Math.max(index, neighbor)].end})
        }}>Make a reel of this transition</button>}
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </details>
}

function PublishForm({
  genData,
  genId,
  channels,
  onPublish,
  onPublishLater,
  onAudioRemixed,
  onNewEpisode,
  startAt,
  continueSeries,
  publishing,
  initialPortrait,
}: {
  genData: GenData
  genId: string
  channels: any[]
  onPublish: (form: PublishValues) => void
  onPublishLater: () => void
  onNewEpisode: (id: string, time?: number) => void
  startAt?: number
  continueSeries: boolean
  onAudioRemixed: (generation: GenData) => void
  publishing: boolean
  initialPortrait?: string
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
  const player = useRef<HTMLVideoElement>(null)
  const playRange = usePreviewRangePlayback(player, previewUrl)
  const [previewDuration, setPreviewDuration] = useState(0)
  const workspaceStorage = `vidora.kids.workspace.${genId}.${genData.result?.video?.path}`
  const [workspace, setWorkspace] = useState<StudioWorkspace>(() => {
    if (initialPortrait) return 'clips'
    try {
      const saved = sessionStorage.getItem(workspaceStorage) as StudioWorkspace | null
      return STUDIO_WORKSPACES.some(item => item.id === saved) ? saved! : 'review'
    } catch {
      return 'review'
    }
  })
  useEffect(() => {
    try { sessionStorage.setItem(workspaceStorage, workspace) }
    catch { /* The workspace remains usable when browser storage is unavailable. */ }
  }, [workspace, workspaceStorage])
  const [lineSelection, setLineSelection] = useState<PreviewRange>()
  const [correctionMoment, setCorrectionMoment] = useState<{time: number}>()
  const hasRetainedShots = !!genData.result?.scene_takes?.length
  const canCorrect = genData.status === 'media_ready' && hasRetainedShots
  const canUploadRepair = ['media_ready', 'published'].includes(genData.status)
  const [reviewedCut, setReviewedCut] = useState<string | null>(null)
  const [savingReview, setSavingReview] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const ownerId = useAuthStore(state => state.user?.id)
  const sourceVersion = genData.result?.video?.path
  const savedSummary = genData.story_summaries?.[sourceVersion]
  const cardVersions = genData.series_card_versions?.[sourceVersion] ?? []
  const savedCard = cardVersions[cardVersions.length - 1] ?? genData.series_card
  const [card, setCard] = useState(() => initialCard(genData, savedCard))
  const [readingCardAssets, setReadingCardAssets] = useState(0)
  const [savingCard, setSavingCard] = useState(false)
  const cardDirty = JSON.stringify(card) !== JSON.stringify(initialCard(genData, savedCard))
  function readCardAsset(file: File | undefined, audio: boolean, apply: (data: string) => void) {
    if (!file) return
    if (audio ? (!/\.wav$/i.test(file.name) || file.size > 400_000) :
      (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 2_000_000)) {
      setReviewError(audio ? 'Choose a WAV sample up to eight seconds and 400 KB.' : 'Choose a JPEG or PNG up to 2 MB.')
      return
    }
    setReviewError('')
    setReadingCardAssets(count => count + 1)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') apply(reader.result)
    }
    reader.onerror = () => setReviewError('Could not read the file. Choose it again.')
    reader.onloadend = () => setReadingCardAssets(count => count - 1)
    reader.readAsDataURL(audio ? new Blob([file], {type: 'audio/wav'}) : file)
  }
  const sequelStorage = `vidora.sequel.${ownerId}.${genId}.${sourceVersion}`
  const [sequel, setSequel] = useState(() => {
    const initial: {title: string; ending: string; idea: string; setting: string; key: string; revision: number} = {
      title: '', ending: savedSummary?.text ?? closingSceneDraft(genData),
      idea: '', setting: '', key: crypto.randomUUID(), revision: savedSummary?.revision ?? 0,
    }
    try {
      const draft = JSON.parse(localStorage.getItem(sequelStorage) || '{}')
      return { ...initial, ...draft, revision: initial.revision,
        ending: (draft.revision ?? 0) === initial.revision ? draft.ending ?? initial.ending : initial.ending } as typeof initial
    } catch { return initial }
  })
  const queryClient = useQueryClient()
  const briefQueryKey = ['kids-sequel-brief', ownerId, genId, sourceVersion]
  const cloudBrief = useQuery({
    queryKey: briefQueryKey,
    queryFn: () => kidsApi.sequelBrief(genId, sourceVersion),
    enabled: !!ownerId && !!sourceVersion && genData.purpose === 'movie',
    refetchOnWindowFocus: false,
    retry: false,
  })
  const savedBrief = cloudBrief.data?.brief
  const usedDraftKey = cloudBrief.data?.used_key
  const [savingBrief, setSavingBrief] = useState(false)
  const [briefError, setBriefError] = useState('')
  useEffect(() => {
    setSequel(current => {
      if (usedDraftKey && current.key === usedDraftKey) return {...current, key: crypto.randomUUID()}
      if (savedBrief && !current.title && !current.idea) return {...current, ...savedBrief, setting: savedBrief.setting ?? ''}
      return current
    })
  }, [savedBrief, usedDraftKey])
  const briefMatches = !!savedBrief && savedBrief.key === sequel.key &&
    savedBrief.title === sequel.title && savedBrief.idea === sequel.idea &&
    (savedBrief.setting ?? '') === sequel.setting

  async function saveBrief() {
    if (!cloudBrief.data || savingBrief) return
    setSavingBrief(true)
    setBriefError('')
    try {
      const updated = await kidsApi.saveSequelBrief(genId, sourceVersion, cloudBrief.data.version, sequel)
      queryClient.setQueryData(briefQueryKey, updated)
    } catch (error) {
      setBriefError(apiErrorMessage(error, 'Could not save your brief.'))
      await cloudBrief.refetch()
    } finally { setSavingBrief(false) }
  }

  const { title: nextTitle, ending, idea: nextIdea } = sequel
  const summaryConfirmed = !!savedSummary && ending.trim() === savedSummary.text
  const storySummaryInput = useRef<HTMLTextAreaElement>(null)
  const nextTitleInput = useRef<HTMLInputElement>(null)
  const continuationReady = !!previewUrl && reviewedCut === previewUrl
  const focusedContinuation = useRef(false)
  useEffect(() => {
    if (!continueSeries || !continuationReady || focusedContinuation.current) return
    const field = summaryConfirmed ? nextTitleInput.current : storySummaryInput.current
    if (field) {
      field.focus()
      focusedContinuation.current = true
    }
  }, [continueSeries, continuationReady, summaryConfirmed])
  useEffect(() => {
    if (ownerId && genData.purpose === 'movie') localStorage.setItem(sequelStorage, JSON.stringify(sequel))
  }, [ownerId, genData.purpose, sequelStorage, sequel])
  const [starting, setStarting] = useState(false)
  const [savingSummary, setSavingSummary] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [generatingMetadata, setGeneratingMetadata] = useState(false)
  const [metadataError, setMetadataError] = useState<string | null>(null)
  const [metadataWarning, setMetadataWarning] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    setPreviewDuration(0)
    setPreviewUrl(null)
    setReviewedCut(null)
    kidsApi.preview(genId)
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setPreviewUrl(objectUrl)
        if (sourceVersion && genData.approved_cut === sourceVersion) setReviewedCut(objectUrl)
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

  async function reviewCut(approved: boolean) {
    setSavingReview(true)
    setReviewError('')
    try {
      await kidsApi.reviewCut(genId, sourceVersion, approved, genData.caption_versions?.[sourceVersion]?.revision ?? 0)
      setReviewedCut(approved ? previewUrl : null)
    } catch (e) { setReviewError(apiErrorMessage(e, 'Could not save this review.')) }
    finally { setSavingReview(false) }
  }

  async function confirmCard() {
    setSavingCard(true)
    setReviewError('')
    try {
      const confirmed = await kidsApi.confirmSeriesCard(genId, sourceVersion, savedCard?.revision ?? 0, card)
      setCard(initialCard(genData, confirmed))
      onAudioRemixed({ ...genData, approved_cut: sourceVersion, series_card_versions: {
        ...genData.series_card_versions, [sourceVersion]: [...cardVersions, confirmed],
      } })
    } catch (e) { setReviewError(apiErrorMessage(e, 'Could not save this series card.')) }
    finally { setSavingCard(false) }
  }

  async function approveSummary() {
    setSavingSummary(true)
    setReviewError('')
    try {
      const summary = await kidsApi.approveStorySummary(genId, sourceVersion, savedSummary?.revision ?? 0, ending)
      setSequel(prev => ({ ...prev, ending: summary.text, revision: summary.revision }))
      onAudioRemixed({ ...genData, approved_cut: sourceVersion,
        story_summaries: { ...genData.story_summaries, [sourceVersion]: summary } })
    } catch (e) { setReviewError(apiErrorMessage(e, 'Could not save this episode summary.')) }
    finally { setSavingSummary(false) }
  }

  async function continueEpisode() {
    setStarting(true)
    setReviewError('')
    try {
      const result = await kidsApi.generate({
        draftKey: sequel.key, predecessorId: genId, predecessorVersion: sourceVersion, summaryRevision: savedSummary?.revision, seriesCardRevision: savedCard?.revision ?? 0,
        episodeSetting: savedCard ? sequel.setting.trim() || undefined : undefined,
        title: nextTitle, outline: nextIdea, channel: genData.channel, purpose: 'movie',
        style: genData.style, audioMode: genData.audio_mode ?? 'native',
        aspectRatio: genData.aspect_ratio === '16:9' ? '16:9' : '9:16',
        targetDurationSeconds: 20,
      })
      if (!result.gen_id) throw new Error('Could not start the next episode.')
      localStorage.removeItem(sequelStorage)
      onNewEpisode(result.gen_id)
    } catch (e) { setReviewError(apiErrorMessage(e, 'Could not start the next episode.')) }
    finally { setStarting(false) }
  }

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
        <div className="sticky top-0 z-20 overflow-hidden rounded-xl border border-neutral-800 bg-black shadow-sm">
          <video
            ref={player}
            src={previewUrl}
            onLoadedMetadata={event => {
              const media = event.currentTarget
              setPreviewDuration(Math.floor(media.duration * 100) / 100)
              if (startAt !== undefined) media.currentTime = Math.min(startAt, media.duration)
            }}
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

      <nav aria-label="Studio workspaces" className="sticky top-[min(420px,42vh)] z-10 grid grid-cols-2 gap-2 rounded-lg border bg-white p-2 shadow-sm sm:grid-cols-5">
        {STUDIO_WORKSPACES.filter(item => item.id !== 'series' || genData.purpose === 'movie').map(item => (
          <button key={item.id} type="button" aria-pressed={workspace === item.id}
            onClick={() => setWorkspace(item.id)}
            className={cn(
              'min-h-11 rounded-md px-3 py-2 text-left transition-colors sm:text-center',
              workspace === item.id
                ? 'bg-neutral-900 text-white'
                : 'text-neutral-700 hover:bg-neutral-100',
            )}>
            <span className="block text-xs font-semibold">{item.label}</span>
            <span className={cn('hidden text-[10px] sm:block', workspace === item.id ? 'text-neutral-300' : 'text-neutral-500')}>
              {item.description}
            </span>
          </button>
        ))}
      </nav>

      {workspace === 'review' && previewUrl && previewDuration > 0 && sourceVersion && (genData.purpose === 'movie' || canUploadRepair) &&
        <MovieShotReview key={sourceVersion} genId={genId} sourceVersion={sourceVersion} player={player}
          hasInitialSeek={startAt !== undefined} scenes={genData.kling_prompt?.segments ?? []} duration={previewDuration} playRange={playRange}
          onRepair={canUploadRepair ? onNewEpisode : undefined} isMovie={genData.purpose === 'movie'}
          makeClip={genData.aspect_ratio === '16:9' ? range => {
            setLineSelection({...range})
            setWorkspace('clips')
          } : undefined} />}
      {(genData.correction_of || genData.chorus_repeat_of) && <button type="button" className="text-sm underline"
        onClick={() => onNewEpisode((genData.correction_of || genData.chorus_repeat_of)!)}>Open the original cut</button>}
      {workspace === 'review' && previewUrl && canCorrect &&
        <SceneCorrectionEditor key={sourceVersion} genId={genId} source={sourceVersion} player={player}
          moment={correctionMoment} saved={genData.correction_notes} lockByDefault={genData.purpose === 'rhyme'}
          pictureOnly={!!genData.result?.locked_recording || sourceVersion !== genData.result?.native_video?.path} onOpen={onNewEpisode} />}
      {workspace === 'review' && previewUrl && previewDuration > 0 && <CaptionEditor key={`captions-${previewUrl}`} genId={genId} data={genData}
        duration={previewDuration} player={player} previewUrl={previewUrl} onPlayRange={playRange}
        onFixMoment={canCorrect ? time => setCorrectionMoment({time}) : undefined}
        onKeepChorus={chorus => onAudioRemixed({...genData,
          chorus_versions: {...genData.chorus_versions, [sourceVersion]: chorus}})}
        onRepeat={onNewEpisode}
        onMakeClip={genData.aspect_ratio === '16:9' ? range => {
          setLineSelection({...range})
          setWorkspace('clips')
        } : undefined} onSave={version => {
          setReviewedCut(null)
          onAudioRemixed({...genData, approved_cut: undefined,
            caption_versions: {...genData.caption_versions, [sourceVersion]: version}})
        }} />}
      {workspace === 'clips' && previewUrl && genData.status === 'media_ready' && <FrameCover key={`cover-${previewUrl}`} video={player} name={genId}
        load={() => kidsApi.loadCover(genId, sourceVersion)}
        save={image => kidsApi.saveCover(genId, genData.result?.video?.path, image)} />}
      {workspace === 'clips' && previewUrl && previewDuration > 0 && genData.aspect_ratio === '16:9' &&
        <PortraitExport key={`portrait-${previewUrl}`} genId={genId} sourceVersion={sourceVersion} duration={previewDuration} player={player}
          lineSelection={lineSelection} captionRevision={genData.caption_versions?.[sourceVersion]?.revision ?? 0} channels={channels} title={genData.title || ''} sourceChannel={genData.channel} initialPortrait={initialPortrait} />}

      {workspace === 'publish' && genData.status === 'published' && genData.cover_delivery && <CoverDelivery genData={genData} genId={genId} />}

      {genData.publish_error && (
        <div className="flex items-start gap-2 px-3 py-2.5 bg-red-50 border border-red-100 rounded-md">
          <AlertCircle size={12} className="text-red-500 mt-0.5" />
          <p className="text-[11px] text-red-700">
            Publishing failed, but the video is still ready and no credits were charged again. {genData.publish_error}
          </p>
        </div>
      )}

      {workspace === 'sound' && <AudioRemixPanel key={genId}
        lockedLyrics={genData.locked_lyrics}
        genId={genId}
        sourceVersion={sourceVersion}
        masterPlayer={player}
        masterUrl={previewUrl}
        versions={(genData.result?.audio_versions ?? []) as SavedAudioVersion[]}
        onRemixed={onAudioRemixed}
      />}

      {workspace === 'publish' && <div>
        <label htmlFor="kids-review-title" className="block text-[11px] font-medium text-[#525252] mb-1">Full episode title on YouTube</label>
        <input
          id="kids-review-title"
          type="text"
          value={form.title}
          onChange={set('title')}
          disabled={generatingMetadata}
          className="w-full h-9 px-3 text-[13px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors"
        />
      </div>}

      {workspace === 'publish' && <div>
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
      </div>}

      {workspace === 'publish' && <div>
        <label htmlFor="kids-review-description" className="block text-[11px] font-medium text-[#525252] mb-1">Description</label>
        <textarea
          id="kids-review-description"
          value={form.description}
          onChange={set('description')}
          disabled={generatingMetadata}
          rows={4}
          className="w-full px-3 py-2 text-[12px] text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-md focus:outline-none focus:border-[#0A0A0A] transition-colors resize-none"
        />
      </div>}

      {workspace === 'publish' && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
      </div>}

      <div className="sticky bottom-0 z-30 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3 shadow-[0_-8px_24px_rgba(0,0,0,0.04)]">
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
        <label className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" disabled={!sourceVersion || !previewUrl || savingReview}
          checked={!!previewUrl && reviewedCut === previewUrl}
          onChange={event => void reviewCut(event.target.checked)} /> I reviewed this cut’s picture and sound</label>
        {workspace === 'publish' && <button
          onClick={() => onPublish({ ...form, reviewedVersion: sourceVersion })}
          disabled={!previewUrl || savingReview || reviewedCut !== previewUrl || publishing || generatingMetadata || genData.status === 'published' || !form.channel || !form.title.trim()}
          className="flex min-h-11 items-center gap-2 rounded-md bg-[#0A0A0A] px-6 text-[13px] font-medium text-white transition-colors hover:bg-[#262626] disabled:opacity-40"
        >
          {publishing
            ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
            : <ChevronRight size={13} strokeWidth={1.5} />
          }
          Publish to YouTube
        </button>}
      </div>
      {reviewError && <p role="alert" className="text-sm text-red-700">{reviewError}</p>}
      {workspace === 'series' && genData.purpose === 'movie' && previewUrl && reviewedCut === previewUrl && <div className="space-y-3 rounded border p-3 text-sm">
        <label className="block font-medium" htmlFor="kids-episode-summary">Episode summary</label>
        <textarea ref={storySummaryInput} id="kids-episode-summary" value={ending} maxLength={1600}
          disabled={savingSummary || starting} onChange={event => setSequel({...sequel, ending: event.target.value})}
          className="block w-full rounded border p-2 font-normal" />
        <p>{summaryConfirmed ? 'Approved for this cut. Future episodes can use these facts.' :
          'Check this draft against the finished movie. Include what changed and what the characters should remember.'}</p>
        <button type="button" className="underline" disabled={!ending.trim() || savingCard || savingSummary || starting || summaryConfirmed}
          onClick={() => void approveSummary()}>{savingSummary ? 'Saving…' : 'Approve episode summary'}</button>
        <details className="rounded border p-3">
          <summary>Series card{savedCard ? ` · version ${savedCard.revision}` : ''}</summary>
          <p className="my-2">Set the recurring details for the next episode.</p>
          {genData.episode_setting && <p className="mb-2 text-xs">This episode takes place in {genData.episode_setting}.</p>}
          <fieldset disabled={savingSummary || savingCard || starting || readingCardAssets > 0} className="space-y-3">
            <label className="block">Recurring setting<input className="block w-full rounded border p-2"
              value={card.setting} maxLength={1600} onChange={event => setCard({...card, setting: event.target.value})} /></label>
            <label className="block">Setting reference image (optional)
              <input className="block w-full" type="file" accept="image/jpeg,image/png" onChange={event => {
                readCardAsset(event.target.files?.[0], false, setting_artwork => setCard(current => ({...current, setting_artwork})))
                event.target.value = ''
              }} />
            </label>
            <p className="text-xs text-neutral-600">JPEG or PNG up to 2 MB. Used when the episode takes place in the recurring setting.</p>
            {card.setting_artwork && <div>
              <img className="h-24 rounded object-contain" src={card.setting_artwork} alt="Recurring setting reference" />
              <button type="button" className="underline" onClick={() => setCard(current => ({...current, setting_artwork: ''}))}>Remove setting image</button>
            </div>}
            {episodeProfiles(genData).map((profile, index) => <fieldset className="space-y-2 rounded border p-2" key={profile.id ?? index}>
              <legend>{profile.profile_name}</legend>
              {profile.image_data_url && <img className="h-16 w-16 rounded object-contain" src={profile.image_data_url} alt={profile.profile_name + ' character reference'} />}
              {profile.character_lock && <p>{profile.character_lock}</p>}
              <p>Kling voice · {profile.kling_voice_id || 'Unassigned'}</p>
              {Object.entries(profile.voice_assignments ?? {}).map(([speaker, voice]) =>
                <p key={speaker}>Dialogue voice · {speaker} · {voice}</p>)}
              {([['outfit', 'Usual outfit', 400], ['height', 'Relative height', 200], ['personality', 'Personality cue', 400],
                ['pronunciation', 'Name pronunciation (optional)', 160]] as const).map(([field, label, maxLength]) =>
                <label key={field} className="block">{label}<input className="block w-full rounded border p-1"
                  value={card.cast[index]?.[field] ?? ''} maxLength={maxLength}
                  onChange={event => setCard({...card, cast: card.cast.map((row, i) => i === index ? {...row, [field]: event.target.value} : row)})} /></label>)}
              <label className="block">Pronunciation sample (optional)
                <input className="block w-full" type="file" accept=".wav,audio/wav" onChange={event => {
                  readCardAsset(event.target.files?.[0], true, pronunciation_audio =>
                    setCard(current => ({...current, cast: current.cast.map((row, i) => i === index ? {...row, pronunciation_audio} : row)})))
                  event.target.value = ''
                }} />
              </label>
              <p className="text-xs text-neutral-600">WAV up to eight seconds and 400 KB. Sample playback is for review. Kling receives the written pronunciation.</p>
              {card.cast[index]?.pronunciation_audio && <div>
                <audio controls preload="none" src={card.cast[index].pronunciation_audio} aria-label={profile.profile_name + ' pronunciation sample'} />
                <button type="button" className="underline" onClick={() => setCard(current => ({...current,
                  cast: current.cast.map((row, i) => i === index ? {...row, pronunciation_audio: ''} : row),
                }))}>Remove pronunciation sample</button>
              </div>}
            </fieldset>)}
            <button type="button" className="underline" disabled={!card.setting.trim() || (!!savedCard && !cardDirty)}
              onClick={() => void confirmCard()}>{savingCard ? 'Saving…' : 'Confirm series card'}</button>
            {cardDirty && <button type="button" className="ml-3 underline" onClick={() => setCard(initialCard(genData, savedCard))}>Discard card edits</button>}
          </fieldset>
        </details>
        <details open={continueSeries || undefined}><summary>Create next episode</summary>
        <p className="my-2">Episode {(genData.episode_number ?? 1) + 1} follows {genData.title} with the saved cast, voices, setting and story summary.</p>
        <label className="block">Next episode title<input ref={nextTitleInput} maxLength={180} value={nextTitle} onChange={event => setSequel({...sequel, title: event.target.value})}
          className="block w-full border rounded p-2" /></label>
        <label className="block">What happens next?<textarea maxLength={6000} value={nextIdea} onChange={event => setSequel({...sequel, idea: event.target.value})}
          className="block w-full border rounded p-2" /></label>
        <div className="my-3 space-y-2 rounded border bg-neutral-50 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="underline disabled:opacity-40"
              disabled={savingBrief || starting || cloudBrief.isFetching || !cloudBrief.data || briefMatches ||
                (!nextTitle.trim() && !nextIdea.trim())}
              onClick={() => void saveBrief()}>
              {savingBrief ? 'Saving brief…' : savedBrief && !briefMatches ? 'Replace saved brief' : 'Save brief to account'}
            </button>
            {savedBrief && !briefMatches && <button type="button" className="underline" disabled={savingBrief || starting}
              onClick={() => {
                setSequel(current => ({...current, ...savedBrief, setting: savedBrief.setting ?? ''}))
                setBriefError('')
              }}>Load saved brief</button>}
          </div>
          {briefMatches && <p role="status">Saved to your account. You can reopen this brief on another device.</p>}
          {savedBrief && !briefMatches && <p className="text-xs text-neutral-600">Your account has a different brief for this cut.</p>}
          {cloudBrief.isError && <p>Could not check the account brief.{' '}
            <button type="button" className="underline" onClick={() => void cloudBrief.refetch()}>Retry</button>
          </p>}
          {briefError && <p role="alert" className="text-red-700">{briefError}</p>}
        </div>
        {savedCard && <label className="block">Setting for this episode (optional)
          <input value={sequel.setting} maxLength={1600} placeholder={savedCard.setting}
            onChange={event => setSequel({...sequel, setting: event.target.value})}
            className="block w-full rounded border p-2" />
        </label>}
        {cardDirty && <p>Confirm or discard your series card edits before continuing.</p>}
        <button type="button" className="mt-2 underline" disabled={cardDirty || savingCard || savingReview || savingSummary || savingBrief || starting || !summaryConfirmed || !nextTitle.trim() || !nextIdea.trim()}
          onClick={() => void continueEpisode()}>Prepare 20-second storyboard</button>
        </details>
      </div>}
      {workspace === 'series' && genData.purpose === 'movie' && (!previewUrl || reviewedCut !== previewUrl) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Review the cut’s picture and sound in the Review workspace before confirming series facts or continuing.
          <button type="button" className="ml-2 underline" onClick={() => setWorkspace('review')}>Open Review</button>
        </div>
      )}
    </div>
  )
}

type SavedAudioVersion = {
  id: string
  video_path?: string
  audio_mode: 'voice' | 'dialogue' | 'music' | 'native'
  audio?: {provider?: string; model?: string}
}

function SavedAudioComparison({genId, versions, sourceVersion, masterPlayer, masterUrl, busy, onApply}: {
  genId: string; versions: SavedAudioVersion[]; sourceVersion?: string
  masterPlayer: React.RefObject<HTMLVideoElement | null>; masterUrl: string | null; busy: boolean; onApply: (id: string) => void
}) {
  const [selected, setSelected] = useState('')
  const [preview, setPreview] = useState<{id: string; url?: string; error?: string}>()
  const [attempt, setAttempt] = useState(0)
  const playhead = useRef(0)
  const player = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (!selected || selected === 'current') return
    let cancelled = false
    let url: string | undefined
    kidsApi.preview(genId, selected).then(blob => {
      if (cancelled) return
      url = URL.createObjectURL(blob)
      setPreview({id: selected, url})
    }).catch(() => {
      if (!cancelled) setPreview({id: selected, error: 'Could not load this take.'})
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [genId, selected, attempt])

  const match = versions.find(version => version.id === selected)
  const current = versions.find(version => version.video_path && version.video_path === sourceVersion)
  const url = selected === 'current' ? masterUrl :
    preview?.id === selected ? preview?.url : undefined
  const canApply = !!match && match.video_path !== sourceVersion && !!url
  const labels = {native: 'Kling native sound', music: 'Music soundtrack', voice: 'Voice narration', dialogue: 'Character dialogue'}

  return <section aria-label="Compare saved audio" className="space-y-3 rounded-md border bg-white p-3 text-sm">
    <h3 className="font-semibold">Compare saved audio</h3>
    <p className="text-xs text-neutral-600">Switch takes to hear the same moment. Choose which take to use after listening.</p>
    <label className="block">Take to audition
      <select className="mt-1 block w-full rounded border bg-white px-2 py-2" value={selected}
        onChange={event => {
          playhead.current = player.current?.currentTime ?? (selected ? playhead.current : masterPlayer.current?.currentTime ?? 0)
          player.current?.pause()
          setPreview(undefined)
          setSelected(event.target.value)
        }}>
        <option value="">Select a take</option>
        {!current && sourceVersion && <option value="current">Current cut</option>}
        {versions.map((version, index) => <option key={version.id} value={version.id}>
          {index + 1}. {labels[version.audio_mode]}{version.audio?.provider ? ' · ' + version.audio.provider : ''}
          {version.video_path === sourceVersion ? ' · Current cut' : ''}
        </option>)}
      </select>
    </label>
    {selected && (url ? <video key={url} ref={player} src={url} controls playsInline aria-label="Audio take preview"
      className="max-h-64 w-full rounded bg-black" onPlay={() => masterPlayer.current?.pause()}
      onLoadedMetadata={event => {
        const media = event.currentTarget
        if (Number.isFinite(media.duration)) {
          media.currentTime = Math.min(playhead.current, Math.max(0, media.duration - 0.1))
        }
      }} /> : preview?.id === selected && preview?.error
        ? <p role="alert">{preview.error} <button type="button" className="underline" onClick={() => {
          setPreview(undefined)
          setAttempt(value => value + 1)
        }}>Retry</button></p>
        : <p role="status">Loading take…</p>)}
    {canApply && <button type="button" disabled={busy} className="rounded bg-neutral-900 px-3 py-2 text-white disabled:opacity-50"
      onClick={() => { player.current?.pause(); onApply(selected) }}>Use this take</button>}
  </section>
}

function AudioRemixPanel({
  lockedLyrics,
  genId,
  versions,
  sourceVersion,
  masterPlayer,
  masterUrl,
  onRemixed,
}: {
  genId: string
  lockedLyrics?: string
  versions: SavedAudioVersion[]
  sourceVersion?: string
  masterPlayer: React.RefObject<HTMLVideoElement | null>
  masterUrl: string | null
  onRemixed: (generation: GenData) => void
}) {
  const [mode, setMode] = useState<'voice' | 'dialogue' | 'music' | 'native'>('native')
  const [voiceId, setVoiceId] = useState('')
  const [musicPrompt, setMusicPrompt] = useState(lockedLyrics || 'Warm, playful instrumental story music with a gentle uplifting ending')
  const [musicSyncMode, setMusicSyncMode] = useState<'trim' | 'loop'>('trim')
  const [musicProvider, setMusicProvider] = useState<'auto' | 'elevenlabs' | 'suno'>(lockedLyrics ? 'suno' : 'auto')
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
      {versions.length > 0 && <SavedAudioComparison genId={genId} versions={versions} sourceVersion={sourceVersion}
        masterPlayer={masterPlayer} masterUrl={masterUrl} busy={busy} onApply={async id => {
          setBusy(true)
          setError(null)
          try {
            const result = await kidsApi.audioSelect(genId, id)
            onRemixed(result.generation)
          } catch (selectionError) {
            setError(apiErrorMessage(selectionError, 'Could not use that audio take'))
          } finally {
            setBusy(false)
          }
        }} />}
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
            disabled={!!lockedLyrics}
            value={musicProvider}
            onChange={event => setMusicProvider(event.target.value as typeof musicProvider)}
            className="w-full h-8 px-2 text-[11px] border border-[#E5E5E5] rounded bg-white"
          >
            <option value="auto">Account default{musicSetting.data ? ` (${musicSetting.data.provider === 'suno' ? 'Suno' : 'ElevenLabs Music'})` : ''}</option>
            <option value="elevenlabs">ElevenLabs Music</option>
            <option value="suno">Suno</option>
          </select>
          <textarea
            readOnly={!!lockedLyrics}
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
  reviewedVersion?: string
  title: string
  description: string
  tags: string
  channel: string
  visibility: 'private' | 'unlisted' | 'public'
}

// ── Success Card ──────────────────────────────────────────────────────────────

function CoverDelivery({ genData, genId }: { genData: GenData; genId: string }) {
  const [delivery, setDelivery] = useState(genData.cover_delivery)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function retry() {
    setBusy(true); setError('')
    try { setDelivery(await kidsApi.retryCover(genId)) }
    catch (e) { setError(apiErrorMessage(e, 'Could not deliver the cover.')) }
    finally { setBusy(false) }
  }
  return <div className="text-sm" role="status">
    {delivery?.ok ? 'Cover accepted by YouTube.' : delivery?.detail || 'Cover delivery pending.'}
    {!delivery?.ok && <button className="ml-2 underline" disabled={busy} onClick={() => void retry()}>Retry cover only</button>}
    {error && <p role="alert">{error}</p>}
  </div>
}

function SuccessCard({ genId, genData, onNew, onReviewAudio }: {
  genId: string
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
      {genData.cover_delivery && <CoverDelivery genData={genData} genId={genId} />}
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
  fromBrief = false,
  onSave,
  onClose,
  onGenerateImage,
  onAnalyzeImage,
  saving,
  generatingImage,
  analyzingImage,
}: {
  profile: CharProfile
  fromBrief?: boolean | null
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
    <aside className={cn('w-full flex-shrink-0 bg-white border-[#E5E5E5] flex flex-col',
      fromBrief ? 'max-w-lg md:border-x' : 'md:w-[280px] md:border-l')}>
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E5E5]">
        <p className="text-[11px] font-semibold text-[#0A0A0A]">
          {isNew ? 'New Character' : 'Edit Character'}
        </p>
        <button
          aria-label="Close character editor"
          onClick={onClose}
          className="w-6 h-6 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] rounded transition-colors"
        >
          <X size={13} strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {fromBrief && <p className="text-xs text-neutral-600">{isNew
          ? 'Saving adds the character to this channel’s active cast and returns to your brief.'
          : 'Save your changes to return to the brief.'}</p>}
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
  const projectRequest = useRef(0)
  const [genData, setGenData] = useState<GenData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [approving, setApproving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [savedForLater, setSavedForLater] = useState(false)
  const location = useLocation()
  const locationKey = location.key
  const projectParams = new URLSearchParams(location.search)
  const linkedProject = projectParams.get('project')
  const linkedPortrait = projectParams.get('portrait')
  const handoff = location.state?.widescreenBrief
  const animationStorageKey = user?.id ? `vidora.animation.generation.${user.id}` : null

  useEffect(() => {
    if (!animationStorageKey || genId || handoff || linkedProject) return
    const stored = window.localStorage.getItem(animationStorageKey)
    if (!stored) return
    setGenId(stored)
    setPhase('gen_loading')
  }, [animationStorageKey, genId, handoff, linkedProject])

  // ── Characters state ───────────────────────────────────────────────────────
  const [charChannel, setCharChannel] = useState('')
  const [editChar, setEditChar] = useState<CharProfile | null | 'new'>('new' as any)
  const [showEditPanel, setShowEditPanel] = useState(false)
  const [charSaving, setCharSaving] = useState(false)
  const [returnToBrief, setReturnToBrief] = useState(false)
  const [charGeneratingImage, setCharGeneratingImage] = useState(false)
  const [charAnalyzingImage, setCharAnalyzingImage] = useState(false)
  const [showAIModal, setShowAIModal] = useState(false)
  const [aiGenerating, setAIGenerating] = useState(false)

  // ── Shared data ────────────────────────────────────────────────────────────
  const { data: channels = [] } = useQuery({
    queryKey: ['channels', {owner: user?.id, all: false, strategy: false}],
    queryFn: () => channelsApi.list(),
    enabled: !!user?.id,
  })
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
    queryKey: ['kids-generations', user?.id],
    enabled: Boolean(user?.id) && phase === 'setup',
    queryFn: () => kidsApi.generations(),
    staleTime: 30_000,
    retry: false,
  })

  const resumeProject = recentGenerations?.generations.find(project => project.status === 'prompts_ready')
  const projectGroups = new Map<string, NonNullable<typeof recentGenerations>['generations']>()
  for (const project of recentGenerations?.generations ?? []) {
    if (project.gen_id === resumeProject?.gen_id) continue
    const key = project.series_id || project.gen_id
    const group = projectGroups.get(key) ?? []
    group.push(project)
    projectGroups.set(key, group)
  }

  // Episode price + animation coverage. BOTH come from the server: the charge is
  // derived from the measured Kling cost, so a hard-coded number here drifts
  // from what the customer actually pays -- the old flat `anime_episode` recipe
  // was 6-13x below the real charge.
  const [preferredCoverage, setCoverage] = useState(DEFAULT_COVERAGE)
  const coverage = genData?.locked_lyrics ? 1 : preferredCoverage
  const [resolution, setResolution] = useState<AnimationResolution>('720p')
  const [quote, setQuote] = useState<EpisodeQuote | null>(null)
  const storyboard = genData?.kling_prompt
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
    setQuote(null)
    kidsApi.quote(genId, coverage, resolution)
      .then((q: EpisodeQuote) => { if (!cancelled) setQuote(q) })
      .catch(() => { if (!cancelled) setQuote(null) })
    return () => { cancelled = true }
  }, [phase, genId, coverage, resolution, storyboard])

  useEffect(() => {
    if (!genData || phase !== 'review') return
    const sceneCount = genData.kling_prompt?.segments?.length ?? 0
    if (sceneCount > 0 && sceneCount <= 6 &&
        (genData.audio_mode !== 'native' || genData.kling_prompt?.segments?.some(scene => scene.performance_type))) setCoverage(1)
  }, [genData, phase])

  const { data: charData, refetch: refetchChars } = useQuery({
    queryKey: ['character-profiles', user?.id, charChannel],
    queryFn: () => characterApi.list(charChannel || ''),
    enabled: !!user?.id && tab === 'characters' && channels.some(channel => channel.slug === charChannel),
  })
  const profiles: CharProfile[] = charData ?? []

  // ── Polling ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!genId) return
    if (phase !== 'gen_loading' && phase !== 'media_loading' && phase !== 'publishing') return

    const controller = new AbortController()
    const request = projectRequest.current
    let timer: ReturnType<typeof setTimeout>
    const isCurrent = () => !controller.signal.aborted && request === projectRequest.current

    async function poll() {
      if (!isCurrent()) return
      try {
        const data: GenData = await kidsApi.poll(genId!, controller.signal)
        if (!isCurrent()) return
        setGenData(data)

        switch (data.status) {
          case 'failed':
          case 'interrupted':
            setError(data.message ?? data.error ?? 'This generation needs recovery.')
            setPhase('setup')
            return
          case 'prompts_ready': setPhase('review'); return
          case 'media_ready': setPhase('publish_form'); return
          case 'published': setPhase('done'); return
          case 'generating_media':
            if (phase !== 'media_loading') {
              setPhase('media_loading')
              return
            }
            break
        }
      } catch (error) {
        if (!isCurrent()) return
        if (isAxiosError(error) && error.response?.status === 404) {
          if (animationStorageKey) localStorage.removeItem(animationStorageKey)
          setGenId(null)
          setGenData(null)
          setSavedForLater(false)
          setError('This project could not be found. Open another project or create a storyboard.')
          setPhase('setup')
          return
        }
      }
      timer = setTimeout(poll, 3000)
    }

    timer = setTimeout(poll, 3000)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [genId, phase, animationStorageKey])

  // ── Handlers - Video ───────────────────────────────────────────────────────
  const handleGenerate = useCallback(async (form: SetupValues) => {
    const request = ++projectRequest.current
    setError(null)
    setGenId(null)
    setGenData(null)
    setSavedForLater(false)
    if (animationStorageKey) localStorage.removeItem(animationStorageKey)
    setPhase('gen_loading')
    try {
      const res = await kidsApi.generate({
        lockedLyrics: form.purpose === 'rhyme' && form.lyricChoice ? form.lyrics : undefined,
        aspectRatio: form.aspectRatio, purpose: form.purpose, tempoBpm: form.tempoBpm,
        title: form.title,
        style: form.style,
        outline: [form.outline, form.purpose === 'rhyme'
          ? 'Sing-along rhyme: plan verses and a repeatable chorus. Give each lyric phrase a clear visible gesture. Match counts and colors precisely.'
          : 'Character movie: establish a goal, an obstacle and a resolution. Name the visible cast and speaker per shot. Track props and screen position across cuts.'].join('\n'),
        channel: form.channel,
        audioMode: form.audioMode,
        targetDurationSeconds: form.targetDuration,
      })
      if (request !== projectRequest.current) return
      if (!res.ok || !res.gen_id) throw new Error(res.error ?? 'No gen_id returned')
      if (user?.id) localStorage.removeItem(`vidora.kids.brief.${user.id}.${handoff ? locationKey : 'new'}`)
      setGenId(res.gen_id)
      if (animationStorageKey) window.localStorage.setItem(animationStorageKey, res.gen_id)
    } catch (e: any) {
      if (request !== projectRequest.current) return
      setError(apiErrorMessage(e, 'Failed to start generation'))
      setPhase('setup')
    }
  }, [animationStorageKey, user?.id, handoff, locationKey])

  const handleApprove = useCallback(async (coverageRatio?: number) => {
    if (!genId) return
    setApproving(true)
    setError(null)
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
    setError(null)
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
    projectRequest.current += 1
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

  const [continueSeriesId, setContinueSeriesId] = useState<string>()
  const [correctedPreviewStart, setCorrectedPreviewStart] = useState<{id: string; time: number}>()
  const handleOpenGeneration = useCallback(async (generationId: string, continueSeries = false) => {
    const request = ++projectRequest.current
    try {
      const data: GenData = await kidsApi.poll(generationId)
      if (request !== projectRequest.current) return
      setContinueSeriesId(continueSeries ? generationId : undefined)
      setGenId(generationId)
      setGenData(data)
      setSavedForLater(false)
      setError(null)
      if (data.status === 'prompts_ready') setPhase('review')
      else if (['media_ready', 'published'].includes(data.status)) setPhase('publish_form')
      else if (['failed', 'interrupted'].includes(data.status)) {
        setError(data.error || data.message || 'This generation needs recovery.')
        setPhase('setup')
      } else setPhase('gen_loading')
      if (animationStorageKey) window.localStorage.setItem(animationStorageKey, generationId)
    } catch (e: any) {
      if (request === projectRequest.current) setError(apiErrorMessage(e, 'Could not open this animation'))
    }
  }, [animationStorageKey])

  useEffect(() => {
    if (linkedProject && user?.id) void handleOpenGeneration(linkedProject)
  }, [linkedProject, user?.id, handleOpenGeneration])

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
  function openNewCharacter(channel: string, fromBrief = false) {
    setCharChannel(channel)
    setEditChar({id: 0, channel_slug: channel, profile_name: ''} as CharProfile)
    setReturnToBrief(fromBrief)
    setShowEditPanel(true)
    if (fromBrief) setTab('characters')
  }

  const closeCharacterEditor = useCallback(() => {
    setShowEditPanel(false)
    if (returnToBrief) {
      setReturnToBrief(false)
      setTab('video')
    }
  }, [returnToBrief])

  const handleSaveChar = useCallback(async (data: any) => {
    const isNew = !(editChar as CharProfile)?.id
    setCharSaving(true)
    try {
      if (isNew) {
        await characterApi.create({
          channelSlug: charChannel,
          setActive: returnToBrief,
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
      await refetchChars()
      closeCharacterEditor()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setCharSaving(false)
    }
  }, [editChar, charChannel, returnToBrief, refetchChars, closeCharacterEditor])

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
                  if (t === 'video' && returnToBrief) closeCharacterEditor()
                  setTab(t)
                }}
                className={cn(
                  'h-7 px-3 text-[12px] font-medium rounded transition-colors',
                  tab === t ? 'bg-white text-[#0A0A0A] shadow-sm' : 'text-[#A3A3A3] hover:text-[#525252]',
                )}
              >
                {t === 'video' ? 'Video' : 'Characters'}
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
          <div className="mx-auto max-w-6xl">
            <StepNav phase={phase} />

            <div className="bg-white border border-[#E5E5E5] rounded-xl p-5">
              {error && (
                <div role="alert" className="flex items-start gap-2 mb-4 px-3 py-2.5 bg-red-50 border border-red-100 rounded-md">
                  <AlertCircle size={12} strokeWidth={1.5} className="text-red-500 mt-0.5 flex-shrink-0" />
                  <p className="text-[11px] text-red-700">{error}</p>
                  {phase === 'setup' && genId && (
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
                  {resumeProject && <section aria-label="Continue your work" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-neutral-50 p-3">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold">{resumeProject.title || 'Untitled project'}</h2>
                      <p className="text-xs text-neutral-600">Storyboard ready to review</p>
                    </div>
                    <button type="button" className="rounded-md bg-neutral-900 px-3 py-2 text-sm text-white"
                      onClick={() => void handleOpenGeneration(resumeProject.gen_id)}>
                      {resumeProject.purpose === 'rhyme' ? 'Resume song' : 'Resume episode'}
                    </button>
                  </section>}
                  <SetupForm key={user?.id}
                    channels={channels}
                    onOpenEpisode={handleOpenGeneration}
                    onEditCharacter={(channel, profile) => {
                      setCharChannel(channel)
                      setEditChar(profile)
                      setReturnToBrief(true)
                      setShowEditPanel(true)
                      setTab('characters')
                    }}
                    onSubmit={handleGenerate}
                    onAddCharacter={channel => openNewCharacter(channel, true)}
                    loading={false}
                    readiness={providerReadiness}
                    checkingProvider={checkingProvider}
                    onCheckProvider={() => void checkProvider(true)}
                  />

                  {projectGroups.size > 0 && (
                    <div className="mb-4 rounded-md border border-[#E5E5E5] bg-[#FAFAFA] p-3">
                      <p className="text-[11px] font-medium text-[#525252] mb-2">
                        Recent projects
                      </p>
                      <div className="space-y-1.5">
                        {Array.from(projectGroups.entries()).map(([seriesId, group]) => <div key={seriesId} className="space-y-1">
                          {group.length > 1 && <h3 className="pt-2 text-xs font-medium">
                            {group.find(project => project.gen_id === seriesId)?.title || 'Story series'}
                          </h3>}
                          {group.sort((a, b) => (a.episode_number || 1) - (b.episode_number || 1)).map(generation => (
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
                                {generation.correction_of ? 'Corrected cut · ' : ''}
                                {generation.purpose === 'movie' ? `Episode ${generation.episode_number || 1} · ` : ''}
                                {generation.approved ? 'Approved cut' : generation.status.replace(/_/g, ' ')}
                                {generation.updated_at && Number.isFinite(Date.parse(generation.updated_at)) && <time dateTime={generation.updated_at}> · Edited {new Date(generation.updated_at).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'})}</time>}
                              </span>
                            </span>
                            <span className="shrink-0 text-[10px] font-medium text-[#525252]">
                              {generation.status === 'prompts_ready' ? 'Resume storyboard' :
                                generation.status === 'media_ready' || generation.status === 'published' ? (generation.purpose === 'rhyme' ? 'Open song' : generation.purpose === 'movie' ? 'Open episode' : 'Open preview') : 'Open project'}
                            </span>
                          </button>
                        ))}</div>)}
                      </div>
                    </div>
                  )}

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
                  channels={channels}
                  genData={genData}
                  genId={genId ?? ''}
                  onApprove={handleApprove}
                  onBack={handleReset}
                  approving={approving}
                  creditsRemaining={creditsRemaining}
                  creditsCost={episodeCost}
                  coverage={coverage}
                  onStoryboardChanged={data => { setQuote(null); setGenData(data) }}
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
                <PublishForm key={`${genId}-${genData.result?.video?.path}-${genId === linkedProject ? linkedPortrait ?? '' : ''}`}
                  genData={genData}
                  genId={genId ?? ''}
                  channels={channels}
                  initialPortrait={genId === linkedProject ? linkedPortrait ?? undefined : undefined}
                  startAt={correctedPreviewStart?.id === genId ? correctedPreviewStart?.time : undefined}
                  onNewEpisode={(id, time) => {
                    setCorrectedPreviewStart(time === undefined ? undefined : {id, time})
                    setGenId(id)
                    setGenData(null)
                    if (animationStorageKey) window.localStorage.setItem(animationStorageKey, id)
                    setPhase('gen_loading')
                  }}
                  continueSeries={genId === continueSeriesId}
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
                <SuccessCard genId={genId ?? ''} genData={genData} onNew={handleReset} onReviewAudio={() => setPhase('publish_form')} />
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ── Characters Tab ────────────────────────────────────────────── */
        <div className={cn('flex flex-1 overflow-hidden', returnToBrief && 'justify-center')}>
          {/* Left: grid */}
          <div className={cn('flex-1 overflow-auto p-5', returnToBrief ? 'hidden' : showEditPanel && 'hidden md:block')}>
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
                  onClick={() => openNewCharacter(charChannel)}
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
              fromBrief={returnToBrief}
              onSave={handleSaveChar}
              onClose={closeCharacterEditor}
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
