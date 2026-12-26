import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  Video, Upload, AlertCircle, Activity, Plus, ArrowRight,
  CheckCircle, Loader, Zap, ChevronRight,
  Sparkles, ListOrdered, PenLine, X, Check, PartyPopper, RefreshCw,
  Search,
} from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useDashboardJobs, usePipelineStatus, useChannels } from '@hooks/useJobs'
import { byokApi, analyticsApi, billingApi } from '@api/services'
import { upgradeHref } from '@lib/planBlock'
import { CREATOR_EXAMPLE, CREATOR_OUTCOME, CREATOR_SETTINGS, PLAN_CREDITS, UNIT_CREDITS, perMonth, spendableCredits } from '@lib/creditCosts'
import { purchaseUrl } from '@lib/purchaseIntent'
import { useAuthStore } from '@store/auth'
import { JobLifecycleBadge } from '@components/JobLifecycleBadge'

// ── Helpers ───────────────────────────────────────────────────────────────────


function topicLabel(job: any) {
  return job.topic?.replace(/^\[Short\]\s*/i, '') || job.job_id || '—'
}
// "3h ago" plus a staleness flag. Older than 48h means the dashboard is describing an old week — the exact
// condition the fleet sync exists to prevent, so it renders amber instead of quietly looking fine.
function syncAge(iso: string | null): { label: string; stale: boolean } {
  if (!iso) return { label: 'never', stale: true }
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return { label: 'never', stale: true }
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000))
  const label = mins < 60 ? `${mins}m ago`
    : mins < 1440 ? `${Math.round(mins / 60)}h ago`
      : `${Math.round(mins / 1440)}d ago`
  return { label, stale: mins > 48 * 60 }
}

function isShortJob(job: any) {
  // Matches "[Short] ..." as well as prefixed variants like
  // "Shorts pipeline rerun: [Short] ..." (job.topic gets a rerun prefix
  // prepended, which used to break the anchored ^[short] check below).
  return /\[short\]/i.test(job.topic || '')
}

// ── Onboarding checklist ───────────────────────────────────────────────────────────

type ChecklistStep = {
  id: string
  label: string
  sub: string
  done: boolean
  href: string
}

