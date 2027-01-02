import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronDown, ExternalLink, Loader2, Lock, RefreshCw, Trash2 } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useChannels } from '@hooks/useJobs'
import { useToast } from '@components/Toast'
import { socialApi, type SocialConnection, type SocialSettings } from '@api/services'
import { openSocialOAuthPopup } from '@lib/oauthPopup'
import { PLAN_NAMES, upgradeHref } from '@lib/planBlock'

// ─── Social destinations ─────────────────────────────────────────────────────
// Customers connect with one click (OAuth popup) - no developer tokens. The API owns the platform list and
// rules (/api/social/status); this file adds only presentation. docs/SOCIAL_MEDIA.md is the reference.

type ManualField = { key: string; label: string; secret?: boolean; optional?: boolean; placeholder?: string }

export type SocialPlatformDef = {
  id: string
  label: string
  color: string
  pitch: string
  // Fields for the "Advanced: paste a token" path (OAuth platforms) or the only path (Telegram).
  manual?: ManualField[]
  comingSoon?: boolean
}

export const SOCIAL_PLATFORMS: SocialPlatformDef[] = [
  { id: 'tiktok', label: 'TikTok', color: '#010101', pitch: 'Shorts land in your TikTok inbox to post with trending sounds, or post directly.',
    manual: [{ key: 'access_token', label: 'Access token', secret: true }, { key: 'refresh_token', label: 'Refresh token', secret: true, optional: true }] },
  { id: 'instagram', label: 'Instagram', color: '#E1306C', pitch: 'Every Short as a Reel, optionally also as a Story.',
    manual: [{ key: 'access_token', label: 'Access token', secret: true }, { key: 'user_id', label: 'Instagram account ID', optional: true }] },
  { id: 'facebook', label: 'Facebook Page', color: '#1877F2', pitch: 'Reels and Stories on your Page, plus a link post for each long video.',
    manual: [{ key: 'access_token', label: 'Page access token', secret: true }, { key: 'page_id', label: 'Page ID' }] },
  { id: 'threads', label: 'Threads', color: '#000000', pitch: 'Shorts as video posts and long videos as link posts.',
    manual: [{ key: 'access_token', label: 'Access token', secret: true }, { key: 'user_id', label: 'Threads user ID', optional: true }] },
  { id: 'x', label: 'X (Twitter)', color: '#000000', pitch: 'Shorts as native video. Long-video announcements are optional.',
    manual: [{ key: 'access_token', label: 'Access token', secret: true }, { key: 'refresh_token', label: 'Refresh token', secret: true, optional: true }] },
  { id: 'linkedin', label: 'LinkedIn', color: '#0A66C2', pitch: 'Video posts and article links on your profile.',
    manual: [{ key: 'access_token', label: 'Access token', secret: true }, { key: 'author_urn', label: 'Author URN', placeholder: 'urn:li:person:…' }] },
  { id: 'pinterest', label: 'Pinterest', color: '#E60023', pitch: 'Video Pins that keep sending viewers for months.',
    manual: [{ key: 'access_token', label: 'Access token', secret: true }, { key: 'board_id', label: 'Board ID' }] },
  { id: 'bluesky', label: 'Bluesky', color: '#1185FE', pitch: 'Video posts and link cards. Connect with an app password.' },
  { id: 'telegram', label: 'Telegram', color: '#26A5E4', pitch: 'A link post in your channel for every new video.',
    manual: [{ key: 'bot_token', label: 'Bot token', secret: true, placeholder: '123456:AA…' },
             { key: 'channel_id', label: 'Channel', placeholder: '@mychannel or -100…' }] },
  { id: 'mastodon', label: 'Mastodon', color: '#6364FF', pitch: 'On the roadmap.', comingSoon: true },
]

const FORMAT_LABELS: Record<string, string> = { short: 'Shorts', story: 'Stories', link: 'Long-video links' }

