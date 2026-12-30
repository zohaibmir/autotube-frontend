import { milestone } from '@lib/productActivity'
import { DEFAULT_LONG_DURATION, LONG_DURATIONS } from "@components/LongDurationSelect"
import { useFreePlan } from '@hooks/useFreePlan'
import { FREE_LIMITS } from '@lib/creditCosts'
import React, { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy,
  useSortable, arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  GripVertical, Play, Trash2, Plus, X, Loader2, ListOrdered,
  Clapperboard, Film, AlignLeft, CalendarClock, Sparkles, History, Check, ListChecks, Settings2,
} from 'lucide-react'
import { useQueueAdd, useQueueRemove, useQueueReorder } from '@hooks/useJobs'
import { useChannels } from '@hooks/useJobs'
import { calendarApi, queueApi, schedulerApi, channelProfilesApi } from '@api/services'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@components/Toast'
import { useDialog } from '@hooks/useDialog'
import { apiErrorMessage } from '@lib/apiError'
import AIIdeasModal from './AIIdeasModal'
import HistoryPanel from './HistoryPanel'

// ─── Types ────────────────────────────────────────────────────────────────────

interface QueueItem {
  id: number
  topic: string
  channel_slug?: string
  position?: number
  status?: string
  type?: string
  payload?: string | null  // JSON string from DB
  // When this item becomes runnable (timestamptz). NULL means "as soon as the queue reaches it".
  scheduled?: string | null
  publish_at?: string | null
}