function OnboardingChecklist({
  steps,
  onDismiss,
  note,
}: {
  steps: ChecklistStep[]
  onDismiss: () => void
  note?: string | null
}) {
  const done  = steps.filter((s) => s.done).length
  const total = steps.length
  const pct   = Math.round((done / total) * 100)

  return (
    <div className="app-surface overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#E5E5E5] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-[#0A0A0A]">Get started</h2>
          <span className="text-xs text-[#A3A3A3] tabular-nums">{done}/{total}</span>
          <div className="w-24 h-1.5 bg-[#F5F5F5] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0A0A0A] rounded-full transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
          aria-label="Dismiss onboarding checklist"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>
      {note && <p className="px-5 pt-3 text-[12px] text-[#525252]">{note}</p>}
      <div className="divide-y divide-[#F5F5F5]">
        {steps.map((step) => (
          <div
            key={step.id}
            data-step={step.id}
            className="flex items-center gap-4 px-5 py-3"
          >
            {/* Circle check */}
            <div
              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                step.done
                  ? 'bg-[#0A0A0A] border-[#0A0A0A]'
                  : 'border-[#D4D4D4] bg-white'
              }`}
            >
              {step.done && <Check size={10} strokeWidth={2.5} className="text-white" />}
            </div>

            {/* Labels */}
            <div className="flex-1 min-w-0">
              <p
                className={`text-[13px] font-medium ${
                  step.done ? 'line-through text-[#A3A3A3]' : 'text-[#0A0A0A]'
                }`}
              >
                {step.label}
              </p>
              <p className="text-[11px] text-[#A3A3A3]">{step.sub}</p>
            </div>

            {/* Action link */}
            {!step.done && (
              <Link
                to={step.href}
                className="flex-shrink-0 flex items-center gap-0.5 text-[11px] font-medium text-[#525252] hover:text-[#0A0A0A] transition-colors"
              >
                Go <ChevronRight size={11} strokeWidth={1.5} />
              </Link>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function DashboardHome() {
  const { data: usage, isLoading: usageLoading } = useQuery({
    queryKey: ['billing-usage'],
    queryFn: billingApi.usage,
    refetchOnMount: 'always',
  })
  const free = usage?.plan === 'free'
  const ownKeys = usage?.plan === 'own_keys'
  const user     = useAuthStore((s) => s.user)
  const userId   = user?.id ?? 'anon'
  const queryClient = useQueryClient()
  const [channelHealthScope, setChannelHealthScope] = useState<'mine' | 'all'>('mine')

  const { data: jobSummary, isLoading } = useDashboardJobs()
  const { data: pipeline }                = usePipelineStatus()
  const { data: channels = [], isLoading: channelsLoading } = useChannels()
  // `keys` = what the account has stored; `readiness` = what will actually work (R4/F1).
  const { data: providerReadiness = {}, isLoading: readinessLoading }  = useQuery({
    queryKey: ['byok', 'readiness', ownKeys, userId],
    queryFn: () => ownKeys ? byokApi.readiness() : byokApi.readiness('anthropic'),
    enabled: !!usage,
    staleTime: 120_000,
  })

  // Per-channel sync health. The fleet sync runs server-side; this panel is how a creator finds out it
  // worked, and how an admin notices the one channel whose token expired.
  const { data: fleet, isLoading: fleetLoading } = useQuery({
    queryKey: ['fleet-health', channelHealthScope],
    queryFn: () => analyticsApi.fleet(channelHealthScope),
    staleTime: 60_000,
  })
  const fleetSync = useMutation({
    mutationFn: () => analyticsApi.syncAll(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fleet-health'] })
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
  })
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin'
  const effectiveHealthScope = isAdmin ? channelHealthScope : 'mine'
  const fleetChannels = fleet?.channels ?? []

  const jobs       = jobSummary?.recent ?? []
  const isActive   = pipeline?.status === 'running'
  const totalJobs  = jobSummary?.total ?? 0
  const doneJobs   = jobSummary?.done ?? 0
  const errorJobs  = jobSummary?.failed ?? 0
  const runningNow = jobSummary?.running ?? 0

  // ── Onboarding state (localStorage, per user) ──────────────────────────────
  const _ckKey   = `vidora_checklist_dismissed_${userId}`
  const _fvKey   = `vidora_first_video_celebrated_${userId}`

  const [checklistState, setChecklistState] = useState<{ owner: string; dismissed: boolean }>(() => {
    try { return { owner: userId, dismissed: localStorage.getItem(_ckKey) === '1' } } catch {
      return { owner: userId, dismissed: false }
    }
  })
  const [firstVideoState, setFirstVideoState] = useState<{ owner: string; celebrated: boolean }>(() => {
    try { return { owner: userId, celebrated: localStorage.getItem(_fvKey) === '1' } } catch {
      return { owner: userId, celebrated: false }
    }
  })

  useEffect(() => {
    if (!user?.id) return
    try {
      setChecklistState({ owner: userId, dismissed: localStorage.getItem(_ckKey) === '1' })
      setFirstVideoState({ owner: userId, celebrated: localStorage.getItem(_fvKey) === '1' })
    } catch {
      setChecklistState({ owner: userId, dismissed: false })
      setFirstVideoState({ owner: userId, celebrated: false })
    }
  }, [_ckKey, _fvKey, user?.id, userId])

  // The auth store rehydrates after the first render. Do not briefly show a user-visible panel from
  // the anonymous state and then switch keys underneath it.
  const checklistDismissed = checklistState.owner === userId
    ? checklistState.dismissed
    : true
  const firstVideoCelebrated = firstVideoState.owner === userId
    ? firstVideoState.celebrated
    : true

  // Detect first completed video (transition from 0 → ≥1)
  const prevDoneRef = useRef(doneJobs)
  useEffect(() => {
    if (prevDoneRef.current === 0 && doneJobs > 0 && !firstVideoCelebrated) {
      setFirstVideoState({ owner: userId, celebrated: false })
    }
    prevDoneRef.current = doneJobs
  }, [doneJobs, firstVideoCelebrated, userId])

  const dismissChecklist = () => {
    setChecklistState({ owner: userId, dismissed: true })
    try { localStorage.setItem(_ckKey, '1') } catch {}
  }

  const dismissFirstVideo = () => {
    setFirstVideoState({ owner: userId, celebrated: true })
    try { localStorage.setItem(_fvKey, '1') } catch {}
  }

  // ── Checklist steps ───────────────────────────────────────────────────────
  //
  // Two corrections here, both from PRODUCT_IMPROVEMENT_DEEP_ANALYSIS (F1, F2/R4).
  //
  // F1: `hasApiKey` was `Object.values(byokStatus).some(Boolean)` — "is *any* provider key stored". A
  // stored **Pexels** key satisfied a step labelled "Add your Anthropic API key", and a customer whose
  // work the platform funds was told to supply a key they did not need. Readiness asks the question the
  // label asks: can *Anthropic* be used, on the account's key or the platform's?
  //
  const anthropicReadiness = providerReadiness['anthropic']
  const hasApiKey   = anthropicReadiness?.usable === true
  const scriptKeys = { anthropic: 'Claude', openai: 'OpenAI', gemini: 'Gemini' }
  const scriptKey = Object.entries(scriptKeys).find(([service]) =>
    providerReadiness[service]?.usable && providerReadiness[service]?.funding === 'byok',
  )?.[1]
  const { data: profiles = [], isLoading: profilesLoading } = useChannels(false, true)
  const identity = profiles.find(ch => ch.default_format && ch.niche && ch.audience && ch.tone && ch.category_id && ch.language)
  const previewEntry = identity ? `/app/create/ideas?preview=1&channel=${encodeURIComponent(identity.slug)}` : '/app/create/setup'
  const preview = jobSummary?.preview
  // A render finished. Not the same as a video being on YouTube.
  const hasCreated  = doneJobs > 0
  // The render reached YouTube. `youtube_id` is written when the upload succeeds.
  const hasUploaded = (jobSummary?.uploaded ?? 0) > 0

  const providerNote = !anthropicReadiness
    ? 'Powers script generation and idea scoring'
    : anthropicReadiness.usable && anthropicReadiness.funding === 'platform'
      ? 'Included with your plan — no key needed'
      : anthropicReadiness.usable
        ? 'Using your own key'
        // The readiness answer now names the *specific* fix (R4 criterion 2): "add your own key" when this
        // deployment cannot provide one, "top up credits" when it can but the balance cannot cover it. The
        // old copy offered both and called it one state.
        : (anthropicReadiness.why || 'Needed for script generation — add one, or top up credits')

  // R4 criterion 1: a bundled-credit user must not be told to add a key. The readiness answer now says *which*
  // of the four situations applies, so this step's wording follows it instead of describing every user's
  // problem at once. Before this, the label read "Give Plotfinch a way to write scripts" even when the plan
  // already provided one — an unnecessary BYOK instruction for exactly the cohort that needs nothing.
  const anthropicState = anthropicReadiness?.state
  const scriptStep = ownKeys
    ? scriptKey
      ? { label: `Using your own ${scriptKey} key`, sub: 'Your provider bills you for script generation' }
      : { label: 'Connect a script API key', sub: 'Own Keys requires Claude, OpenAI or Gemini, even with purchased credits.' }
    : anthropicState === 'platform'
    ? { label: 'Scripts are included with your plan', sub: 'No key needed — nothing to set up' }
    : anthropicState === 'user_key'
      ? { label: 'Using your own Anthropic key', sub: 'Your key pays for script generation' }
      : free
        ? anthropicState === 'needs_credits'
          ? { label: 'Your script credits are used up', sub: 'Wait for your reset, top up or upgrade to Creator.' }
          : { label: 'Script generation is unavailable', sub: 'Try again later. Free does not require a personal key.' }
      : anthropicState === 'needs_credits'
        ? { label: 'Top up credits, or add your own key', sub: providerNote }
        : { label: 'Give Plotfinch a way to write scripts', sub: providerNote }

  const paidSteps: ChecklistStep[] = [
    {
      id:    'identity',
      label: 'Set up your channel identity',
      sub:   'Choose your audience and narration defaults',
      done:  !!identity,
      href:  '/app/create/setup',
    },
    {
      id:    'apikey',
      // The wording follows the readiness state (R4 criterion 1/2), so a bundled user sees "included" and a
      // short-balance user sees "top up" rather than everyone being told to add a key.
      label: scriptStep.label,
      sub:   scriptStep.sub,
      done:  ownKeys ? !!scriptKey : hasApiKey,
      href:  free ? '/app/billing' : '/app/settings',
    },
    {
      id:    'job',
      label: 'Start your first preview',
      sub:   'Pick a topic and let Plotfinch build the video',
      done:  !!preview,
      href:  previewEntry,
    },
    {
      id:    'preview',
      label: 'Finish your first video',
      sub:   'Open the completed job to review your render',
      done:  preview?.status === 'done',
      href:  preview ? `/app/jobs/${preview.job_id}` : previewEntry,
    },
  ]

  // Free: the steps that turn a sign-up into a creator who comes back — a first video made, published and
  // scheduled — sized against the free allowance. Scripts are platform-funded on Free, so no key step.
  const purchased = usage?.credits_topup ?? 0
  const creditsLeft = spendableCredits(usage)
  const shortCost = usage?.recipe_costs?.short_stock ?? UNIT_CREDITS.shortStock
  const standardCost = usage?.recipe_costs?.longform_stock ?? UNIT_CREDITS.longformStock
  const outOfCredits = creditsLeft != null && creditsLeft < shortCost
  const refillDate = usage?.credits_reset_at
    ? new Date(usage.credits_reset_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : null
  const hasConnectedChannel = (channels as any[]).some(
    (channel) => channel.channel_id && !['error', 'revoked', 'missing'].includes(channel.auth_status),
  )
  const scheduleTrial = usage?.schedule_trial
  const firstMade = !!preview || totalJobs > 0
  const firstFinished = preview?.status === 'done' || hasCreated
  const finishedJobHref = preview?.status === 'done' ? `/app/jobs/${preview.job_id}` : '/app/jobs'
  const freeSteps: ChecklistStep[] = [
    paidSteps[0],
    {
      id:    'job',
      label: 'Make your first video',
      sub:   outOfCredits && !firstMade
        ? 'Wait for your next allowance, buy credits or upgrade to Creator.'
        : 'Pick a topic and let Plotfinch build it. A Short is the quickest start.',
      done:  firstMade,
      href:  outOfCredits && !firstMade ? upgradeHref('starter') : previewEntry,
    },
    {
      id:    'preview',
      label: 'Finish your first video',
      sub:   'Open the completed job to review your render',
      done:  firstFinished,
      href:  preview ? `/app/jobs/${preview.job_id}` : previewEntry,
    },
    {
      id:    'publish',
      label: 'Publish it to YouTube',
      sub:   hasConnectedChannel
        ? 'Upload the finished video from its job page'
        : 'Connect your YouTube channel, then upload the finished video',
      done:  hasUploaded,
      href:  hasConnectedChannel ? finishedJobHref : '/app/channels',
    },
    {
      id:    'schedule',
      label: 'Try your free scheduled post',
      sub:   'Free includes one video published at an exact time you choose',
      done:  scheduleTrial === 'booked' || scheduleTrial === 'used',
      href:  '/app/calendar',
    },
  ]
  const checklistSteps = free ? freeSteps : paidSteps
  let freeNote = null
  if (free && creditsLeft != null) {
    const shorts = Math.floor(creditsLeft / shortCost)
    const videos = Math.floor(creditsLeft / standardCost)
    const outputs = [
      shorts > 0 && `${shorts} stock Short${shorts === 1 ? '' : 's'}`,
      videos > 0 && `${videos} standard video${videos === 1 ? '' : 's'}`,
    ].filter(Boolean).join(' or ')
    const gap = shortCost - creditsLeft
    const balance = purchased > 0
      ? `${creditsLeft} credit${creditsLeft === 1 ? '' : 's'} available: ${creditsLeft - purchased} included, ${purchased} purchased. Purchased credits never expire.`
      : `${creditsLeft} free credit${creditsLeft === 1 ? '' : 's'} left.`
    const capacity = outputs ? `Enough for ${outputs}.` : `You need ${gap} more credit${gap === 1 ? '' : 's'} for a stock Short.`
    freeNote = `${balance} ${capacity} Free allowance resets ${refillDate ? `on ${refillDate}` : 'every 30 days'}.`
  }
  const challengeGoal = perMonth('free', shortCost)
  const weeklyShorts = usage?.stock_shorts_last_week == null ? null : Math.min(usage.stock_shorts_last_week, challengeGoal)
  const showCreator = free && !isAdmin && (
    firstFinished || outOfCredits || (weeklyShorts ?? 0) > 0 || scheduleTrial === 'booked' || scheduleTrial === 'used'
  )

  const allStepsDone      = checklistSteps.every((s) => s.done)
  const onboardingReady   = !isLoading && !channelsLoading && !profilesLoading && !readinessLoading && !usageLoading
  const showChecklist     = onboardingReady && !!usage && !checklistDismissed && !allStepsDone
  const showFirstVidBanner = hasCreated && !firstVideoCelebrated
  const disconnectedChannel = (channels as any[]).find(
    (channel) => ['error', 'revoked'].includes(channel.auth_status) || (channel.channel_id && channel.auth_status === 'missing'),
  )
  const staleFleetChannel = fleetChannels.find((channel) => syncAge(channel.last_sync).stale)
  const nextAction = disconnectedChannel
    ? {
        title: 'Reconnect a YouTube channel',
        description: `${disconnectedChannel.name || disconnectedChannel.slug} cannot publish until its Google connection is restored.`,
        href: `/app/channels/${disconnectedChannel.slug}`,
        action: 'Reconnect',
      }
    : errorJobs > 0
      ? {
          title: `${errorJobs} job${errorJobs === 1 ? '' : 's'} need attention`,
          description: 'Review the latest pipeline failures and retry only after the cause is clear.',
          href: '/app/jobs?status=error',
          action: 'Review jobs',
        }
      : staleFleetChannel
        ? {
            title: 'Refresh stale channel analytics',
            description: `${staleFleetChannel.channel_name || staleFleetChannel.channel_slug} has not synced recently, so its metrics may be out of date.`,
            href: `/app/channels/${staleFleetChannel.channel_slug}`,
            action: 'Review sync',
          }
        : null

  const stats = [
    { label: 'Total Jobs',  value: String(totalJobs),  sub: `${doneJobs} completed`,  icon: <Video      size={16} strokeWidth={1.5} /> },
    { label: 'Successful',  value: String(doneJobs),   sub: totalJobs > 0 ? `${Math.round((doneJobs / totalJobs) * 100)}% success` : 'No jobs yet', icon: <Upload   size={16} strokeWidth={1.5} /> },
    { label: 'Running Now', value: String(runningNow), sub: isActive ? (pipeline?.stage || 'In pipeline') : 'Pipeline idle', icon: <Activity size={16} strokeWidth={1.5} /> },
    { label: 'Failed',      value: String(errorJobs),  sub: errorJobs > 0 ? 'Need attention' : 'All clear', icon: <AlertCircle size={16} strokeWidth={1.5} /> },
  ]

  const recentJobs = [...jobs]
    .sort((a, b) => {
      const ta = a.start_time ? new Date(a.start_time).getTime() : 0
      const tb = b.start_time ? new Date(b.start_time).getTime() : 0
      return tb - ta
    })
    .slice(0, 5)

  return (
    <div className="app-page space-y-6">

      {/* Header */}
      <div className="app-page-header mb-0">
        <div>
          <h1 className="app-page-title">Dashboard</h1>
          <p className="app-page-description">A clear view of production, publishing, and channel activity.</p>
        </div>
        <div className="app-actions">
          <Link
            to="/tools/seo-analyzer"
            className="app-button app-button-secondary"
          >
            <Search size={14} strokeWidth={1.5} /> Improve a video
          </Link>
          <Link
            to={previewEntry}
            className="app-button app-button-primary"
          >
            <Plus size={14} strokeWidth={1.5} /> Create video preview
          </Link>
        </div>
      </div>

      {nextAction && (
        <div className="app-surface border-[#FDE68A] bg-[#FFFBEB] px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white border border-[#FDE68A] flex items-center justify-center shrink-0">
            <AlertCircle size={16} strokeWidth={1.5} className="text-[#B45309]" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-[#78350F]">Next best action: {nextAction.title}</p>
            <p className="text-[12px] text-[#92400E] mt-0.5">{nextAction.description}</p>
          </div>
          <Link to={nextAction.href} className="app-button app-button-secondary shrink-0">
            {nextAction.action} <ArrowRight size={13} strokeWidth={1.5} />
          </Link>
        </div>
      )}

      {/* Onboarding checklist - only shown until dismissed or all complete */}
      {showChecklist && (
        <OnboardingChecklist
          steps={checklistSteps}
          onDismiss={dismissChecklist}
          note={freeNote}
        />
      )}

      {free && !isAdmin && weeklyShorts != null && (
        <details className="app-surface px-5 py-4 text-sm">
          <summary className="cursor-pointer font-semibold">
            7-day Creator Challenge · {weeklyShorts} of {challengeGoal} stock Shorts rendered
          </summary>
          <progress className="w-full mt-3 accent-sky-700" aria-label="Stock Shorts rendered in the last seven days"
            value={weeklyShorts} max={challengeGoal} />
          <p className="mt-2 text-[#525252]">
            {weeklyShorts >= challengeGoal ? 'Goal reached! Review your videos before publishing.' : 'Try one Short a day on a topic your viewers care about.'}
            {' '}Counts completed stock renders in the last seven days, not uploads. Each uses {shortCost} credits
            from your balance. Free includes {PLAN_CREDITS.free} every 30 days, not a daily refill.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <Link className="app-button app-button-primary" to={weeklyShorts >= challengeGoal ? '/app/jobs' : outOfCredits ? '/app/billing' : '/app/shorts'}>
              {weeklyShorts >= challengeGoal ? 'Review jobs' : outOfCredits ? 'Check your balance' : 'Make a stock Short'}
            </Link>
            <Link className="underline" to="/blog/seven-day-shorts-challenge">See the seven-day guide</Link>
          </div>
        </details>
      )}

      {/* First-render banner. The heading used to read "First video published" while being driven by a
          finished render — a video that may not have been uploaded at all. It now says which of the two
          actually happened. */}
      {showFirstVidBanner && (
        <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-md px-5 py-4 flex items-start gap-3">
          <PartyPopper size={18} strokeWidth={1.5} className="text-[#16A34A] flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            {hasUploaded ? (
              <>
                <p className="text-[13px] font-semibold text-[#15803D]">Your first video is on YouTube</p>
                <p className="text-[12px] text-[#166534] mt-0.5">
                  Open Jobs for the YouTube link. {free ? 'You can keep publishing manually on Free.' : 'Plan your next video in the queue.'}
                </p>
              </>
            ) : (
              <>
                <p className="text-[13px] font-semibold text-[#15803D]">Your first video is rendered</p>
                <p className="text-[12px] text-[#166534] mt-0.5">
                  It has not been uploaded to YouTube yet. Open the Jobs page to publish it, or check
                  that your channel is still connected.
                </p>
              </>
            )}
          </div>
          <button
            onClick={dismissFirstVideo}
            className="w-11 h-11 flex items-center justify-center text-[#16A34A] hover:text-[#15803D] transition-colors flex-shrink-0"
            aria-label="Dismiss"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      )}

      {showCreator && (
        <section aria-label="Free and Creator" className="app-surface flex flex-col sm:flex-row sm:items-center gap-4 p-4 sm:p-5">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-sky-800 mb-1">Creator · Recurring schedules and bulk queues</p>
            <h2 className="text-sm font-semibold">{CREATOR_OUTCOME}</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#525252]">
              {CREATOR_SETTINGS} For example, {CREATOR_EXAMPLE.shorts} Shorts and {CREATOR_EXAMPLE.videos} long videos
              use {CREATOR_EXAMPLE.credits} of {PLAN_CREDITS.starter} credits.
            </p>
            {!showChecklist && freeNote && <p className="mt-2 text-xs text-[#525252]">{freeNote}</p>}
          </div>
          <Link className="app-button app-button-secondary" to={purchaseUrl('/app/billing', { upgrade: 'starter', interval: 'month' })}>
            Review Creator <ArrowRight size={14} />
          </Link>
        </section>
      )}

      {/* Active pipeline banner */}
      {isActive && (
        <div className="app-surface px-5 py-4 flex items-center gap-4">
          <div className="w-8 h-8 bg-[#0A0A0A] rounded-md flex items-center justify-center flex-shrink-0">
            <Zap size={14} strokeWidth={1.5} className="text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-[#0A0A0A] truncate">
              {pipeline?.topic || 'Pipeline running'}
            </p>
            <div className="flex items-center gap-3 mt-1.5">
              <p className="text-xs text-[#A3A3A3]">{pipeline?.stage || 'Processing'}</p>
              <div className="flex-1 h-1 bg-[#F5F5F5] rounded-full overflow-hidden max-w-[140px]">
                <div
                  className="h-full bg-[#0A0A0A] rounded-full transition-all duration-500"
                  style={{ width: `${pipeline?.progress || 0}%` }}
                />
              </div>
              <span className="text-xs text-[#A3A3A3] font-medium tabular-nums">{pipeline?.progress || 0}%</span>
            </div>
          </div>
          {pipeline?.run_id && (
            <Link
              to={`/app/jobs/${pipeline.run_id}`}
              className="flex items-center gap-1 text-xs font-medium text-[#525252] hover:text-[#0A0A0A] flex-shrink-0 transition-colors"
            >
              View <ChevronRight size={13} strokeWidth={1.5} />
            </Link>
          )}
        </div>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="app-surface app-surface-interactive px-[20px] py-[18px]">
            <div className="flex items-center justify-between mb-3">
              <p className="app-section-label">{s.label}</p>
              <span className="text-[#A3A3A3]">{s.icon}</span>
            </div>
            <p className="text-2xl font-semibold text-[#0A0A0A] tabular-nums leading-none">{s.value}</p>
            <p className="text-xs text-[#A3A3A3] mt-1">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Ideas Engine */}
        <Link
          to="/app/create/ideas"
          className="group app-surface app-surface-interactive px-[20px] py-4 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 bg-[#FAFAFA] border border-[#E5E5E5] rounded-md flex items-center justify-center">
              <Sparkles size={14} strokeWidth={1.5} className="text-[#525252]" />
            </div>
            <ChevronRight size={13} strokeWidth={1.5} className="text-[#D4D4D4] group-hover:text-[#A3A3A3] transition-colors" />
          </div>
          <div>
            <p className="text-[13px] font-semibold text-[#0A0A0A]">Generate Ideas</p>
            <p className="text-[11px] text-[#A3A3A3] mt-0.5">AI-scored topics for your channel</p>
          </div>
        </Link>

        {/* Add to Queue */}
        <Link
          to="/app/queue"
          className="group app-surface app-surface-interactive px-[20px] py-4 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 bg-[#FAFAFA] border border-[#E5E5E5] rounded-md flex items-center justify-center">
              <ListOrdered size={14} strokeWidth={1.5} className="text-[#525252]" />
            </div>
            <ChevronRight size={13} strokeWidth={1.5} className="text-[#D4D4D4] group-hover:text-[#A3A3A3] transition-colors" />
          </div>
          <div>
            <p className="text-[13px] font-semibold text-[#0A0A0A]">Topic Queue</p>
            <p className="text-[11px] text-[#A3A3A3] mt-0.5">Manage and run queued topics</p>
          </div>
        </Link>

        {/* Write Script */}
        <Link
          to="/app/create/script"
          className="group app-surface app-surface-interactive px-[20px] py-4 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 bg-[#FAFAFA] border border-[#E5E5E5] rounded-md flex items-center justify-center">
              <PenLine size={14} strokeWidth={1.5} className="text-[#525252]" />
            </div>
            <ChevronRight size={13} strokeWidth={1.5} className="text-[#D4D4D4] group-hover:text-[#A3A3A3] transition-colors" />
          </div>
          <div>
            <p className="text-[13px] font-semibold text-[#0A0A0A]">Write Script</p>
            <p className="text-[11px] text-[#A3A3A3] mt-0.5">Generate script, SEO + thumbnail</p>
          </div>
        </Link>
      </div>

      {/* Channel health — the fleet sync's answer, per channel */}
      <div className="app-surface overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E5E5E5] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#0A0A0A]">Channel health</h2>
            <p className="text-[11px] text-[#A3A3A3] mt-0.5">
              {effectiveHealthScope === 'all'
                ? 'Deployment-wide channel freshness across all customers.'
                : 'Freshness and queue status for channels you own.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 sm:flex-shrink-0">
            {fleetSync.isSuccess && !fleetSync.isPending && (
              <span className="text-[11px] text-[#16A34A]">
                Synced {fleetSync.data.channels} channel{fleetSync.data.channels === 1 ? '' : 's'}
                {fleetSync.data.failed?.length ? `, ${fleetSync.data.failed.length} failed` : ''}
              </span>
            )}
            {isAdmin && (
              <select
                aria-label="Channel health scope"
                value={channelHealthScope}
                onChange={(event) => setChannelHealthScope(event.target.value as 'mine' | 'all')}
                className="app-control !w-auto !h-8 text-[11px]"
              >
                <option value="mine">My channels</option>
                <option value="all">All users</option>
              </select>
            )}
            {isAdmin && (
              <button
                onClick={() => fleetSync.mutate()}
                disabled={fleetSync.isPending}
                className="app-button app-button-secondary"
              >
                {fleetSync.isPending
                  ? <Loader size={12} strokeWidth={1.5} className="animate-spin" />
                  : <RefreshCw size={12} strokeWidth={1.5} />}
                Sync fleet
              </button>
            )}
          </div>
        </div>

        {fleetLoading ? (
          <div className="px-5 py-6 text-[12px] text-[#A3A3A3] flex items-center gap-2">
            <Loader size={12} strokeWidth={1.5} className="animate-spin" /> Reading channel health…
          </div>
        ) : fleetChannels.length === 0 ? (
          <div className="px-5 py-6">
            <p className="text-[12px] text-[#525252]">No channels yet.</p>
            <Link to="/app/channels" className="text-[12px] text-[#0A0A0A] underline mt-1 inline-block">
              Connect a channel
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-[#F0F0F0]">
            {fleetChannels.map((c) => {
              const age = syncAge(c.last_sync)
              const coverage = c.videos > 0 ? Math.round((c.measured / c.videos) * 100) : 0
              return (
                <Link
                  key={c.channel_slug}
                  to={`/app/channels/${c.channel_slug}`}
                  className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 hover:bg-[#FAFAFA] transition-colors"
                >
                  <div className="min-w-0 sm:flex-1">
                    <p className="text-[13px] font-medium text-[#0A0A0A] truncate">
                      {c.channel_name || c.channel_slug}
                    </p>
                    <p className="text-[11px] text-[#A3A3A3] truncate">
                      {c.channel_slug}
                      {effectiveHealthScope === 'all' && c.owner_email ? ` · ${c.owner_email}` : ''}
                      {c.category_id ? ` · category ${c.category_id}` : ''}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:flex sm:items-center sm:gap-4">
                    <div className="sm:w-28 sm:text-right">
                      <p className="text-[12px] text-[#0A0A0A] tabular-nums">{coverage}%</p>
                      <p className="text-[10px] text-[#A3A3A3] tabular-nums">
                        {c.measured}/{c.videos} measured
                      </p>
                    </div>

                    <div className="sm:w-24 sm:text-right">
                      <p className="text-[12px] text-[#0A0A0A] tabular-nums">{c.views.toLocaleString()}</p>
                      <p className="text-[10px] text-[#A3A3A3]">views</p>
                    </div>

                    <div className="sm:w-20 sm:text-right">
                      <p className="text-[12px] text-[#0A0A0A] tabular-nums">{c.pending_topics}</p>
                      <p className="text-[10px] text-[#A3A3A3]">queued</p>
                    </div>

                    <div className="sm:w-24 sm:text-right">
                      <span className={[
                        'inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border',
                        age.stale
                          ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                          : 'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]',
                      ].join(' ')}>
                        {age.stale ? <AlertCircle size={10} strokeWidth={1.5} /> : <CheckCircle size={10} strokeWidth={1.5} />}
                        {age.label}
                      </span>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        )}

        {fleetSync.isError && (
          <div className="px-5 py-2.5 bg-[#FFF1F2] border-t border-[#FECDD3] text-[11px] text-[#BE123C]">
            Fleet sync failed — try again.
          </div>
        )}
        {fleetSync.isSuccess && fleetSync.data.failed?.length > 0 && (
          <div className="px-5 py-2.5 bg-[#FFFBEB] border-t border-[#FDE68A] text-[11px] text-[#B45309]">
            {fleetSync.data.failed.map((f) => `${f.channel}: ${f.error}`).join(' · ')}
          </div>
        )}
      </div>

      {/* Recent jobs */}
      <div className="app-surface overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5E5E5] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0A0A0A]">Recent Jobs</h2>
          <Link
            to="/app/jobs"
            className="text-xs text-[#525252] hover:text-[#0A0A0A] inline-flex items-center gap-1 transition-colors min-h-11"
          >
            View all <ArrowRight size={12} strokeWidth={1.5} />
          </Link>
        </div>

        {isLoading ? (
          <div className="px-5 py-12 flex justify-center">
            <Loader size={18} strokeWidth={1.5} className="text-[#D4D4D4] animate-spin" />
          </div>
        ) : recentJobs.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <div className="w-12 h-12 bg-[#F5F5F5] rounded-md flex items-center justify-center mx-auto mb-4">
              <Video size={18} strokeWidth={1.5} className="text-[#A3A3A3]" />
            </div>
            <p className="text-sm font-medium text-[#0A0A0A] mb-1">No jobs yet</p>
            <p className="text-xs text-[#A3A3A3] mb-5">Create your first video to get started.</p>
            <Link
              to="/app/create/ideas"
              className="bg-[#0A0A0A] hover:bg-[#262626] text-white px-4 py-2 rounded-md text-sm font-medium inline-flex items-center gap-2 transition-colors"
            >
              <Plus size={13} strokeWidth={1.5} /> Create First Job
            </Link>
          </div>
        ) : (
          <>
          <div className="sm:hidden divide-y divide-[#F5F5F5]">
            {recentJobs.map((job) => {
              return (
                <Link
                  key={job.job_id}
                  to={`/app/jobs/${job.job_id}`}
                  className="px-4 py-3 flex items-start gap-3 min-h-[72px]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-[#0A0A0A] leading-snug line-clamp-2">
                      {topicLabel(job)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      <JobLifecycleBadge job={job} size="sm" />
                      <span className="text-[10px] text-[#737373]">
                        {isShortJob(job) ? 'Short' : 'Long-form'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <span className="text-[10px] text-[#A3A3A3] whitespace-nowrap">
                      {job.start_time ? new Date(job.start_time).toLocaleDateString() : '—'}
                    </span>
                    <ChevronRight size={14} className="text-[#A3A3A3]" />
                  </div>
                </Link>
              )
            })}
          </div>
          <table data-testid="dashboard-recent-jobs-table" className="hidden sm:table w-full">
            <thead>
              <tr className="bg-[#FAFAFA] border-b border-[#E5E5E5]">
                {['Topic', 'Type', 'Status', 'Date', 'Action'].map((h) => (
                  <th key={h} scope="col" className="px-5 py-2.5 text-left text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest">
                    {h === 'Action' ? <span className="sr-only">{h}</span> : h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F5]">
              {recentJobs.map((job) => {
                return (
                  <tr key={job.job_id} className="hover:bg-[#FAFAFA] transition-colors">
                    <td className="px-5 py-3 text-sm font-medium text-[#0A0A0A] max-w-[260px] truncate" title={topicLabel(job)}>
                      {topicLabel(job)}
                    </td>
                    <td className="px-5 py-3 text-xs text-[#A3A3A3]">
                      {isShortJob(job) ? 'Short' : 'Long-form'}
                    </td>
                    <td className="px-5 py-3">
                      <JobLifecycleBadge job={job} size="sm" />
                    </td>
                    <td className="px-5 py-3 text-xs text-[#A3A3A3]">
                      {job.start_time ? new Date(job.start_time).toLocaleDateString() : '—'}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        to={`/app/jobs/${job.job_id}`}
                        className="text-xs text-[#525252] hover:text-[#0A0A0A] font-medium transition-colors inline-flex min-h-11 items-center"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </>
        )}
      </div>
    </div>
  )
}
