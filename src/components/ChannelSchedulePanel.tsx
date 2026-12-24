import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useFreePlan } from '@hooks/useFreePlan'
import { Link } from 'react-router-dom'
import { analyticsApi, schedulerApi, type ScheduleConfig } from '@api/services'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'
import { upgradeHref } from '@lib/planBlock'
import { useAuthStore } from '@store/auth'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const MODES = {
  inherit: 'Account default (shared)',
  custom: 'Custom schedule',
  continuous: 'Continuous',
  paused: 'Paused',
}
const CONTROL = 'border border-[#E5E5E5] rounded px-2.5 py-2 text-sm bg-white w-full'
const BUTTON =
  'px-3 py-2 rounded border border-[#E5E5E5] text-xs font-medium hover:bg-[#F5F5F5] disabled:opacity-40'
function zones() {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  return Array.from(
    new Set([
      'UTC',
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      'Asia/Kolkata',
      'Asia/Karachi',
      'Europe/Stockholm',
      'Europe/London',
      ...(intl.supportedValuesOf?.('timeZone') || []),
    ]),
  ).sort()
}
function formatTime(value?: string | null, tz?: string) {
  if (!value) return '—'
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(tz ? { timeZone: tz, timeZoneName: 'short' } : {}),
  })
}

export function ScheduleEditor({ channelSlug, title }: { channelSlug?: string; title: string }) {
  const toast = useToast(),
    client = useQueryClient()
  const ownerId = useAuthStore((state) => state.user?.id)
  const query = useQuery({
    queryKey: ['schedule', ownerId, channelSlug || 'account'],
    queryFn: () => schedulerApi.getSchedule(channelSlug),
    enabled: !!ownerId,
    refetchOnWindowFocus: false,
  })
  const [form, setForm] = useState<ScheduleConfig | null>(null)
  const [suggestions, setSuggestions] = useState<any>(null)
  useEffect(() => {
    if (query.data)
      setForm({
        ...query.data.schedule,
        mode: query.data.schedule.mode || (query.data.schedule.enabled ? 'custom' : 'continuous'),
      })
  }, [query.data])
  const save = useMutation({
    mutationFn: () =>
      schedulerApi.saveSchedule(
        { ...form!, enabled: form!.mode === 'custom', time: form!.times[0] },
        channelSlug,
      ),
    onSuccess: () => {
      toast.success('Schedule saved')
      client.invalidateQueries({ queryKey: ['schedule'] })
      client.invalidateQueries({ queryKey: ['channel-schedules'] })
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Schedule could not be saved')),
  })
  const suggest = useMutation({
    mutationFn: () => analyticsApi.bestTimes(channelSlug),
    onSuccess: setSuggestions,
    onError: (e) => toast.error(apiErrorMessage(e, 'Could not load publishing analytics')),
  })
  const free = useFreePlan()
  if (free) return <p className="text-sm p-4">
    Free includes one scheduled post. Choose Exact YouTube publish in <Link className="underline" to="/app/calendar">Calendar</Link>.
    Normal render credits apply. <Link className="underline" to={upgradeHref('starter')}>Compare Creator for recurring schedules</Link>.
  </p>
  if (query.isError)
    return (
      <p role="alert" className="text-sm text-red-600">
        Could not load schedule.{' '}
        <button onClick={() => query.refetch()} className="underline">
          Retry
        </button>
      </p>
    )
  if (!query.data || !form) return <p className="text-sm text-[#737373] p-4">Loading schedule…</p>
  const update = (patch: Partial<ScheduleConfig>) => setForm((f) => (f ? { ...f, ...patch } : f))
  const custom = form.mode === 'custom',
    inherit = form.mode === 'inherit'
  return (
    <section className="bg-white border border-[#E5E5E5] rounded-lg p-4 space-y-4">
      <div className="flex justify-between gap-3 items-center">
        <h3 className="font-semibold text-sm">{title}</h3>
        <span className="text-xs text-[#737373]">
          {query.data?.daily_limit_reached
            ? 'Daily limit reached'
            : `Next run ${formatTime(query.data?.next_run_at, query.data?.effective_schedule?.timezone)}`}
        </span>
      </div>
      {!channelSlug && (
        <label className="flex items-center justify-between gap-3 text-sm border-b pb-3">
          <span>
            <b>Pause all automatic runs</b>
            <span className="block text-xs text-[#737373]">
              Applies to every channel's queue. Manual Run Next remains available.
            </span>
          </span>
          <input
            type="checkbox"
            checked={!!form.master_paused}
            onChange={(e) => update({ master_paused: e.target.checked })}
          />
        </label>
      )}
      <label className="block text-xs font-medium">
        Scheduling mode
        <select
          className={CONTROL + ' mt-1'}
          value={form.mode}
          onChange={(e) => {
            const mode = e.target.value as ScheduleConfig['mode']
            update({
              mode,
              ...(mode !== 'custom' && form.publish_mode === 'scheduled' ? { publish_mode: 'auto' } : {}),
            })
          }}
        >
          {Object.entries(MODES)
            .filter(([mode]) => channelSlug || mode !== 'inherit')
            .map(([mode, label]) => (
              <option key={mode} value={mode}>
                {label}
              </option>
            ))}
        </select>
      </label>
      {inherit && (
        <p className="text-xs text-[#525252]">
          This channel shares the account's schedule and topic allowance. Choose Custom schedule for
          independent publishing slots.
        </p>
      )}
      {form.mode === 'continuous' && (
        <p className="text-xs text-[#525252]">Processes due topics whenever the scheduler has capacity.</p>
      )}
      {!inherit && form.mode !== 'paused' && (
        <label className="block text-xs font-medium">
          Timezone
          <select
            className={CONTROL + ' mt-1'}
            value={form.timezone}
            onChange={(e) => update({ timezone: e.target.value })}
          >
            {Array.from(new Set([form.timezone, ...zones()])).map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
      )}
      {custom && (
        <>
          <div>
            <p className="text-xs font-medium mb-2">Days</p>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((day) => (
                <button
                  key={day}
                  aria-pressed={form.days.includes(day)}
                  className={`${BUTTON} ${form.days.includes(day) ? 'bg-[#0A0A0A] text-white hover:bg-[#262626]' : ''}`}
                  onClick={() =>
                    update({
                      days: form.days.includes(day)
                        ? form.days.filter((d) => d !== day)
                        : [...form.days, day],
                    })
                  }
                >
                  {day[0].toUpperCase() + day.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-medium mb-2">
              {form.publish_mode === 'scheduled' ? 'Publishing times' : 'Generation times'}
            </p>
            <div className="flex flex-wrap gap-2">
              {form.times.map((time, i) => (
                <div key={i} className="flex gap-1">
                  <input
                    aria-label={`Time ${i + 1}`}
                    type="time"
                    value={time}
                    onChange={(e) =>
                      update({ times: form.times.map((t, j) => (i === j ? e.target.value : t)) })
                    }
                    className="border rounded px-2 py-1.5 text-sm"
                  />
                  {form.times.length > 1 && (
                    <button
                      className={BUTTON}
                      aria-label={`Remove time ${i + 1}`}
                      onClick={() => update({ times: form.times.filter((_, j) => j !== i) })}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {form.times.length < 6 && (
                <button className={BUTTON} onClick={() => update({ times: [...form.times, '18:00'] })}>
                  + Add time
                </button>
              )}
            </div>
          </div>
          <label className="block text-xs font-medium">
            Topics per slot
            <input
              type="number"
              min="1"
              max="10"
              className={CONTROL + ' mt-1'}
              value={form.per_run}
              onChange={(e) => update({ per_run: Number(e.target.value) })}
            />
          </label>
        </>
      )}
      {!inherit && form.mode !== 'paused' && (
        <>
          <label className="block text-xs font-medium">
            Publishing
            <select
              className={CONTROL + ' mt-1'}
              value={form.publish_mode || 'auto'}
              onChange={(e) => update({ publish_mode: e.target.value as ScheduleConfig['publish_mode'] })}
            >
              <option value="auto">Generate and publish automatically</option>
              <option value="review">Generate preview for approval</option>
              {custom && <option value="scheduled">Publish at scheduled time (YouTube)</option>}
            </select>
          </label>
          {form.publish_mode === 'scheduled' && (
            <label className="block text-xs font-medium">
              Start generation before publishing (minutes)
              <input
                type="number"
                min="15"
                max="1440"
                value={form.lead_minutes || 90}
                onChange={(e) => update({ lead_minutes: Number(e.target.value) })}
                className={CONTROL + ' mt-1'}
              />
              <span className="block text-xs font-normal text-[#737373] mt-1">
                If generation misses the time, the result stays ready for review.
              </span>
            </label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium">
              Daily topic limit (0 = unlimited)
              <input
                className={CONTROL + ' mt-1'}
                type="number"
                min="0"
                max="100"
                value={form.daily_limit || 0}
                onChange={(e) => update({ daily_limit: Number(e.target.value) })}
              />
            </label>
            <label className="text-xs font-medium">
              Daily recipe credit limit (0 = unlimited)
              <input
                className={CONTROL + ' mt-1'}
                type="number"
                min="0"
                value={form.daily_credit_limit || 0}
                onChange={(e) => update({ daily_credit_limit: Number(e.target.value) })}
              />
            </label>
          </div>
          <p className="text-xs text-[#737373]">
            Automatic runs also respect your account balance. The recipe limit is based on the configured
            generation recipe before rendering.
          </p>
        </>
      )}
      {channelSlug && (
        <div className="space-y-2">
          <button className={BUTTON} onClick={() => suggest.mutate()} disabled={suggest.isPending}>
            Suggest best schedule
          </button>
          {suggestions &&
            (suggestions.has_enough_data ? (
              <div className="border rounded p-3 text-xs space-y-2">
                <p>Historical publishing windows (UTC). Review before applying.</p>
                {suggestions.recommendations.slice(0, 3).map((r: any) => (
                  <div key={r.day + r.time_block} className="flex items-center justify-between gap-2">
                    <span>
                      {r.day}, {r.time_block} · {r.sample_size} videos
                    </span>
                    <button
                      className={BUTTON}
                      onClick={() => {
                        const m = String(r.time_block).match(/^(\d+)(am|pm)/)
                        if (m) {
                          const hour = ((Number(m[1]) % 12) + (m[2] === 'pm' ? 12 : 0) + 2) % 24
                          update({
                            mode: 'custom',
                            timezone: 'UTC',
                            days: [r.day.slice(0, 3).toLowerCase()],
                            times: [`${String(hour).padStart(2, '0')}:00`],
                          })
                        }
                      }}
                    >
                      Use window
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#737373]">
                More channel performance data is needed for personalized timing.
              </p>
            ))}
        </div>
      )}
      <div className="flex justify-end">
        <button
          onClick={() => save.mutate()}
          disabled={
            save.isPending ||
            (custom &&
              (!form.days.length || form.times.some((t) => !t) || form.per_run < 1 || form.per_run > 10))
          }
          className="px-4 py-2 bg-[#0A0A0A] text-white rounded text-sm disabled:opacity-40"
        >
          {save.isPending ? 'Saving…' : 'Save schedule'}
        </button>
      </div>
    </section>
  )
}

export default function SchedulerDashboard() {
  const toast = useToast(),
    client = useQueryClient()
  const ownerId = useAuthStore((state) => state.user?.id)
  const { data, isLoading, isError } = useQuery({
    queryKey: ['channel-schedules', ownerId],
    queryFn: schedulerApi.channelSchedules,
    refetchInterval: 60000,
    enabled: !!ownerId,
  })
  const [selected, setSelected] = useState<string | undefined>()
  useEffect(() => setSelected(undefined), [ownerId])
  const history = useQuery({
    queryKey: ['dispatch-history', ownerId, selected],
    queryFn: () => schedulerApi.dispatchHistory(selected),
    refetchInterval: 30000,
    enabled: !!ownerId,
  })
  const run = useMutation({
    mutationFn: (slug: string) => schedulerApi.runNext(slug),
    onSuccess: () => {
      toast.success('Run started')
      client.invalidateQueries({ queryKey: ['channel-schedules'] })
    },
    onError: (e) => toast.error(apiErrorMessage(e, 'Could not start run')),
  })
  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-semibold text-base">Scheduler</h2>
        <p className="text-sm text-[#737373]">
          Manage automatic generation and publication across your channels.
        </p>
      </div>
      <div className="bg-white border rounded-lg overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-[#FAFAFA] text-[#737373]">
            <tr>
              {['Channel', 'Schedule', 'Next run', 'Queue', ''].map((h, i) => (
                <th key={i} className="px-3 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            <tr className={!selected ? 'bg-[#F5F5F5]' : ''}>
              <td className="p-3 font-semibold">Account default</td>
              <td className="p-3">
                {data?.account.master_paused
                  ? 'All paused'
                  : MODES[data?.account.schedule.mode || 'continuous']}
              </td>
              <td className="p-3">
                {formatTime(data?.account.next_run_at, data?.account.schedule.timezone)}
              </td>
              <td className="p-3">Shared</td>
              <td className="p-3">
                <button className={BUTTON} onClick={() => setSelected(undefined)}>
                  Edit
                </button>
              </td>
            </tr>
            {data?.channels.map((channel) => (
              <tr
                key={channel.channel_slug}
                className={selected === channel.channel_slug ? 'bg-[#F5F5F5]' : ''}
              >
                <td className="p-3 font-medium">{channel.channel_name}</td>
                <td className="p-3">
                  {channel.master_paused
                    ? 'Account paused'
                    : channel.daily_limit_reached
                      ? 'Daily limit reached'
                      : MODES[channel.schedule.mode || 'inherit']}
                  <span className="block text-[#737373]">
                    {channel.effective_schedule?.mode === 'custom'
                      ? channel.effective_schedule.times.join(', ')
                      : ''}
                  </span>
                </td>
                <td className="p-3 whitespace-nowrap">
                  {formatTime(channel.next_run_at, channel.effective_schedule?.timezone)}
                </td>
                <td className="p-3">{channel.pending_count}</td>
                <td className="p-3 flex gap-1">
                  <button className={BUTTON} onClick={() => setSelected(channel.channel_slug)}>
                    Edit
                  </button>
                  <button
                    className={BUTTON}
                    disabled={!channel.pending_count || run.isPending}
                    onClick={() => run.mutate(channel.channel_slug)}
                  >
                    Run next
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <p className="p-3 text-sm">Loading channels…</p>}
        {isError && (
          <p role="alert" className="p-3 text-sm text-red-600">
            Could not load channel schedules.
          </p>
        )}
      </div>
      <ScheduleEditor
        key={selected || 'account'}
        channelSlug={selected}
        title={
          data?.channels.find((c) => c.channel_slug === selected)?.channel_name || 'Account default schedule'
        }
      />
      <section className="border rounded-lg bg-white p-4">
        <h3 className="font-semibold text-sm mb-3">Recent automatic runs</h3>
        {history.isError ? (
          <p className="text-xs text-red-600">Could not load run history.</p>
        ) : (history.data?.history || []).length === 0 ? (
          <p className="text-xs text-[#737373]">No automatic runs recorded yet.</p>
        ) : (
          <div className="divide-y">
            {history.data.history.map((row: any) => (
              <div key={row.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium">
                  {row.topic || 'Topic'} <span className="text-[#737373]">{row.channel_slug}</span>
                </span>
                <span>
                  {formatTime(row.started_at)} · {row.status}
                  {row.publish_at && ` · Publish ${formatTime(row.publish_at)}`}
                </span>
                {row.job_id && (
                  <Link className="underline" to={`/app/jobs/${row.job_id}`}>
                    View job
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
