import { milestone } from '@lib/productActivity'
import { useLongDuration } from "@components/LongDurationSelect"
import { PLAN_CREDITS, PLAN_PRICE_USD, renderLimitReached, spendableCredits } from '@lib/creditCosts'
import { purchaseUrl } from '@lib/purchaseIntent'
import { apiErrorMessage } from '@lib/apiError'
import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { CheckCircle2, Loader2, ListOrdered, Plus, Zap, ArrowRight, Clapperboard } from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useCreateStore } from '@store/create'
import { queueApi, jobsApi, shortsApi, billingApi, channelProfilesApi, type MusicSelection } from '@api/services'
import { useToast } from '@components/Toast'
import ShortsDurationSelect, { useShortsDuration } from '@components/ShortsDurationSelect'
import ChannelLanguageBadge from '@components/ChannelLanguageBadge'
import { useCreateChannelStrategy } from '@hooks/useJobs'

export default function SubmitPage() {
  const navigate  = useNavigate()
  const toast     = useToast()
  const {
    selectedTopic, scriptContent, seoPackage, channelSlug, contentType,
    thumbnailData, voiceId, visualSource: selectedSource, visualCustomVideoPath, artStyle, imageProvider, bgMusicPath,
    musicMode, musicTrackId, musicAssetId, musicVolumeDb, reset,
    shortsDurationSeconds, setShortsDurationSeconds, longDurationMinutes,
  } = useCreateStore()
  const { strategy, incompleteFields } = useCreateChannelStrategy()

  const isShort = contentType === 'short'
  const shortDuration = useShortsDuration(channelSlug, shortsDurationSeconds)
  const longDuration = useLongDuration(channelSlug, longDurationMinutes)
  const [mode, setMode] = useState<'run' | 'queue'>('run')
  const [shortPrivacy, setShortPrivacy] = useState<'private' | 'unlisted' | 'public'>('private')
  const [publicApproved, setPublicApproved] = useState(false)
  const { data: channelDefaults } = useQuery({
    queryKey: ['channel-profile', channelSlug],
    queryFn: () => channelProfilesApi.get(channelSlug || ''),
    enabled: Boolean(channelSlug),
  })
  const [shortsCountOverride, setShortsCount] = useState<number | undefined>()
  const [shortsModeOverride, setShortsMode] = useState<'separate' | 'extract' | undefined>()
  const shortsMode = shortsModeOverride ?? (channelDefaults?.profile.default_companion_shorts_mode === 'extract' ? 'extract' : 'separate')
  const [done, setDone]  = useState(false)
  // Snapshot of isShort at the moment of successful submission - the done
  // screen below reads this instead of the live `isShort` because the store
  // (and its contentType) gets reset right after success (see onSuccess).
  const [doneWasShort, setDoneWasShort] = useState(false)
  const [doneJobId, setDoneJobId] = useState<string | null>(null)
  // W8: backend 402 insufficient_credits → full-page upgrade gate.
  const [creditGate, setCreditGate] = useState<{
    cost_credits: number
    credits_remaining: number
    message?: string
  } | null>(null)

  // W8: balance + the pre-render quote under the submit button.
  //
  // The quote is computed server-side from the effective configuration (R7), because the number depends on
  // things this screen cannot see: the channel's visual mode and the platform's TTS model decide the recipe
  // that will actually be charged. Reading `recipe_costs.longform_stock` here -- what this used to do --
  // showed a *recipe* as if it were a price, and was wrong for a premium voice and meaningless for an
  // animated channel, where no fixed price exists until the script does.
  const { data: usageData, refetch: refreshUsage } = useQuery({
    queryKey: ['billing-usage'],
    queryFn: () => billingApi.usage(),
    staleTime: 30_000,
    retry: false,
  })
  const free = usageData?.plan === 'free'
  const shortsCount = free ? 0 : shortsCountOverride ?? channelDefaults?.profile.default_companion_shorts_count ?? 0
  const visualSource = free ? 'stock' : selectedSource
  const musicSelection: MusicSelection = musicMode === 'platform' && musicTrackId
    ? { mode: 'platform', trackId: musicTrackId, ...(musicVolumeDb == null ? {} : { volumeDb: musicVolumeDb }) }
    : musicMode === 'upload' && musicAssetId
      ? { mode: 'upload', assetId: musicAssetId, ...(musicVolumeDb == null ? {} : { volumeDb: musicVolumeDb }) }
      : { mode: musicMode === 'generate' ? 'inherit' : musicMode, ...(musicVolumeDb == null ? {} : { volumeDb: musicVolumeDb }) } as MusicSelection

  const quotePayload = {
    topic: (selectedTopic?.topic ?? '') || 'quote',
    channel_slug: channelSlug || undefined,
    shortsCount,
    shortsMode,
    long_duration_minutes: longDuration.minutes,
    visualSource: visualSource !== 'stock' ? visualSource : undefined,
    imageProvider: visualSource === 'ai_image' ? imageProvider || undefined : undefined,
    bgMusicPath: bgMusicPath || undefined,
    musicSelection,
    voice_id: voiceId || undefined,
    language: strategy?.language || undefined,
  }
  const { data: quote, isLoading: quoteLoading } = useQuery({
    queryKey: ['byok', 'pipeline-quote', usageData?.plan, usageData?.renders_used, usageData?.credits_total, quotePayload],
    queryFn: () => jobsApi.quote(quotePayload),
    staleTime: 60_000,
    retry: false,
    // A quote that fails to load must not block submitting -- `/run` is the real gate.
    enabled: !isShort && !!selectedTopic?.topic,
  })

  // The Shorts path is a different pipeline (`shortsApi.scriptRun`) with its own recipe, so the long-form
  // quote does not describe it. Kept as-is rather than replaced with a number that would be about the wrong
  // job; wiring Shorts into the quote is separate work.
  const ownKeys = usageData?.plan === 'own_keys'
  const unmetered = ['unlimited', 'enterprise'].includes(usageData?.plan ?? '')
  const shortCost = unmetered || ownKeys ? 0 : usageData?.recipe_costs?.short_stock ?? null
  const blockers = isShort ? [] : quote?.readiness.blockers ?? []
  const atRenderLimit = ownKeys && (
    renderLimitReached(usageData) || blockers.some(blocker => blocker.error_code === 'own_keys_render_cap')
  )
  const needsScriptKey = ownKeys && blockers.some(blocker => blocker.error_code === 'own_keys_missing_key')
  const ownKeysBlocked = mode === 'run' && (atRenderLimit || needsScriptKey)

  // `mode === 'measured'` means the figure is a floor, not a total, and `affordable: null` means the
  // balance could not be read. Neither is rendered as a fact below.
  const quotedCredits = quote?.pricing.credits ?? null
  const pricedCredits = isShort ? shortCost : quotedCredits
  const isMeasured = !isShort && quote?.pricing.mode === 'measured'
  const creditsRemaining = spendableCredits(usageData) ?? (isShort ? null : spendableCredits(quote?.pricing))
  const cannotAfford = mode === 'run' && !unmetered && (isShort
    ? shortCost != null && creditsRemaining != null && shortCost > creditsRemaining
    : quote?.pricing.affordable === false)

  const topic = selectedTopic?.topic ?? ''
  const title = seoPackage?.selectedTitle ?? topic

  const thumbDataUrl = (thumbnailData as any)?.dataUrl as string | undefined

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!isShort && (longDuration.loading || longDuration.error)) throw new Error("Could not load the long-video length.")
      if ((isShort || (shortsCount > 0 && shortsMode === 'separate')) &&
          (shortDuration.loading || shortDuration.error)) {
        throw new Error('Load the channel default or select an explicit Shorts length first.')
      }
      if (isShort) {
        if (shortPrivacy === 'public' && !publicApproved) throw new Error('Confirm public publication before building.')
        // Shorts content-type: the script written in this wizard IS the whole
        // Short - build it directly via the standalone vertical-Short pipeline
        // instead of the long-form pipeline (which would narrate the entire
        // script as an 8-12 min video regardless of the Shorts selection).
        const result = await shortsApi.scriptRun({
          topic,
          scriptText:     scriptContent,
          channel_slug:   channelSlug || undefined,
          language: strategy?.language || undefined,
          voice_id:       voiceId || undefined,
          duration_seconds: shortDuration.seconds,
          privacy_status: shortPrivacy,
          publish_approved: shortPrivacy === 'public' && publicApproved,
          seoTitle:       seoPackage?.selectedTitle || undefined,
          seoDescription: seoPackage?.description   || undefined,
          seoTags:        seoPackage?.tags?.join(', ') || undefined,
          thumbDataUrl:   thumbDataUrl || undefined,
          visualSource: visualSource !== 'stock' ? visualSource : undefined,
          artStyle: visualSource === 'ai_image' ? (artStyle || undefined) : undefined,
          imageProvider: visualSource === 'ai_image' ? (imageProvider || undefined) : undefined,
          bgMusicPath: bgMusicPath || undefined,
          musicSelection,
        })
        return result
      } else if (mode === 'queue') {
        // Send the reviewed configuration, not just the topic (F3/R3). `queueApi.add` has accepted a
        // structured `payload` since the queue gained one, and `pipeline.run()` accepts every field
        // below — but this branch passed only the topic, so a creator who wrote a script and designed
        // SEO and a thumbnail watched the scheduler discard all of it and regenerate its own.
        //
        // Keep these keys in step with the Run branch above and with
        // `scheduler.pipeline_kwargs_from_payload()`, which is what reads them back.
        await queueApi.add(topic, channelSlug || undefined, undefined, contentType, {
          scriptText:    scriptContent || undefined,
          seoTitle:      seoPackage?.selectedTitle || undefined,
          seoDescription: seoPackage?.description   || undefined,
          seoTags:       seoPackage?.tags?.join(', ') || undefined,
          thumbDataUrl:  thumbDataUrl || undefined,
          voice_id:      voiceId || undefined,
          shortsCount,
          shortsMode:    shortsMode || undefined,
          shorts_duration_seconds: shortDuration.seconds,
          long_duration_minutes: longDuration.minutes,
          visualSource: visualSource !== 'stock' ? visualSource : undefined,
          visualCustomVideoPath: visualSource === 'custom_video' ? (visualCustomVideoPath || undefined) : undefined,
          artStyle: visualSource === 'ai_image' ? (artStyle || undefined) : undefined,
          imageProvider: visualSource === 'ai_image' ? (imageProvider || undefined) : undefined,
          bgMusicPath: bgMusicPath || undefined,
          musicSelection,
          language: strategy?.language || undefined,
        })
      } else {
        const result = await jobsApi.run({
          topic,
          channel_slug:   channelSlug || undefined,
          language: strategy?.language || undefined,
          content_type:   contentType,
          scriptText:     scriptContent || undefined,
          seoTitle:       seoPackage?.selectedTitle || undefined,
          seoDescription: seoPackage?.description   || undefined,
          seoTags:        seoPackage?.tags?.join(', ') || undefined,
          thumbDataUrl:   thumbDataUrl || undefined,
          voice_id:       voiceId || undefined,
          shortsCount,
          shortsMode: shortsMode,
          shorts_duration_seconds: shortDuration.seconds,
          long_duration_minutes: longDuration.minutes,
          visualSource: visualSource !== 'stock' ? visualSource : undefined,
          visualCustomVideoPath: visualSource === 'custom_video' ? (visualCustomVideoPath || undefined) : undefined,
          artStyle: visualSource === 'ai_image' ? (artStyle || undefined) : undefined,
          imageProvider: visualSource === 'ai_image' ? (imageProvider || undefined) : undefined,
          bgMusicPath: bgMusicPath || undefined,
          musicSelection,
        })
        return result
      }
    },
    onSuccess: (result: any) => {
      milestone(!isShort && mode === 'queue' ? 'queued' : 'submitted')
      setDoneWasShort(isShort)
      setDoneJobId(result?.job_id ? String(result.job_id) : null)
      setDone(true)
      toast.success(isShort ? 'Short pipeline started!' : (mode === 'queue' ? 'Added to queue' : 'Pipeline started!'))
      // Clear the draft store right away - not only when the user explicitly
      // clicks "New Video" below. Otherwise clicking "View Jobs" (the primary
      // button) leaves this topic's script/SEO/thumbnail data in localStorage,
      // where it can get silently attached to the NEXT topic submitted.
      reset()
    },
    onError: (err: any) => {
      // 402 = blocked by a billing gate - show the matching upgrade gate
      const detail = err?.response?.data?.detail
      if (err?.response?.status === 402 && detail?.code === 'insufficient_credits') {
        // W8: structured credits 402 from the pre-render gate
        void refreshUsage()
        setCreditGate({
          cost_credits: detail.cost_credits,
          credits_remaining: detail.credits_remaining,
          message: detail.message,
        })
      } else {
        toast.error(apiErrorMessage(err, 'Submission failed - try again'))
      }
    },
  })

  if (done) {
    return (
      <div className="max-w-[600px] mx-auto px-6 py-16 flex flex-col items-center text-center">
        <CheckCircle2 size={40} strokeWidth={1} className="text-[#16A34A] mb-5" />
        <h1 className="text-[20px] font-semibold text-[#0A0A0A] mb-2">
          {doneWasShort ? 'Short Building' : mode === 'queue' ? 'Added to Queue' : 'Rendering preview'}
        </h1>
        <p className="text-[13px] text-[#525252] max-w-xs mb-8">
          {doneWasShort
            ? 'Your vertical Short has started building and will upload to YouTube Shorts automatically. It will appear in Content when it finishes.'
            : mode === 'queue'
            ? 'Your topic has been added to the queue. It will run on the next scheduled slot.'
            : 'Open the job to track rendering and watch your finished preview. You can connect YouTube when you’re ready to publish.'}
        </p>
        <div className="flex gap-3">
          <button
            onClick={() => navigate(
              mode === 'queue'
                ? '/app/queue'
                : doneJobId
                  ? `/app/jobs/${doneJobId}`
                  : '/app/jobs',
            )}
            className="h-8 px-4 text-[12px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors"
          >
            {mode === 'queue' ? 'View Queue' : doneJobId ? 'View Job' : 'View Jobs'}
          </button>
          <button
            onClick={() => { reset(); navigate('/app/create/ideas') }}
            className="h-8 px-4 text-[12px] font-medium text-[#525252] border border-[#E5E5E5] rounded hover:border-[#D4D4D4] transition-colors"
          >
            New Video
          </button>
        </div>
      </div>
    )
  }

  // ── Credit gate (W8) ─────────────────────────────────────────────────────────
  if (creditGate) {
    return (
      <div className="max-w-[480px] mx-auto px-6 py-16 flex flex-col items-center text-center">
        <div className="w-12 h-12 rounded-full bg-[#FEF3C7] flex items-center justify-center mb-5">
          <Zap size={22} strokeWidth={1.5} className="text-[#D97706]" />
        </div>
        <h1 className="text-[18px] font-semibold text-[#0A0A0A] mb-2">Not enough credits</h1>
        <p className="text-[13px] text-[#525252] mb-6 max-w-xs">
          {creditGate.message ??
            `This render costs ${creditGate.cost_credits} credits and you have ${creditGate.credits_remaining}.`}{' '}
          {free && <>Wait for your reset, buy a top-up or choose <strong>Creator</strong> for {PLAN_CREDITS.starter} credits/month.</>}
        </p>

        {free && <Link
          to={purchaseUrl('/app/billing', { upgrade: 'starter', interval: 'month' })}
          className="app-button app-button-primary w-full mb-3"
        >
          Review Creator · ${PLAN_PRICE_USD.starter}/month <ArrowRight size={13} strokeWidth={1.5} />
        </Link>}
        <button onClick={() => setCreditGate(null)} className="app-button app-button-secondary w-full mb-3">
          Back to my draft
        </button>
        <Link
          to="/app/billing"
          className="text-[12px] text-[#525252] underline"
        >
          View billing & usage →
        </Link>
      </div>
    )
  }

  return (
    <div className="max-w-[700px] mx-auto px-6 py-8">
      <div className="mb-6">
        <h1 className="text-[18px] font-semibold text-[#0A0A0A]">Submit</h1>
        <div className="mt-1"><ChannelLanguageBadge channelSlug={channelSlug || undefined} /></div>
        <p className="text-[13px] text-[#525252] mt-0.5">Review and launch your video.</p>
      </div>

      {/* Summary card */}
      <div className="bg-white border border-[#E5E5E5] rounded-lg divide-y divide-[#E5E5E5] mb-6">
        {[
          { label: 'Topic',       value: topic },
          { label: 'Title',       value: title },
          { label: 'Channel',     value: channelSlug || 'Default' },
          { label: 'Language',    value: strategy?.language || 'Not configured' },
          { label: 'Audience',    value: strategy?.audience || 'Not configured' },
          { label: 'Category',    value: strategy?.categoryTitle || 'Not configured' },
          { label: 'Type',        value: contentType },
          ...(!isShort ? [{ label: 'Target length', value: `${longDuration.minutes} minutes` }] : []),
          { label: 'Tags',        value: seoPackage?.tags?.slice(0, 6).join(', ') || '—' },
          ...(scriptContent
            ? [{ label: 'Script', value: `${scriptContent.split(/\s+/).filter(Boolean).length} words - will be used by pipeline` }]
            : []),
        ].map(({ label, value }) => (
          <div key={label} className="flex items-start gap-4 px-5 py-3">
            <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest w-20 flex-shrink-0 pt-0.5">{label}</p>
            <p className="text-[13px] text-[#0A0A0A] flex-1 min-w-0 truncate">{value || '—'}</p>
          </div>
        ))}

        {/* Thumbnail preview row */}
        {thumbDataUrl && (
          <div className="flex items-start gap-4 px-5 py-3">
            <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest w-20 flex-shrink-0 pt-0.5">Thumbnail</p>
            <div className="flex items-center gap-3">
              <div className="w-24 aspect-video rounded overflow-hidden border border-[#E5E5E5] bg-[#F5F5F5]">
                <img src={thumbDataUrl} alt="Thumbnail" className="w-full h-full object-cover" />
              </div>
              <p className="text-[12px] text-[#525252]">Applied after YouTube finishes processing; check cover status on the job page.</p>
            </div>
          </div>
        )}
      </div>

      {incompleteFields.length > 0 && (
        <div className="mb-6 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-[12px] text-[#92400E]">
          Channel strategy is incomplete ({incompleteFields.join(', ')} missing). Complete it before launch to avoid
          platform defaults being attributed to this video.
          <Link
            className="ml-1 font-medium underline"
            to={`/app/create/setup?channel=${encodeURIComponent(channelSlug)}`}
          >
            Edit identity
          </Link>
        </div>
      )}

      {/* Mode selector - Shorts always run immediately via the standalone Short pipeline */}
      {!isShort && (
        <div className="grid grid-cols-2 gap-3 mb-6">
          {([
            { id: 'run',   icon: <Plus size={16} strokeWidth={1.5} />,         label: 'Render preview', desc: 'Watch your video before choosing whether to publish' },
            { id: 'queue', icon: <ListOrdered size={16} strokeWidth={1.5} />,  label: 'Add to Queue',  desc: 'Queue for next scheduled slot'  },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              onClick={() => setMode(opt.id)}
              className={`flex flex-col items-start gap-1.5 p-4 border rounded-lg text-left transition-colors ${
                mode === opt.id
                  ? 'border-[#0A0A0A] bg-white'
                  : 'border-[#E5E5E5] bg-white hover:border-[#D4D4D4]'
              }`}
            >
              <span className={mode === opt.id ? 'text-[#0A0A0A]' : 'text-[#A3A3A3]'}>{opt.icon}</span>
              <p className={`text-[13px] font-semibold ${mode === opt.id ? 'text-[#0A0A0A]' : 'text-[#525252]'}`}>
                {opt.label}
              </p>
              <p className="text-[11px] text-[#A3A3A3]">{opt.desc}</p>
            </button>
          ))}
        </div>
      )}

      {isShort && (
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 mb-6 space-y-3">
          <h3 className="text-[13px] font-semibold">YouTube visibility</h3>
          <label className="block text-xs" htmlFor="short-visibility">Upload as</label>
          <select id="short-visibility" className="block w-full border border-[#E5E5E5] rounded-md p-2 text-sm" value={shortPrivacy}
            onChange={event => { setShortPrivacy(event.target.value as typeof shortPrivacy); setPublicApproved(false) }}>
            <option value="private">Private — only you can watch</option>
            <option value="unlisted">Unlisted — anyone with the link</option>
            <option value="public">Public — visible on your channel</option>
          </select>
          {shortPrivacy === 'private' ? <p className="text-xs text-[#737373]">YouTube comments are unavailable on private videos.</p> :
            shortPrivacy === 'public' ? <label className="flex gap-2 items-start text-xs text-[#525252]">
              <input type="checkbox" checked={publicApproved} onChange={event => setPublicApproved(event.target.checked)} />
              Publish this Short publicly when rendering finishes.
            </label> : <p className="text-xs text-[#737373]">Only people with the link can discover this Short.</p>}
        </div>
      )}

      {/* The same companion settings apply to immediate and queued long-form videos. */}
      {free && <p className="text-sm mb-4">Free renders one 720p video with stock visuals and standard narration. Use Calendar for your one scheduled post trial.</p>}
      {!isShort && !free && (
        <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <Clapperboard size={14} strokeWidth={1.5} className="text-[#525252]" />
            <p className="text-[12px] font-semibold text-[#0A0A0A] uppercase tracking-widest">Companion Short</p>
          </div>

          <div className="flex items-center gap-4 mb-4">
            <label className="text-[12px] text-[#525252]">Generate Shorts</label>
            <div className="flex items-center gap-1.5">
              {[0, 1, 2, 3].map((n) => (
                <button
                  key={n}
                  aria-label={`${n} companion Shorts`}
                  aria-pressed={shortsCount === n}
                  onClick={() => setShortsCount(n)}
                  className={`h-7 w-7 text-[12px] font-medium rounded border transition-colors ${
                    shortsCount === n
                      ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                      : 'bg-white text-[#525252] border-[#E5E5E5] hover:border-[#D4D4D4]'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            {shortsCount === 0 && (
              <span className="text-[11px] text-[#A3A3A3]">No Short will be generated</span>
            )}
          </div>

          {shortsCount > 0 && (
            <div>
              <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-2">Short Style</label>
              <div className="grid grid-cols-2 gap-2.5">
                {([
                  {
                    val: 'separate' as const,
                    label: 'Dedicated script',
                    desc: `AI writes a purpose-built ${shortDuration.seconds}s script with its own hook and payoff.`,
                  },
                  {
                    val: 'extract' as const,
                    label: 'Extract from main video',
                    desc: 'Clips are sliced from the main video\'s segments. No extra AI cost, but written for long-form.',
                  },
                ]).map(({ val, label, desc }) => (
                  <button
                    key={val}
                    onClick={() => setShortsMode(val)}
                    className={`flex flex-col items-start gap-1 p-3 border rounded-lg text-left transition-colors ${
                      shortsMode === val
                        ? 'border-[#0A0A0A] bg-white'
                        : 'border-[#E5E5E5] bg-[#FAFAFA] hover:border-[#D4D4D4]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${shortsMode === val ? 'bg-[#0A0A0A]' : 'bg-[#D4D4D4]'}`} />
                      <p className={`text-[12px] font-medium ${shortsMode === val ? 'text-[#0A0A0A]' : 'text-[#525252]'}`}>{label}</p>
                      {val === 'separate' && <span className="text-[9px] font-bold uppercase tracking-widest bg-[#F0FDF4] text-[#16A34A] px-1.5 py-0.5 rounded">Recommended</span>}
                    </div>
                    <p className="text-[11px] text-[#A3A3A3] leading-relaxed pl-3">{desc}</p>
                  </button>
                ))}
              </div>
              {shortsMode === 'separate' && <div className="mt-3">
                <ShortsDurationSelect value={shortsDurationSeconds} onChange={setShortsDurationSeconds}
                  channelDefault={shortDuration.channelDefault} />
                {shortDuration.error && <p role="alert" className="text-xs text-red-600">Could not load the channel default. Retry or select an explicit length.</p>}
              </div>}
            </div>
          )}
        </div>
      )}

      {/* W8/R7: the pre-render quote — the user knows what this costs before clicking, and the number is
          the one the server's gate will apply (both read the same recipe decision). A *measured* job shows
          a floor with "from", because its clip count is not known until the script exists; quoting a total
          there would be inventing precision. */}
      {(ownKeys || pricedCredits != null || quoteLoading) && (
        <div className={`flex items-center justify-between gap-2 px-3 py-2 border rounded-md mb-3 text-[12px] ${
          cannotAfford
            ? 'bg-red-50 border-red-100 text-red-700'
            : 'bg-[#FAFAFA] border-[#E5E5E5] text-[#525252]'
        }`}>
          <span className="flex items-center gap-1.5">
            <Zap size={12} strokeWidth={1.5} className="flex-shrink-0" />
            {ownKeys
              ? mode === 'queue'
                ? 'Queued jobs use your Own Keys allowance when they render. Your key and quota are checked then.'
                : 'Uses one Own Keys render. Your provider bills you directly. Hosted extras use purchased credits.'
              : quoteLoading && pricedCredits == null
              ? 'Checking what this job costs…'
              : mode === 'queue' && !isShort
                ? `Queued items spend ${isMeasured ? 'at least ' : ''}${pricedCredits} credits when they render.`
                : `${isMeasured ? 'From ' : 'Uses '}${pricedCredits} credits${
                    creditsRemaining != null ? ` of your ${creditsRemaining}` : ''}${
                    isMeasured ? ' — the final total depends on the render' : ''}`}
          </span>
          {cannotAfford && !ownKeysBlocked && (
            <Link to="/app/billing" className="text-[12px] font-medium underline hover:opacity-80 flex-shrink-0">
              Upgrade or top up
            </Link>
          )}
        </div>
      )}

      {/* A blocker the server already knows about (a revoked channel, a missing credential). Shown before
          the button rather than after it fails, because the alternative is discovering it once the
          expensive work has started. */}
      {(atRenderLimit || blockers.length > 0) && (
        <div role="status" className="px-3 py-2 border border-amber-200 bg-amber-50 text-amber-800 rounded-md mb-3 text-[12px]">
          {atRenderLimit
            ? <>Monthly render limit reached. Top-ups do not add renders. Wait for renewal or <Link className="underline" to="/app/billing">switch plans</Link>.</>
            : needsScriptKey
              ? <><Link className="underline" to="/app/settings">Connect a script key</Link> in Settings to render on Own Keys.</>
              : blockers[0]?.error || 'This configuration is not ready to run yet.'}
        </div>
      )}

      <button
        onClick={() => submitMutation.mutate()}
        disabled={submitMutation.isPending || !topic || cannotAfford || ownKeysBlocked || (isShort && shortPrivacy === 'public' && !publicApproved)}
        className="w-full h-10 bg-[#0A0A0A] text-white text-[13px] font-medium rounded hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center justify-center gap-2"
      >
        {submitMutation.isPending
          ? <><Loader2 size={14} strokeWidth={1.5} className="animate-spin" /> Submitting…</>
          : isShort ? 'Build Short' : mode === 'queue' ? 'Add to Queue' : 'Render preview'
        }
      </button>
    </div>
  )
}
