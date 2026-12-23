import { useQuery } from '@tanstack/react-query'
import { channelProfilesApi } from '@api/services'

export const DEFAULT_LONG_DURATION = 7
export const LONG_DURATIONS = Array.from({ length: 18 }, (_, index) => index + 3)

export function useLongDuration(channelSlug: string, override: number | null) {
  const profile = useQuery({
    queryKey: ['channel-profile', channelSlug],
    queryFn: () => channelProfilesApi.get(channelSlug),
    enabled: !!channelSlug,
  })
  const saved = profile.data?.profile.default_long_duration_minutes
  const channelDefault = LONG_DURATIONS.includes(saved) ? saved : DEFAULT_LONG_DURATION
  return { minutes: override ?? channelDefault, channelDefault,
    loading: override == null && !!channelSlug && profile.isLoading,
    error: override == null ? profile.error : null }
}

export default function LongDurationSelect({ value, onChange, channelDefault, label = 'Long-video length' }: {
  value: number | null
  onChange: (minutes: number | null) => void
  channelDefault?: number
  label?: string
}) {
  return <label className="block text-xs font-medium text-[#262626]">
    {label}
    <select aria-label={label} value={value ?? ''} onChange={event => onChange(event.target.value ? Number(event.target.value) : null)}
      className="block w-full border border-[#E5E5E5] rounded-md p-2 mt-1.5 bg-white font-normal">
      {channelDefault != null && <option value="">Channel default ({channelDefault} min)</option>}
      {LONG_DURATIONS.map(minutes => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
    </select>
  </label>
}