const input = 'w-full h-8 px-3 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] transition-colors placeholder:text-[#D4D4D4]'
const btnPrimary = 'h-8 px-3 text-[12px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] disabled:opacity-40 transition-colors inline-flex items-center gap-1.5'
const btnGhost = 'h-8 px-3 text-[12px] font-medium text-[#525252] border border-[#E5E5E5] bg-white rounded hover:border-[#0A0A0A] disabled:opacity-40 transition-colors inline-flex items-center gap-1.5'

function apiError(err: any, fallback: string): string {
  const detail = err?.response?.data?.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail.message === 'string') return detail.message
  return fallback
}

function Toggle({ label, hint, checked, disabled, onChange }: {
  label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void
}) {
  return (
    <label className={`flex items-start gap-2.5 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="checkbox" className="mt-0.5 accent-[#0A0A0A]" checked={checked} disabled={disabled}
        onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-[12px] text-[#0A0A0A]">{label}</span>
        {hint && <span className="block text-[11px] text-[#A3A3A3]">{hint}</span>}
      </span>
    </label>
  )
}

function Avatar({ def, status }: { def: SocialPlatformDef; status?: SocialConnection }) {
  if (status?.connected && status.avatar_url) {
    return <img src={status.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover flex-shrink-0 border border-[#E5E5E5]" />
  }
  return (
    <span className="w-9 h-9 rounded-full flex-shrink-0 flex items-center justify-center text-white text-[13px] font-semibold"
      style={{ backgroundColor: def.comingSoon ? '#D4D4D4' : def.color }}>
      {def.label[0]}
    </span>
  )
}

function StatusLine({ status }: { status?: SocialConnection }) {
  if (!status) return null
  if (status.connected && status.needs_reconnect) {
    return <span className="text-[11px] text-[#B45309] inline-flex items-center gap-1"><AlertTriangle size={11} /> Reconnect needed</span>
  }
  if (status.connected) {
    const who = status.account_name ? `Connected as ${status.account_name}` : 'Connected'
    if (status.inherited) return <span className="text-[11px] text-[#525252]">{who} · from your account default</span>
    if (!status.enabled) return <span className="text-[11px] text-[#A3A3A3]">{who} · paused</span>
    if (!status.active) return <span className="text-[11px] text-[#B45309]">{who} · not posting on your plan</span>
    return <span className="text-[11px] text-[#16A34A]">{who}{!status.auto_post ? ' · manual or scheduled' : status.review_first ? ' · review first' : ' · automatic'}</span>
  }
  if (!status.plan_allowed) return <span className="text-[11px] text-[#525252] inline-flex items-center gap-1"><Lock size={10} /> Paid plans</span>
  if (!status.available && status.method === 'oauth') return <span className="text-[11px] text-[#A3A3A3]">Opening soon</span>
  return <span className="text-[11px] text-[#A3A3A3]">Not connected</span>
}

function PlatformCard({ def, status, channelSlug, onChanged }: {
  def: SocialPlatformDef
  status?: SocialConnection
  channelSlug?: string
  onChanged: () => void
}) {
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [fields, setFields] = useState<Record<string, string>>({})

  if (def.comingSoon || !status) {
    return (
      <div className="border border-dashed border-[#E5E5E5] rounded-md p-4 flex items-center gap-3 bg-white">
        <Avatar def={def} />
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-[#A3A3A3]">{def.label}</div>
          <div className="text-[11px] text-[#D4D4D4]">{def.pitch}</div>
        </div>
        <span className="ml-auto text-[10px] font-medium text-[#D4D4D4] uppercase tracking-widest">Soon</span>
      </div>
    )
  }

  const run = async (key: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(key)
    try {
      await fn()
      if (success) toast.success(success)
      onChanged()
      return true
    } catch (err: any) {
      // Plan blocks (402) also raise the global upgrade banner; say it here too, next to the button.
      toast.error(apiError(err, `Could not update ${def.label}`))
      return false
    } finally {
      setBusy(null)
    }
  }

  const connectOAuth = async () => {
    setBusy('connect')
    try {
      const result = await openSocialOAuthPopup(() => socialApi.oauthStart(def.id, channelSlug))
      if (result.ok) {
        toast.success(`${def.label} connected${result.data?.account ? ` as ${result.data.account}` : ''}`)
        setOpen(true)
      } else if (result.data?.error) {
        toast.error(result.data.error)
      }
      onChanged()
    } catch (err: any) {
      toast.error(apiError(err, `Could not start the ${def.label} connection`))
    } finally {
      setBusy(null)
    }
  }

  const saveFields = (keys: ManualField[]) => run('save', async () => {
    if (def.id === 'bluesky') {
      await socialApi.connectBluesky(fields.handle ?? '', fields.app_password ?? '', channelSlug)
    } else {
      const config: Record<string, string> = {}
      keys.forEach((f) => { if (fields[f.key]?.trim()) config[f.key] = fields[f.key].trim() })
      await socialApi.saveConfig(def.id, config, channelSlug)
    }
    setFields({})
    setAdvanced(false)
  }, `${def.label} connected`)

  const setting = (s: SocialSettings) => run('settings', () => socialApi.updateSettings(def.id, s, channelSlug))

  const disconnect = () => run('remove', () => socialApi.removePlatform(def.id, channelSlug), `${def.label} disconnected`)

  const canPostShorts = status.formats.includes('short')
  const locked = !status.plan_allowed
  const ownedHere = status.connected && !status.inherited
  const fieldForm = (keys: ManualField[]) => {
    const ready = keys.filter((f) => !f.optional).every((f) => fields[f.key]?.trim())
    return (
      <div className="space-y-2 max-w-sm">
        {keys.map((f) => (
          <div key={f.key}>
            <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">
              {f.label}{f.optional && <span className="normal-case tracking-normal font-normal ml-1">(optional)</span>}
            </label>
            <input type={f.secret ? 'password' : 'text'} autoComplete="off" className={`${input} font-mono`}
              placeholder={status.connected && f.secret ? '••••••••' : f.placeholder}
              value={fields[f.key] ?? ''} onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })} />
          </div>
        ))}
        <button className={btnPrimary} disabled={!ready || busy === 'save'} onClick={() => saveFields(keys)}>
          {busy === 'save' && <Loader2 size={11} className="animate-spin" />} Save
        </button>
      </div>
    )
  }

  let primary: ReactNode = null
  if (locked) {
    primary = <Link to={upgradeHref('starter')} className={btnGhost}><Lock size={11} /> Upgrade to {PLAN_NAMES.starter}</Link>
  } else if (status.method === 'oauth') {
    primary = status.available ? (
      <button className={status.connected && !status.needs_reconnect ? btnGhost : btnPrimary} disabled={busy === 'connect'} onClick={connectOAuth}>
        {busy === 'connect' && <Loader2 size={11} className="animate-spin" />}
        {status.connected ? (status.needs_reconnect ? 'Reconnect' : status.inherited ? 'Use a different account' : 'Reconnect') : `Connect ${def.label}`}
      </button>
    ) : null
  } else if (!status.connected || status.needs_reconnect) {
    primary = <button className={btnPrimary} onClick={() => setOpen(true)}>Connect {def.label}</button>
  }

  return (
    <div className={`border rounded-md bg-white ${status.connected && status.needs_reconnect ? 'border-[#FCD34D]' : 'border-[#E5E5E5]'}`}>
      <div className="p-4 flex items-start gap-3">
        <Avatar def={def} status={status} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13px] font-medium text-[#0A0A0A]">{def.label}</span>
            {status.formats.map((f) => (
              <span key={f} className="text-[10px] text-[#525252] bg-[#F5F5F5] rounded px-1.5 py-0.5">{FORMAT_LABELS[f] ?? f}</span>
            ))}
          </div>
          <StatusLine status={status} />
          {status.shared_destination && <p className="mt-1 text-xs text-amber-800">
            This destination is linked in more than one place. Check the account before enabling automatic posting.
          </p>}
          {!status.connected && <p className="text-[11px] text-[#A3A3A3] mt-1">{def.pitch}</p>}
          {status.connected && status.recent_posts_count ? (
            <p className="text-[11px] text-[#A3A3A3] mt-0.5">
              {status.recent_posts_count} posts{status.total_views ? ` · ${status.total_views.toLocaleString()} views` : ''}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {primary}
          {ownedHere && (
            <button aria-label={`${def.label} settings`} className={btnGhost} onClick={() => setOpen(!open)}>
              <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="px-4 pb-4 pt-3 border-t border-[#F5F5F5] space-y-3">
          {/* Bluesky / Telegram connect forms */}
          {status.method === 'app_password' && (!status.connected || status.needs_reconnect) && (
            <>
              <p className="text-[11px] text-[#525252]">
                Create an app password in Bluesky under Settings → Privacy and security → App passwords. It can post but cannot change your password or account.
              </p>
              {fieldForm([{ key: 'handle', label: 'Handle', placeholder: 'yourname.bsky.social' },
                          { key: 'app_password', label: 'App password', secret: true, placeholder: 'xxxx-xxxx-xxxx-xxxx' }])}
            </>
          )}
          {status.method === 'bot' && (!status.connected || status.needs_reconnect) && (
            <>
              <p className="text-[11px] text-[#525252]">
                Create a bot with @BotFather, add it to your channel as an admin with "Post messages", then paste its token and the channel here.
              </p>
              {fieldForm(def.manual ?? [])}
            </>
          )}

          {ownedHere && status.choices.length > 0 && (
            <div className="max-w-sm">
              <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">
                {def.id === 'pinterest' ? 'Board' : def.id === 'instagram' ? 'Account' : 'Page'}
              </label>
              <select className={input} value={status.selected_choice} disabled={busy === 'choice'}
                onChange={(e) => run('choice', () => socialApi.selectAccount(def.id, e.target.value, channelSlug), 'Saved')}>
                {!status.selected_choice && <option value="">Choose…</option>}
                {status.choices.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
              </select>
            </div>
          )}

          {ownedHere && (
            <div className="grid sm:grid-cols-2 gap-3">
              <Toggle label="Enable posting" hint="Turn off to stop posting; scheduled posts may fail."
                checked={status.enabled} disabled={busy === 'settings'} onChange={(v) => setting({ enabled: v })} />
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-800">Sharing mode</span>
                <select className={input} disabled={busy === 'settings' || !status.enabled}
                  aria-label={`${def.label} sharing mode`}
                  value={!status.auto_post ? 'manual' : status.review_first ? 'review' : 'automatic'}
                  onChange={e => setting({auto_post: e.target.value !== 'manual', review_first: e.target.value === 'review'})}>
                  <option value="manual">Manual or scheduled</option>
                  <option value="review">Review first</option>
                  <option value="automatic">Automatic</option>
                </select>
                <span className="block text-xs text-neutral-600">
                  {!status.auto_post ? 'Share from the job when you choose.' : status.review_first
                    ? 'New shares wait in Social until you review them on the job.'
                    : 'Share eligible releases once YouTube confirms they are public and ready.'}
                </span>
              </label>
              {def.id === 'linkedin' && <p className="text-xs text-amber-800 sm:col-span-2">
                {status.destination_kind === "organization" ? "Select the company Page you administer before sharing." : "This connection posts to the signed-in member profile."}
              </p>}
              {status.formats.includes('story') && (
                <Toggle label="Also post as a Story" checked={status.stories_enabled} disabled={busy === 'settings'}
                  onChange={(v) => setting({ stories_enabled: v })} />
              )}
              {status.formats.includes('link') && (
                <Toggle label="Announce long videos" checked={status.announce_long} disabled={busy === 'settings'}
                  hint={def.id === 'x' ? 'X bills about $0.20 per post containing a link.' : 'A post with the YouTube link when a long video goes live.'}
                  onChange={(v) => setting({ announce_long: v })} />
              )}
              {def.id === 'tiktok' && canPostShorts && (
                <div>
                  <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1">TikTok posting</label>
                  <select className={input} value={status.post_mode || 'draft'} disabled={busy === 'settings'}
                    onChange={(e) => setting({ post_mode: e.target.value as 'draft' | 'direct' })}>
                    <option value="draft">Send to my TikTok inbox (add a sound, then post)</option>
                    <option value="direct" disabled>Direct Post (choose in job sharing)</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {ownedHere && (
            <div className="flex items-center gap-2 pt-1">
              <button className="h-8 px-2.5 text-[12px] font-medium text-[#DC2626] border border-[#FECACA] rounded hover:bg-[#FEF2F2] disabled:opacity-40 inline-flex items-center gap-1.5"
                disabled={busy === 'remove'} onClick={disconnect}>
                {busy === 'remove' ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />} Disconnect
              </button>
              {status.help_url && (
                <a href={status.help_url} target="_blank" rel="noopener noreferrer" className={btnGhost}>
                  <ExternalLink size={11} /> Help
                </a>
              )}
            </div>
          )}

          {status.method === 'oauth' && def.manual && !locked && (
            <div>
              <button className="text-[11px] text-[#A3A3A3] hover:text-[#525252]" onClick={() => setAdvanced(!advanced)}>
                {advanced ? 'Hide' : 'Advanced: paste an access token instead'}
              </button>
              {advanced && <div className="mt-2">{fieldForm(def.manual)}</div>}
            </div>
          )}
        </div>
      )}

      {!open && status.method === 'oauth' && !status.available && !locked && def.manual && (
        <div className="px-4 pb-3 -mt-1">
          <button className="text-[11px] text-[#A3A3A3] hover:text-[#525252]" onClick={() => { setOpen(true); setAdvanced(true) }}>
            Have an access token? Paste it
          </button>
        </div>
      )}
    </div>
  )
}

function RecentPosts({ channelSlug }: { channelSlug?: string }) {
  const { data } = useQuery({
    queryKey: ['social-posts', channelSlug ?? ''],
    queryFn: () => socialApi.posts({ channel_slug: channelSlug, limit: 8 }),
    staleTime: 30_000,
  })
  const posts: any[] = data?.posts ?? []
  if (!posts.length) return null
  return (
    <div className="mt-6">
      <h3 className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-2">Recent posts</h3>
      <div className="border border-[#E5E5E5] rounded-md bg-white divide-y divide-[#F5F5F5]">
        {posts.map((p) => {
          const def = SOCIAL_PLATFORMS.find((d) => d.id === p.platform)
          const failed = p.status === 'failed'
          return (
            <div key={p.id} className="px-4 py-2.5 flex items-center gap-3 text-[12px]">
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: def?.color ?? '#A3A3A3' }} />
              <span className="w-24 flex-shrink-0 text-[#525252]">{def?.label ?? p.platform}</span>
              <span className="flex-1 min-w-0 truncate text-[#0A0A0A]" title={failed ? p.error_message : p.title}>
                {failed ? <span className="text-[#DC2626]">{p.error_message || 'Failed'}</span> : (p.title || p.post_type)}
              </span>
              {p.post_url ? (
                <a href={p.post_url} target="_blank" rel="noopener noreferrer" className="text-[#525252] hover:text-[#0A0A0A] inline-flex items-center gap-1">
                  View <ExternalLink size={10} />
                </a>
              ) : (
                <span className={`text-[11px] ${failed ? 'text-[#DC2626]' : 'text-[#A3A3A3]'}`}>{p.status}</span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Social destinations for one channel (`fixedChannelSlug`, the channel's Distribution tab) or the account-wide
 * default that every channel without its own connection inherits (Settings).
 */
export default function SocialAccountsPanel({ fixedChannelSlug }: { fixedChannelSlug?: string } = {}) {
  const queryClient = useQueryClient()
  const { data: channels = [] } = useChannels()
  const [pickedSlug, setChannelSlug] = useState<string>('')
  const channelSlug = (fixedChannelSlug ?? pickedSlug) || undefined

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['social-status', channelSlug ?? ''],
    queryFn: () => socialApi.status(channelSlug),
    staleTime: 30_000,
  })
  const { data: providers } = useQuery({ queryKey: ['social-providers'], queryFn: socialApi.providers, staleTime: 300_000 })

  const statuses: SocialConnection[] = data?.platforms ?? []
  const byId = Object.fromEntries(statuses.map((s) => [s.platform, s]))
  const limit = providers?.destination_limit ?? null
  const connected = statuses.filter((s) => s.connected)
  const posting = connected.filter((s) => s.active && s.auto_post && !s.review_first)

  const changed = () => {
    queryClient.invalidateQueries({ queryKey: ['social-status'] })
    queryClient.invalidateQueries({ queryKey: ['social-posts'] })
    queryClient.invalidateQueries({ queryKey: ['job-share'] })
  }

  const refreshAll = useMutation({ mutationFn: async () => { await refetch() } })

  return (
    <div>
      <div className="flex items-start justify-between mb-4 gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0A0A0A]">
            {fixedChannelSlug ? 'Distribution' : 'Social accounts'}
          </h2>
          <p className="text-[12px] text-[#525252] mt-1 max-w-2xl">
            {fixedChannelSlug
              ? 'Connect this channel\'s accounts to share or schedule posts from a job. Automatic posting is optional. Accounts not connected here use your account default from Settings.'
              : 'Accounts here are the default for every channel. Channels with their own pages - most do - connect them from the channel\'s Distribution tab.'}
            {posting.length > 0 && <span className="text-[#16A34A] ml-1">Automatic posting on for {posting.length}.</span>}
          </p>
        </div>
        <button onClick={() => refreshAll.mutate()} disabled={isFetching} aria-label="Refresh social accounts" title="Refresh"
          className="h-7 w-7 flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded bg-white transition-colors disabled:opacity-40 flex-shrink-0">
          <RefreshCw size={13} strokeWidth={1.5} className={isFetching ? 'animate-spin' : ''} />
        </button>
      </div>

      {limit != null && (
        <div className="mb-4 border border-[#E5E5E5] bg-[#FAFAFA] rounded-md px-4 py-3 flex items-center gap-3 flex-wrap">
          <p className="text-[12px] text-[#525252] flex-1 min-w-[16rem]">
            <strong className="text-[#0A0A0A]">Free plan:</strong> post to {limit} social account per channel.
            Paid plans can share to TikTok, Instagram, Facebook, Threads, X, LinkedIn, Pinterest, Bluesky and Telegram.
          </p>
          <Link to={upgradeHref('starter')} className={btnPrimary}>Post everywhere</Link>
        </div>
      )}

      {!fixedChannelSlug && (
        <div className="mb-5">
          <label className="block text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest mb-1.5">Channel</label>
          <select value={pickedSlug} onChange={(e) => setChannelSlug(e.target.value)}
            className="h-8 pl-3 pr-8 text-[13px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] max-w-xs">
            <option value="">Account default (all channels)</option>
            {(channels as any[]).map((ch: any) => (
              <option key={ch.slug || ch.id} value={ch.slug || ch.id}>{ch.name || ch.slug || ch.id}</option>
            ))}
          </select>
        </div>
      )}

      {isLoading ? (
        <div className="grid md:grid-cols-2 gap-3">
          {SOCIAL_PLATFORMS.slice(0, 6).map((p) => (
            <div key={p.id} className="h-[76px] border border-[#E5E5E5] rounded-md bg-white animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {SOCIAL_PLATFORMS.map((def) => (
            <PlatformCard key={def.id} def={def} status={byId[def.id]} channelSlug={channelSlug} onChanged={changed} />
          ))}
        </div>
      )}

      <RecentPosts channelSlug={channelSlug} />

      <p className="text-[11px] text-[#A3A3A3] mt-4">
        Sign-in tokens are encrypted (AES-256-GCM) and refreshed automatically. Captions and hashtags are adapted to each platform.
        You can disconnect at any time{connected.length ? '' : ' - nothing is posted until you connect an account'}.
      </p>
    </div>
  )
}
