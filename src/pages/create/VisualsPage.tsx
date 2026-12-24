import React, { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Film, Upload, Sparkles, Music, CheckCircle2, Loader2, X, ChevronRight } from 'lucide-react'
import { useCreateStore, type VisualSource, type ArtStyle, type ImageProvider } from '@store/create'
import { channelProfilesApi, musicApi, visualsApi } from '@api/services'
import { useToast } from '@components/Toast'
import { useFreePlan } from '@hooks/useFreePlan'
import { upgradeHref } from '@lib/planBlock'

const ART_STYLES: { id: ArtStyle; label: string; bestFor: string; image: string }[] = [
  { id: 'anime',          label: 'Anime Dream',      bestFor: 'Anime, fantasy & action stories',        image: '/art-styles/anime.jpg' },
  { id: 'comic',          label: 'Comic Pop',        bestFor: 'Bold storytelling, drama, true crime',    image: '/art-styles/comic.jpg' },
  { id: 'watercolor',     label: 'Soft Watercolor',  bestFor: 'Calm, reflective, poetic topics',         image: '/art-styles/watercolor.jpg' },
  { id: 'photorealistic', label: 'Cinematic Real',   bestFor: 'History, documentary, news-style videos', image: '/art-styles/photorealistic.jpg' },
  { id: 'storybook',      label: 'Storybook Magic',  bestFor: 'Kids content, fairy tales, wholesome',    image: '/art-styles/storybook.jpg' },
  { id: 'gothic',         label: 'Midnight Gothic',  bestFor: 'Horror, mystery, dark folklore',          image: '/art-styles/gothic.jpg' },
]

// Hard cap enforced server-side too (config.MAX_AI_IMAGES_PER_VIDEO) — shown here
// so the cost/quality tradeoff is never a surprise after a run has started.
const MAX_AI_IMAGES_PER_VIDEO = 8

// ─── Source card ──────────────────────────────────────────────────────────────

function SourceCard({
  active,
  disabled,
  icon,
  label,
  description,
  badge,
  expanded,
  onClick,
}: {
  active: boolean
  disabled?: boolean
  icon: React.ReactNode
  label: string
  description: string
  badge?: string
  expanded?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={expanded == null ? active : undefined}
      aria-expanded={expanded}
      className={[
        'text-left border rounded-lg p-4 transition-colors relative min-w-0',
        disabled
          ? 'border-dashed border-[#D4D4D4] bg-[#FAFAFA] cursor-not-allowed'
          : active
          ? 'border-[#0A0A0A] bg-[#FAFAFA]'
          : 'border-[#E5E5E5] hover:border-[#D4D4D4]',
      ].join(' ')}
    >
      {badge && (
        <span className="absolute top-3 right-3 text-[10px] font-semibold bg-sky-50 text-sky-800 px-1.5 py-0.5 rounded">
          {badge}
        </span>
      )}
      <div className={`w-8 h-8 rounded-full flex items-center justify-center mb-3 ${active ? 'bg-[#0A0A0A] text-white' : 'bg-[#F5F5F5] text-[#525252]'}`}>
        {icon}
      </div>
      <p className="text-[13px] font-semibold text-[#0A0A0A] mb-1">{label}</p>
      <p className="text-[11px] text-[#737373] leading-snug">{description}</p>
    </button>
  )
}

// ─── Upload dropzone (shared by video + audio) ────────────────────────────────

