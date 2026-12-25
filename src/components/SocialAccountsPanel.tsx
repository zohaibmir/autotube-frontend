import { useState } from 'react'
import { Eye, EyeOff, Loader2, ExternalLink, Trash2, RefreshCw } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useChannels } from '@hooks/useJobs'
import { useToast } from '@components/Toast'
import { socialApi } from '@api/services'

// ─── Social Accounts Tab ─────────────────────────────────────────────────────

type SocialField = {
  key: string
  label: string
  type: 'text' | 'password'
  placeholder: string
  optional?: boolean
}

type SocialPlatformDef = {
  id: string
  label: string
  subtitle: string
  hint: string
  fields: SocialField[]
  comingSoon?: boolean
}

const SOCIAL_PLATFORMS: SocialPlatformDef[] = [
  {
    id: 'instagram',
    label: 'Instagram',
    subtitle: 'Reels + Stories',
    hint: 'https://developers.facebook.com/docs/instagram-api',
    fields: [
      { key: 'access_token', label: 'Access Token', type: 'password', placeholder: 'EAABsbCS4R...' },
      { key: 'user_id',      label: 'Instagram Business ID', type: 'text', placeholder: '17841400...', optional: true },
    ],
  },
  {
    id: 'facebook',
    label: 'Facebook',
    subtitle: 'Reels + Stories',
    hint: 'https://developers.facebook.com/docs/pages/access-tokens',
    fields: [
      { key: 'access_token', label: 'Page Access Token', type: 'password', placeholder: 'EAABsbCS4R...' },
      { key: 'page_id',      label: 'Page ID', type: 'text', placeholder: '1234567890', optional: true },
    ],
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    subtitle: 'Video posts',
    hint: 'https://developers.tiktok.com/doc/login-kit-web',
    fields: [
      { key: 'access_token',  label: 'Access Token',  type: 'password', placeholder: 'act.example...' },
      { key: 'refresh_token', label: 'Refresh Token', type: 'password', placeholder: 'rft.example...', optional: true },
    ],
  },
  {
    id: 'telegram',
    label: 'Telegram',
    subtitle: 'Channel link posts',
    hint: 'https://core.telegram.org/bots#how-do-i-create-a-bot',
    fields: [
      { key: 'bot_token',  label: 'Bot Token', type: 'password', placeholder: '123456:AABBccDDeeFF...' },
      { key: 'channel_id', label: 'Channel ID or @username', type: 'text', placeholder: '@mychannel or -100123456789' },
    ],
  },
  {
    id: 'reddit',
    label: 'Reddit',
    subtitle: 'YouTube link posts to subreddits',
    hint: 'https://www.reddit.com/prefs/apps',
    fields: [
      { key: 'client_id',     label: 'Client ID',     type: 'text',     placeholder: 'AbCdEfGhI...' },
      { key: 'client_secret', label: 'Client Secret', type: 'password', placeholder: 'xYz_secret...' },
      { key: 'username',      label: 'Reddit Username', type: 'text',   placeholder: 'mybotaccount' },
      { key: 'password',      label: 'Password',       type: 'password', placeholder: 'bot account password' },
      { key: 'subreddits',    label: 'Subreddits (comma-separated)', type: 'text', placeholder: 'videos,youtubers,learnprogramming' },
    ],
  },
  {
    id: 'twitter',
    label: 'X (Twitter)',
    subtitle: 'Coming soon - video posts',
    hint: 'https://developer.x.com/en/docs/twitter-api',
    fields: [],
    comingSoon: true,
  },
  {
    id: 'pinterest',
    label: 'Pinterest',
    subtitle: 'Coming soon - video pins',
    hint: 'https://developers.pinterest.com/docs/',
    fields: [],
    comingSoon: true,
  },
]

