import { useQuery } from '@tanstack/react-query'
import { channelProfilesApi } from '@api/services'
import { useChannels } from '@hooks/useJobs'
import { useFreePlan } from '@hooks/useFreePlan'
import { FREE_LIMITS } from '@lib/creditCosts'

export const SHORTS_DURATIONS = [30, 45, 60, 90, 120, 150, 180]

export function useShortsDuration(channelSlug: string, override: number | null) {
  const { data: channels = [], isLoading: channelsLoading, error: channelsError } = useChannels()
  const slug = channelSlug || channels.find(channel => channel.is_default)?.slug ||
    (channels.length === 1 ? channels[0].slug : '')
  const profile = useQuery({
    queryKey: ['channel-profile', slug],
    queryFn: () => channelProfilesApi.get(slug),
    enabled: !!slug,
  })
  const saved = profile.data?.profile.shorts_duration_seconds
  const free = useFreePlan()
  const channelDefault = free && (!saved || saved > FREE_LIMITS.shortSeconds) ? 45 : saved ?? 120
  return {
    seconds: Math.min(free ? FREE_LIMITS.shortSeconds : 180, override ?? channelDefault),
    channelDefault,
    loading: override === null && (channelsLoading || (!!slug && profile.isLoading)),
    error: override === null ? (channelsError || profile.error) : null,
  }
}

export default function ShortsDurationSelect({
  value, onChange, channelDefault = 120,
}: {
  value: number | null
  onChange: (seconds: number | null) => void
  channelDefault?: number
}) {
  const free = useFreePlan()
  const max = free ? FREE_LIMITS.shortSeconds : 180
  return (
    <label className="block text-xs">
      Shorts length
      <select aria-label="Shorts length" value={value == null ? '' : Math.min(value, max)}
        onChange={event => onChange(event.target.value ? Number(event.target.value) : null)}
        className="block w-full border rounded p-2 mt-1">
        <option value="">Default ({free && channelDefault > max ? 45 : channelDefault}s)</option>
        {value !== null && value <= max && !SHORTS_DURATIONS.includes(value) && <option value={value}>{value}s</option>}
        {SHORTS_DURATIONS.filter(s => s <= max).map(seconds => <option key={seconds} value={seconds}>{seconds}s</option>)}
      </select>
      <span className="block text-[11px] text-[#737373] mt-1">
        Actual narration and render must be within 15% of target (maximum {max}s).
        {free && ' Free includes stock visuals and standard narration at 720p.'}
      </span>
    </label>
  )
}