function UploadDropzone({
  accept,
  uploading,
  uploadedLabel,
  placeholder,
  onPick,
  onClear,
}: {
  accept: string
  uploading: boolean
  uploadedLabel: string | null
  placeholder: string
  onPick: (file: File) => void
  onClear: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <div className="border border-dashed border-[#D4D4D4] rounded-lg p-5">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onPick(file)
          if (inputRef.current) inputRef.current.value = ''
        }}
      />
      {uploadedLabel ? (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} strokeWidth={1.5} className="text-[#16A34A]" />
            <span className="text-[12px] text-[#0A0A0A]">{uploadedLabel}</span>
          </div>
          <button onClick={onClear} className="text-[#A3A3A3] hover:text-[#DC2626] transition-colors">
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        <button
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="w-full flex flex-col items-center gap-2 py-4 text-[#737373] hover:text-[#0A0A0A] transition-colors disabled:opacity-50"
        >
          {uploading ? <Loader2 size={20} strokeWidth={1.5} className="animate-spin" /> : <Upload size={20} strokeWidth={1.5} />}
          <span className="text-[12px] font-medium">{uploading ? 'Uploading…' : placeholder}</span>
        </button>
      )}
    </div>
  )
}

// ─── Visuals Page ─────────────────────────────────────────────────────────────