function SocialPlatformRow({
  platform, connected, stats, onSave, onRemove,
}: {
  platform: SocialPlatformDef
  connected: boolean
  stats?: { recent_posts_count?: number; total_views?: number }
  onSave: (config: Record<string, string>) => Promise<void>
  onRemove: () => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [fields, setFields]     = useState<Record<string, string>>(
    Object.fromEntries(platform.fields.map((f) => [f.key, '']))
  )
  const [visibleFields, setVisibleFields] = useState<Record<string, boolean>>({})
  const [saving, setSaving]   = useState(false)
  const [removing, setRemoving] = useState(false)

  const requiredFields = platform.fields.filter((f) => !f.optional)
  const canSave = requiredFields.every((f) => fields[f.key]?.trim())

  const handleSave = async () => {
    setSaving(true)
    try {
      const config: Record<string, string> = {}
      platform.fields.forEach((f) => { if (fields[f.key]?.trim()) config[f.key] = fields[f.key].trim() })
      await onSave(config)
      setFields(Object.fromEntries(platform.fields.map((f) => [f.key, ''])))
      setExpanded(false)
    } finally { setSaving(false) }
  }

  const handleRemove = async () => {
    setRemoving(true)
    try { await onRemove(); setExpanded(false) }
    finally { setRemoving(false) }
  }

  if (platform.comingSoon) {
    return (
      <div className="border-b border-[#E5E5E5] last:border-b-0 flex items-center gap-3 px-5 py-3.5">
        <span className="w-2 h-2 rounded-full flex-shrink-0 bg-[#E5E5E5]" />
        <div className="flex-1 min-w-0">
          <span className="text-[13px] font-medium text-[#A3A3A3]">{platform.label}</span>
          <span className="text-[11px] text-[#D4D4D4] ml-2">{platform.subtitle}</span>
        </div>
        <span className="text-[10px] font-medium text-[#D4D4D4] uppercase tracking-widest">Soon</span>
      </div>
    )
  }

  return (
    <div className="border-b border-[#E5E5E5] last:border-b-0">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-[#FAFAFA] transition-colors"
      >
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${connected ? 'bg-[#16A34A]' : 'bg-[#D4D4D4]'}`} />
        <div className="flex-1 min-w-0">
          <span className="text-[13px] font-medium text-[#0A0A0A]">{platform.label}</span>
          <span className="text-[11px] text-[#A3A3A3] ml-2">{platform.subtitle}</span>
          {connected && stats?.recent_posts_count ? (
            <span className="text-[11px] text-[#A3A3A3] ml-2">
              · {stats.recent_posts_count} posts
              {stats.total_views ? `, ${stats.total_views.toLocaleString()} views` : ''}
            </span>
          ) : null}
        </div>
        <span className={`text-[11px] font-medium flex-shrink-0 ${connected ? 'text-[#16A34A]' : 'text-[#A3A3A3]'}`}>
          {connected ? 'Connected' : 'Not connected'}
        </span>
        <span className={`text-[#A3A3A3] text-[11px] ml-1 transition-transform inline-block ${expanded ? 'rotate-90' : ''}`}>›</span>
      </button>

      {expanded && (
        <div className="px-5 pb-5 bg-[#FAFAFA] border-t border-[#E5E5E5]">
          <div className="space-y-2.5 mt-3 max-w-md">
            {platform.fields.map((field) => (
              <div key={field.key}>
                <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">
                  {field.label}{field.optional && <span className="normal-case tracking-normal font-normal ml-1">(optional)</span>}
                </label>
                {field.type === 'password' ? (
                  <div className="relative">
                    <input
                      type={visibleFields[field.key] ? 'text' : 'password'}
                      value={fields[field.key] ?? ''}
                      onChange={(e) => setFields({ ...fields, [field.key]: e.target.value })}
                      placeholder={connected ? '••••••••' : field.placeholder}
                      className="w-full h-8 pl-3 pr-9 text-[12px] font-mono bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
                    />
                    <button type="button" tabIndex={-1}
                      aria-label={visibleFields[field.key] ? `Hide ${field.label}` : `Show ${field.label}`}
                      onClick={() => setVisibleFields({ ...visibleFields, [field.key]: !visibleFields[field.key] })}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#A3A3A3] hover:text-[#525252]">
                      {visibleFields[field.key] ? <EyeOff size={12} strokeWidth={1.5} /> : <Eye size={12} strokeWidth={1.5} />}
                    </button>
                  </div>
                ) : (
                  <input
                    type="text"
                    value={fields[field.key] ?? ''}
                    onChange={(e) => setFields({ ...fields, [field.key]: e.target.value })}
                    placeholder={field.placeholder}
                    className="w-full h-8 px-3 text-[12px] font-mono bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]"
                  />
                )}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 mt-3">
            <button
              onClick={handleSave}
              disabled={saving || !canSave}
              className="h-8 px-3 text-[12px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] disabled:opacity-40 transition-colors flex items-center gap-1.5"
            >
              {saving && <Loader2 size={11} strokeWidth={1.5} className="animate-spin" />}
              {connected ? 'Update' : 'Connect'}
            </button>
            {connected && (
              <button
                onClick={handleRemove}
                disabled={removing}
                className="h-8 px-2.5 text-[12px] font-medium text-[#DC2626] border border-[#FECACA] rounded hover:bg-[#FEF2F2] disabled:opacity-40 transition-colors flex items-center gap-1.5"
              >
                {removing ? <Loader2 size={11} strokeWidth={1.5} className="animate-spin" /> : <><Trash2 size={11} strokeWidth={1.5} /> Disconnect</>}
              </button>
            )}
            <a href={platform.hint} target="_blank" rel="noopener noreferrer"
              className="h-8 w-8 flex items-center justify-center text-[#A3A3A3] hover:text-[#525252] border border-[#E5E5E5] rounded bg-white transition-colors" title="Docs">
              <ExternalLink size={12} strokeWidth={1.5} />
            </a>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Social destinations for one channel (`fixedChannelSlug`, used on the channel page) or for the account-wide
 * default that every channel without its own connection inherits (Settings).
 */
export default function SocialAccountsPanel({ fixedChannelSlug }: { fixedChannelSlug?: string } = {}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const { data: channels = [] } = useChannels()
  const [pickedSlug, setChannelSlug] = useState<string>('')
  const channelSlug = fixedChannelSlug ?? pickedSlug

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['social-status', channelSlug],
    queryFn: () => socialApi.status(channelSlug || undefined),
    staleTime: 30_000,
  })

  const platforms: any[] = data?.platforms ?? []

  const saveConfig = useMutation({
    mutationFn: ({ platformId, config }: { platformId: string; config: Record<string, string> }) =>
      socialApi.saveConfig(platformId, config, channelSlug || undefined),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['social-status', channelSlug] }),
  })

  const removePlatform = useMutation({
    mutationFn: (platformId: string) => socialApi.removePlatform(platformId, channelSlug || undefined),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['social-status', channelSlug] }),
  })

  const getStats = (platformId: string) => {
    const p = platforms.find((pl) => pl.platform?.toLowerCase() === platformId)
    return p ? { recent_posts_count: p.recent_posts_count, total_views: p.total_views } : undefined
  }

  const isConnected = (platformId: string) =>
    platforms.some((p) => p.platform?.toLowerCase() === platformId && p.connected)

  const handleSave = async (platformId: string, config: Record<string, string>) => {
    try {
      await saveConfig.mutateAsync({ platformId, config })
      toast.success(`${SOCIAL_PLATFORMS.find(p => p.id === platformId)?.label} connected`)
    } catch {
      toast.error('Failed to save credentials')
      throw new Error('save failed')
    }
  }

  const handleRemove = async (platformId: string) => {
    try {
      await removePlatform.mutateAsync(platformId)
      toast.success(`${SOCIAL_PLATFORMS.find(p => p.id === platformId)?.label} disconnected`)
    } catch {
      toast.error('Failed to disconnect')
    }
  }

  const activeCount = SOCIAL_PLATFORMS.filter((p) => !p.comingSoon && isConnected(p.id)).length

  return (
    <div>
      <div className="flex items-start justify-between mb-5">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0A0A0A]">
            {fixedChannelSlug ? 'Distribution' : 'Social Accounts'}
          </h2>
          <p className="text-[12px] text-[#525252] mt-1">
            {fixedChannelSlug
              ? 'Where this channel\'s Shorts are cross-posted after each YouTube upload. Platforms you leave unconnected here use your account-wide defaults from Settings.'
              : 'Shorts are cross-posted to connected platforms after each YouTube upload. Connect accounts here as a default for every channel, or per channel from its Distribution tab.'}
            {activeCount > 0 && <span className="text-[#16A34A] ml-1">{activeCount} connected.</span>}
          </p>
        </div>
        <button onClick={() => refetch()} disabled={isFetching}
          aria-label="Refresh social accounts"
          className="h-7 w-7 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded bg-white transition-colors disabled:opacity-40 flex-shrink-0" title="Refresh">
          <RefreshCw size={13} strokeWidth={1.5} className={isFetching ? 'animate-spin' : ''} />
        </button>
      </div>

      {!fixedChannelSlug && (
      <div className="mb-5">
        <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Channel</label>
        <select
          value={channelSlug}
          onChange={(e) => setChannelSlug(e.target.value)}
          className="h-8 pl-3 pr-8 text-[13px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors appearance-none max-w-xs"
        >
          <option value="">All channels (global)</option>
          {(channels as any[]).map((ch: any) => (
            <option key={ch.slug || ch.id} value={ch.slug || ch.id}>
              {ch.name || ch.slug || ch.id}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-[#A3A3A3] mt-1">
          Select a channel to configure platform connections specific to it, or leave blank for a global default.
        </p>
      </div>
      )}

      {isLoading ? (
        <div className="border border-[#E5E5E5] rounded-md overflow-hidden">
          {SOCIAL_PLATFORMS.filter(p => !p.comingSoon).map((p) => (
            <div key={p.id} className="h-12 border-b border-[#E5E5E5] last:border-b-0 px-5 flex items-center gap-3">
              <div className="w-2 h-2 rounded-full bg-[#F5F5F5] animate-pulse" />
              <div className="w-32 h-3 bg-[#F5F5F5] rounded animate-pulse" />
            </div>
          ))}
        </div>
      ) : (
        <div className="border border-[#E5E5E5] rounded-md overflow-hidden bg-white">
          {SOCIAL_PLATFORMS.map((platform) => (
            <SocialPlatformRow
              key={platform.id}
              platform={platform}
              connected={isConnected(platform.id)}
              stats={getStats(platform.id)}
              onSave={(config) => handleSave(platform.id, config)}
              onRemove={() => handleRemove(platform.id)}
            />
          ))}
        </div>
      )}

      <p className="text-[11px] text-[#A3A3A3] mt-4">
        Credentials are stored encrypted (AES-256-GCM). Reddit posts YouTube links only - video upload coming in a future update.
      </p>
    </div>
  )
}
