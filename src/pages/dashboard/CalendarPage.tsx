import { milestone } from '@lib/productActivity'
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useFreePlan } from '@hooks/useFreePlan'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  List,
  Loader2,
  Plus,
  Sparkles,
  X,
  CalendarRange,
  ArrowRight,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { analyticsApi, calendarApi, channelsApi, queueApi, schedulerApi } from '@api/services'
import { useToast } from '@components/Toast'
import { useAuthStore } from '@store/auth'
import { apiErrorMessage } from '@lib/apiError'
import { upgradeHref } from '@lib/planBlock'

interface CalendarEvent {
  id: string
  source: 'queue' | 'video' | 'schedule'
  type: string
  title: string
  status: string
  scheduled_date?: string
  scheduled_at?: string
  published_date?: string
  generation_at?: string | null
  youtube_id?: string
  channel_slug?: string
  queue_id?: number
  exact_publish?: boolean
}
type Channel = { slug: string; name?: string; is_default?: boolean }
type View = 'month' | 'week' | 'agenda'
type Kind = 'queue' | 'forecast' | 'scheduled' | 'published'
type Filter = Kind | 'all'
type Recommendation = { day: string; time_block: string; sample_size: number }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const KINDS: Record<Kind, { label: string; color: string; pill: string }> = {
  queue: {
    label: 'Queue items',
    color: 'bg-amber-500',
    pill: 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100',
  },
  forecast: {
    label: 'Recurring slots',
    color: 'bg-slate-400',
    pill: 'bg-slate-50 border-slate-200 border-dashed text-slate-600 hover:bg-slate-100',
  },
  scheduled: {
    label: 'YouTube scheduled',
    color: 'bg-blue-500',
    pill: 'bg-blue-50 border-blue-200 text-blue-900 hover:bg-blue-100',
  },
  published: {
    label: 'Published',
    color: 'bg-emerald-500',
    pill: 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100',
  },
}
const CHANNEL_COLORS = [
  'bg-violet-500',
  'bg-cyan-600',
  'bg-rose-500',
  'bg-orange-500',
  'bg-teal-500',
  'bg-indigo-500',
]
const CONTROL =
  'w-full rounded-lg border border-[#D4D4D4] bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200'
