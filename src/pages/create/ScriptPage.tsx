import { milestone } from '@lib/productActivity'
import LongDurationSelect, { useLongDuration } from "@components/LongDurationSelect"
import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, ChevronDown, RefreshCw, Copy, Loader2, CheckCheck } from 'lucide-react'
import { useCreateStore } from '@store/create'
import { aiApi, voiceApi } from '@api/services'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'
import ShortsDurationSelect, { useShortsDuration } from '@components/ShortsDurationSelect'
import ChannelLanguageBadge from '@components/ChannelLanguageBadge'
import { useCreateChannelStrategy } from '@hooks/useJobs'

// ─── Config types ─────────────────────────────────────────────────────────────


// Spoken-narration pace for the duration estimate. 140 wpm is a typical
// documentary/narration pace; kids' story narration runs a little slower, so
// this reads as a slight underestimate rather than an over-promise to the user.
const WORDS_PER_MINUTE = 140
type StyleOption     = 'Educational' | 'Storytelling' | 'Opinion' | 'Tutorial' | 'Interview'
type HookOption      = 'Question' | 'Statistic' | 'Controversy' | 'Story' | 'Bold claim'
type StructureOption = 'Viral Story' | 'Record Breaker' | 'Rule Explainer' | 'Mystery & Twist' | 'Controversy w/ context' | 'Deep Dive'

// ─── Retention score bar ──────────────────────────────────────────────────────

function RetentionScore({ score }: { score: number }) {
  const color = score >= 75 ? '#16A34A' : score >= 50 ? '#D97706' : '#DC2626'
  return (
    <div className="border border-[#E5E5E5] rounded-lg p-4 bg-white">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">AI Retention Estimate</p>
        <span className="text-[18px] font-bold" style={{ color }}>{score}</span>
      </div>
      <div className="h-1.5 bg-[#F5F5F5] rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: `${score}%`, background: color }}
        />
      </div>
      <p className="text-[11px] text-[#A3A3A3] mt-2">
        {score >= 75 ? 'AI assessment: relatively strong hook and pacing'
          : score >= 50 ? 'AI assessment: consider tightening the opening 30 seconds'
          : 'AI assessment: the hook or pacing needs work'}
      </p>
    </div>
  )
}

// ─── Config pill selector ─────────────────────────────────────────────────────