function toLocalInput(value?: string | null): string {
  // datetime-local wants local wall time; a bare date is read at noon so the day never shifts.
  if (!value) return ''
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`
    + `T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`
}

function formatScheduled(value?: string | null): string {
  if (!value) return ''
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function parsePayload(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {}
  try { return JSON.parse(raw) } catch { return {} }
}

function isShortItem(item: QueueItem): boolean {
  // Both labels are live data: `/api/queue/add` writes "Shorts" (plural) but `scripts/seed_channel_queue.py`
  // wrote "Short", and the seeded rows carry no payload. Matching only "Shorts" made 100 Shorts render as
  // "Video" — and, worse, "Run" fired the long-form pipeline. Compare case-insensitively and accept both.
  const p = parsePayload(item.payload)
  const contentType = String(p.content_type ?? '').toLowerCase()
  const typeLabel    = String(item.type ?? '').toLowerCase()
  return contentType === 'shorts' || contentType === 'short'
      || typeLabel === 'shorts' || typeLabel === 'short'
}

type CompanionOptions = { shortsCount?: number; shortsMode?: 'separate' | 'extract'; long_duration_minutes?: number }

function useQueueChannelDefaults(slug?: string) {
  const { data } = useQuery({
    queryKey: ['channel-profile', slug],
    queryFn: () => channelProfilesApi.get(slug || ''),
    enabled: Boolean(slug),
  })
  return data?.profile
}

function CompanionFields({value, onChange, defaults}: {
  value: CompanionOptions; onChange: (value: CompanionOptions) => void; defaults?: Record<string, any>
}) {
  const free = useFreePlan()
  const max = free ? FREE_LIMITS.longMinutes : 20
  const count = free ? 0 : value.shortsCount ?? defaults?.default_companion_shorts_count
  const defaultMinutes = Math.min(max, defaults?.default_long_duration_minutes ?? DEFAULT_LONG_DURATION)
  return <div className="flex flex-wrap gap-3 items-end">
    <label className="text-[11px] text-[#525252]">Long-video length
      <select aria-label="Queue long-video length" className="block border rounded bg-white h-8 px-2 mt-1 text-[12px]" value={value.long_duration_minutes ?? ''}
        onChange={event => onChange({...value, long_duration_minutes: event.target.value === '' ? undefined : Number(event.target.value)})}>
        <option value="">Channel default ({defaultMinutes} min)</option>
        {LONG_DURATIONS.filter(m => m <= max).map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}
      </select>
    </label>
    {free ? <p className="text-xs">One video at a time on Free. Use Calendar for your one scheduled post trial.</p> : <label className="text-[11px] text-[#525252]">Companion Shorts
      <select aria-label="Companion Shorts count" className="block border rounded bg-white h-8 px-2 mt-1 text-[12px]" value={value.shortsCount ?? ''}
        onChange={event => onChange({...value, shortsCount: event.target.value === '' ? undefined : Number(event.target.value)})}>
        <option value="">Channel default{defaults?.default_companion_shorts_count != null ? ` (${defaults.default_companion_shorts_count})` : ''}</option>
        {[0, 1, 2, 3].map(n => <option key={n} value={n}>{n === 0 ? '0 — Long video only' : `${n} Short${n === 1 ? '' : 's'}`}</option>)}
      </select>
    </label>}
    {count !== 0 && <label className="text-[11px] text-[#525252]">Shorts mode
      <select aria-label="Companion Shorts mode" className="block border rounded bg-white h-8 px-2 mt-1 text-[12px]" value={value.shortsMode ?? ''}
        onChange={event => onChange({...value, shortsMode: (event.target.value || undefined) as CompanionOptions['shortsMode']})}>
        <option value="">Channel default{defaults?.default_companion_shorts_mode ? ` (${defaults.default_companion_shorts_mode})` : ''}</option>
        <option value="separate">Generate separate Shorts</option><option value="extract">Extract from long video</option>
      </select>
    </label>}
  </div>
}

function CompanionEditor({item, onClose, onSaved}: {item: QueueItem; onClose: () => void; onSaved: () => void}) {
  const toast = useToast()
  const defaults = useQueueChannelDefaults(item.channel_slug || undefined)
  const payload = parsePayload(item.payload)
  const [value, setValue] = useState<CompanionOptions>({
    long_duration_minutes: typeof payload.long_duration_minutes === "number" ? payload.long_duration_minutes : undefined,
    shortsCount: typeof payload.shortsCount === 'number' ? payload.shortsCount : undefined,
    shortsMode: payload.shortsMode === 'extract' || payload.shortsMode === 'separate' ? payload.shortsMode : undefined,
  })
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    try {
      await queueApi.updateCompanionShorts(item.id, value.shortsCount ?? defaults?.default_companion_shorts_count ?? 1,
        value.shortsMode ?? (defaults?.default_companion_shorts_mode === 'extract' ? 'extract' : 'separate'),
        value.long_duration_minutes ?? (payload.duration_hint ? undefined : defaults?.default_long_duration_minutes ?? DEFAULT_LONG_DURATION))
      toast.success('Queue generation settings saved')
      onSaved()
    } catch (error) { toast.error(apiErrorMessage(error, 'Could not save queue settings')) }
    finally { setSaving(false) }
  }
  return <div className="flex flex-wrap items-end gap-3 px-4 py-3 bg-[#FAFAFA] border-b border-[#E5E5E5]">
    <CompanionFields value={value} onChange={setValue} defaults={defaults} />
    <button disabled={saving} onClick={save} className="h-8 px-3 text-xs bg-[#0A0A0A] text-white rounded disabled:opacity-40">{saving ? 'Saving…' : 'Save'}</button>
    <button onClick={onClose} className="h-8 px-2 text-xs text-[#525252]">Cancel</button>
  </div>
}

// ─── Sortable row ─────────────────────────────────────────────────────────────

function QueueRow({
  item,
  index,
  channels,
  onRemove,
  onRunNow,
  onSchedule,
  onEditCompanion,
  removing,
  runningId,
  flash,
  selectable,
  selected,
  onToggleSelect,
}: {
  item: QueueItem
  index: number
  channels: Array<{ slug: string; name?: string; is_default?: boolean }>
  onRemove: (id: number) => void
  onRunNow: (item: QueueItem) => void
  onSchedule: (item: QueueItem) => void
  onEditCompanion: (item: QueueItem) => void
  removing: number | null
  runningId: number | null
  flash?: boolean
  selectable?: boolean
  selected?: boolean
  onToggleSelect?: (id: number) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  })

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : undefined,
    opacity: isDragging ? 0.85 : 1,
  }

  const isRemoving = removing === item.id
  const isRunning  = runningId === item.id
  const isShort    = isShortItem(item)
  const language   = String(parsePayload(item.payload).language ?? '').trim()

  // Show the channel's display name, not its slug. "truthnevershared" is the live slug behind
  // WildFactBook (the channel was renamed), so the raw slug read as a channel that no longer exists.
  // An unrecognised slug is called out instead of being silently printed as if it were a name.
  const channel = item.channel_slug
    ? channels.find(c => c.slug === item.channel_slug)
    : undefined
  const channelLabel   = channel?.name || item.channel_slug
  const channelUnknown = !!item.channel_slug && !channel

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-flash={flash ? 'true' : 'false'}
      className={[
        'group flex items-center gap-1.5 sm:gap-3 px-2 sm:px-4 min-h-11 border-b border-[#E5E5E5] bg-white',
        'last:border-b-0 transition-colors',
        isDragging ? 'shadow-[0_4px_12px_rgba(0,0,0,0.10)] rounded-lg' : '',
        selected ? 'bg-[#FAFAFA]' : '',
        flash ? 'bg-[#ECFDF5] ring-1 ring-inset ring-[#A7F3D0]' : '',
      ].join(' ')}
    >
      {selectable && (
        <button
          onClick={(e) => { e.stopPropagation(); onToggleSelect?.(item.id) }}
          aria-label={selected ? 'Deselect topic' : 'Select topic'}
          className={`flex-shrink-0 w-4 h-4 rounded border flex items-center justify-center transition-colors ${
            selected ? 'bg-[#0A0A0A] border-[#0A0A0A] text-white' : 'bg-white border-[#D4D4D4] text-transparent hover:border-[#A3A3A3]'
          }`}
        >
          <Check size={11} strokeWidth={2} />
        </button>
      )}

      {/* Drag handle */}
      <button
        {...attributes}
        {...listeners}
        className="flex-shrink-0 text-[#D4D4D4] hover:text-[#A3A3A3] cursor-grab active:cursor-grabbing transition-colors"
        aria-label="Drag to reorder"
        tabIndex={-1}
      >
        <GripVertical size={14} strokeWidth={1.5} />
      </button>

      {/* Position */}
      <span className="w-5 flex-shrink-0 text-[11px] font-medium text-[#A3A3A3] text-right">
        {index + 1}
      </span>

      {/* Content type badge */}
      {isShort ? (
        <span className="flex-shrink-0 flex items-center gap-1 text-[9px] font-bold tracking-widest uppercase bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0] px-1.5 py-0.5 rounded">
          <Clapperboard size={9} strokeWidth={2} /> Short
        </span>
      ) : (
        <span className="flex-shrink-0 flex items-center gap-1 text-[9px] font-bold tracking-widest uppercase bg-[#F5F5F5] text-[#A3A3A3] border border-[#E5E5E5] px-1.5 py-0.5 rounded">
          <Film size={9} strokeWidth={2} /> Video{typeof parsePayload(item.payload).long_duration_minutes === "number" && <span>· {String(parsePayload(item.payload).long_duration_minutes)} min</span>}{typeof parsePayload(item.payload).shortsCount === 'number' ? <span title={`${parsePayload(item.payload).shortsCount} companion Shorts`}>+{String(parsePayload(item.payload).shortsCount)}</span> : <span className="hidden sm:inline">· Default</span>}
        </span>
      )}

      {/* Topic */}
      <span className="flex-1 text-[13px] text-[#0A0A0A] truncate" title={item.topic}>
        {item.topic}
      </span>

      {language && (
        <span
          title={`Generation language: ${language}`}
          className="flex-shrink-0 text-[9px] font-bold tracking-widest uppercase bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] px-1.5 py-0.5 rounded"
        >
          {language}
        </span>
      )}

      {/* Scheduled time, when set */}
      {(item.publish_at || item.scheduled) && (
        <span
          className="flex-shrink-0 flex items-center gap-1 text-[10px] font-medium text-[#7C3AED] bg-[#F5F3FF] border border-[#DDD6FE] px-1.5 py-0.5 rounded-sm"
          title={item.publish_at ? `YouTube publication scheduled for ${new Date(item.publish_at).toLocaleString()}` : `Eligible from ${new Date(item.scheduled!).toLocaleString()}`}
        >
          <CalendarClock size={9} strokeWidth={2} />
          {item.publish_at ? `Publish ${formatScheduled(item.publish_at)}` : formatScheduled(item.scheduled!)}
        </span>
      )}

      {/* Channel badge — display name, slug on hover */}
      {item.channel_slug && (
        <span
          title={channelUnknown
            ? `Unknown channel slug "${item.channel_slug}" — it is not in your channel list`
            : item.channel_slug}
          className={[
            'flex-shrink-0 text-[10px] font-medium border px-2 py-0.5 rounded-sm',
            channelUnknown
              ? 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]'
              : 'text-[#525252] bg-[#F5F5F5] border-[#E5E5E5]',
          ].join(' ')}
        >
          {channelUnknown ? `${channelLabel} (unknown)` : channelLabel}
        </span>
      )}

      {/* Actions - visible on hover */}
      {!selectable && (
      <div className="flex-shrink-0 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
        {!isShort && <button onClick={() => onEditCompanion(item)} title="Edit video generation settings" aria-label="Edit video generation settings"
          className="w-7 h-7 flex items-center justify-center rounded text-[#525252] bg-[#F5F5F5] hover:bg-[#E5E5E5] border border-[#E5E5E5]">
          <Settings2 size={12} />
        </button>}
        <button
          onClick={() => onSchedule(item)}
          title="Add to calendar (choose date and time)"
          className="w-7 h-7 flex items-center justify-center rounded text-[#525252] bg-[#F5F5F5] hover:bg-[#E5E5E5] border border-[#E5E5E5] transition-colors"
        >
          <CalendarClock size={11} strokeWidth={1.5} />
        </button>
        <button
          onClick={() => onRunNow(item)}
          disabled={!!isRunning || !!item.publish_at}
          title={item.publish_at ? 'Change or remove the exact publication time in Calendar' : 'Run now'}
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#0A0A0A] bg-[#F5F5F5] hover:bg-[#E5E5E5] border border-[#E5E5E5] transition-colors disabled:opacity-40"
        >
          {isRunning ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin" /> : <Play size={11} strokeWidth={1.5} />}
          Run
        </button>
        <button
          onClick={() => onRemove(item.id)}
          disabled={!!isRemoving}
          title="Remove from queue"
          className="p-1 rounded text-[#A3A3A3] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors disabled:opacity-40"
        >
          {isRemoving
            ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
            : <Trash2 size={13} strokeWidth={1.5} />
          }
        </button>
      </div>
      )}
    </div>
  )
}

// ─── Add topic form ───────────────────────────────────────────────────────────

function AddTopicForm({
  onAdd,
  channels,
  onCancel,
  defaultChannelSlug,
}: {
  onAdd: (topic: string, channelSlug?: string, contentType?: string, scheduledDate?: string, companion?: CompanionOptions) => void
  channels: Array<{ slug: string; name?: string; is_default?: boolean }>
  onCancel: () => void
  defaultChannelSlug?: string
}) {
  const [topic, setTopic] = useState('')
  const [channelSlug, setChannelSlug] = useState(defaultChannelSlug ?? '')
  const defaults = useQueueChannelDefaults(channelSlug || channels.find(channel => channel.is_default)?.slug || (channels.length === 1 ? channels[0].slug : undefined))
  const [formatOverride, setContentType] = useState<'video' | 'shorts' | undefined>()
  const contentType = formatOverride ?? (defaults?.default_format === 'short' ? 'shorts' : 'video')
  const [companion, setCompanion] = useState<CompanionOptions>({})
  const [scheduledDate, setScheduledDate] = useState('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!topic.trim()) return
    onAdd(topic.trim(), channelSlug || undefined, contentType, scheduledDate || undefined, contentType === 'video' ? companion : undefined)
  }

  return (
    <form onSubmit={handleSubmit} className="px-4 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] space-y-2">
      {/* Content type toggle */}
      <div className="flex items-center gap-1 p-0.5 bg-[#F5F5F5] rounded w-fit">
        {(['video', 'shorts'] as const).map((ct) => (
          <button
            key={ct}
            type="button"
            onClick={() => setContentType(ct)}
            className={`flex items-center gap-1.5 h-6 px-2.5 text-[11px] font-medium rounded transition-colors ${
              contentType === ct
                ? 'bg-white text-[#0A0A0A] shadow-sm'
                : 'text-[#A3A3A3] hover:text-[#525252]'
            }`}
          >
            {ct === 'shorts'
              ? <Clapperboard size={10} strokeWidth={1.5} />
              : <Film size={10} strokeWidth={1.5} />
            }
            {ct === 'shorts' ? 'Short' : 'Video'}
          </button>
        ))}
      </div>

      {contentType === 'video' && <CompanionFields value={companion} onChange={setCompanion} defaults={defaults} />}
      {/* Topic + channel row */}
      <div className="flex items-center gap-2">
        <input
          autoFocus
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={contentType === 'shorts' ? 'Short idea or hook...' : 'Topic or video title...'}
          className="flex-1 h-8 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#A3A3A3]"
        />
        {channels.length > 1 && (
          <select
            aria-label="Channel for new topic"
            value={channelSlug}
            onChange={(e) => setChannelSlug(e.target.value)}
            className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors text-[#525252]"
          >
            <option value="">Default channel</option>
            {channels.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name || c.slug}
              </option>
            ))}
          </select>
        )}
        <button
          type="submit"
          disabled={!topic.trim()}
          className="h-8 px-3 text-[12px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors disabled:opacity-40"
        >
          Add
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-8 w-8 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors rounded"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>

      {/* Schedule (optional) */}
      <div className="flex items-center gap-2">
        <CalendarClock size={12} strokeWidth={1.5} className="text-[#A3A3A3]" />
        <input
          type="datetime-local"
          value={scheduledDate}
          onChange={(e) => setScheduledDate(e.target.value)}
          className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]"
        />
        {scheduledDate && (
          <button
            type="button"
            onClick={() => setScheduledDate('')}
            className="text-[11px] text-[#A3A3A3] hover:text-[#0A0A0A] transition-colors"
          >
            Clear
          </button>
        )}
        <span className="text-[10px] text-[#A3A3A3]">Optional — the topic stays queued and runs at this time.</span>
      </div>
    </form>
  )
}

// ─── Bulk add modal ───────────────────────────────────────────────────────────

function BulkAddModal({
  onAdd,
  channels,
  onClose,
  defaultChannelSlug,
}: {
  onAdd: (topics: string[], channelSlug?: string, contentType?: string, companion?: CompanionOptions) => Promise<void>
  channels: Array<{ slug: string; name?: string; is_default?: boolean }>
  onClose: () => void
  defaultChannelSlug?: string
}) {
  const [text, setText] = useState('')
  const [channelSlug, setChannelSlug] = useState(defaultChannelSlug ?? '')
  const defaults = useQueueChannelDefaults(channelSlug || channels.find(channel => channel.is_default)?.slug || (channels.length === 1 ? channels[0].slug : undefined))
  const [formatOverride, setContentType] = useState<'video' | 'shorts' | undefined>()
  const contentType = formatOverride ?? (defaults?.default_format === 'short' ? 'shorts' : 'video')
  const [companion, setCompanion] = useState<CompanionOptions>({})
  const [busy, setBusy] = useState(false)
  const dialogRef = useDialog(onClose)

  const topics = text.split('\n').map(t => t.trim()).filter(Boolean)

  const handle = async () => {
    if (!topics.length) return
    setBusy(true)
    try {
      await onAdd(topics.slice(0, 50), channelSlug || undefined, contentType, contentType === 'video' ? companion : undefined)
      onClose()
    } catch {
      return
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Bulk add topics"
    >
      <div ref={dialogRef} tabIndex={-1} className="bg-white rounded-xl border border-[#E5E5E5] w-full max-w-md p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-[15px] font-semibold text-[#0A0A0A]">Bulk Add Topics</h3>
          <button aria-label="Close bulk add topics" onClick={onClose} className="text-[#737373] hover:text-[#0A0A0A] transition-colors">
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {/* Content type */}
        <div className="mb-4">
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Content type</label>
          <div className="flex items-center gap-1 p-0.5 bg-[#F5F5F5] rounded w-fit">
            {(['video', 'shorts'] as const).map((ct) => (
              <button
                key={ct}
                onClick={() => setContentType(ct)}
                className={`flex items-center gap-1.5 h-7 px-3 text-[12px] font-medium rounded transition-colors ${
                  contentType === ct
                    ? 'bg-white text-[#0A0A0A] shadow-sm'
                    : 'text-[#A3A3A3] hover:text-[#525252]'
                }`}
              >
                {ct === 'shorts'
                  ? <Clapperboard size={11} strokeWidth={1.5} />
                  : <Film size={11} strokeWidth={1.5} />
                }
                {ct === 'shorts' ? 'Shorts' : 'Videos'}
              </button>
            ))}
          </div>
        </div>

        {contentType === 'video' && <div className="mb-4"><CompanionFields value={companion} onChange={setCompanion} defaults={defaults} /></div>}
        {/* Textarea */}
        <div className="mb-4">
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">
            Topics <span className="normal-case font-normal">(one per line, max 50)</span>
          </label>
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder={contentType === 'shorts'
              ? 'Morning routine in 60 seconds\nBest productivity hacks\nHow to meditate daily\n...'
              : 'Why AI will change the world\nTop 10 productivity tips\nHow to invest in 2026\n...'}
            className="w-full px-3 py-2 text-[13px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4] resize-none font-mono"
          />
          {topics.length > 0 && (
            <p className="mt-1 text-[11px] text-[#A3A3A3]">
              {topics.length} topic{topics.length !== 1 ? 's' : ''} detected
              {topics.length > 50 && <span className="text-[#B45309] ml-1">· first 50 will be added</span>}
            </p>
          )}
        </div>

        {/* Channel */}
        {channels.length > 1 && (
          <div className="mb-5">
            <label htmlFor="bulk-add-channel" className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Channel</label>
            <select
              id="bulk-add-channel"
              aria-label="Channel for bulk topics"
              value={channelSlug}
              onChange={(e) => setChannelSlug(e.target.value)}
              className="w-full h-8 px-3 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors text-[#525252]"
            >
              <option value="">Default channel</option>
              {channels.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name || c.slug}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 h-9 text-[12px] font-medium rounded border border-[#E5E5E5] text-[#525252] hover:bg-[#F5F5F5] transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handle}
            disabled={busy || !topics.length}
            className="flex-1 h-9 text-[12px] font-medium rounded bg-[#0A0A0A] text-white hover:bg-[#262626] transition-colors disabled:opacity-40 flex items-center justify-center gap-1.5"
          >
            {busy
              ? <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
              : <><AlignLeft size={12} strokeWidth={1.5} /> Add {Math.min(topics.length, 50) || ''} topics</>
            }
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

// Stable empty-array reference - using an inline `[]` default in the `useQuery`
// destructure below creates a NEW array on every render whenever `data` is
// undefined, which changes identity every render. Combined with the
// `useEffect(..., [rawQueue])` further down, that caused an infinite
// render loop ("Maximum update depth exceeded") on this page.
const EMPTY_QUEUE: QueueItem[] = []
const PAGE_SIZE = 100

export default function QueuePage() {
  const navigate = useNavigate()
  const toast = useToast()

  const { data: rawChannels = [] } = useChannels()
  const channels = rawChannels as Array<{ slug: string; name?: string; is_default?: boolean }>

  // Per-channel filter - '' means all channels
  const [filterSlug, setFilterSlug] = useState<string>('')
  const [page, setPage] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const { data: queuePage, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['queue', 'page', filterSlug, search, page],
    queryFn: () => queueApi.page({ channelSlug: filterSlug || undefined, q: search || undefined, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    staleTime: 15_000,
  })
  const rawQueue = queuePage?.items ?? EMPTY_QUEUE
  const total = queuePage?.total ?? 0
  const addMutation    = useQueueAdd()
  const removeMutation = useQueueRemove()
  const reorderMutation = useQueueReorder()
  const queryClient = useQueryClient()

  // Local copy for optimistic reorder
  const [items, setItems] = useState<QueueItem[]>([])
  const [showAddForm, setShowAddForm]   = useState(false)
  const [showBulkModal, setShowBulkModal] = useState(false)
  const [view, setView] = useState<'queue' | 'history'>('queue')
  const [showAiModal, setShowAiModal] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [removingBulk, setRemovingBulk] = useState(false)
  const bulkButtonRef = useRef<HTMLButtonElement>(null)
  const closeBulkModal = () => {
    setShowBulkModal(false)
    window.setTimeout(() => bulkButtonRef.current?.focus(), 0)
  }
  const emptyStateOpen = !isLoading && items.length === 0 && !showAddForm && view === 'queue' && !search && page === 0
  const [flashing, setFlashing] = useState<Set<number>>(new Set())
  const prevCountRef = useRef(0)
  const [removingId, setRemovingId]     = useState<number | null>(null)
  const [runningId, setRunningId]       = useState<number | null>(null)
  // "Add to calendar" draft: which row is open, and the datetime-local value in the user's zone.
  const [scheduling, setScheduling]     = useState<{ id: number; value: string } | null>(null)
  const [savingSchedule, setSavingSchedule] = useState(false)
  const [editingCompanionId, setEditingCompanionId] = useState<number | null>(null)

  // Sync server data into local state
  useEffect(() => {
    setItems(rawQueue as QueueItem[])
  }, [rawQueue])

  useEffect(() => {
    if (queuePage && page > 0 && page * PAGE_SIZE >= total) {
      setPage(Math.max(0, Math.ceil(total / PAGE_SIZE) - 1))
    }
  }, [queuePage, page, total])

  const changePage = (next: number) => {
    setSelectedIds(new Set())
    setSelectionMode(false)
    prevCountRef.current = 0
    setFlashing(new Set())
    setPage(next)
  }

  // Flash rows that were just appended so the creator sees where they landed (at the end),
  // and scroll the last one into view.
  useEffect(() => {
    const prev = prevCountRef.current
    prevCountRef.current = items.length
    if (items.length <= prev || prev <= 0) return
    const ids = items.slice(-(items.length - prev)).map((i) => i.id)
    setFlashing(new Set(ids))
    const raf = requestAnimationFrame(() => {
      const rows = document.querySelectorAll<HTMLElement>('[data-flash="true"]')
      rows[rows.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
    const t = setTimeout(() => setFlashing(new Set()), 1600)
    return () => { cancelAnimationFrame(raf); clearTimeout(t) }
  }, [items])

  // DnD sensors
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIdx = items.findIndex((i) => i.id === active.id)
    const newIdx = items.findIndex((i) => i.id === over.id)
    const reordered = arrayMove(items, oldIdx, newIdx)
    setItems(reordered) // optimistic
    reorderMutation.mutate(
      { ids: reordered.map((i) => i.id), preservePositions: true },
      { onError: (error) => {
        toast.error(apiErrorMessage(error, 'Could not reorder queue'))
        queryClient.invalidateQueries({ queryKey: ['queue'], exact: false })
      } },
    )
  }

  const handleRemove = async (id: number) => {
    setRemovingId(id)
    try {
      await removeMutation.mutateAsync(id)
      toast.success('Topic removed from queue')
    } catch {
      toast.error('Failed to remove topic')
    } finally {
      setRemovingId(null)
    }
  }

  const toggleSelectionMode = () => {
    setSelectionMode((m) => {
      if (m) setSelectedIds(new Set())
      return !m
    })
  }

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAll = () => setSelectedIds(new Set(items.map((i) => i.id)))

  const handleBulkRemove = async () => {
    if (!selectedIds.size) return
    const ids = [...selectedIds]
    setRemovingBulk(true)
    let removed = 0
    for (const id of ids) {
      try {
        await removeMutation.mutateAsync(id)
        removed++
      } catch {
        // keep going through the rest
      }
    }
    setRemovingBulk(false)
    setSelectedIds(new Set())
    setSelectionMode(false)
    if (removed) toast.success(`${removed} topic${removed !== 1 ? 's' : ''} removed`)
    else toast.error('Nothing was removed')
  }

  const handleAdd = async (topic: string, channelSlug?: string, contentType?: string, scheduledDate?: string, companion?: CompanionOptions) => {
    try {
      const payload = contentType ? { content_type: contentType, ...companion } : undefined
      const res = await addMutation.mutateAsync({
        topic,
        channelSlug: channelSlug || filterSlug || undefined,
        contentType,
        payload,
        scheduledDate: scheduledDate ? new Date(scheduledDate).toISOString() : undefined,
      })
      setShowAddForm(false)
      if (res?.duplicate) {
        toast.info(
          res.existing_status === 'in_queue'
            ? `"${topic}" is already in the queue`
            : res.existing_status === 'failed'
              ? `"${topic}" previously failed — retry it from History with its original configuration`
            : `"${topic}" was already produced — use History → Re-add to run it again`,
          5000,
        )
      } else {
        milestone('queue_topic_added')
        toast.success(`"${topic}" added to the end of the queue`)
      }
    } catch {
      toast.error('Failed to add topic')
    }
  }

  const handleBulkAdd = async (topics: string[], channelSlug?: string, contentType?: string, companion?: CompanionOptions) => {
    try {
      const res = await queueApi.bulkAdd(
        topics,
        channelSlug || filterSlug || undefined,
        contentType,
        contentType ? { content_type: contentType, ...companion } : undefined,
      )
      const added = Number(res?.added ?? 0)
      if (added > 0) milestone('queue_topic_added')
      const skipped = Number(res?.skipped ?? 0)
      queryClient.invalidateQueries({ queryKey: ['queue'], exact: false })
      if (added && skipped) {
        toast.info(`${added} added · ${skipped} skipped as duplicates`)
      } else if (added) {
        toast.success(`${added} topic${added !== 1 ? 's' : ''} added to the end of the queue`)
      } else if (skipped) {
        toast.info(`${skipped} topic${skipped !== 1 ? 's' : ''} were duplicates, so nothing was added`)
      } else {
        toast.error('No topics added')
      }
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to add topics'))
      throw err
    }
  }

  const handleRunNow = async (item: QueueItem) => {
    setRunningId(item.id)
    try {
      // Dequeue-and-run through the scheduler, NOT the pipeline endpoints directly.
      // The scheduler claims THIS row, routes a Short to the vertical-Short worker (not the
      // animated Kling pipeline) and a video to the long-form pipeline, then marks the row
      // done/failed. Calling `/api/shorts/pipeline/run` / `/api/pipeline/run` here rendered
      // the video but never touched the queue, so the row stayed pending forever — which is
      // what made "Run" look broken for Shorts.
      const started = await schedulerApi.runNext(item.channel_slug || undefined, item.id)
      milestone('queue_run_requested')
      toast.success(started?.topic ? `Running: ${started.topic}` : 'Run started')
      // Drop the claimed row from the list immediately instead of waiting for a refetch.
      setItems((prev) => prev.filter((i) => i.id !== item.id))
      queryClient.invalidateQueries({ queryKey: ['queue'], exact: false })
      if (started?.job_id) {
        navigate(`/app/jobs/${started.job_id}`)
      } else {
        navigate('/app/jobs')
      }
    } catch (err: any) {
      // Report every failure, not just 402 — a 404 ("no longer pending") or 503 is real.
      toast.error(apiErrorMessage(err, 'Failed to start run'))
      queryClient.invalidateQueries({ queryKey: ['queue'], exact: false })
    } finally {
      setRunningId(null)
    }
  }

  const handleRunNext = () => {
    const next = items.find(item => !item.publish_at)
    if (next) handleRunNow(next)
    else toast.info('All topics have exact publication times. Manage them in Calendar.')
  }

  // ── Add to calendar ─────────────────────────────────────────────────────
  const openScheduler = (item: QueueItem) => {
    setScheduling({
      id: item.id,
      // Default to today at the same wall-clock time as now, rounded up to the next half hour.
      value: toLocalInput(item.publish_at || item.scheduled) || (() => {
        const d = new Date()
        d.setMinutes(d.getMinutes() + (30 - (d.getMinutes() % 30)), 0, 0)
        return toLocalInput(d.toISOString())
      })(),
    })
  }

  const saveScheduled = async (iso: string | null) => {
    if (!scheduling) return
    setSavingSchedule(true)
    try {
      await calendarApi.updateScheduled(scheduling.id, iso)
      toast.success(iso ? 'Added to your calendar' : 'Removed from the calendar')
      setScheduling(null)
      await refetch()
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not update the schedule'))
    } finally {
      setSavingSchedule(false)
    }
  }

  // ── Error state ──────────────────────────────────────────────────────────────
  // Must be checked before the empty-state fallback below - otherwise a failed
  // fetch silently renders "Queue is empty", misleading the user into thinking
  // they have no pending topics when the real issue is a network/server error.
  if (isError && !isLoading) {
    return (
      <div className="app-page">
        <h1 className="app-page-title mb-6">Queue</h1>
        <div className="border border-[#E5E5E5] rounded-lg bg-white py-16 flex flex-col items-center gap-3">
          <ListOrdered size={28} strokeWidth={1} className="text-[#DC2626]" />
          <p className="text-[14px] font-medium text-[#525252]">Couldn't load the queue</p>
          <p className="text-[12px] text-[#A3A3A3]">{apiErrorMessage(error, "Check your connection and try again.")}</p>
          <button
            onClick={() => refetch()}
            className="mt-2 text-[12px] font-medium text-[#0A0A0A] underline underline-offset-2 hover:text-[#525252] transition-colors"
          >
            Retry
          </button>
        </div>
      </div>
    )
  }

  // ── Empty state ──────────────────────────────────────────────────────────────
  if (emptyStateOpen) {
    return (
      <div className="app-page">
        <div className="app-page-header">
          <div>
            <h1 className="app-page-title">Queue</h1>
            <p className="app-page-description">Plan, prioritize, and publish your next batch of content.</p>
          </div>
          <div className="app-actions">
            {channels.length > 1 && (
              <select
                aria-label="Filter queue by channel"
                value={filterSlug}
                onChange={(e) => { setFilterSlug(e.target.value); changePage(0) }}
                className="h-8 pl-3 pr-7 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors text-[#525252] appearance-none"
              >
                <option value="">All channels</option>
                {channels.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name || c.slug}
                  </option>
                ))}
              </select>
            )}
            <button
              disabled
              aria-hidden="true"
              tabIndex={-1}
              className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium rounded border border-[#E5E5E5] text-[#525252] opacity-0 pointer-events-none"
            >
              <ListChecks size={13} strokeWidth={1.5} /> Select
            </button>
            <button
              ref={bulkButtonRef}
              onClick={() => setShowBulkModal(true)}
              className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium border border-[#E5E5E5] text-[#525252] rounded hover:bg-[#F5F5F5] transition-colors"
            >
              <AlignLeft size={13} strokeWidth={1.5} /> Bulk Add
            </button>
            <button
              onClick={() => setShowAiModal(true)}
              className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium border border-[#E5E5E5] text-[#525252] rounded hover:bg-[#F5F5F5] transition-colors"
            >
              <Sparkles size={13} strokeWidth={1.5} /> AI Ideas
            </button>
            <button
              onClick={() => { milestone('queue_form_opened'); setShowAddForm(true) }}
              className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors"
            >
              <Plus size={13} strokeWidth={1.5} /> Add Topic
            </button>
          </div>
        </div>

        <div className="border border-[#E5E5E5] rounded-lg bg-white">
          {showAddForm && (
            <AddTopicForm
              onAdd={handleAdd}
              channels={channels}
              onCancel={() => setShowAddForm(false)}
              defaultChannelSlug={filterSlug || undefined}
            />
          )}
          <div className="py-16 flex flex-col items-center gap-3">
            <ListOrdered size={28} strokeWidth={1} className="text-[#D4D4D4]" />
            <p className="text-[14px] font-medium text-[#525252]">Queue is empty</p>
            <p className="text-[12px] text-[#A3A3A3]">Add topics here and run them one by one, or set up the scheduler to run automatically.</p>
            <button
              onClick={() => { milestone('queue_form_opened'); setShowAddForm(true) }}
              className="mt-2 text-[12px] font-medium text-[#0A0A0A] underline underline-offset-2 hover:text-[#525252] transition-colors"
            >
              Add your first topic →
            </button>
            <button
              onClick={() => setView('history')}
              className="mt-1 text-[12px] font-medium text-[#A3A3A3] underline underline-offset-2 hover:text-[#525252] transition-colors"
            >
              View history →
            </button>
          </div>
        </div>

        {showBulkModal && (
          <BulkAddModal
            onAdd={handleBulkAdd}
            channels={channels}
            onClose={closeBulkModal}
            defaultChannelSlug={filterSlug || undefined}
          />
        )}
      </div>
    )
  }

  // ── Loading ──────────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="app-page">
        {/* The title is real, not a skeleton: it must be present from the first paint,
            so the page is never a nameless grey block (and an "is the page up?" check
            cannot race the data fetch). */}
        <div className="mb-6">
          <h1 className="app-page-title">Queue</h1>
          <div className="h-4 w-52 bg-[#F5F5F5] rounded animate-pulse mt-1.5" />
        </div>
        <div className="border border-[#E5E5E5] rounded-lg overflow-hidden">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-11 border-b border-[#E5E5E5] bg-white px-4 flex items-center gap-3 last:border-b-0">
              <div className="w-3.5 h-3.5 bg-[#F5F5F5] rounded animate-pulse" />
              <div className="w-5 h-3 bg-[#F5F5F5] rounded animate-pulse" />
              <div className="flex-1 h-3 bg-[#F5F5F5] rounded animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  // ── Main view ────────────────────────────────────────────────────────────────
  const videoCount  = items.filter(i => !isShortItem(i)).length
  const shortsCount = items.filter(i => isShortItem(i)).length

  return (
    <div className="app-page">
      {/* Header */}
      <div className="app-page-header">
        <div>
          <h1 className="app-page-title">Queue</h1>
          <p className="app-page-description">
            <span>{total} topic{total !== 1 ? 's' : ''} · This page: </span>
            {videoCount > 0 && <span>{videoCount} video{videoCount !== 1 ? 's' : ''}</span>}
            {videoCount > 0 && shortsCount > 0 && <span className="mx-1 text-[#D4D4D4]">·</span>}
            {shortsCount > 0 && <span>{shortsCount} short{shortsCount !== 1 ? 's' : ''}</span>}
            {filterSlug && <span className="ml-1 text-[#A3A3A3]">in <span className="text-[#525252] font-medium">{filterSlug}</span></span>}
          </p>
        </div>
          <div className="app-actions">
            {channels.length > 1 && (
              <select
                aria-label="Filter queue by channel"
                value={filterSlug}
                onChange={(e) => { setFilterSlug(e.target.value); changePage(0) }}
                className="h-8 pl-3 pr-7 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors text-[#525252] appearance-none"
              >
                <option value="">All channels</option>
                {channels.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name || c.slug}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={toggleSelectionMode}
              className={`flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium rounded transition-colors ${
                selectionMode
                  ? 'bg-[#0A0A0A] text-white hover:bg-[#262626]'
                  : 'border border-[#E5E5E5] text-[#525252] hover:bg-[#F5F5F5]'
              }`}
            >
              {selectionMode ? <X size={13} strokeWidth={1.5} /> : <ListChecks size={13} strokeWidth={1.5} />}
              {selectionMode ? 'Cancel' : 'Select'}
            </button>
            <button
              ref={bulkButtonRef}
              onClick={() => setShowBulkModal(true)}
              className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium border border-[#E5E5E5] text-[#525252] rounded hover:bg-[#F5F5F5] transition-colors"
            >
              <AlignLeft size={13} strokeWidth={1.5} /> Bulk Add
            </button>
            <button
              onClick={() => setShowAiModal(true)}
              className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium border border-[#E5E5E5] text-[#525252] rounded hover:bg-[#F5F5F5] transition-colors"
            >
              <Sparkles size={13} strokeWidth={1.5} /> AI Ideas
            </button>
            <button
              onClick={() => { milestone('queue_form_opened'); setShowAddForm(true) }}
              className="flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] transition-colors"
            >
              <Plus size={13} strokeWidth={1.5} /> Add Topic
            </button>
          </div>
        </div>

        {view === 'queue' && (
          <form className="flex gap-2 mb-4" onSubmit={(event) => {
            event.preventDefault()
            setSearch(searchInput.trim())
            changePage(0)
          }}>
            <input aria-label="Search queue topics" value={searchInput} onChange={(event) => setSearchInput(event.target.value)}
              maxLength={200} placeholder="Search queue topics" className="h-8 px-3 text-xs border border-[#E5E5E5] rounded" />
            <button type="submit" className="h-8 px-3 text-xs border border-[#E5E5E5] rounded">Search</button>
            {search && <button type="button" className="h-8 px-3 text-xs" onClick={() => {
              setSearchInput(''); setSearch(''); changePage(0)
            }}>Clear search</button>}
          </form>
        )}

      {/* Queue / History tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#ECECEA] rounded-lg w-fit mb-4">
        <button
          onClick={() => setView('queue')}
          className={`flex items-center gap-1.5 h-7 px-3 text-[12px] font-medium rounded transition-colors ${view === 'queue' ? 'bg-white text-[#0A0A0A] shadow-sm' : 'text-[#A3A3A3] hover:text-[#525252]'}`}
        >
          <ListOrdered size={12} strokeWidth={1.5} /> Queue
        </button>
        <button
          onClick={() => setView('history')}
          className={`flex items-center gap-1.5 h-7 px-3 text-[12px] font-medium rounded transition-colors ${view === 'history' ? 'bg-white text-[#0A0A0A] shadow-sm' : 'text-[#A3A3A3] hover:text-[#525252]'}`}
        >
          <History size={12} strokeWidth={1.5} /> History
        </button>
      </div>

      {/* Bulk selection bar */}
      {view === 'queue' && selectionMode && items.length > 0 && (
        <div className="flex items-center justify-between px-3 py-2 mb-4 bg-[#0A0A0A] text-white rounded-lg">
          <span className="text-[12px] font-medium">{selectedIds.size} selected</span>
          <div className="flex items-center gap-2">
            <button
              onClick={selectAll}
              className="h-7 px-2.5 text-[11px] font-medium text-white/80 hover:text-white transition-colors"
            >
              Select all on page
            </button>
            <button
              onClick={toggleSelectionMode}
              className="h-7 px-2.5 text-[11px] font-medium text-white/80 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleBulkRemove}
              disabled={removingBulk || selectedIds.size === 0}
              className="h-7 px-2.5 text-[11px] font-semibold bg-[#DC2626] text-white rounded hover:bg-[#B91C1C] disabled:opacity-50 flex items-center gap-1 transition-colors"
            >
              {removingBulk ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin" /> : <Trash2 size={11} strokeWidth={1.5} />}
              Delete selected
            </button>
          </div>
        </div>
      )}

      {/* Run Next banner */}
      {view === 'queue' && !selectionMode && !search && page === 0 && items.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-2.5 mb-4 bg-[#0A0A0A] text-white rounded-lg">
          <button
            onClick={handleRunNext}
            disabled={!!runningId}
            className="flex-shrink-0 flex items-center gap-1.5 h-7 px-3 text-[11px] font-semibold border border-white/30 rounded hover:bg-white/10 transition-colors disabled:opacity-50"
          >
            {runningId === items[0]?.id
              ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin" />
              : <Play size={11} strokeWidth={1.5} />
            }
            Run Next
          </button>
          <span className="text-[12px] text-white/60 truncate">
            Next: <span className="text-white font-medium">{items[0]?.topic}</span>
            {isShortItem(items[0]) && (
              <span className="ml-2 text-[9px] font-bold tracking-widest text-amber-400">SHORT</span>
            )}
          </span>
        </div>
      )}

      {/* Queue list */}
      {view === 'queue' && (
      <div className="border border-[#E5E5E5] rounded-lg overflow-hidden bg-white">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            {items.map((item, index) => (
              <React.Fragment key={item.id}>
                <QueueRow
                  item={item}
                  index={page * PAGE_SIZE + index}
                  channels={channels}
                  onRemove={handleRemove}
                  onRunNow={handleRunNow}
                  onSchedule={openScheduler}
                  onEditCompanion={item => setEditingCompanionId(item.id)}
                  removing={removingId}
                  runningId={runningId}
                  flash={flashing.has(item.id)}
                  selectable={selectionMode}
                  selected={selectedIds.has(item.id)}
                  onToggleSelect={toggleSelect}
                />

                {editingCompanionId === item.id && <CompanionEditor item={item} onClose={() => setEditingCompanionId(null)}
                  onSaved={() => { setEditingCompanionId(null); queryClient.invalidateQueries({queryKey: ['queue'], exact: false}) }} />}
                {/* Add-to-calendar editor, inline under the row */}
                {scheduling?.id === item.id && (
                  <div className="flex items-end gap-2 px-4 py-2.5 bg-[#FAFAFA] border-b border-[#E5E5E5]">
                    <div>
                      <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">
                        Runs at (your time)
                      </label>
                      <input
                        type="datetime-local"
                        value={scheduling.value}
                        onChange={(e) => setScheduling({ ...scheduling, value: e.target.value })}
                        className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]"
                      />
                    </div>
                    <button
                      onClick={() => saveScheduled(
                        scheduling.value ? new Date(scheduling.value).toISOString() : null)}
                      disabled={savingSchedule || !scheduling.value}
                      className="h-8 px-3 text-[11px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] disabled:opacity-40 flex items-center gap-1.5"
                    >
                      {savingSchedule && <Loader2 size={11} strokeWidth={1.5} className="animate-spin" />}
                      Save
                    </button>
                    <button
                      onClick={() => saveScheduled(null)}
                      disabled={savingSchedule || !item.scheduled}
                      title="Take this topic off the calendar"
                      className="h-8 px-3 text-[11px] font-medium text-[#525252] border border-[#E5E5E5] bg-white rounded hover:border-[#D4D4D4] disabled:opacity-40"
                    >
                      Clear
                    </button>
                    <button
                      onClick={() => setScheduling(null)}
                      className="h-8 px-2 text-[11px] text-[#A3A3A3] hover:text-[#0A0A0A]"
                    >
                      Cancel
                    </button>
                    <p className="text-[10px] text-[#A3A3A3] pb-1.5">
                      It stays queued and runs at this time once your scheduler slot is reached.
                    </p>
                  </div>
                )}
              </React.Fragment>
            ))}
          </SortableContext>
        </DndContext>

        {/* Add form inline at bottom */}
        {showAddForm && (
          <AddTopicForm
            onAdd={handleAdd}
            channels={channels}
            onCancel={() => setShowAddForm(false)}
            defaultChannelSlug={filterSlug || undefined}
          />
        )}
      </div>
      )}

      {view === 'queue' && (
        <div className="flex items-center gap-3 mt-3 text-xs">
          <span>{total === 0 ? 'No matching topics' : `Showing ${page * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE + items.length, total)} of ${total}`}</span>
          <button disabled={page === 0} onClick={() => changePage(page - 1)} className="border rounded px-2 py-1 disabled:opacity-40">Previous</button>
          <button disabled={(page + 1) * PAGE_SIZE >= total} onClick={() => changePage(page + 1)} className="border rounded px-2 py-1 disabled:opacity-40">Next</button>
        </div>
      )}

      {/* History tab */}
      {view === 'history' && (
        <HistoryPanel channels={channels} defaultChannelSlug={filterSlug || undefined} />
      )}

      {/* Hint */}
      {view === 'queue' && (
        <p className="text-[11px] text-[#A3A3A3] mt-3">
          New topics are added to the end of the queue · Drag rows to reorder within this page · Run to start now
        </p>
      )}

      {showAiModal && (
        <AIIdeasModal
          channels={channels}
          defaultChannelSlug={filterSlug || undefined}
          onClose={() => setShowAiModal(false)}
        />
      )}

      {showBulkModal && (
        <BulkAddModal
          onAdd={handleBulkAdd}
          channels={channels}
          onClose={closeBulkModal}
          defaultChannelSlug={filterSlug || undefined}
        />
      )}
    </div>
  )
}