const BTN =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-sm font-medium hover:bg-[#F5F5F5] disabled:opacity-40'

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
function plusDays(date: Date, count: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count)
}
function monday(date: Date) {
  return plusDays(date, -((date.getDay() + 6) % 7))
}
function parseInstant(value?: string | null) {
  if (!value) return null
  // Older database rows without an explicit offset were stored in UTC.
  const normalized = value.replace(' ', 'T')
  const parsed = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(normalized)
      ? `${normalized}T12:00:00`
      : /(?:Z|[+-]\d{2}:?\d{2}|[+-]\d{2})$/i.test(normalized)
        ? normalized.replace(/([+-]\d{2})$/, '$1:00')
        : `${normalized}Z`,
  )
  return Number.isNaN(parsed.getTime()) ? null : parsed
}
function eventInstant(event: CalendarEvent) {
  return parseInstant(event.scheduled_at || event.scheduled_date || event.published_date)
}
function localInput(date: Date) {
  return `${dayKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
function timeLabel(date: Date | null) {
  return date?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) || '—'
}
function dateLabel(date: Date | null) {
  return (
    date?.toLocaleString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) || '—'
  )
}
function eventKind(event: CalendarEvent): Kind {
  if (event.source === 'schedule') return 'forecast'
  if (event.source === 'video') return event.status === 'scheduled' ? 'scheduled' : 'published'
  return 'queue'
}
function eventStatus(event: CalendarEvent) {
  if (event.source === 'schedule')
    return event.type === 'Publishing slot' ? 'Recurring publish slot' : 'Recurring generation slot'
  if (event.source === 'video') return event.status === 'scheduled' ? 'Scheduled on YouTube' : 'Published'
  if (event.status === 'processing') return 'Generating'
  if (event.status === 'done') return 'Completed'
  if (event.status === 'failed') return 'Failed'
  return event.exact_publish ? 'Planned publication' : 'Queued for generation'
}
function editable(event: CalendarEvent) {
  return event.source === 'queue' && event.status === 'pending' && !!event.queue_id
}
function channelColor(slug: string | undefined, channels: Channel[]) {
  if (!slug) return 'bg-slate-400'
  const index = channels.map((channel) => channel.slug).sort().indexOf(slug)
  if (index >= 0) return CHANNEL_COLORS[index % CHANNEL_COLORS.length]
  const hash = Array.from(slug).reduce((sum, char) => sum + char.charCodeAt(0), 0)
  return CHANNEL_COLORS[hash % CHANNEL_COLORS.length]
}
function channelName(event: CalendarEvent, channels: Channel[]) {
  return channels.find((c) => c.slug === event.channel_slug)?.name || event.channel_slug || 'Account default'
}
function channelDot(slug: string | undefined, channels: Channel[]) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${channelColor(slug, channels)}`}
    />
  )
}
function getDays(date: Date, view: View) {
  if (view === 'week') return Array.from({ length: 7 }, (_, index) => plusDays(monday(date), index))
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1)
  const start = view === 'agenda' ? monthStart : monday(monthStart)
  const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 0)
  const end = view === 'agenda' ? monthEnd : plusDays(monday(monthEnd), 6)
  const result: Date[] = []
  for (let cursor = start; cursor <= end; cursor = plusDays(cursor, 1)) result.push(cursor)
  return result
}
function initialTime(day: string) {
  const now = new Date()
  if (day === dayKey(now)) return localInput(new Date(now.getTime() + 60 * 60 * 1000))
  return `${day}T18:00`
}
function suggestedTime(recommendation: Recommendation, base: string) {
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(
    recommendation.day,
  )
  const match = recommendation.time_block.match(/^(\d+)(am|pm)/)
  if (weekday < 0 || !match) return null
  const hour = (Number(match[1]) % 12) + (match[2] === 'pm' ? 12 : 0)
  const start = new Date(`${base.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(start.getTime())) return null
  start.setUTCDate(start.getUTCDate() + ((weekday - start.getUTCDay() + 7) % 7))
  start.setUTCHours(hour, 0, 0, 0)
  while (start.getTime() <= Date.now()) start.setUTCDate(start.getUTCDate() + 7)
  return localInput(start)
}

function EventButton({
  event,
  channels,
  onSelect,
  compact = false,
  onDrag,
}: {
  event: CalendarEvent
  channels: Channel[]
  onSelect: () => void
  compact?: boolean
  onDrag?: (event: CalendarEvent | null) => void
}) {
  const kind = eventKind(event)
  const description = `${event.title} · ${eventStatus(event)} · ${channelName(event, channels)} · ${timeLabel(eventInstant(event))}`
  return (
    <button
      type="button"
      title={description}
      onClick={onSelect}
      draggable={editable(event) && !!onDrag}
      onDragStart={(e) => {
        if (!editable(event) || !onDrag) return
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', event.id)
        onDrag(event)
      }}
      onDragEnd={() => onDrag?.(null)}
      className={`w-full rounded-md border text-left transition-colors ${event.status === 'failed' ? 'bg-red-50 border-red-200 text-red-800' : KINDS[kind].pill} ${compact ? 'p-1.5' : 'p-3'} ${editable(event) && onDrag ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <div className="flex items-center justify-between gap-1 text-[11px] font-medium">
        <span className="flex min-w-0 items-center gap-1.5">
          {channelDot(event.channel_slug, channels)}
          <span className="truncate">{channelName(event, channels)}</span>
        </span>
        <span className="shrink-0 tabular-nums">{timeLabel(eventInstant(event))}</span>
      </div>
      <p className={`font-semibold ${compact ? 'mt-1 truncate text-xs' : 'mt-1.5 text-sm'}`}>{event.title}</p>
      {!compact && (
        <p className="mt-1 text-xs opacity-80">
          {eventStatus(event)}
          {event.generation_at ? ` · Generation ${dateLabel(parseInstant(event.generation_at))}` : ''}
        </p>
      )}
    </button>
  )
}

function ScheduleFields({
  channel,
  when,
  onWhen,
  exact,
  onExact,
  ownerId,
}: {
  channel: string
  when: string
  onWhen: (when: string) => void
  exact: boolean
  onExact: (exact: boolean) => void
  ownerId?: string
}) {
  const [suggest, setSuggest] = useState(false)
  const free = useFreePlan()
  const schedule = useQuery({
    queryKey: ['schedule', ownerId, channel],
    queryFn: () => schedulerApi.getSchedule(channel),
    enabled: !!ownerId && !!channel && exact,
  })
  const recommendations = useQuery({
    queryKey: ['calendar-best-times', ownerId, channel],
    queryFn: () => analyticsApi.bestTimes(channel),
    enabled: suggest && !!channel && !!ownerId,
  })
  useEffect(() => setSuggest(false), [channel])
  const lead = schedule.data?.effective_schedule?.lead_minutes ?? schedule.data?.schedule?.lead_minutes
  const date = when ? new Date(when) : null
  const start = date && lead ? new Date(date.getTime() - lead * 60_000) : null
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium">
        Date and time
        <input
          type="datetime-local"
          aria-label="Date and time"
          required
          value={when}
          onChange={(e) => onWhen(e.target.value)}
          className={`${CONTROL} mt-1.5`}
        />
      </label>
      <p className="flex items-center gap-1.5 text-xs text-[#737373]">
        <Clock3 size={13} /> {Intl.DateTimeFormat().resolvedOptions().timeZone} · local time
      </p>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Scheduling method">
        <button
          type="button"
          onClick={() => onExact(false)}
          aria-pressed={!exact}
          className={`${BTN} text-left !justify-start ${!exact ? '!border-[#171717] ring-1 ring-[#171717]' : ''}`}
        >
          Generate from this time
        </button>
        <button
          type="button"
          onClick={() => onExact(true)}
          aria-pressed={exact}
          className={`${BTN} text-left !justify-start ${exact ? '!border-[#171717] ring-1 ring-[#171717]' : ''}`}
        >
          Exact YouTube publish
        </button>
      </div>
      <p className="text-xs leading-relaxed text-[#737373]">
        {free ? (exact
          ? 'One scheduled post per Free account. Normal render credits apply. Cancel before generation starts to keep your trial.'
          : 'Free does not run recurring schedules. Run this item manually or select Exact YouTube publish to try one scheduled post.')
          : exact
          ? 'Generation starts ahead of the selected publication time. If it misses the deadline, the video stays available for review.'
          : 'The topic becomes eligible at this time and runs when the channel schedule allows.'}
      </p>
      {exact && channel && (
        <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
          {schedule.isLoading ? (
            'Loading channel lead time…'
          ) : lead ? (
            <>
              <b>Generation starts {lead} minutes before publication.</b>
              {start && <p className="mt-1">{dateLabel(start)}</p>}
            </>
          ) : (
            'Generation uses the lead time saved in the channel scheduler.'
          )}
          {schedule.data?.master_paused && (
            <p className="mt-1 font-medium">Automatic runs are currently paused.</p>
          )}
          {schedule.data?.effective_schedule?.mode === 'paused' && (
            <p className="mt-1 font-medium">This channel is currently paused.</p>
          )}
        </div>
      )}
      {channel && (
        <div>
          <button
            type="button"
            className={`${BTN} text-xs`}
            onClick={() => setSuggest(true)}
            disabled={recommendations.isFetching}
          >
            <Sparkles size={14} /> Suggest publishing time
          </button>
          {suggest && (
            <div className="mt-2 space-y-2 text-xs text-[#737373]">
              {recommendations.isFetching ? (
                'Checking publishing analytics…'
              ) : recommendations.isError ? (
                <button type="button" className="underline" onClick={() => recommendations.refetch()}>
                  Could not load suggestions. Retry
                </button>
              ) : recommendations.data?.has_enough_data ? (
                <>
                  <p>Best historical publishing windows (UTC). Select one to use the next matching date.</p>
                  {(recommendations.data.recommendations as Recommendation[])
                    .filter((r) => r.sample_size >= 2)
                    .slice(0, 3)
                    .map((r) => (
                      <button
                        key={`${r.day}-${r.time_block}`}
                        type="button"
                        className={`${BTN} w-full !justify-between text-xs`}
                        onClick={() => {
                          const time = suggestedTime(r, when)
                          if (time) {
                            onWhen(time)
                            onExact(true)
                          }
                        }}
                      >
                        <span>
                          {r.day} · {r.time_block} UTC
                          <br />
                          <span className="text-[#737373]">{r.sample_size} videos</span>
                        </span>
                        <ArrowRight size={14} />
                      </button>
                    ))}
                </>
              ) : (
                'More published videos are needed for a reliable recommendation.'
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function AddTopicDialog({
  day,
  channels,
  defaultChannel,
  ownerId,
  onClose,
  onAdd,
  saving,
}: {
  day: string
  channels: Channel[]
  defaultChannel: string
  ownerId?: string
  onClose: () => void
  onAdd: (topic: string, channel: string, format: string, when: string, exact: boolean) => void
  saving: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [topic, setTopic] = useState('')
  const [channel, setChannel] = useState(
    defaultChannel ||
      channels.find((item) => item.is_default)?.slug ||
      (channels.length === 1 ? channels[0].slug : ''),
  )
  const [format, setFormat] = useState('video')
  const [when, setWhen] = useState(() => initialTime(day))
  const [exact, setExact] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!topic.trim() || !when || (exact && (!channel || new Date(when).getTime() <= Date.now())) || saving)
      return
    onAdd(topic.trim(), channel, format, new Date(when).toISOString(), exact)
  }
  return (
    <dialog
      ref={dialog}
      aria-label="Plan a video"
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) onClose()
      }}
      className="m-auto w-[min(94vw,480px)] max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E5E5E5] bg-white p-0 text-[#171717] shadow-xl backdrop:bg-black/40"
    >
      <form onSubmit={submit}>
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold">Plan a video</h2>
            <p className="text-sm text-[#737373]">Add a topic to your content queue.</p>
          </div>
          <button
            type="button"
            className={BTN}
            onClick={onClose}
            aria-label="Close plan dialog"
            disabled={saving}
          >
            <X size={16} />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <label className="block text-sm font-medium">
            Topic
            <input
              autoFocus
              required
              maxLength={500}
              placeholder="Topic..."
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className={`${CONTROL} mt-1.5`}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block min-w-0 text-sm font-medium">
              Channel
              <select
                aria-label="Channel for new topic"
                required={exact}
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className={`${CONTROL} mt-1.5`}
              >
                <option value="">Default channel</option>
                {channels.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name || c.slug}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Format
              <select
                aria-label="Format"
                value={format}
                onChange={(e) => setFormat(e.target.value)}
                className={`${CONTROL} mt-1.5`}
              >
                <option value="video">Video · 16:9</option>
                <option value="shorts">Short · 9:16</option>
              </select>
            </label>
          </div>
          <ScheduleFields
            channel={channel}
            when={when}
            onWhen={setWhen}
            exact={exact}
            onExact={setExact}
            ownerId={ownerId}
          />
          {exact && (!channel || new Date(when).getTime() <= Date.now()) && (
            <p role="alert" className="text-xs text-red-700">
              Choose a channel and a future publication time.
            </p>
          )}
        </div>
        <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-white px-5 py-4">
          <button type="button" className={BTN} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={
              saving ||
              !topic.trim() ||
              !when ||
              (exact && (!channel || new Date(when).getTime() <= Date.now()))
            }
            className="app-button app-button-primary"
          >
            {saving && <Loader2 className="animate-spin" size={14} />} Add
          </button>
        </div>
      </form>
    </dialog>
  )
}

function EventDetails({
  event,
  channels,
  ownerId,
  onReschedule,
  saving,
}: {
  event: CalendarEvent
  channels: Channel[]
  ownerId?: string
  onReschedule: (event: CalendarEvent, when: string | null, exact: boolean) => void
  saving: boolean
}) {
  const [when, setWhen] = useState(() => (eventInstant(event) ? localInput(eventInstant(event)!) : ''))
  const [exact, setExact] = useState(!!event.exact_publish)
  const kind = eventKind(event)
  return (
    <div className="space-y-5">
      <div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${KINDS[kind].pill}`}
        >
          <span className={`h-2 w-2 rounded-full ${KINDS[kind].color}`} />
          {eventStatus(event)}
        </span>
        <h2 className="mt-3 text-lg font-semibold leading-snug">{event.title}</h2>
        <p className="mt-2 flex items-center gap-2 text-sm text-[#737373]">
          {channelDot(event.channel_slug, channels)}
          {channelName(event, channels)}
        </p>
      </div>
      <dl className="space-y-3 rounded-xl bg-[#F7F7F7] p-4 text-sm">
        <div>
          <dt className="text-xs text-[#737373]">
            {kind === 'published'
              ? 'Published'
              : kind === 'scheduled' || event.exact_publish || event.type === 'Publishing slot'
                ? 'Publication time'
                : 'Generation time'}
          </dt>
          <dd className="mt-1 font-medium">{dateLabel(eventInstant(event))}</dd>
        </div>
        {event.generation_at && (
          <div>
            <dt className="text-xs text-[#737373]">Generation begins</dt>
            <dd className="mt-1 font-medium">{dateLabel(parseInstant(event.generation_at))}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-[#737373]">Timezone</dt>
          <dd className="mt-1">{Intl.DateTimeFormat().resolvedOptions().timeZone}</dd>
        </div>
      </dl>
      {kind === 'forecast' && (
        <>
          <p className="text-sm text-[#737373]">
            This is a recurring scheduler slot. A queued topic will be selected when it is due and the account
            has capacity.
          </p>
          <Link
            className={BTN}
            to={
              event.channel_slug ? `/app/channels/${event.channel_slug}/setup` : '/app/settings?tab=scheduler'
            }
          >
            Edit scheduler <ArrowRight size={14} />
          </Link>
        </>
      )}
      {kind === 'scheduled' && (
        <p className="text-sm text-[#737373]">
          Uploaded privately to YouTube and scheduled to become public. Manage publication changes in YouTube
          Studio.
        </p>
      )}
      {event.youtube_id && (
        <a
          className={BTN}
          href={
            kind === 'scheduled'
              ? `https://studio.youtube.com/video/${event.youtube_id}/edit`
              : `https://www.youtube.com/watch?v=${event.youtube_id}`
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={14} /> {kind === 'scheduled' ? 'Open YouTube Studio' : 'View on YouTube'}
        </a>
      )}
      {editable(event) && (
        <form
          className="space-y-4 border-t pt-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (when) onReschedule(event, new Date(when).toISOString(), exact)
          }}
        >
          <h3 className="text-sm font-semibold">Reschedule</h3>
          <ScheduleFields
            channel={event.channel_slug || ''}
            when={when}
            onWhen={setWhen}
            exact={exact}
            onExact={setExact}
            ownerId={ownerId}
          />
          <div className="flex flex-wrap gap-2">
            <button
              className="app-button app-button-primary"
              disabled={
                saving || !when || (exact && (!event.channel_slug || new Date(when).getTime() <= Date.now()))
              }
            >
              Save schedule
            </button>
            <button
              type="button"
              className={BTN}
              disabled={saving}
              onClick={() => onReschedule(event, null, false)}
            >
              Remove date
            </button>
          </div>
        </form>
      )}
      {event.source === 'queue' && (
        <Link className={BTN} to="/app/queue">
          Open queue <ArrowRight size={14} />
        </Link>
      )}
    </div>
  )
}