function PillSelector<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: T[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div>
      <p className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-2">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => (
          <button
            key={opt}
            onClick={() => onChange(opt)}
            className={`h-6 px-2.5 text-[11px] font-medium rounded border transition-colors ${
              value === opt
                ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                : 'bg-white text-[#525252] border-[#E5E5E5] hover:border-[#D4D4D4]'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  )
}

// ─── Script Page ──────────────────────────────────────────────────────────────

export default function ScriptPage() {
  const navigate = useNavigate()
  const toast    = useToast()
  const {
    selectedTopic,
    scriptContent,
    setScript,
    retentionScore,
    setRetentionScore,
    setStep,
    channelSlug,
    contentType,
    voiceId,
    setVoiceId,
    shortsDurationSeconds, setShortsDurationSeconds,
    longDurationMinutes, setLongDurationMinutes,
  } = useCreateStore()
  const { strategy } = useCreateChannelStrategy()

  // Config state
  const [style,       setStyle]       = useState<StyleOption>('Educational')
  const [hook,        setHook]        = useState<HookOption>('Question')
  const [structure,   setStructure]   = useState<StructureOption>('Viral Story')
  const [extraContext, setExtraContext] = useState('')
  const [guidance,    setGuidance]    = useState('')
  const [webSearch,   setWebSearch]   = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [voices,       setVoices]       = useState<{ id: string; label: string; voices: { id: string; name: string }[] }[]>([])

  // Script state
  const [script,      setLocalScript] = useState(scriptContent)
  const [manualScriptMode, setManualScriptMode] = useState(false)
  const [streaming,   setStreaming]   = useState(false)
  const [copied,      setCopied]      = useState(false)
  const [scoring,     setScoring]     = useState(false)
  const [preparing, setPreparing] = useState(false)

  const textareaRef  = useRef<HTMLTextAreaElement>(null)
  const abortRef     = useRef<AbortController | null>(null)

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current
    if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' }
  }, [script])

  // Load voice list for the Advanced "Voice override" dropdown
  useEffect(() => {
    voiceApi.list().then((r) => setVoices(r.groups ?? [])).catch(() => {})
  }, [])

  const topicText = selectedTopic?.topic ?? ''
  const isShort = contentType === 'short'
  const shortDuration = useShortsDuration(channelSlug, shortsDurationSeconds)
  const longDuration = useLongDuration(channelSlug, longDurationMinutes)
  const duration = `${longDuration.minutes} minutes`

  const buildPrompt = () => {
    if (isShort) {
      const seconds = shortDuration.seconds
      const lower = Math.ceil(seconds * .85 * WORDS_PER_MINUTE / 60)
      const upper = Math.floor(Math.min(180, seconds * 1.15) * WORDS_PER_MINUTE / 60)
      const stamp = (fraction: number) => {
        const total = Math.round(seconds * fraction)
        return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
      }
      const shortSystemPrompt = `You write original, clear short-form stories that deliver a specific, credible promise.
Channel: ${strategy?.name || channelSlug || 'not selected'}
Channel niche: ${strategy?.niche || 'not configured'}
Target audience: ${strategy?.audience || 'not configured'}
Channel language: ${strategy?.language || 'not configured'}
Channel tone: ${strategy?.tone || 'not configured'}
Hook type: ${hook}
${extraContext ? `Extra context: ${extraContext}` : ''}
${guidance ? `Guidance: ${guidance}` : ''}

Write a single, dedicated ${seconds}-second YouTube Short script (NOT a summary of a longer video).

Use this five-phase structure with TIMESTAMPED BEATS, each label alone on its own line and only spoken
narration underneath. Times are planning guides, not measured audio durations. Use these exact structural labels on their own lines:
[0:00-0:03] HOOK
[0:03-${stamp(.22)}] CONTEXT
[${stamp(.22)}-${stamp(.55)}] EXPLANATION
[${stamp(.55)}-${stamp(.9)}] PAYOFF
[${stamp(.9)}-${stamp(1)}] CALLBACK
Write the opening, setup, explanation, answer and final insight as spoken narration below the respective labels. Do not copy planning instructions into the script.
For stories over 60 seconds, split middle beats into additional distinct visual scenes.

Adapt to the subject: animals, Earth, and space need a clear explanation, not invented
human reactions or a forced tragedy. Human stories can use stakes and consequences.
End on the payoff/callback by default. A natural question is optional; do not force
a binary CTA, ask for a subscription, or promise a full video that does not exist.

Hard rules:
- The hook must grab attention in the FIRST 3 seconds - no "Hi guys", no channel intro
- Focus on ONE compelling idea, fact, or question - do not try to cover multiple points
- For English, plan ${lower}-${upper} spoken words at approximately 140 words/minute, excluding labels.
  For other languages, write naturally for ${seconds} seconds, not an English word-count quota.
  Actual runtime depends on voice and pauses and will be checked against generated audio.
  Do not pad with repetition or empty pauses.
- Do not invent quotes, dates, studies, sources, numbers, or dramatic events.
  Qualify uncertainty; distinguish hypotheses from observed facts.
  Do not claim you verified sources unless supporting evidence is supplied.
- No generic suspense filler ("you won't believe", "the truth will shock you"),
  greetings, stage directions, or bracketed YES/NO choices in narration.
- Put each beat's timestamp label on its own line, then the short fragment lines beneath it

Do NOT include stage directions or camera notes. Write as if spoken aloud naturally, beat by beat.`
      return `${shortSystemPrompt}\n\nTopic: ${topicText}`
    }

    const systemPrompt = `You are an expert YouTube scriptwriter. Write engaging, high-retention scripts.
Channel: ${strategy?.name || channelSlug || 'not selected'}
Channel niche: ${strategy?.niche || 'not configured'}
Target audience: ${strategy?.audience || 'not configured'}
Channel language: ${strategy?.language || 'not configured'}
Channel tone: ${strategy?.tone || 'not configured'}
Content type: ${contentType}
Duration: ${duration}
Aim for approximately ${Math.round(longDuration.minutes * WORDS_PER_MINUTE * .9)}–${Math.round(longDuration.minutes * WORDS_PER_MINUTE * 1.1)} spoken words at a natural pace.
Style: ${style}
Hook type: ${hook}
Structure profile: ${structure}
${extraContext ? `Extra context: ${extraContext}` : ''}
${guidance ? `Guidance: ${guidance}` : ''}
${webSearch ? 'Include recent facts and current examples where relevant.' : ''}

Format the script with clear sections:
[HOOK] (first 30-60 seconds)
[INTRO]
[MAIN CONTENT] (with sub-sections)
[CTA/OUTRO]

Do NOT include timestamps or stage directions. Write as if spoken aloud naturally.`

    return `${systemPrompt}\n\nTopic: ${topicText}`
  }

  const handleGenerate = async () => {
    if (isShort && (shortDuration.loading || shortDuration.error)) {
      toast.error('Load the channel default or select an explicit Shorts length first.')
      return
    }
    if (!isShort && (longDuration.loading || longDuration.error)) {
      toast.error("Choose a long-video length first.")
      return
    }
    if (!topicText) {
      toast.error('No topic selected - go back to Ideas first')
      return
    }
    if (script.trim() && !window.confirm('Generate a new AI draft and replace the current script?')) return
    if (isShort) setShortsDurationSeconds(shortDuration.seconds)
    else setLongDurationMinutes(longDuration.minutes)

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setStreaming(true)
    setRetentionScore(0)

    try {
      // /api/ai/claude is NOT a streaming endpoint - it returns a single JSON
      // body `{ text, stop_reason }` once the full completion is ready.
      const response = await aiApi.claude(
        buildPrompt(),
        isShort ? 4096 : Math.min(8192, Math.max(4096, longDuration.minutes * 450)),
        { channel_slug: channelSlug || undefined, script_draft: true },
      )
      if (!response.ok) {
        let detail = `API error (${response.status})`
        try {
          const body = await response.json()
          if (typeof body?.detail === 'string') detail = body.detail
        } catch { /* non-JSON error body, keep generic message */ }
        throw Object.assign(new Error(detail), { isApiError: true })
      }

      if (controller.signal.aborted) return
      const data = await response.json()
      const full = data?.text ?? ''
      if (!full.trim()) {
        throw Object.assign(new Error('The AI service returned no script.'), { isApiError: true })
      }
      setLocalScript(full)
      setScript(full)
      setManualScriptMode(false)
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        if (err.isApiError) {
          // Real backend error (e.g. missing BYOK key) - surface it, don't
          // silently replace it with a fake script.
          toast.error(err.message || 'Failed to generate script')
        } else {
          toast.error('Could not reach the AI service. Your existing script was left unchanged.')
        }
      }
    } finally {
      setStreaming(false)
    }
  }

  const handleScore = async () => {
    if (!script.trim()) return
    setScoring(true)
    try {
      const result = await aiApi.score(script, channelSlug || undefined)
      setRetentionScore(result.score ?? result)
    } catch (err: any) {
      if (err?.response) {
        const detail = err.response?.data?.detail
        toast.error(typeof detail === 'string' ? detail : 'Failed to score script')
      } else {
        // No response at all: the request never reached the API. Do NOT invent a score. The old
        // fallback was `Math.floor(Math.random() * 25) + 60` -- a number that changes on every retry,
        // rendered by the same gauge as a real reading, which a creator would then act on. Clear it
        // and say so, exactly as the script fallback above does.
        setRetentionScore(0)
        toast.error('Could not reach the AI service - no retention score was produced')
      }
    } finally {
      setScoring(false)
    }
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(script)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleContinue = () => {
    if (!script.trim()) { toast.error('Generate or write a script first'); return }
    if (!isShort && (longDuration.loading || longDuration.error)) { toast.error('Choose a long-video length first.'); return }
    setScript(script)
    if (!isShort) setLongDurationMinutes(longDuration.minutes)
    setStep(3)
    milestone('script_accepted')
    navigate('/app/create/visuals')
  }

  const handlePrepare = async () => {
    if (!script.trim() || !topicText || preparing) return
    setPreparing(true)
    const source = script
    const owner = useCreateStore.getState().ownerId
    try {
      const result = await aiApi.prepareScript({ topic: topicText, script: source,
        channel_slug: channelSlug || undefined,
        duration_hint: isShort ? `${shortDuration.seconds} seconds short` : duration })
      const current = useCreateStore.getState()
      if (current.ownerId !== owner || current.channelSlug !== channelSlug || current.selectedTopic?.topic !== topicText || current.scriptContent !== source) return
      setLocalScript(result.formatted_script)
      setScript(result.formatted_script)
      setRetentionScore(0)
      toast.success(result.transliterated ? 'Script prepared in the channel writing system. Review the wording before continuing.' : 'Script prepared. Your narration is preserved.')
    } catch (err: any) {
      toast.error(apiErrorMessage(err, 'Could not prepare your script. Your original text is saved.'))
    } finally { setPreparing(false) }
  }

  const wordCount  = script.split(/\s+/).filter(Boolean).length
  const suggestDevanagari = strategy?.language?.toLowerCase() === 'hindi' && script.trim() && !/[\u0900-\u097f]/u.test(script)
  const estMinutes = wordCount > 0
    ? Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE))
    : 0

  return (
    <div className="max-w-[1100px] mx-auto px-6 py-6">
      {/* Header */}
      <div className="mb-5 flex items-start justify-between">
        <div>
          <h1 className="text-[18px] font-semibold text-[#0A0A0A]">Script</h1>
          <div className="mt-1"><ChannelLanguageBadge channelSlug={channelSlug || undefined} /></div>
          {topicText && (
            <p className="text-[13px] text-[#525252] mt-0.5 max-w-lg truncate" title={topicText}>
              {topicText}
            </p>
          )}
        </div>
        {script && (
          <button
            onClick={handleContinue}
            disabled={preparing || streaming}
            className="flex items-center gap-1.5 h-8 px-4 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] transition-colors"
          >
            Visuals <ChevronRight size={12} strokeWidth={1.5} />
          </button>
        )}
      </div>

      <div className="flex flex-col md:flex-row gap-5">
        {/* Left: config panel */}
        <div className="w-full md:w-[220px] flex-shrink-0 space-y-4">
          <div className="bg-white border border-[#E5E5E5] rounded-lg p-4 space-y-4">
            {isShort ? (
              <div className="space-y-2">
                <ShortsDurationSelect value={shortsDurationSeconds} onChange={setShortsDurationSeconds}
                  channelDefault={shortDuration.channelDefault} />
                {shortDuration.error && <p role="alert" className="text-xs text-red-600">Could not load the channel default. Retry or select an explicit length.</p>}
                <p className="text-[11px] text-[#1E40AF]">Target: {shortDuration.seconds}s. One complete story; keep the opening hook brief.</p>
              </div>
            ) : (
              <>
                <LongDurationSelect value={longDurationMinutes} onChange={setLongDurationMinutes} channelDefault={longDuration.channelDefault} />
                <p className="text-[11px] text-[#737373]">Target for AI scripts; pasted scripts keep their natural runtime.</p>
                {longDuration.error && <p role="alert" className="text-xs text-red-600">Could not load the channel default. Choose a length to continue.</p>}
                <PillSelector label="Style"      options={['Educational', 'Storytelling', 'Opinion', 'Tutorial', 'Interview'] as StyleOption[]}  value={style}    onChange={setStyle}    />
                <PillSelector label="Structure profile" options={['Viral Story', 'Record Breaker', 'Rule Explainer', 'Mystery & Twist', 'Controversy w/ context', 'Deep Dive'] as StructureOption[]} value={structure} onChange={setStructure} />
              </>
            )}
            <PillSelector label="Hook type"  options={['Question', 'Statistic', 'Controversy', 'Story', 'Bold claim'] as HookOption[]}        value={hook}     onChange={setHook}     />
          </div>

          {/* Advanced (collapsible) */}
          <div className="bg-white border border-[#E5E5E5] rounded-lg overflow-hidden">
            <button
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="w-full flex items-center justify-between px-4 py-3 text-[11px] font-medium text-[#525252] hover:bg-[#FAFAFA] transition-colors"
            >
              Advanced
              <ChevronDown size={12} strokeWidth={1.5} className={`transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
            </button>
            {advancedOpen && (
              <div className="px-4 pb-4 space-y-3">
                <div>
                  <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Extra context</label>
                  <input
                    type="text"
                    value={extraContext}
                    onChange={(e) => setExtraContext(e.target.value)}
                    placeholder="e.g. focus on ages 20-40 in US and UK"
                    className="w-full h-8 text-[12px] px-2.5 bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] placeholder:text-[#D4D4D4]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Guidance</label>
                  <textarea
                    value={guidance}
                    onChange={(e) => setGuidance(e.target.value)}
                    placeholder="e.g. Focus on beginners, avoid jargon…"
                    rows={3}
                    className="w-full text-[12px] px-2.5 py-2 bg-[#FAFAFA] border border-[#E5E5E5] rounded resize-none focus:outline-none focus:border-[#0A0A0A] placeholder:text-[#D4D4D4]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Voice <span className="normal-case text-[#D4D4D4]">(choosing an Edge voice overrides the channel provider)</span></label>
                  <select
                    value={voiceId}
                    onChange={(e) => setVoiceId(e.target.value)}
                    className="w-full h-8 text-[12px] px-2 bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]"
                  >
                    <option value="">— Use channel default —</option>
                    {voices.map((group) => (
                      <optgroup key={group.id} label={group.label}>
                        {group.voices.map((v) => (
                          <option key={v.id} value={v.id}>{v.name}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webSearch}
                    onChange={(e) => setWebSearch(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#0A0A0A]"
                  />
                  <span className="text-[12px] text-[#525252]">Live web search</span>
                </label>
              </div>
            )}
          </div>

          {/* Generate button */}
          <button
            onClick={handleGenerate}
            disabled={preparing || streaming || !topicText || (isShort ? (shortDuration.loading || !!shortDuration.error) : (longDuration.loading || !!longDuration.error))}
            className="w-full h-9 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center justify-center gap-2"
          >
            {streaming ? (
              <><Loader2 size={13} strokeWidth={1.5} className="animate-spin" /> Generating…</>
            ) : (
              <><RefreshCw size={13} strokeWidth={1.5} /> {script ? (manualScriptMode ? 'Replace with AI Draft' : 'Regenerate') : (manualScriptMode ? 'Generate AI Draft' : 'Generate Script')}</>
            )}
          </button>
          {script.trim() && (
            <button onClick={handlePrepare} disabled={preparing || streaming || !topicText || (isShort ? (shortDuration.loading || !!shortDuration.error) : (longDuration.loading || !!longDuration.error))}
              className="w-full min-h-9 px-3 border border-[#D4D4D4] bg-white rounded text-[12px] font-medium flex items-center justify-center gap-2 disabled:opacity-40">
              {preparing && <Loader2 size={13} className="animate-spin" />}
              {preparing ? 'Preparing script…' : 'Prepare script with AI'}
            </button>
          )}

          {/* Retention score */}
          {typeof retentionScore === 'number' && retentionScore > 0 && (
            <RetentionScore score={retentionScore} />
          )}
          {script && !retentionScore && (
            <button
              onClick={handleScore}
              disabled={scoring}
              className="w-full h-7 text-[11px] font-medium text-[#525252] border border-[#E5E5E5] rounded hover:border-[#D4D4D4] transition-colors flex items-center justify-center gap-1.5"
            >
              {scoring ? <Loader2 size={11} className="animate-spin" /> : null}
              Score retention
            </button>
          )}
        </div>

        {/* Right: output */}
        <div className="flex-1 min-w-0">
          {/* Toolbar */}
          {script && (
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] text-[#A3A3A3]">
                {wordCount} words · ≈{estMinutes} min spoken
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 h-6 px-2.5 text-[11px] text-[#525252] border border-[#E5E5E5] rounded hover:border-[#D4D4D4] transition-colors"
                >
                  {copied ? <CheckCheck size={11} strokeWidth={1.5} className="text-[#16A34A]" /> : <Copy size={11} strokeWidth={1.5} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={handleContinue}
                  disabled={preparing || streaming}
                  className="flex items-center gap-1.5 h-6 px-2.5 text-[11px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors"
                >
                  → Visuals
                </button>
              </div>
            </div>
          )}

          {/* Script textarea */}
          <div className={`bg-white border rounded-lg transition-colors ${streaming ? 'border-[#D4D4D4]' : 'border-[#E5E5E5]'}`}>
            {!script && !streaming && !manualScriptMode ? (
              <div className="flex flex-col items-center justify-center py-24 text-center px-8">
                <p className="text-[14px] font-semibold text-[#0A0A0A] mb-1">
                  {topicText ? 'Ready to write' : 'No topic selected'}
                </p>
                <p className="text-[12px] text-[#A3A3A3]">
                  {topicText
                    ? 'Generate a draft with AI, or write/paste your own script.'
                    : 'Go back to Ideas and select a topic first.'}
                </p>
                {topicText && (
                  <button
                    onClick={() => setManualScriptMode(true)}
                    className="mt-4 h-8 px-3 text-[12px] font-medium text-[#0A0A0A] border border-[#E5E5E5] rounded hover:border-[#A3A3A3] transition-colors"
                  >
                    Write or paste my own script
                  </button>
                )}
              </div>
            ) : (
              <>
                {manualScriptMode && (
                  <div className="px-5 pt-4 flex items-start justify-between gap-4">
                    <p className="text-[11px] text-[#525252]">
                      Prepare script with AI to organise and validate your narration using the channel's script preparation preference.
                    </p>
                    <p className="text-[10px] text-[#A3A3A3] whitespace-nowrap">
                      {script.length.toLocaleString()} / 60,000 characters
                    </p>
                  </div>
                )}
                {suggestDevanagari && (
                  <p className="px-5 pt-3 text-xs text-[#92400E]">For more natural Hindi pronunciation, use Devanagari (हिन्दी) for narration and spell out dates and numbers as spoken words.</p>
                )}
                <textarea
                  ref={textareaRef}
                  value={script}
                  readOnly={preparing || streaming}
                  maxLength={60000}
                  onChange={(e) => {
                    setLocalScript(e.target.value)
                    setScript(e.target.value)
                    setManualScriptMode(true)
                  }}
                  placeholder={manualScriptMode ? 'Write or paste your script here…' : 'Your script will appear here…'}
                  className="w-full min-h-[400px] p-5 text-[13px] text-[#0A0A0A] leading-relaxed font-mono resize-none focus:outline-none focus:ring-1 focus:ring-[#0A0A0A] rounded-lg bg-transparent placeholder:text-[#D4D4D4]"
                  style={{ height: 'auto' }}
                />
              </>
            )}
            {streaming && (
              <div className="flex items-center gap-2 px-5 pb-3 text-[11px] text-[#A3A3A3]">
                <span className="inline-block w-1.5 h-4 bg-[#0A0A0A] animate-pulse rounded-sm" />
                Writing…
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
