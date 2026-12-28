import { milestone } from '@lib/productActivity'
import React, { useState, useCallback, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import { Sparkles, TrendingUp, Leaf, Newspaper, Pen, ChevronRight, Bookmark, BookmarkCheck, AlertCircle, RefreshCw, ListPlus, Check, Target, Users, Lightbulb } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { useCreateStore, type TopicIdea } from '@store/create'
import { useCreateChannelStrategy } from '@hooks/useJobs'
import { aiApi, queueApi } from '@api/services'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'
import { useAuthStore } from '@store/auth'
import ChannelLanguageBadge from '@components/ChannelLanguageBadge'

// ─── Types ────────────────────────────────────────────────────────────────────

type RecencyOption = 'today' | '48h' | '7d' | '30d'
type TopicType     = 'viral' | 'evergreen' | 'news' | 'custom'

const RECENCY_OPTIONS: { id: RecencyOption; label: string }[] = [
  { id: 'today', label: 'Today'  },
  { id: '48h',   label: '48h'    },
  { id: '7d',    label: '7 days' },
  { id: '30d',   label: '30 days'},
]

const TOPIC_BUTTONS: { id: TopicType; label: string; icon: React.ReactNode }[] = [
  { id: 'viral',      label: "Today's Trending", icon: <TrendingUp size={13} strokeWidth={1.5} />    },
  { id: 'evergreen',  label: 'Evergreen',         icon: <Leaf size={13} strokeWidth={1.5} />          },
  { id: 'news',       label: 'News',              icon: <Newspaper size={13} strokeWidth={1.5} />     },
  { id: 'custom',     label: 'Custom',            icon: <Pen size={13} strokeWidth={1.5} />           },
]

const COMPETITION_COLOR: Record<string, string> = {
  low:    'text-[#16A34A]',
  medium: 'text-[#D97706]',
  high:   'text-[#DC2626]',
  unknown: 'text-[#737373]',
}

// ─── Score badge ──────────────────────────────────────────────────────────────

function ScoreBadge({ score }: { score: number }) {
  return (
    <span
      className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#EFF6FF] text-[#2563EB] text-[10px] font-bold flex-shrink-0"
      title={`AI-generated idea estimate: ${score}/100. Not channel analytics.`}
    >
      AI
    </span>
  )
}

// ─── Topic card ───────────────────────────────────────────────────────────────

function TopicCard({
  idea,
  onSelect,
  onBookmark,
  bookmarked,
  onAddToQueue,
  queued,
}: {
  idea: TopicIdea
  onSelect: (idea: TopicIdea) => void
  onBookmark: (id: string) => void
  bookmarked: boolean
  onAddToQueue: (idea: TopicIdea) => void
  queued: boolean
}) {
  return (
    <div className="bg-white border border-[#E5E5E5] rounded-lg p-4 hover:border-[#D4D4D4] hover:shadow-dropdown transition-all group">
      <div className="flex items-start gap-3">
        <ScoreBadge score={idea.score} />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-[#0A0A0A] leading-snug mb-1">{idea.topic}</p>
          <p className="text-[12px] text-[#525252] leading-relaxed mb-3">{idea.angle}</p>

          <div className="flex items-center gap-3 mb-3">
            <span className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-wide bg-[#F5F5F5] px-2 py-0.5 rounded">
              {idea.type}
            </span>
            <span className="text-[11px] text-[#A3A3A3]">
              {idea.score > 0 ? `AI fit estimate ${idea.score}/100` : 'AI fit estimate unavailable'}
            </span>
            <span className={`text-[11px] font-medium capitalize ${COMPETITION_COLOR[idea.competition]}`}>
              AI competition estimate: {idea.competition}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => onSelect(idea)}
              className="flex items-center gap-1.5 h-7 px-3 bg-[#0A0A0A] text-white text-[11px] font-medium rounded hover:bg-[#262626] transition-colors"
            >
              Use this topic <ChevronRight size={11} strokeWidth={1.5} />
            </button>
            <button
              onClick={() => onAddToQueue(idea)}
              disabled={queued}
              className={`flex items-center gap-1.5 h-7 px-3 text-[11px] font-medium rounded border transition-colors disabled:cursor-default ${
                queued
                  ? 'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]'
                  : 'border-[#E5E5E5] text-[#525252] hover:border-[#D4D4D4] hover:text-[#0A0A0A]'
              }`}
              title={queued ? 'Already in queue' : 'Add to Queue'}
            >
              {queued
                ? <><Check size={10} strokeWidth={2.5} /> Queued</>
                : <><ListPlus size={10} strokeWidth={1.5} /> Queue</>
              }
            </button>
            <button
              onClick={() => onBookmark(idea.id)}
              className="h-7 w-7 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded transition-colors"
              title={bookmarked ? 'Remove from watchlist' : 'Save to watchlist'}
            >
              {bookmarked
                ? <BookmarkCheck size={12} strokeWidth={1.5} className="text-[#0A0A0A]" />
                : <Bookmark size={12} strokeWidth={1.5} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Detail panel ─────────────────────────────────────────────────────────────

function DetailPanel({ idea, onUse }: { idea: TopicIdea; onUse: () => void }) {
  return (
    <div className="bg-white border border-[#E5E5E5] rounded-lg p-5 sticky top-4">
      <p className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-3">Selected Topic</p>
      <p className="text-[14px] font-semibold text-[#0A0A0A] mb-4 leading-snug">{idea.topic}</p>

      {[
        { label: 'Hook',            value: idea.hook          },
        { label: 'Thumbnail text',  value: idea.thumbnailText },
        { label: 'Shorts angle',    value: idea.shortsAngle   },
      ].map(({ label, value }) => (
        <div key={label} className="mb-4">
          <p className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">{label}</p>
          <p className="text-[12px] text-[#525252] leading-relaxed">{value}</p>
        </div>
      ))}

      <button
        onClick={onUse}
        className="w-full h-9 bg-[#0A0A0A] text-white text-[13px] font-medium rounded hover:bg-[#262626] transition-colors flex items-center justify-center gap-2"
      >
        Continue to Script <ChevronRight size={13} strokeWidth={1.5} />
      </button>
    </div>
  )
}

// ─── Ideas Page ───────────────────────────────────────────────────────────────

export default function IdeasPage() {
  const navigate  = useNavigate()
  const [params] = useSearchParams()
  const previewMode = params.get('preview') === '1'
  const requestedChannel = params.get('channel')
  const toast     = useToast()
  const user      = useAuthStore((s) => s.user)
  const {
    selectTopic, setChannel, setVoiceId, channelSlug, contentType, setContentType, setStep,
    step, selectedTopic, reset, creativeBrief, setCreativeBrief, ideaGoal, setIdeaGoal,
  } = useCreateStore()
  const {
    strategy, incompleteFields, channels, channelsLoading, channelsRefreshing,
  } = useCreateChannelStrategy()

  const [topicType,   setTopicType]   = useState<TopicType>('viral')
  const [recency,     setRecency]     = useState<RecencyOption>('7d')
  const [ideas,       setIdeas]       = useState<TopicIdea[]>([])
  const [panelTopic,  setPanelTopic]  = useState<TopicIdea | null>(null)
  const [bookmarks,   setBookmarks]   = useState<Set<string>>(new Set())
  const [queued,      setQueued]      = useState<Set<string>>(new Set())
  const [customTopic, setCustomTopic] = useState('')
  const [ideaCount, setIdeaCount] = useState(9)
  const [draftDismissed, setDraftDismissed] = useState(false)
  const defaultChannelApplied = useRef(false)
  const selectedChannel = channels.find((item: any) => item.slug === channelSlug) as any
  const niche = strategy?.niche || ''
  const audience = strategy?.audience || ''

  // A draft exists if the wizard previously advanced past Ideas and wasn't reset/submitted.
  const hasDraft = !draftDismissed && step > 1 && !!selectedTopic

  const STEP_PATHS: Record<number, string> = {
    2: '/app/create/script', 3: '/app/create/visuals', 4: '/app/create/seo', 5: '/app/create/thumbnail', 6: '/app/create/submit',
  }

  const resumeDraft = () => {
    const path = STEP_PATHS[step]
    if (path) navigate(path)
  }

  const discardDraft = () => {
    defaultChannelApplied.current = false
    reset()
    setDraftDismissed(true)
  }

  // Persist bookmarks to localStorage, keyed by user so they survive reload
  const _bmKey = `vidora_bookmarks_${user?.id ?? 'anon'}`

  useEffect(() => {
    try {
      const raw = localStorage.getItem(_bmKey)
      if (raw) setBookmarks(new Set(JSON.parse(raw)))
    } catch {}
  }, [_bmKey])

  // Default to the user's first channel so jobs aren't created channel-less by accident.
  useEffect(() => {
    if (!channels.length || defaultChannelApplied.current) return
    defaultChannelApplied.current = true
    if (selectedTopic && !previewMode) return
    const channel = channels.find(ch => ch.slug === requestedChannel)
      ?? channels.find(ch => ch.is_default) ?? channels[0]
    setChannel(channel.slug)
    setContentType(previewMode ? 'longform' : channel.default_format || 'longform')
    setVoiceId('')
  }, [channels, requestedChannel, previewMode, selectedTopic, setChannel, setContentType, setVoiceId])

  useEffect(() => {
    try {
      localStorage.setItem(_bmKey, JSON.stringify([...bookmarks]))
    } catch {}
  }, [bookmarks, _bmKey])

  // Fetch ideas via the API. There is no offline fallback, deliberately: it used to invent three
  // topic ideas -- each with a fabricated `score`, an invented `cpmEstimate` ("$8-12") and an invented
  // `competition` rating -- whenever the request produced no HTTP response, and again whenever the API
  // succeeded but returned an empty list. Nothing labelled them, so they were indistinguishable from
  // real ideas and one click from becoming a rendered video. A failure is reported instead.
  const generateMutation = useMutation({
    mutationFn: async () => {
      const result: any = await aiApi.trending({
        channel_slug:  channelSlug || undefined,
        recency,
        content_type:  contentType,
        count:         ideaCount,
        niche: niche || undefined,
        audience: audience || undefined,
        language: strategy?.language || undefined,
        prompt: [
          creativeBrief.trim(),
          ideaGoal === 'authority' ? 'Prioritize credibility, expertise and evergreen search value.'
            : ideaGoal === 'retention' ? 'Prioritize curiosity loops, strong retention and satisfying payoffs.'
              : 'Prioritize audience growth, broad discovery and shareability.',
        ].filter(Boolean).join('\n'),
      })
      // Normalise API response shape (backend may return {topics: [...]} or just [...])
      const raw: any[] = Array.isArray(result) ? result : (result.topics ?? [])
      // An empty list is a real answer ("nothing found for this filter"), not a reason to invent one.
      // The page's own empty state says so.
      if (!raw.length) return []
      return raw.map((t: any, i: number): TopicIdea => ({
        id:            t.id ?? `api-${i}`,
        topic:         t.topic ?? t.title ?? t.text ?? String(t),
        score:         Number(t.score ?? t.viral_score ?? 0),
        type:          t.type ?? topicType,
        angle:         t.angle ?? t.description ?? '',
        hook:          t.hook ?? '',
        thumbnailText: t.thumbnail_text ?? t.thumbnail ?? (t.topic ?? '').slice(0, 30),
        shortsAngle:   t.shorts_angle ?? t.short_angle ?? '',
        cpmEstimate:   t.cpm_estimate ?? t.cpm ?? '',
        competition:   ['low', 'medium', 'high'].includes(t.competition) ? t.competition : 'unknown',
      }))
    },
    onSuccess: (data) => {
      setIdeas(data)
      if (data.length) setPanelTopic(data[0])
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail
      toast.error(typeof detail === 'string' ? detail : 'Failed to generate ideas')
    },
  })

  const handleSelect = useCallback((idea: TopicIdea) => {
    setPanelTopic(idea)
  }, [])

  const handleUse = useCallback((idea: TopicIdea) => {
    milestone('topic_chosen')
    selectTopic(idea)
    setStep(2)
    navigate('/app/create/script')
  }, [selectTopic, setStep, navigate])

  const handleAddToQueue = useCallback(async (idea: TopicIdea) => {
    try {
      await queueApi.add(idea.topic, channelSlug || undefined)
      setQueued((prev) => new Set([...prev, idea.id]))
      toast.success(`"${idea.topic.slice(0, 45)}${idea.topic.length > 45 ? '…' : ''}" added to queue`)
    } catch (err: any) {
      toast.error(apiErrorMessage(err, 'Failed to add to queue'))
    }
  }, [channelSlug, toast])

  const handleCustomSubmit = () => {
    if (!customTopic.trim()) return
    const idea: TopicIdea = {
      id:            `custom-${Date.now()}`,
      topic:         customTopic.trim(),
      score:         0,
      type:          'custom',
      angle:         'Your custom topic - script will be tailored to your exact vision.',
      hook:          '',
      thumbnailText: customTopic.trim().slice(0, 30).toUpperCase(),
      shortsAngle:   '',
      cpmEstimate:   '',
      competition:   'unknown',
    }
    if (previewMode) {
      milestone('topic_chosen')
      selectTopic(idea)
      setContentType('longform')
      setStep(6)
      navigate('/app/create/submit')
    } else {
      handleUse(idea)
    }
  }

  const toggleBookmark = (id: string) => {
    setBookmarks((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-6">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-[18px] font-semibold text-[#0A0A0A]">Ideas</h1>
        <p className="text-[13px] text-[#525252] mt-0.5">
          Generate AI-assisted topic ideas for your channel. Scores and competition are estimates, not analytics.
        </p>
      </div>

      {hasDraft && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 px-4 py-3 bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg">
          <p className="text-[12px] text-[#1E40AF]">
            You have a draft in progress - <span className="font-semibold">{selectedTopic?.topic}</span>.
          </p>
          <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
            <button
              onClick={resumeDraft}
              className="h-7 px-3 text-[11px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors"
            >
              Resume draft
            </button>
            <button
              onClick={discardDraft}
              className="h-7 px-3 text-[11px] font-medium text-[#525252] border border-[#BFDBFE] rounded hover:border-[#93C5FD] transition-colors"
            >
              Start fresh
            </button>
          </div>
        </div>
      )}

      <Link to={channelSlug ? `/app/create/setup?channel=${encodeURIComponent(channelSlug)}` : '/app/create/setup'} className="app-button app-button-secondary mb-4">
        {selectedChannel?.default_format ? 'Edit channel identity' : 'Set up channel identity'}
      </Link>
      {/* Strategy workspace */}
      <div className="mb-5 p-5 bg-white border border-[#E5E5E5] rounded-xl space-y-4">
        <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="ideas-channel" className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">Channel</label>
          <select
            id="ideas-channel"
            value={channelSlug}
            onChange={(e) => {
              const ch = channels.find(item => item.slug === e.target.value)
              setChannel(e.target.value)
              setContentType(previewMode ? 'longform' : ch?.default_format || 'longform')
              setVoiceId('')
            }}
            className="h-7 pl-2 pr-6 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors appearance-none"
          >
            <option value="">Any channel</option>
            {channels.map((ch: any) => (
              <option key={ch.slug} value={ch.slug}>{ch.name ?? ch.slug}</option>
            ))}
          </select>
          <ChannelLanguageBadge
            channelSlug={channelSlug || undefined}
            language={selectedChannel?.language}
          />
        </div>

        <div className="w-px h-5 bg-[#E5E5E5]" />
        {/* Content type */}
        <div className="flex items-center gap-1.5">
          {(['longform', 'short', 'kids'] as const).filter(t => !previewMode || t === 'longform').map((t) => (
            <button
              key={t}
              onClick={() => t === 'kids' ? navigate('/app/kids') : setContentType(t)}
              title={t === 'kids' ? 'Animated kids content has its own dedicated studio with character profiles' : undefined}
              className={`h-7 px-2.5 text-[11px] font-medium rounded capitalize transition-colors ${
                contentType === t
                  ? 'bg-[#0A0A0A] text-white'
                  : 'text-[#525252] hover:bg-[#F5F5F5]'
              }`}
            >
              {t === 'longform' ? 'Long-form' : t === 'short' ? 'Shorts' : 'Kids Studio →'}
            </button>
          ))}
        </div>

        <div className="w-px h-5 bg-[#E5E5E5]" />

        {/* Recency */}
        <div className="flex items-center gap-1.5">
          {RECENCY_OPTIONS.map((r) => (
            <button
              key={r.id}
              onClick={() => setRecency(r.id)}
              className={`h-7 px-2.5 text-[11px] font-medium rounded transition-colors ${
                recency === r.id
                  ? 'bg-[#0A0A0A] text-white'
                  : 'text-[#525252] hover:bg-[#F5F5F5]'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-[1.1fr_1fr_auto]">
          <div className="rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-[#737373] mb-1.5">
              <Target size={11} /> Channel strategy
            </div>
            <div className="space-y-1 text-[12px] text-[#404040]">
              <p><strong className="font-medium">Niche:</strong> {niche || (channelsLoading ? 'Loading…' : 'Not configured')}</p>
              <p className="inline-flex items-center gap-1"><Users size={11} /> {audience || (channelsLoading ? 'Loading…' : 'Audience not configured')}</p>
              {channelsRefreshing && !channelsLoading && <p className="text-[10px] text-[#A3A3A3]">Refreshing profile… saved strategy stays visible.</p>}
            </div>
          </div>

          <div>
            <label htmlFor="ideas-brief" className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-[#737373] mb-1.5">
              <Lightbulb size={11} /> Creative brief
              <span className="normal-case font-normal tracking-normal text-[#A3A3A3]">(optional)</span>
            </label>
            <input
              id="ideas-brief"
              value={creativeBrief}
              onChange={(event) => setCreativeBrief(event.target.value)}
              placeholder="e.g. beginner-friendly, compare three solutions, avoid politics"
              className="w-full h-9 px-3 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#A3A3A3]"
            />
          </div>

          <div>
            <label htmlFor="idea-count" className="block text-[10px] font-medium uppercase tracking-widest text-[#737373] mb-1.5">Ideas</label>
            <select
              id="idea-count"
              value={ideaCount}
              onChange={(event) => setIdeaCount(Number(event.target.value))}
              className="h-9 px-3 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded"
            >
              {[3, 6, 9, 12].map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-medium uppercase tracking-widest text-[#A3A3A3] mr-1">Optimize for</span>
            {[
              ['grow', 'Growth'],
              ['retention', 'Retention'],
              ['authority', 'Authority'],
            ].map(([value, label]) => (
              <button
                key={value}
                onClick={() => setIdeaGoal(value as 'grow' | 'retention' | 'authority')}
                className={`h-7 px-3 text-[11px] font-medium rounded border ${
                  ideaGoal === value
                    ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                    : 'bg-white text-[#525252] border-[#E5E5E5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              if (topicType === 'custom') setTopicType('viral')
              generateMutation.mutate()
            }}
            disabled={generateMutation.isPending}
            className="inline-flex items-center gap-1.5 h-9 px-4 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] disabled:opacity-40"
          >
            <Sparkles size={13} strokeWidth={1.5} />
            {generateMutation.isPending ? 'Generating…' : 'Generate strategy ideas'}
          </button>
        </div>
      </div>

      {!channelSlug && channels.length > 0 && (
        <div className="flex items-center gap-2 mb-5 -mt-2 px-3 py-2 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-[12px] text-[#92400E]">
          <AlertCircle size={13} strokeWidth={1.5} className="flex-shrink-0" />
          Choose a channel to use its creative settings, or enter your own topic below.
        </div>
      )}

      {channelSlug && incompleteFields.length > 0 && (
        <div className="mb-5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[12px] text-[#92400E]">
          Strategy incomplete: add {incompleteFields.join(', ')} in channel identity. Results will clearly use the configured
          fields and the missing values are not inferred from channel names.
          <Link className="ml-1 font-medium underline" to={`/app/create/setup?channel=${encodeURIComponent(channelSlug)}`}>
            Complete strategy
          </Link>
        </div>
      )}

      {!creativeBrief && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-medium uppercase tracking-widest text-[#A3A3A3]">Creative brief presets</span>
          {[
            ['Beginner explainer', 'Explain the topic for a beginner without jargon, using one practical example.'],
            ['Myth vs reality', 'Challenge one common misconception, distinguish evidence from speculation, and finish with a practical takeaway.'],
            ['Practical comparison', 'Compare three realistic options with tradeoffs and a clear decision framework.'],
          ].map(([label, value]) => (
            <button
              key={label}
              type="button"
              onClick={() => setCreativeBrief(value)}
              className="h-7 rounded border border-[#E5E5E5] bg-white px-2.5 text-[11px] text-[#525252] hover:border-[#D4D4D4]"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Quick-launch topic type buttons */}
      <div className="flex flex-wrap gap-2 mb-6">
        {TOPIC_BUTTONS.map((btn) => (
          <button
            key={btn.id}
            onClick={() => {
              setTopicType(btn.id)
              if (btn.id !== 'custom') generateMutation.mutate()
            }}
            className={`flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium rounded border transition-colors ${
              topicType === btn.id
                ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                : 'bg-white text-[#525252] border-[#E5E5E5] hover:border-[#D4D4D4] hover:text-[#0A0A0A]'
            }`}
          >
            {btn.icon} {btn.label}
          </button>
        ))}

        {ideas.length > 0 && (
          <button
            onClick={() => generateMutation.mutate()}
            disabled={generateMutation.isPending}
            className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium rounded border border-[#E5E5E5] bg-white text-[#525252] hover:border-[#D4D4D4] hover:text-[#0A0A0A] transition-colors disabled:opacity-40 ml-auto"
          >
            <RefreshCw size={12} strokeWidth={1.5} className={generateMutation.isPending ? 'animate-spin' : ''} />
            Refresh
          </button>
        )}
      </div>

      {/* Custom topic input */}
      {(previewMode || topicType === 'custom' || (!channelsLoading && !channels.length)) && (
        <div className="mb-6 flex gap-2">
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCustomSubmit()}
            placeholder="Enter your topic idea…"
            autoFocus
            className="flex-1 h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
          />
          <button
            onClick={handleCustomSubmit}
            disabled={!customTopic.trim()}
            className="h-9 px-4 bg-[#0A0A0A] text-white text-[12px] font-medium rounded hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center gap-1.5"
          >
            <ChevronRight size={13} strokeWidth={1.5} /> {previewMode ? 'Review preview settings' : 'Use this'}
          </button>
        </div>
      )}

      {/* Loading state */}
      {generateMutation.isPending && (
        <div className="grid grid-cols-3 gap-4 mb-6">
          {[1,2,3,4,5,6].map((i) => (
            <div key={i} className="bg-white border border-[#E5E5E5] rounded-lg p-4 h-[148px] animate-pulse">
              <div className="flex gap-3">
                <div className="w-9 h-9 rounded-full bg-[#F5F5F5]" />
                <div className="flex-1 space-y-2 pt-1">
                  <div className="h-3 bg-[#F5F5F5] rounded w-3/4" />
                  <div className="h-3 bg-[#F5F5F5] rounded w-full" />
                  <div className="h-3 bg-[#F5F5F5] rounded w-2/3" />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty state - prompt to generate */}
      {!generateMutation.isPending && ideas.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Sparkles size={32} strokeWidth={1} className="text-[#D4D4D4] mb-4" />
          <p className="text-[15px] font-semibold text-[#0A0A0A] mb-1">Build your next content batch</p>
          <p className="text-[13px] text-[#525252] max-w-sm">
            Confirm the channel strategy, add a creative brief if needed, choose a goal, then generate.
          </p>
        </div>
      )}

      {/* Results grid + detail panel */}
      {!generateMutation.isPending && ideas.length > 0 && (
        <div className="flex gap-5">
          {/* Grid - 60% */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[11px] font-medium text-[#A3A3A3] uppercase tracking-widest">
                {ideas.length} ideas · {topicType}
              </p>
              <div className="flex items-center gap-3">
                {queued.size > 0 && (
                  <span className="text-[11px] text-[#16A34A] font-medium">{queued.size} queued</span>
                )}
                {bookmarks.size > 0 && (
                  <span className="text-[11px] text-[#525252]">{bookmarks.size} saved</span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {ideas.map((idea) => (
                <TopicCard
                  key={idea.id}
                  idea={idea}
                  onSelect={handleSelect}
                  onBookmark={toggleBookmark}
                  bookmarked={bookmarks.has(idea.id)}
                  onAddToQueue={handleAddToQueue}
                  queued={queued.has(idea.id)}
                />
              ))}
            </div>
          </div>

          {/* Detail panel - 280px */}
          {panelTopic && (
            <div className="w-[280px] flex-shrink-0">
              <DetailPanel
                idea={panelTopic}
                onUse={() => handleUse(panelTopic)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
