import { useQuery } from '@tanstack/react-query'
import { Languages } from 'lucide-react'
import { channelProfilesApi } from '@api/services'

const LABELS: Record<string, string> = {
  english: 'English',
  urdu: 'Urdu',
  swedish: 'Swedish',
  hindi: 'Hindi',
  arabic: 'Arabic',
  spanish: 'Spanish',
  french: 'French',
}

export default function ChannelLanguageBadge({
  channelSlug,
  language: languageHint,
}: {
  channelSlug?: string
  language?: string
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['channel-language', channelSlug],
    queryFn: () => channelProfilesApi.get(channelSlug as string),
    enabled: Boolean(channelSlug) && !languageHint,
    staleTime: 60_000,
  })
  if (!channelSlug) return null
  const language = String(languageHint || data?.profile?.language || '').trim().toLowerCase()
  const label = LABELS[language] || (language ? language[0].toUpperCase() + language.slice(1) : '')
  if (isLoading || !label) return null
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#2563EB] bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-0.5 rounded">
      <Languages size={10} strokeWidth={1.7} />
      {label}
    </span>
  )
}
