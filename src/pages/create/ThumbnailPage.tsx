import React, { useState, useRef, useCallback, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ImageIcon, ChevronRight, Wand2, Camera, Upload,
  Loader2, CheckCircle, Youtube, RefreshCw, ToggleLeft, ToggleRight,
} from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { useCreateStore } from '@store/create'
import { thumbnailApi, youtubeApi } from '@api/services'
import {
  OVERLAY_COLORS, OVERLAY_FONTS, composeThumbnail, defaultOverlayForAspect,
  type OverlayStyle,
} from '@lib/thumbnailOverlay'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'
import ChannelLanguageBadge from '@components/ChannelLanguageBadge'
import { useCreateChannelStrategy } from '@hooks/useJobs'
import { useFreePlan } from '@hooks/useFreePlan'
import { upgradeHref } from '@lib/planBlock'

// ─── Types ────────────────────────────────────────────────────────────────────

type BgMode = 'ai' | 'pexels' | 'upload'
type OverlayLanguageMode = 'channel' | 'english' | 'bilingual'

const INPUT_CLS =
  'h-8 px-2 text-[12px] border border-[#E5E5E5] rounded bg-[#FAFAFA] focus:outline-none focus:border-[#A3A3A3]'

function conciseOverlay(value: string, vertical = false): string {
  const bilingual = value.split(/\s*[·|]\s*/).filter(Boolean)
  if (bilingual.length > 1) {
    const perSide = vertical ? 2 : 3
    return bilingual
      .slice(0, 2)
      .map((side) => (side.match(/[\p{L}\p{N}'&%+.-]+/gu) ?? []).slice(0, perSide).join(' '))
      .filter(Boolean)
      .join(' · ')
  }
  const words = value.match(/[\p{L}\p{N}'&%+.-]+/gu) ?? []
  const numberIndex = words.findIndex((word) => /\d/.test(word))
  if (numberIndex >= 0) {
    return `${words.slice(numberIndex, numberIndex + 2).join(' ')}?`
  }
  const stop = new Set([
    'why', 'how', 'what', 'when', 'where', 'is', 'are', 'do', 'does',
    'a', 'an', 'the', 'we', 'of', 'that', 'and', 'in', 'to', 'with',
  ])
  const meaningful = words.filter((word) => !stop.has(word.toLowerCase()))
  const limit = vertical ? 3 : 4
  return (meaningful.length ? meaningful : words).slice(0, limit).join(' ')
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">{children}</p>
  )
}

function ToggleChip({
  active, onClick, label,
}: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`h-7 px-3 text-[11px] font-medium rounded border transition-colors ${
        active
          ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
          : 'bg-white text-[#525252] border-[#E5E5E5] hover:bg-[#FAFAFA]'
      }`}
    >
      {label}
    </button>
  )
}

// ─── Overlay controls ─────────────────────────────────────────────────────────
//
// These were impossible before: the overlay was a DOM element drawn over the preview and never
// composited into the image, so there was nothing for a font or a colour to apply to. The values
// here feed `composeThumbnail`, whose output *is* the preview and *is* what gets uploaded.

function OverlayControls({
  style, onChange, disabled,
}: { style: OverlayStyle; onChange: (patch: Partial<OverlayStyle>) => void; disabled: boolean }) {
  return (
    <fieldset disabled={disabled} className="space-y-4 border-0 p-0 m-0">
      <div>
        <FieldLabel>Overlay text</FieldLabel>
        <input
          value={style.text}
          aria-label="Overlay text"
          onChange={(e) => onChange({ text: e.target.value })}
          placeholder="Short and punchy - this is read at a glance"
          className={`w-full ${INPUT_CLS}`}
        />
        <p className="text-[10px] text-[#A3A3A3] mt-1">
          Up to three lines; text that does not fit is trimmed.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel>Font</FieldLabel>
          <select
            aria-label="Font family"
            value={style.fontKey}
            onChange={(e) => onChange({ fontKey: e.target.value as OverlayStyle['fontKey'] })}
            className={`w-full ${INPUT_CLS}`}
          >
            {OVERLAY_FONTS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        </div>
        <div>
          <FieldLabel>Position</FieldLabel>
          <select
            aria-label="Text position"
            value={style.position}
            onChange={(e) => onChange({ position: e.target.value as OverlayStyle['position'] })}
            className={`w-full ${INPUT_CLS}`}
          >
            <option value="top">Top</option>
            <option value="middle">Middle</option>
            <option value="bottom">Bottom</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel>Size - {Math.round(style.fontSize)}px</FieldLabel>
          <input
            type="range" min={40} max={180} step={2} value={style.fontSize} aria-label="Font size"
            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
            className="w-full"
          />
        </div>
        <div>
          <FieldLabel>Outline - {style.strokeWidth}px</FieldLabel>
          <input
            type="range" min={0} max={18} step={1} value={style.strokeWidth} aria-label="Outline width"
            onChange={(e) => onChange({ strokeWidth: Number(e.target.value) })}
            className="w-full"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel>Text colour</FieldLabel>
          <div className="flex items-center gap-2 flex-wrap">
            {OVERLAY_COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Text colour ${c}`}
                onClick={() => onChange({ color: c })}
                style={{ background: c }}
                className={`w-6 h-6 rounded-full border transition-shadow ${
                  style.color.toLowerCase() === c.toLowerCase()
                    ? 'ring-2 ring-[#0A0A0A] ring-offset-1 border-[#0A0A0A]'
                    : 'border-[#E5E5E5]'
                }`}
              />
            ))}
            <input
              type="color" value={style.color} aria-label="Custom text colour"
              onChange={(e) => onChange({ color: e.target.value })}
              className="w-8 h-6 p-0 border border-[#E5E5E5] rounded bg-white"
            />
          </div>
        </div>
        <div>
          <FieldLabel>Outline colour</FieldLabel>
          <input
            type="color" value={style.strokeColor} aria-label="Outline colour"
            onChange={(e) => onChange({ strokeColor: e.target.value })}
            className="w-16 h-8 p-0 border border-[#E5E5E5] rounded bg-white"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ToggleChip active={style.bold} onClick={() => onChange({ bold: !style.bold })} label="Bold" />
        <ToggleChip
          active={style.uppercase}
          onClick={() => onChange({ uppercase: !style.uppercase })}
          label="UPPERCASE"
        />
        <ToggleChip active={style.shadow} onClick={() => onChange({ shadow: !style.shadow })} label="Shadow" />
        <ToggleChip active={style.bar} onClick={() => onChange({ bar: !style.bar })} label="Text bar" />
        <ToggleChip
          active={style.align === 'center'}
          onClick={() => onChange({ align: style.align === 'center' ? 'left' : 'center' })}
          label="Centred"
        />
      </div>
    </fieldset>
  )
}

// ─── Mode tab ─────────────────────────────────────────────────────────────────

function ModeTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium rounded transition-colors ${
        active
          ? 'bg-[#0A0A0A] text-white'
          : 'bg-white border border-[#E5E5E5] text-[#525252] hover:bg-[#FAFAFA]'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}

// ─── Thumbnail Page ───────────────────────────────────────────────────────────

export default function ThumbnailPage() {
  const navigate    = useNavigate()
  const toast       = useToast()
  const {
    seoPackage, selectedTopic, thumbnailData, setThumbnailData, setStep, contentType, setContentType, channelSlug,
  } = useCreateStore()
  const { strategy } = useCreateChannelStrategy()
  const savedThumbnail = thumbnailData as {
    dataUrl?: string
    mode?: BgMode
    overlay?: OverlayStyle
  } | null

  const title    = seoPackage?.selectedTitle ?? selectedTopic?.topic ?? ''
  const topic    = selectedTopic?.topic ?? title
  const isShort = contentType === 'short'
  const previewClass = isShort ? 'aspect-[9/16] max-w-xs mx-auto' : 'aspect-video'

  // Background state
  const free = useFreePlan()
  const [selectedMode, setBgMode] = useState<BgMode>(savedThumbnail?.mode || 'ai')
  const bgMode = free && selectedMode === 'ai' ? 'pexels' : selectedMode
  const [dataUrl,       setDataUrl]       = useState<string | null>(savedThumbnail?.dataUrl || null)
  const [backgrounds,   setBackgrounds]   = useState<string[]>(savedThumbnail?.dataUrl ? [savedThumbnail.dataUrl] : [])
  const [pexelsQuery,   setPexelsQuery]   = useState(topic)
  const [showOverlay,   setShowOverlay]   = useState(true)
  const [overlayLanguage, setOverlayLanguage] = useState<OverlayLanguageMode>('channel')

  const overlayCopy = (mode: OverlayLanguageMode) => {
    if (mode === 'english') {
      return seoPackage?.thumbnailTextEnglish || selectedTopic?.topic || title
    }
    if (mode === 'bilingual') {
      return seoPackage?.thumbnailTextBilingual || title
    }
    return seoPackage?.thumbnailText || title || selectedTopic?.thumbnailText || ''
  }

  // Overlay state. `overlay` is the user's styling; `composed` is the rendered result, which is
  // both the preview and (on Continue) the file the pipeline uploads.
  const [overlay,       setOverlay]       = useState<OverlayStyle>(() =>
    savedThumbnail?.overlay || defaultOverlayForAspect(
      isShort,
      conciseOverlay(overlayCopy('channel'), isShort),
    )
  )
  const [composed,      setComposed]      = useState<string | null>(null)
  const [composeError,  setComposeError]  = useState<string | null>(null)

  // Push to YouTube state
  const [videoId,     setVideoId]     = useState('')
  const [pushDone,    setPushDone]    = useState(false)

  const fileRef = useRef<HTMLInputElement>(null)

  const chooseOverlayLanguage = (mode: OverlayLanguageMode) => {
    setOverlayLanguage(mode)
    setOverlay((current) => ({
      ...current,
      text: conciseOverlay(overlayCopy(mode), isShort),
    }))
  }

  // ── AI background mutation ─────────────────────────────────────────────────

  const aiBgMutation = useMutation({
    mutationFn: async () => Promise.all(
      (['hero', 'reveal', 'comparison'] as const).map((concept) =>
        thumbnailApi.generateBg({
          topic,
          niche: strategy?.niche || undefined,
          audience: strategy?.audience || undefined,
          concept,
          aspect: isShort ? 'vertical' : 'landscape',
          channel_slug: channelSlug || undefined,
        })
      )
    ),
    onSuccess: (results) => {
      const generated = results
        .filter((result) => result?.ok && result.b64)
        .map((result) => `data:${result.mime ?? 'image/jpeg'};base64,${result.b64}`)
      if (!generated.length) {
        toast.error('AI background generation failed')
        return
      }
      setBackgrounds(generated)
      setDataUrl(generated[0])
      setOverlay((current) => ({
        ...defaultOverlayForAspect(
          isShort,
          conciseOverlay(overlayCopy(overlayLanguage), isShort),
        ),
        ...current,
        text: conciseOverlay(overlayCopy(overlayLanguage), isShort),
        fontSize: isShort ? current.fontSize || 132 : current.fontSize,
      }))
    },
    onError: () => toast.error('AI background generation failed'),
  })

  // ── Pexels background mutation ─────────────────────────────────────────────

  const pexelsMutation = useMutation({
    mutationFn: () => thumbnailApi.pexelsBg(
      pexelsQuery || topic,
      isShort ? 'portrait' : 'landscape',
    ),
    onSuccess: (res) => {
      if (res?.ok && res.b64) {
        const generated = (res.choices || [res]).map(
          (item) => `data:${item.mime ?? 'image/jpeg'};base64,${item.b64}`,
        )
        setBackgrounds(generated)
        setDataUrl(`data:${res.mime ?? 'image/jpeg'};base64,${res.b64}`)
        setOverlay(defaultOverlayForAspect(
          isShort,
          conciseOverlay(overlayCopy(overlayLanguage), isShort),
        ))
      } else {
        toast.error('No Pexels images found - check your Pexels API key in Settings')
      }
    },
    onError: () => toast.error('Pexels search failed'),
  })

  // ── File upload handler ────────────────────────────────────────────────────

  const handleFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) { toast.error('Please upload an image file'); return }
    const reader = new FileReader()
    reader.onload = (e) => {
      setBackgrounds([])
      setDataUrl(e.target?.result as string)
    }
    reader.readAsDataURL(file)
  }, [toast])

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }

  const patchOverlay = useCallback((patch: Partial<OverlayStyle>) => {
    setOverlay((prev) => ({ ...prev, ...patch }))
  }, [])

  // Compose on every change of background or style. The result *is* the preview and *is* what gets
  // uploaded, so there is no second rendering path that could disagree with the file.
  useEffect(() => {
    if (!dataUrl) {
      setComposed(null)
      return
    }
    let cancelled = false
    setComposed(null)
    const effective: OverlayStyle = showOverlay ? overlay : { ...overlay, text: '' }
    composeThumbnail(dataUrl, effective, isShort ? { w: 1080, h: 1920 } : undefined)
      .then((out) => {
        if (!cancelled) { setComposed(out); setComposeError(null) }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setComposed(null)
        setComposeError(err instanceof Error ? err.message : 'Could not compose the overlay')
      })
    return () => { cancelled = true }
  }, [dataUrl, overlay, showOverlay, isShort])

  // ── Push thumbnail to YouTube ──────────────────────────────────────────────

  const pushMutation = useMutation({
    mutationFn: () => {
      if (!composed) throw new Error('Wait for a valid cover preview first')
      if (!videoId.trim()) throw new Error('Enter a YouTube Video ID')
      // The composed image, so the thumbnail set on YouTube matches the preview.
      return youtubeApi.setThumbnail(videoId.trim(), composed, channelSlug || undefined)
    },
    onSuccess: (res) => {
      if (res?.ok) {
        toast.success('Thumbnail pushed to YouTube')
        setPushDone(true)
      } else {
        toast.error('Failed to push thumbnail to YouTube')
      }
    },
    onError: (err: unknown) => toast.error(apiErrorMessage(err, 'Push failed')),
  })

  // ── Continue to Submit ─────────────────────────────────────────────────────

  const handleContinue = () => {
    // Send the composed image: the overlay is part of the pixels now, not a preview decoration.
    const finalImage = composed
    if (dataUrl && !finalImage) { toast.error('Wait for a valid cover preview first'); return }
    if (finalImage) {
      setThumbnailData({ dataUrl: finalImage, title, mode: bgMode, overlay })
    }
    setStep(6)
    navigate('/app/create/submit')
  }

  const isGenerating = aiBgMutation.isPending || pexelsMutation.isPending

  return (
    <div className="max-w-[700px] mx-auto px-6 py-10">

      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-[18px] font-semibold text-[#0A0A0A]">Thumbnail</h1>
          <div className="mt-1"><ChannelLanguageBadge channelSlug={channelSlug || undefined} /></div>
          <p className="text-[13px] text-[#525252] mt-0.5">
            Generate or upload a thumbnail for your video
          </p>
        </div>
        <button
          onClick={handleContinue}
          className="flex items-center gap-1.5 h-9 px-5 text-[13px] font-medium text-[#525252] border border-[#E5E5E5] rounded hover:bg-[#FAFAFA] transition-colors"
        >
          {dataUrl ? 'Continue' : 'Skip'} <ChevronRight size={13} strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 rounded-lg border border-[#E5E5E5] bg-white p-3">
        <div>
          <p className="text-[11px] font-medium text-[#737373]">Thumbnail format</p>
          <p className="text-[10px] text-[#A3A3A3] mt-0.5">
            This follows the production type and stays in the same draft.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-1">
          <button
            type="button"
            onClick={() => {
              setContentType('longform')
              setDataUrl(null)
              setBackgrounds([])
              setComposed(null)
              setOverlay(defaultOverlayForAspect(
                false,
                conciseOverlay(overlayCopy(overlayLanguage), false),
              ))
            }}
            className={`h-7 px-3 text-[11px] font-medium rounded ${!isShort ? 'bg-[#0A0A0A] text-white' : 'text-[#525252]'}`}
          >
            Long-form · 16:9
          </button>
          <button
            type="button"
            onClick={() => {
              setContentType('short')
              setDataUrl(null)
              setBackgrounds([])
              setComposed(null)
              setOverlay(defaultOverlayForAspect(
                true,
                conciseOverlay(overlayCopy(overlayLanguage), true),
              ))
            }}
            className={`h-7 px-3 text-[11px] font-medium rounded ${isShort ? 'bg-[#0A0A0A] text-white' : 'text-[#525252]'}`}
          >
            Short · 9:16
          </button>
        </div>
      </div>

      {/* Topic context */}
      {title && (
        <div className="bg-white border border-[#E5E5E5] rounded-lg px-4 py-3 mb-6">
          <p className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">Title</p>
          <p className="text-[13px] text-[#0A0A0A]">{title}</p>
        </div>
      )}
      {/* Mode tabs */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {!free && <ModeTab
          active={bgMode === 'ai'}
          onClick={() => setBgMode('ai')}
          icon={<Wand2 size={12} strokeWidth={1.5} />}
          label="AI Background"
        />}
        <ModeTab
          active={bgMode === 'pexels'}
          onClick={() => setBgMode('pexels')}
          icon={<Camera size={12} strokeWidth={1.5} />}
          label="Pexels Stock"
        />
        <ModeTab
          active={bgMode === 'upload'}
          onClick={() => setBgMode('upload')}
          icon={<Upload size={12} strokeWidth={1.5} />}
          label="Upload Image"
        />
        {free && <Link to={upgradeHref('starter')} className="inline-flex items-center gap-1.5 text-xs text-sky-800 underline">
          <Wand2 size={12} /> AI backgrounds with Creator
        </Link>}
      </div>

      {/* Mode panels */}
      <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 mb-5">

        {bgMode === 'ai' && (
          <div className="space-y-3">
            <p className="text-[12px] text-[#525252]">
              Generate a dramatic AI background using Pollinations - no API key required.
            </p>
            <button
              onClick={() => aiBgMutation.mutate()}
              disabled={aiBgMutation.isPending}
              className="flex items-center gap-1.5 h-8 px-4 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] disabled:opacity-40 transition-colors"
            >
              {aiBgMutation.isPending
                ? <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
                : <Wand2 size={12} strokeWidth={1.5} />
              }
              {aiBgMutation.isPending ? 'Generating 3 concepts…' : 'Generate 3 AI Concepts'}
            </button>
            {dataUrl && bgMode === 'ai' && (
              <button
                onClick={() => aiBgMutation.mutate()}
                disabled={aiBgMutation.isPending}
                className="flex items-center gap-1.5 h-7 px-3 text-[11px] text-[#525252] border border-[#E5E5E5] rounded hover:bg-[#FAFAFA] transition-colors"
              >
                <RefreshCw size={11} strokeWidth={1.5} /> Regenerate 3 concepts
              </button>
            )}
          </div>
        )}

        {bgMode === 'pexels' && (
          <div className="space-y-3">
            <p className="text-[12px] text-[#525252]">
              Search Pexels for a high-quality landscape photo. Requires a Pexels API key in Settings.
            </p>
            <div className="flex gap-2">
              <input
                value={pexelsQuery}
                onChange={(e) => setPexelsQuery(e.target.value)}
                placeholder="Search query…"
                className="flex-1 h-8 px-3 text-[12px] border border-[#E5E5E5] rounded bg-[#FAFAFA] focus:outline-none focus:border-[#A3A3A3]"
                onKeyDown={(e) => e.key === 'Enter' && pexelsMutation.mutate()}
              />
              <button
                onClick={() => pexelsMutation.mutate()}
                disabled={pexelsMutation.isPending}
                className="flex items-center gap-1.5 h-8 px-4 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] disabled:opacity-40 transition-colors"
              >
                {pexelsMutation.isPending
                  ? <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
                  : <Camera size={12} strokeWidth={1.5} />
                }
                {pexelsMutation.isPending ? 'Searching…' : 'Search'}
              </button>
            </div>
          </div>
        )}

        {bgMode === 'upload' && (
          <div
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            onClick={() => fileRef.current?.click()}
            className="border-2 border-dashed border-[#E5E5E5] rounded-lg p-8 flex flex-col items-center gap-2 cursor-pointer hover:border-[#A3A3A3] hover:bg-[#FAFAFA] transition-colors"
          >
            <Upload size={24} strokeWidth={1} className="text-[#A3A3A3]" />
            <p className="text-[12px] text-[#525252] text-center">
              Drag &amp; drop an image or <span className="text-[#0A0A0A] font-medium">click to browse</span>
            </p>
            <p className="text-[10px] text-[#A3A3A3]">PNG, JPEG, WEBP - 1280×720 recommended</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
            />
          </div>
        )}

        {backgrounds.length > 0 && (
          <div className="mt-4 pt-4 border-t border-[#F0F0F0]">
            <p className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-2">
              Choose a background
            </p>
            <div className="grid grid-cols-3 gap-2">
              {backgrounds.map((background, index) => (
                <button
                  key={background.slice(-40)}
                  onClick={() => setDataUrl(background)}
                  className={[
                    'rounded border overflow-hidden text-left bg-white',
                    dataUrl === background ? 'border-[#0A0A0A] ring-1 ring-[#0A0A0A]' : 'border-[#E5E5E5]',
                  ].join(' ')}
                >
                  <img
                    src={background}
                    alt={`Thumbnail concept ${index + 1}`}
                    className={`w-full object-cover ${isShort ? 'aspect-[9/16]' : 'aspect-video'}`}
                  />
                  <span className="block px-2 py-1.5 text-[10px]">
                    {bgMode === 'ai'
                      ? ['Hero subject', 'Reveal', 'Comparison'][index]
                      : `Pexels option ${index + 1}`}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Overlay controls */}
      <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 mb-5">
        <div className="flex items-center justify-between mb-4">
          <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Overlay text</p>
          {!dataUrl && (
            <p className="text-[10px] text-[#A3A3A3]">Generate or upload a background to see it</p>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5 mb-4">
          {([
            ['channel', 'Channel language'],
            ['english', 'English'],
            ['bilingual', 'Bilingual'],
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => chooseOverlayLanguage(mode)}
              className={`h-7 px-3 text-[11px] font-medium rounded border transition-colors ${
                overlayLanguage === mode
                  ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                  : 'bg-white text-[#525252] border-[#E5E5E5] hover:border-[#D4D4D4]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <OverlayControls style={overlay} onChange={patchOverlay} disabled={!dataUrl} />
        {isShort && overlay.text.trim().split(/\s+/).length > 3 && (
          <p className="text-[10px] text-[#B45309] mt-2">
            Short covers work best with 2–3 words. Shorten the overlay before continuing.
          </p>
        )}
      </div>

      {/* Preview */}
      <div className="mb-2">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Preview</p>
          <button
            onClick={() => setShowOverlay(!showOverlay)}
            className="flex items-center gap-1.5 text-[11px] text-[#525252] hover:text-[#0A0A0A] transition-colors"
          >
            {showOverlay
              ? <ToggleRight size={14} strokeWidth={1.5} className="text-[#0A0A0A]" />
              : <ToggleLeft size={14} strokeWidth={1.5} />
            }
            Title overlay
          </button>
        </div>

        {isGenerating ? (
          <div className={`w-full ${previewClass} bg-[#F5F5F5] border border-[#E5E5E5] rounded-lg flex flex-col items-center justify-center gap-2`}>
            <Loader2 size={24} strokeWidth={1.5} className="animate-spin text-[#A3A3A3]" />
            <p className="text-[12px] text-[#A3A3A3]">Generating background…</p>
          </div>
        ) : (
          <div className={`relative w-full ${previewClass} bg-[#F5F5F5] border border-[#E5E5E5] rounded-lg overflow-hidden`}>
            {(composed ?? dataUrl) ? (
              <img
                src={(composed ?? dataUrl) as string}
                alt="Thumbnail preview"
                data-testid="thumbnail-preview"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <ImageIcon size={40} strokeWidth={1} className="text-[#D4D4D4]" />
              </div>
            )}
          </div>
        )}
        {composeError && <p className="text-[11px] text-[#DC2626] mt-2">{composeError}</p>}
        <p className="text-[10px] text-[#A3A3A3] mt-2">
          This preview is the uploaded file ({isShort ? '9:16' : '16:9'}). YouTube may crop it differently across surfaces.
        </p>
      </div>

      {/* Push to YouTube */}
      <div className="mt-6 bg-white border border-[#E5E5E5] rounded-lg p-5">
        <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">
          Push to YouTube (optional)
        </p>
        <p className="text-[12px] text-[#525252] mb-3">
          If this video is already uploaded, paste the YouTube Video ID to set the thumbnail now.
        </p>
        <div className="flex gap-2">
          <input
            value={videoId}
            onChange={(e) => { setVideoId(e.target.value); setPushDone(false) }}
            placeholder="e.g. dQw4w9WgXcQ"
            className="flex-1 h-8 px-3 text-[12px] border border-[#E5E5E5] rounded bg-[#FAFAFA] focus:outline-none focus:border-[#A3A3A3] font-mono"
          />
          <button
            onClick={() => pushMutation.mutate()}
            disabled={pushMutation.isPending || !composed || !videoId.trim() || pushDone}
            className="flex items-center gap-1.5 h-8 px-4 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] disabled:opacity-40 transition-colors"
          >
            {pushDone ? (
              <><CheckCircle size={12} strokeWidth={1.5} /> Pushed</>
            ) : pushMutation.isPending ? (
              <><Loader2 size={12} strokeWidth={1.5} className="animate-spin" /> Pushing…</>
            ) : (
              <><Youtube size={12} strokeWidth={1.5} /> Push Thumbnail</>
            )}
          </button>
        </div>
        {!dataUrl && (
          <p className="text-[11px] text-[#A3A3A3] mt-2">Generate a thumbnail first to enable push.</p>
        )}
      </div>

      {/* Continue CTA */}
      <div className="flex justify-end mt-6">
        <button
          onClick={handleContinue}
          className="flex items-center gap-2 h-9 px-6 bg-[#0A0A0A] text-white text-[13px] font-medium rounded hover:bg-[#262626] transition-colors"
        >
          {dataUrl ? 'Continue to Submit' : 'Skip to Submit'} <ChevronRight size={13} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  )
}