export default function CalendarPage() {
  const ownerId = useAuthStore((s) => s.user?.id)
  const qc = useQueryClient()
  const toast = useToast()
  const [date, setDate] = useState(() => new Date())
  const [view, setView] = useState<View>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'agenda' : 'month',
  )
  const [channel, setChannel] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [addDay, updateAddDay] = useState<string | null>(null)
  function setAddDay(day: string | null) {
    if (day) milestone('calendar_form_opened')
    updateAddDay(day)
  }
  const [saving, setSaving] = useState(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const drawer = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (selectedDay && drawer.current && !drawer.current.open) drawer.current.showModal()
  }, [selectedDay])
  useEffect(() => {
    setChannel('')
    setSelectedId(null)
    setSelectedDay(null)
    setAddDay(null)
  }, [ownerId])
  const days = getDays(date, view)
  // Include adjacent UTC dates so events near midnight still appear in the correct local day.
  const start = dayKey(plusDays(days[0], -1)),
    end = dayKey(plusDays(days[days.length - 1], 1))
  const eventsQuery = useQuery({
    queryKey: ['calendar-events', ownerId, start, end, channel],
    queryFn: () => calendarApi.events(start, end, channel || undefined),
    enabled: !!ownerId,
    refetchInterval: 60_000,
  })
  const channelsQuery = useQuery({
    queryKey: ['calendar-channels', ownerId],
    queryFn: () => channelsApi.list(),
    enabled: !!ownerId,
  })
  const channels: Channel[] = channelsQuery.data || []
  const keys = new Set(days.map(dayKey))
  const events: CalendarEvent[] = ((eventsQuery.data?.events || []) as CalendarEvent[]).filter((event) => {
    const instant = eventInstant(event)
    return instant && keys.has(dayKey(instant))
  })
  const visibleEvents = events.filter((event) => filter === 'all' || eventKind(event) === filter)
  const byDay = new Map<string, CalendarEvent[]>()
  for (const event of visibleEvents) {
    const instant = eventInstant(event)!
    const key = dayKey(instant)
    const list = byDay.get(key) || []
    list.push(event)
    byDay.set(key, list)
  }
  for (const list of byDay.values())
    list.sort(
      (a, b) =>
        Number(eventKind(a) === 'forecast') - Number(eventKind(b) === 'forecast') ||
        eventInstant(a)!.getTime() - eventInstant(b)!.getTime(),
    )
  const selected = events.find((event) => event.id === selectedId)
  const clearPanel = () => {
    setSelectedId(null)
    setSelectedDay(null)
  }
  function navigate(step: number) {
    setDate((old) =>
      view === 'week' ? plusDays(old, step * 7) : new Date(old.getFullYear(), old.getMonth() + step, 1),
    )
    clearPanel()
  }
  function showDay(day: string) {
    setSelectedDay(day)
    setSelectedId(null)
  }
  function showEvent(event: CalendarEvent) {
    setSelectedId(event.id)
    setSelectedDay(dayKey(eventInstant(event)!))
  }
  function refresh() {
    qc.invalidateQueries({ queryKey: ['calendar-events'] })
    qc.invalidateQueries({ queryKey: ['queue'] })
    qc.invalidateQueries({ queryKey: ['channel-schedules'] })
  }
  async function reschedule(event: CalendarEvent, when: string | null, exact: boolean) {
    if (!editable(event) || saving) return
    setSaving(true)
    try {
      await calendarApi.updateScheduled(event.queue_id!, when, exact)
      if (when) milestone('calendar_rescheduled')
      refresh()
      clearPanel()
      toast.success(when ? 'Topic rescheduled' : 'Schedule removed')
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not update schedule'))
    } finally {
      setSaving(false)
    }
  }
  async function addTopic(topic: string, slug: string, format: string, when: string, exact: boolean) {
    setSaving(true)
    try {
      const result = await queueApi.add(topic, slug || undefined, when, format, undefined, false, exact)
      if (!result?.duplicate) milestone('calendar_topic_added')
      refresh()
      setAddDay(null)
      const target = new Date(when)
      if (!keys.has(dayKey(target))) setDate(target)
      if (slug && channel && slug !== channel) setChannel(slug)
      toast.success('Topic added to the calendar')
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not add topic'))
    } finally {
      setSaving(false)
    }
  }
  function drop(e: DragEvent, target: string) {
    e.preventDefault()
    const event = events.find((item) => item.id === e.dataTransfer.getData('text/plain'))
    setDragging(null)
    if (!event || !editable(event)) return
    const original = eventInstant(event)
    if (!original || dayKey(original) === target) return
    const next = new Date(`${target}T${localInput(original).slice(11)}`)
    if (event.exact_publish && next.getTime() <= Date.now()) {
      toast.error('Choose a future publication time')
      return
    }
    void reschedule(event, next.toISOString(), !!event.exact_publish)
  }
  const heading =
    view === 'week'
      ? `${days[0].toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`
      : date.toLocaleDateString([], { month: 'long', year: 'numeric' })
  const agenda = view === 'agenda'
  const trial = eventsQuery.data?.scheduling_trial
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-4 pb-8 md:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3 pt-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#171717]">Content calendar</h1>
          <p className="mt-1 text-sm text-[#595959]">
            Plan generations and track upcoming publications across your channels.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/app/settings?tab=scheduler" className={BTN}>
            Scheduler
          </Link>
          <button
            className="app-button app-button-primary"
            onClick={() => {
              clearPanel()
              setAddDay(dayKey(date))
            }}
          >
            <Plus size={16} /> Plan video
          </button>
        </div>
      </header>
      {trial && (
        <p role="status" className="rounded-lg border border-[#E5E5E5] bg-white p-3 text-sm text-[#525252]">
          {trial === 'available'
            ? 'Your Free scheduling trial is available. Choose an exact YouTube publication time for one video. Normal render credits apply.'
            : trial === 'booked'
              ? 'Your Free scheduling trial is booked. You can move or cancel the post before generation starts.'
              : 'You have used your Free scheduling trial. You can still publish manually.'}
          {' '}<Link className="font-medium underline" to={upgradeHref('starter')}>Compare Creator for recurring schedules</Link>
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {(Object.keys(KINDS) as Kind[]).map((kind) => (
          <button
            key={kind}
            aria-pressed={filter === kind}
            onClick={() => {
              setFilter(filter === kind ? 'all' : kind)
              clearPanel()
            }}
            className={`rounded-xl border bg-white p-3 text-left transition-colors sm:p-4 ${filter === kind ? 'border-[#171717] ring-1 ring-[#171717]' : 'border-[#E5E5E5] hover:border-[#A3A3A3]'}`}
          >
            <span className="flex items-center gap-2 text-xs font-medium text-[#737373]">
              <span className={`h-2.5 w-2.5 rounded-full ${KINDS[kind].color}`} />
              {KINDS[kind].label}
            </span>
            <span className="mt-1 block text-2xl font-semibold tabular-nums">
              {eventsQuery.isLoading ? '—' : events.filter((event) => eventKind(event) === kind).length}
            </span>
          </button>
        ))}
      </div>
      <section className="overflow-hidden rounded-xl border border-[#E5E5E5] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:p-4">
          <div className="flex items-center gap-2">
            <button
              className={BTN}
              onClick={() => navigate(-1)}
              aria-label={`Previous ${view === 'week' ? 'week' : 'month'}`}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              className={BTN}
              onClick={() => navigate(1)}
              aria-label={`Next ${view === 'week' ? 'week' : 'month'}`}
            >
              <ChevronRight size={16} />
            </button>
            <h2 className="min-w-0 text-base font-semibold sm:text-lg">{heading}</h2>
            <button
              className={BTN}
              onClick={() => {
                setDate(new Date())
                clearPanel()
              }}
            >
              Today
            </button>
            {eventsQuery.isFetching && <Loader2 className="animate-spin text-[#A3A3A3]" size={16} />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter calendar by channel"
              className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-sm"
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value)
                clearPanel()
              }}
            >
              <option value="">All channels</option>
              {channels.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name || c.slug}
                </option>
              ))}
            </select>
            <div
              className="flex rounded-lg border bg-[#F5F5F5] p-0.5"
              role="group"
              aria-label="Calendar view"
            >
              {(
                [
                  ['month', 'Month', CalendarDays],
                  ['week', 'Week', CalendarRange],
                  ['agenda', 'Agenda', List],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  aria-pressed={view === key}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium sm:text-sm ${key === view ? 'bg-white shadow-sm text-[#171717]' : 'text-[#595959] hover:text-[#171717]'}`}
                  onClick={() => {
                    setView(key)
                    clearPanel()
                  }}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-[#737373]">
            <span className="flex items-center gap-1.5">
              <Clock3 size={13} /> Times shown in {Intl.DateTimeFormat().resolvedOptions().timeZone}
            </span>
            {filter !== 'all' ? (
              <button
                className="flex items-center gap-1 rounded-full bg-[#F5F5F5] px-2 py-1"
                onClick={() => setFilter('all')}
              >
                Showing {KINDS[filter].label} <X size={12} />
              </button>
            ) : (
              <span>Drag queued topics to move their date, or open a topic to reschedule.</span>
            )}
          </div>
        </div>
        {eventsQuery.isError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            Couldn't load the calendar.
            <button className={BTN} onClick={() => eventsQuery.refetch()}>
              Retry
            </button>
          </div>
        )}
        {eventsQuery.isLoading ? (
          <div className="flex h-48 items-center justify-center gap-2 text-sm text-[#737373]">
            <Loader2 className="animate-spin" size={16} /> Loading calendar...
          </div>
        ) : (
          <>
            {!agenda && (
              <div className="overflow-x-auto">
                <div className="min-w-[700px]">
                  <div className="grid grid-cols-7 border-b bg-[#FAFAFA] text-center text-xs font-semibold text-[#737373]">
                    {DAYS.map((day) => (
                      <div key={day} className="py-3">
                        {day}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7">
                    {days.map((day) => {
                      const key = dayKey(day),
                        items = byDay.get(key) || [],
                        limit = view === 'week' ? 8 : 3,
                        today = key === dayKey(new Date()),
                        inMonth = day.getMonth() === date.getMonth()
                      return (
                        <div
                          key={key}
                          onDragOver={(e) => {
                            if (dragging) {
                              e.preventDefault()
                              e.dataTransfer.dropEffect = 'move'
                            }
                          }}
                          onDrop={(e) => drop(e, key)}
                          className={`group min-w-0 border-b border-r p-1.5 sm:p-2 ${view === 'week' ? 'min-h-[350px]' : 'min-h-[145px]'} ${view === 'month' && !inMonth ? 'bg-[#FAFAFA]' : 'bg-white'} ${dragging ? 'hover:bg-blue-50' : ''}`}
                        >
                          <div className="mb-2 flex items-center justify-between gap-1">
                            <button
                              onClick={() => showDay(key)}
                              aria-label={`View ${day.toLocaleDateString([], { dateStyle: 'full' })}`}
                              className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full text-sm font-semibold ${today ? 'bg-[#171717] text-white' : inMonth || view === 'week' ? 'hover:bg-[#F5F5F5]' : 'text-[#A3A3A3]'}`}
                            >
                              {day.getDate()}
                            </button>
                            <button
                              title={`Add topic for ${key}`}
                              aria-label={`Add topic for ${key}`}
                              className="rounded-md p-1 text-[#737373] hover:bg-[#F5F5F5]"
                              onClick={() => {
                                clearPanel()
                                setAddDay(key)
                              }}
                            >
                              <Plus size={15} />
                            </button>
                          </div>
                          <div className="space-y-1">
                            {items.slice(0, limit).map((event) => (
                              <EventButton
                                key={event.id}
                                event={event}
                                channels={channels}
                                compact
                                onSelect={() => showEvent(event)}
                                onDrag={(item) => setDragging(item?.id || null)}
                              />
                            ))}
                          </div>
                          {items.length > limit && (
                            <button
                              className="mt-1 rounded px-1.5 py-1 text-xs font-medium text-[#525252] hover:bg-[#F5F5F5]"
                              onClick={() => showDay(key)}
                            >
                              +{items.length - limit} more
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
            {agenda && (
              <div className="divide-y">
                {days
                  .filter((day) => byDay.has(dayKey(day)))
                  .map((day) => (
                    <div key={dayKey(day)} className="grid gap-3 p-4 sm:grid-cols-[150px_1fr]">
                      <div>
                        <p className="font-semibold">{day.toLocaleDateString([], { weekday: 'long' })}</p>
                        <p className="text-sm text-[#737373]">
                          {day.toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        </p>
                        <button
                          className={`${BTN} mt-2 text-xs`}
                          title={`Add topic for ${dayKey(day)}`}
                          onClick={() => setAddDay(dayKey(day))}
                        >
                          <Plus size={13} /> Add topic
                        </button>
                      </div>
                      <div className="grid gap-2 lg:grid-cols-2">
                        {(byDay.get(dayKey(day)) || []).map((event) => (
                          <EventButton
                            key={event.id}
                            event={event}
                            channels={channels}
                            onSelect={() => showEvent(event)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            )}
            {!eventsQuery.isError && visibleEvents.length === 0 && (
              <div className="flex flex-col items-center gap-2 border-t p-8 text-center">
                <CalendarDays size={28} className="text-[#A3A3A3]" />
                <p className="font-medium">
                  {filter === 'all' ? 'No content scheduled in this period' : 'No matching events'}
                </p>
                <button
                  className={BTN}
                  onClick={() => (filter !== 'all' ? setFilter('all') : setAddDay(dayKey(date)))}
                >
                  {filter !== 'all' ? 'Show all events' : 'Plan a video'}
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {selectedDay && (
        <dialog
          ref={drawer}
          aria-label="Calendar event details"
          onCancel={(e) => {
            e.preventDefault()
            clearPanel()
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              const bounds = e.currentTarget.getBoundingClientRect()
              if (e.clientX < bounds.left) clearPanel()
            }
          }}
          className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-[400px] overflow-y-auto bg-white p-5 shadow-2xl backdrop:bg-black/25"
        >
          <div className="mb-5 flex items-center justify-between gap-3 border-b pb-3">
            <div>
              <p className="text-xs font-medium text-[#737373]">Calendar</p>
              <h2 className="font-semibold">
                {new Date(`${selectedDay}T12:00:00`).toLocaleDateString([], {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                })}
              </h2>
            </div>
            <button className={BTN} aria-label="Close calendar event details" onClick={clearPanel}>
              <X size={16} />
            </button>
          </div>
          {selected ? (
            <>
              <button
                className="mb-4 text-xs font-medium text-[#525252] hover:underline"
                onClick={() => setSelectedId(null)}
              >
                ← All events for this day
              </button>
              <EventDetails
                key={`${selected.id}-${selected.scheduled_at}`}
                event={selected}
                channels={channels}
                ownerId={ownerId}
                onReschedule={reschedule}
                saving={saving}
              />
            </>
          ) : (
            <div className="space-y-2">
              {(byDay.get(selectedDay) || []).map((event) => (
                <EventButton
                  key={event.id}
                  event={event}
                  channels={channels}
                  onSelect={() => showEvent(event)}
                />
              ))}
              <button
                className={`${BTN} w-full`}
                onClick={() => {
                  setAddDay(selectedDay)
                  clearPanel()
                }}
              >
                <Plus size={15} /> Plan a video
              </button>
            </div>
          )}
        </dialog>
      )}
      {addDay && (
        <AddTopicDialog
          key={addDay}
          day={addDay}
          channels={channels}
          defaultChannel={channel}
          ownerId={ownerId}
          onClose={() => setAddDay(null)}
          onAdd={addTopic}
          saving={saving}
        />
      )}
    </div>
  )
}