export default function VisualsPage() {
  const free = useFreePlan()
  const navigate = useNavigate()
  const toast    = useToast()
  const {
    visualSource, visualCustomVideoPath, artStyle, imageProvider, channelSlug,
    musicMode, musicTrackId, musicAssetId, musicVolumeDb,
    setVisualSource, setVisualCustomVideoPath, setArtStyle, setImageProvider,
    setMusicSelection, setMusicVolumeDb, setStep,
  } = useCreateStore()

  const [uploading, setUploading] = useState(false)
  const [previewStyles, setPreviewStyles] = useState(false)
  const [fileName, setFileName]   = useState<string | null>(null)
  const [musicUploading, setMusicUploading] = useState(false)
  const [musicFileName, setMusicFileName]   = useState<string | null>(null)
  const [rightsConfirmed, setRightsConfirmed] = useState(false)
  const [generatingMusic, setGeneratingMusic] = useState(false)
  const [musicPrompt, setMusicPrompt] = useState('')
  const [musicMood, setMusicMood] = useState('calm cinematic')
  const [musicDuration, setMusicDuration] = useState(90)
  const [generatedMusic, setGeneratedMusic] = useState<{
    id: string
    title: string
    preview_url: string
    duration_seconds: number
    cost_usd: number
  } | null>(null)
  const [variationPrompt, setVariationPrompt] = useState('')
  const { data: musicCatalogue } = useQuery({
    queryKey: ['music-catalogue'],
    queryFn: musicApi.catalogue,
    staleTime: 60_000,
  })
  const { data: uploadData, refetch: refetchUploads } = useQuery({
    queryKey: ['music-uploads'],
    queryFn: musicApi.uploads,
    staleTime: 30_000,
  })
  const { data: generatedHistory, refetch: refetchGenerated } = useQuery({
    queryKey: ['generated-music'],
    queryFn: musicApi.generatedHistory,
    staleTime: 30_000,
  })

  const handlePick = (source: VisualSource) => {
    setVisualSource(source)
    if (source !== 'custom_video') {
      // Switching away from custom video clears any previously uploaded file
      // reference so a stale path can't silently get attached to a later run.
      setVisualCustomVideoPath(null)
      setFileName(null)
    }
    if (source !== 'ai_image') {
      setArtStyle(null)
    } else if (!artStyle) {
      setArtStyle('photorealistic')
    }
  }

  const handleContinue = () => {
    if (!free && visualSource === 'custom_video' && !visualCustomVideoPath) {
      toast.error('Upload a background video first, or switch to Stock footage')
      return
    }
    if (!free && visualSource === 'ai_image' && !artStyle) {
      toast.error('Pick an art style first, or switch to Stock footage')
      return
    }
    if (musicMode === 'platform' && !musicTrackId) {
      toast.error('Choose a platform track, or change the background music option')
      return
    }
    if (musicMode === 'upload' && !musicAssetId) {
      toast.error('Choose an uploaded track, or change the background music option')
      return
    }
    if (!free && musicMode === 'generate') {
      toast.error('Preview and use the generated track before continuing')
      return
    }
    setStep(4)
    navigate('/app/create/seo')
  }

  return (
    <div className="max-w-[900px] mx-auto px-6 py-6">
      {/* Header */}
      <div className="mb-5">
        <h1 className="text-[18px] font-semibold text-[#0A0A0A] mb-1">Visuals</h1>
        <p className="text-[13px] text-[#737373]">
          Stock footage matches each scene automatically.
          {free ? <> Stock is included on Free. <Link className="underline font-medium text-sky-800" to={upgradeHref('starter')}>Compare Creator</Link> for custom footage, AI images and generated music.</> : ' Or bring your own background video.'}
        </p>
      </div>

      {/* Video source picker */}
      <div className="grid sm:grid-cols-3 gap-3 mb-5">
        <SourceCard
          active={free || visualSource === 'stock'}
          icon={<Film size={16} strokeWidth={1.5} />}
          label="Stock footage"
          description="Auto-matched photos/clips per scene. Default, no setup needed."
          onClick={() => handlePick('stock')}
        />
        <SourceCard
          active={!free && visualSource === 'custom_video'}
          disabled={free}
          badge={free ? 'Creator' : undefined}
          icon={<Upload size={16} strokeWidth={1.5} />}
          label="Upload your own video"
          description="Loops your footage under the whole narration - your content, your rights."
          onClick={() => handlePick('custom_video')}
        />
        <SourceCard
          active={!free && visualSource === 'ai_image'}
          expanded={free ? previewStyles : undefined}
          badge={free ? 'Creator' : undefined}
          icon={<Sparkles size={16} strokeWidth={1.5} />}
          label={free ? 'Preview AI styles' : 'AI-generated images'}
          description={free ? 'Explore sample images without spending credits or changing your stock video.' : `Generate a consistent art style across scenes, up to ${MAX_AI_IMAGES_PER_VIDEO} images per video.`}
          onClick={() => free ? setPreviewStyles(open => !open) : handlePick('ai_image')}
        />
      </div>

      {/* Inline art-style picker for AI-generated images */}
      {(free ? previewStyles : visualSource === 'ai_image') && (
        <div className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <p className="text-xs font-medium text-[#525252]">{free ? 'Creator samples · Stock footage is still selected' : 'Art style'}</p>
            <p className="text-xs text-[#525252]">
              Up to {MAX_AI_IMAGES_PER_VIDEO} images/video · Costs depend on the provider and whose key you use.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {ART_STYLES.map((s) => (
              <button
                key={s.id}
                onClick={() => setArtStyle(s.id)}
                disabled={free}
                title={s.bestFor}
                className={[
                  'relative rounded-lg overflow-hidden border-2 transition-colors group text-left',
                  !free && artStyle === s.id ? 'border-[#0A0A0A]' : 'border-transparent enabled:hover:border-[#D4D4D4]',
                ].join(' ')}
              >
                <img
                  src={s.image}
                  alt={s.label}
                  className="w-full aspect-[4/3] object-cover"
                  loading="lazy"
                />
                {!free && artStyle === s.id && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#0A0A0A] text-white flex items-center justify-center">
                    <CheckCircle2 size={13} strokeWidth={2} />
                  </span>
                )}
                <span className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2.5 py-2 text-left">
                  <span className="block text-[12px] font-semibold text-white leading-tight">{s.label}</span>
                  <span className="block text-[10px] text-white/80 leading-snug mt-0.5">{s.bestFor}</span>
                </span>
              </button>
            ))}
          </div>

          {/* AI image provider picker — per-video override of the platform/channel default */}
          {!free && <div className="mt-4">
            <p className="text-[11px] font-medium text-[#525252] mb-2">Image provider</p>
            <select
              value={imageProvider}
              onChange={(e) => setImageProvider(e.target.value as ImageProvider)}
              className="h-8 pl-3 pr-8 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors appearance-none"
            >
              <option value="">Platform default</option>
              <option value="openai">OpenAI gpt-image-1 (paid)</option>
              <option value="replicate">Replicate Flux/SDXL (paid)</option>
              <option value="pollinations">Pollinations.ai (free)</option>
            </select>
            <p className="text-[11px] text-[#A3A3A3] mt-1">
              Overrides the channel default. Empty uses the channel's choice (or the platform default).
            </p>
          </div>}
        </div>
      )}

      {/* Inline dropzone for custom video */}
      {!free && visualSource === 'custom_video' && (
        <div className="mb-6">
          <UploadDropzone
            accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
            uploading={uploading}
            uploadedLabel={visualCustomVideoPath ? (fileName || 'Background video uploaded') : null}
            placeholder="Click to upload a background video (MP4, MOV, WebM, MKV)"
            onPick={async (file) => {
              setUploading(true)
              try {
                const { path } = await visualsApi.uploadVideo(file)
                setVisualCustomVideoPath(path)
                setFileName(file.name)
                toast.success('Background video uploaded')
              } catch (err: any) {
                toast.error(err?.message || 'Upload failed - try a different file')
              } finally {
                setUploading(false)
              }
            }}
            onClear={() => { setVisualCustomVideoPath(null); setFileName(null) }}
          />
        </div>
      )}

      {/* Background music (secondary control - independent of video source) */}
      <div className="border-t border-[#E5E5E5] pt-5 mb-6">
        <p className="text-[13px] font-semibold text-[#0A0A0A] mb-1 flex items-center gap-1.5">
          <Music size={14} strokeWidth={1.5} /> Background music
        </p>
        <p className="text-[11px] text-[#737373] mb-3">Choose channel defaults, a cleared platform track, your own upload, or no music.</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {([
            ['inherit', 'Channel default'],
            ['platform', 'Platform music'],
            ['upload', 'My upload'],
            ['generate', 'Generate with ElevenLabs'],
            ['none', 'None'],
          ] as const).map(([opt, label]) => (
            <button
              key={opt}
              onClick={() => setMusicSelection(opt)}
              disabled={
                (opt === 'platform' && musicCatalogue?.enabled === false)
                || (opt === 'upload' && musicCatalogue?.uploads_enabled === false)
                || (free && opt === 'generate')
              }
              className={[
                'h-8 px-3 text-[12px] font-medium rounded border transition-colors',
                free && opt === 'generate' ? 'bg-sky-50 text-sky-800 border-sky-100 cursor-not-allowed'
                  : opt === musicMode
                    ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                    : 'bg-white border-[#E5E5E5] text-[#525252] hover:border-[#D4D4D4] disabled:opacity-40 disabled:cursor-not-allowed',
              ].join(' ')}
            >
              {label}{free && opt === 'generate' && ' · Creator'}
            </button>
          ))}
        </div>
        {musicMode === 'platform' && (
          <div className="grid sm:grid-cols-2 gap-2">
            {(musicCatalogue?.tracks || []).map((track) => (
              <button
                key={track.id}
                onClick={() => setMusicSelection('platform', track.id)}
                className={[
                  'text-left border rounded-lg p-3 transition-colors',
                  musicTrackId === track.id ? 'border-[#0A0A0A] bg-[#FAFAFA]' : 'border-[#E5E5E5]',
                ].join(' ')}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#0A0A0A]">{track.title}</span>
                  <span className="text-[9px] uppercase tracking-wide text-[#737373]">{track.license}</span>
                </span>
                <span className="block text-[11px] text-[#737373] mt-1">{track.mood} · {Math.round(track.duration_seconds)}s loop</span>
                <span
                  role="button"
                  tabIndex={0}
                  className="inline-block mt-2 text-[11px] underline"
                  onClick={async (event) => {
                    event.stopPropagation()
                    try {
                      const url = await musicApi.preview(track.preview_url)
                      new Audio(url).play().finally(() => URL.revokeObjectURL(url))
                    } catch (error: any) {
                      toast.error(error?.message || 'Preview failed')
                    }
                  }}
                >
                  Preview
                </span>
              </button>
            ))}
            {!musicCatalogue?.tracks?.length && (
              <p className="text-[11px] text-[#737373]">No platform tracks are enabled yet.</p>
            )}
          </div>
        )}
        {musicMode === 'upload' && (
          <div className="space-y-3">
            {!!uploadData?.assets?.length && (
              <select
                value={musicAssetId || ''}
                onChange={(event) => setMusicSelection('upload', event.target.value || null)}
                className="h-8 px-2 text-[12px] border border-[#E5E5E5] rounded bg-white min-w-64"
              >
                <option value="">Choose an uploaded track</option>
                {uploadData.assets.map((asset) => (
                  <option key={asset.id} value={asset.id}>{asset.title}</option>
                ))}
              </select>
            )}
            <label className="flex items-start gap-2 text-[11px] text-[#737373]">
              <input
                type="checkbox"
                checked={rightsConfirmed}
                onChange={(event) => setRightsConfirmed(event.target.checked)}
                className="mt-0.5"
              />
              I own this audio or have permission to use it on the selected destinations.
            </label>
            <UploadDropzone
              accept="audio/mpeg,audio/wav,audio/mp4,audio/aac"
              uploading={musicUploading}
              uploadedLabel={musicFileName}
              placeholder="Upload a new music track (MP3, WAV, M4A, AAC)"
              onPick={async (file) => {
                if (!rightsConfirmed) {
                  toast.error('Confirm the music rights before uploading')
                  return
                }
                setMusicUploading(true)
                try {
                  const result = await musicApi.upload(file, true, file.name)
                  setMusicSelection('upload', result.asset.id)
                  setMusicFileName(file.name)
                  await refetchUploads()
                  toast.success('Background music uploaded')
                } catch (err: any) {
                  toast.error(err?.message || 'Upload failed - try a different file')
                } finally {
                  setMusicUploading(false)
                }
              }}
              onClear={() => { setMusicSelection('upload'); setMusicFileName(null) }}
            />
          </div>
        )}
        {!free && musicMode === 'generate' && (
          <div className="rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[11px] text-[#525252]">
                Mood
                <select
                  value={musicMood}
                  onChange={(event) => setMusicMood(event.target.value)}
                  className="mt-1 w-full h-8 px-2 text-[12px] border border-[#E5E5E5] rounded bg-white"
                >
                  <option value="calm cinematic">Calm cinematic</option>
                  <option value="suspenseful documentary">Suspenseful</option>
                  <option value="uplifting hopeful">Uplifting</option>
                  <option value="emotional reflective">Emotional</option>
                  <option value="playful warm">Playful</option>
                </select>
              </label>
              <label className="block text-[11px] text-[#525252]">
                Length
                <select
                  value={musicDuration}
                  onChange={(event) => setMusicDuration(Number(event.target.value))}
                  className="mt-1 w-full h-8 px-2 text-[12px] border border-[#E5E5E5] rounded bg-white"
                >
                  <option value={60}>60 seconds</option>
                  <option value={90}>90 seconds</option>
                  <option value={120}>120 seconds</option>
                  <option value={180}>180 seconds</option>
                </select>
              </label>
            </div>
            <label className="block text-[11px] text-[#525252]">
              Style description
              <textarea
                value={musicPrompt}
                onChange={(event) => setMusicPrompt(event.target.value)}
                placeholder="Minimal atmospheric texture supporting a science documentary voiceover"
                rows={3}
                className="mt-1 w-full px-3 py-2 text-[12px] border border-[#E5E5E5] rounded bg-white resize-none"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-[#737373]">
                Instrumental only · Generated once · Estimated ${(musicDuration / 60 * 0.15).toFixed(2)}
              </p>
              <button
                onClick={async () => {
                  const prompt = `${musicMood} instrumental background music. ${musicPrompt.trim()}`
                  if (prompt.trim().length < 4) return
                  setGeneratingMusic(true)
                  try {
                    const quote = await musicApi.quoteGeneration({
                      prompt,
                      duration_seconds: musicDuration,
                    })
                    const result = await musicApi.generate({
                      prompt,
                      duration_seconds: musicDuration,
                      title: `${musicMood} background`,
                    })
                    setGeneratedMusic(result.candidate)
                    await refetchGenerated()
                    toast.success(
                      `Preview ready · ${quote.byok
                        ? 'BYOK'
                        : `${quote.credits} credits · ${quote.remaining ?? 0} platform generations left`}`,
                    )
                  } catch (error: any) {
                    toast.error(error?.message || 'Music generation failed')
                  } finally {
                    setGeneratingMusic(false)
                  }
                }}
                disabled={generatingMusic || !musicPrompt.trim()}
                className="h-8 px-4 bg-[#0A0A0A] text-white text-[11px] font-medium rounded disabled:opacity-40 flex items-center gap-1.5"
              >
                {generatingMusic && <Loader2 size={12} className="animate-spin" />}
                {generatingMusic ? 'Generating…' : 'Generate preview'}
              </button>
            </div>
            {generatedMusic && (
              <div className="border-t border-[#E5E5E5] pt-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium">{generatedMusic.title}</p>
                  <p className="text-[10px] text-[#737373]">
                    ElevenLabs · {Math.round(generatedMusic.duration_seconds)}s · ${generatedMusic.cost_usd.toFixed(2)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      const url = await musicApi.preview(generatedMusic.preview_url)
                      const audio = new Audio(url)
                      audio.onended = () => URL.revokeObjectURL(url)
                      void audio.play()
                    }}
                    className="h-8 px-3 text-[11px] border border-[#E5E5E5] rounded bg-white"
                  >
                    Preview
                  </button>
                  <button
                    onClick={async () => {
                      const approved = await musicApi.approveGeneration(
                        generatedMusic.id,
                        generatedMusic.title,
                      )
                      setMusicSelection('upload', approved.asset.id)
                      await refetchUploads()
                      await refetchGenerated()
                      toast.success('Generated music saved and selected')
                    }}
                    className="h-8 px-3 text-[11px] bg-[#0A0A0A] text-white rounded"
                  >
                    Use for this video
                  </button>
                  {!!channelSlug && (
                    <button
                      onClick={async () => {
                        const approved = await musicApi.approveGeneration(
                          generatedMusic.id,
                          generatedMusic.title,
                        )
                        await channelProfilesApi.update(channelSlug, {
                          background_music_mode: 'upload',
                          background_music_asset_id: approved.asset.id,
                          background_music_track_id: null,
                        })
                        await refetchUploads()
                        await refetchGenerated()
                        setMusicSelection('inherit')
                        toast.success(`Saved as the ${channelSlug} channel default`)
                      }}
                      className="h-8 px-3 text-[11px] border border-[#E5E5E5] rounded bg-white"
                    >
                      Set channel default
                    </button>
                  )}
                </div>
              </div>
            )}
            {!!generatedHistory?.assets.length && (
              <div className="border-t border-[#E5E5E5] pt-3 space-y-2">
                <p className="text-[10px] font-medium uppercase tracking-widest text-[#737373]">
                  Generated music history
                </p>
                {generatedHistory.assets.map((asset) => (
                  <div key={asset.id} className="rounded border border-[#E5E5E5] bg-white p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium truncate">{asset.title}</p>
                        <p className="text-[10px] text-[#737373]">
                          ElevenLabs · {Math.round(asset.duration_seconds)}s
                          {asset.generation_cost_usd != null ? ` · $${asset.generation_cost_usd.toFixed(2)}` : ''}
                          {asset.status === 'pending' ? ' · preview not saved' : ''}
                        </p>
                      </div>
                      <button
                        onClick={async () => {
                          if (!window.confirm(`Delete “${asset.title}”?`)) return
                          await musicApi.deleteAsset(asset.id)
                          await refetchUploads()
                          await refetchGenerated()
                          toast.success('Generated music deleted')
                        }}
                        className="text-[10px] text-[#A3A3A3] hover:text-[#DC2626]"
                      >
                        Delete
                      </button>
                    </div>
                    {asset.generation_prompt && (
                      <p className="text-[10px] text-[#A3A3A3] mt-1 line-clamp-1">
                        {asset.generation_prompt}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      <button
                        onClick={async () => {
                          const url = await musicApi.preview(asset.preview_url)
                          const audio = new Audio(url)
                          audio.onended = () => URL.revokeObjectURL(url)
                          void audio.play()
                        }}
                        className="h-7 px-2.5 text-[10px] border border-[#E5E5E5] rounded"
                      >
                        Preview
                      </button>
                      {asset.status === 'ready' && (
                        <button
                          onClick={() => {
                            setMusicSelection('upload', asset.id)
                            toast.success('Generated track selected')
                          }}
                          className="h-7 px-2.5 text-[10px] bg-[#0A0A0A] text-white rounded"
                        >
                          Use
                        </button>
                      )}
                      {asset.status === 'pending' && (
                        <button
                          onClick={async () => {
                            const approved = await musicApi.approveGeneration(asset.id, asset.title)
                            setMusicSelection('upload', approved.asset.id)
                            await refetchGenerated()
                            await refetchUploads()
                          }}
                          className="h-7 px-2.5 text-[10px] bg-[#0A0A0A] text-white rounded"
                        >
                          Save and use
                        </button>
                      )}
                      <input
                        value={variationPrompt}
                        onChange={(event) => setVariationPrompt(event.target.value)}
                        placeholder="Optional variation"
                        className="h-7 min-w-36 flex-1 px-2 text-[10px] border border-[#E5E5E5] rounded"
                      />
                      <button
                        onClick={async () => {
                          const quote = await musicApi.quoteGeneration({
                            prompt: asset.generation_prompt || 'instrumental background',
                            duration_seconds: Math.round(asset.duration_seconds || 90),
                          })
                          if (!window.confirm(
                            `Generate a new variation for ${quote.byok ? 'your ElevenLabs account' : `${quote.credits} credits`}?`
                          )) return
                          setGeneratingMusic(true)
                          try {
                            const result = await musicApi.regenerate(asset.id, variationPrompt)
                            setGeneratedMusic(result.candidate)
                            setVariationPrompt('')
                            await refetchGenerated()
                          } finally {
                            setGeneratingMusic(false)
                          }
                        }}
                        disabled={generatingMusic}
                        className="h-7 px-2.5 text-[10px] border border-[#E5E5E5] rounded disabled:opacity-40"
                      >
                        Regenerate
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {musicMode !== 'none' && (
          <div className="mt-3">
            <p className="text-[10px] font-medium text-[#737373] mb-1.5">Music level</p>
            <div className="flex flex-wrap gap-2">
              {[
                ['Use default', null],
                ['Low', -24],
                ['Balanced', -16],
                ['High', -10],
              ].map(([label, value]) => (
                <button
                  key={String(label)}
                  onClick={() => setMusicVolumeDb(value as number | null)}
                  className={[
                    'h-7 px-2.5 text-[11px] rounded border',
                    musicVolumeDb === value ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]' : 'bg-white border-[#E5E5E5]',
                  ].join(' ')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Continue */}
      <div className="flex justify-end">
        <button
          onClick={handleContinue}
          disabled={uploading || musicUploading}
          className="h-9 px-5 bg-[#0A0A0A] text-white text-[13px] font-medium rounded hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center gap-1.5"
        >
          Continue <ChevronRight size={14} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  )
}
