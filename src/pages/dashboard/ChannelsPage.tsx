import React from 'react'
import {
  Tv, CheckCircle2, XCircle, AlertCircle, Star,
  ExternalLink, RefreshCw, Plus, RotateCcw, Pin, ChevronRight,
} from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useChannels } from '@hooks/useJobs'
import { channelsApi } from '@api/services'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'
import { openOAuthPopup } from '@lib/oauthPopup'
import { useAuthStore } from '@store/auth'

// ── Auth status config ────────────────────────────────────────────────────────
const authConfig: Record<string, { label: string; pill: string; icon: React.ReactNode }> = {
  ok:      { label: 'Connected',    pill: 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.6)]', icon: <CheckCircle2 size={11} strokeWidth={2} /> },
  warning: { label: 'Needs attention', pill: 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]', icon: <AlertCircle size={11} strokeWidth={1.5} /> },
  error:   { label: 'Connection error', pill: 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]', icon: <XCircle size={11} strokeWidth={1.5} /> },
  missing: { label: 'Not connected', pill: 'bg-[#F5F5F5] text-[#525252] border border-[#E5E5E5]', icon: <XCircle size={11} strokeWidth={1.5} /> },
}

// ── Avatar ────────────────────────────────────────────────────────────────────
function ChannelAvatar({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
  return (
    <div className="w-10 h-10 rounded-md bg-[#0A0A0A] text-white flex items-center justify-center font-semibold text-sm flex-shrink-0">
      {initials || <Tv size={14} strokeWidth={1.5} />}
    </div>
  )
}

// ── Skeleton card ─────────────────────────────────────────────────────────────
function SkeletonCard() {
  return (
    <div className="bg-white border border-[#E5E5E5] rounded-md p-5 space-y-4 animate-pulse">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-md bg-[#F5F5F5]" />
        <div className="flex-1 space-y-2 pt-1">
          <div className="h-3 bg-[#F5F5F5] rounded w-3/4" />
          <div className="h-2.5 bg-[#F5F5F5] rounded w-1/2" />
        </div>
      </div>
      <div className="h-6 bg-[#F5F5F5] rounded-full w-28" />
      <div className="border-t border-[#F5F5F5] pt-3 flex gap-3">
        <div className="h-2.5 bg-[#F5F5F5] rounded w-20" />
        <div className="h-2.5 bg-[#F5F5F5] rounded w-20" />
      </div>
    </div>
  )
}

// ── Stat chip ─────────────────────────────────────────────────────────────────
function StatChip({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="text-center">
      <p className="text-sm font-semibold text-[#0A0A0A] leading-none">{value}</p>
      <p className="text-[10px] text-[#A3A3A3] mt-0.5">{label}</p>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function ChannelsPage() {
  const qc = useQueryClient()
  const { addToast } = useToast()

  // Admins *may* list the whole deployment, but not by default: another account's channels in this list read
  // as "the app invented channels", and the same list feeds the Studio and Calendar channel pickers. The
  // toggle in the header is the explicit ask, and the server only honours it for admins.
  const { user } = useAuthStore()
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin'
  const [showAll, setShowAll] = React.useState(false)
  const { data: channels = [], isLoading, isFetching } = useChannels(showAll && isAdmin)
  const ch = channels as any[]

  // Mutations
  const resetAuthMutation = useMutation({
    mutationFn: (slug: string) => channelsApi.resetAuth(slug),
    onSuccess: async (data: any) => {
      if (data?.requires_oauth && data?.oauth_url) {
        const ok = await openOAuthPopup(data.oauth_url)
        addToast(ok ? 'Channel reconnected' : 'Reconnect cancelled', ok ? 'success' : 'error')
      } else {
        addToast('Channel reconnected', 'success')
      }
      qc.invalidateQueries({ queryKey: ['channels'] })
    },
    onError: () => addToast('Reset failed', 'error'),
  })

  const connectMutation = useMutation({
    mutationFn: (name: string) => channelsApi.add(name),
    onSuccess: async (data: any) => {
      if (data?.requires_oauth && data?.oauth_url) {
        const ok = await openOAuthPopup(data.oauth_url)
        addToast(ok ? 'Channel connected' : 'Connection cancelled', ok ? 'success' : 'error')
      } else {
        addToast('Channel connected', 'success')
      }
      qc.invalidateQueries({ queryKey: ['channels'] })
    },
    // `channel_limit_reached` is a structured 402 -- `detail` is an object, and
    // handing it to addToast made React throw "Objects are not valid as a React
    // child", taking the toast stack down. apiErrorMessage surfaces the backend's
    // own message, which names the limit and the upgrade path.
    onError: (err: any) => addToast(apiErrorMessage(err, 'Failed to connect channel'), 'error'),
  })

  const handleConnect = () => {
    const name = window.prompt('Name this channel (e.g. "Main Channel"):')
    if (name && name.trim()) connectMutation.mutate(name.trim())
  }

  const setDefaultMutation = useMutation({
    mutationFn: (slug: string) => channelsApi.setDefault(slug),
    onSuccess: () => { addToast('Default channel updated', 'success'); qc.invalidateQueries({ queryKey: ['channels'] }) },
    onError: () => addToast('Update failed', 'error'),
  })

  const refreshMutation = useMutation({
    mutationFn: () => channelsApi.refreshTokens(),
    onSuccess: () => { addToast('Tokens refreshed', 'success'); qc.invalidateQueries({ queryKey: ['channels'] }) },
    onError: () => addToast('Refresh failed', 'error'),
  })

  // Per-channel job stats travel with the channel response, avoiding a second Jobs request.
  function channelStats(channel: any) {
    const stats = channel.job_stats ?? {}
    const lastDate = stats.last_start
      ? new Date(stats.last_start).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
      : '—'
    return { total: stats.total ?? 0, done: stats.done ?? 0, lastDate }
  }

  return (
    <div className="min-h-screen bg-[#F7F7F6]">
      {/* Header */}
      <div className="app-page !pb-0">
      <div className="app-page-header mb-5">
        <div>
          <h1 className="app-page-title">Channels</h1>
          <p className="app-page-description">
            {showAll && isAdmin
              ? 'Every channel on the deployment. Channels owned by other accounts are labelled.'
              : 'Manage your connected YouTube channels.'}
          </p>
        </div>
        <div className="app-actions flex-wrap sm:justify-end">
          {isAdmin && (
            <div className="inline-flex h-9 items-center gap-2">
              <span className="hidden lg:inline text-[10px] font-medium uppercase tracking-[0.1em] text-[#A3A3A3]">
                Channel scope
              </span>
              <div
                className="inline-flex items-center rounded-lg border border-[#D4D4D4] bg-[#F5F5F5] p-1 text-[12px]"
                role="group"
                aria-label="Channel ownership scope"
              >
                <button
                  onClick={() => setShowAll(false)}
                  aria-pressed={!showAll}
                  className={`min-h-9 sm:min-h-8 px-3.5 rounded-md font-medium transition-all ${
                    !showAll
                      ? 'bg-white text-[#171717] shadow-[0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-[#E5E5E5]'
                      : 'text-[#737373] hover:bg-white/60 hover:text-[#171717]'
                  }`}
                >
                  Mine
                </button>
                <button
                  onClick={() => setShowAll(true)}
                  title="Admins can list every channel on the deployment"
                  aria-pressed={showAll}
                  className={`min-h-9 sm:min-h-8 px-3.5 rounded-md font-medium transition-all ${
                    showAll
                      ? 'bg-white text-[#171717] shadow-[0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-[#E5E5E5]'
                      : 'text-[#737373] hover:bg-white/60 hover:text-[#171717]'
                  }`}
                >
                  All accounts
                </button>
              </div>
            </div>
          )}
          <button
            onClick={() => refreshMutation.mutate()}
            disabled={isFetching || refreshMutation.isPending}
            className="app-button app-button-secondary"
          >
            <RefreshCw size={13} strokeWidth={1.5} className={isFetching || refreshMutation.isPending ? 'animate-spin' : ''} />
            Refresh
          </button>
          <button
            onClick={handleConnect}
            disabled={connectMutation.isPending}
            className="app-button app-button-primary"
          >
            <Plus size={13} strokeWidth={1.5} /> {connectMutation.isPending ? 'Connecting…' : 'Connect Channel'}
          </button>
        </div>
      </div>

      <div className="pt-1 pb-8">
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => <SkeletonCard key={i} />)}
          </div>
        ) : ch.length === 0 ? (
          <div className="bg-white border border-[#E5E5E5] rounded-md py-20 text-center">
            <div className="w-12 h-12 bg-[#F5F5F5] rounded-md flex items-center justify-center mx-auto mb-4">
              <Tv size={18} strokeWidth={1.5} className="text-[#A3A3A3]" />
            </div>
            <p className="font-semibold text-[#0A0A0A] text-sm mb-1">No channels connected</p>
            <p className="text-xs text-[#A3A3A3] mb-6 max-w-xs mx-auto">
              Connect a YouTube channel to start creating and publishing videos automatically.
            </p>
            <button
              onClick={handleConnect}
              disabled={connectMutation.isPending}
              className="bg-[#0A0A0A] hover:bg-[#262626] text-white px-5 py-2 rounded-md text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              <Plus size={13} strokeWidth={1.5} /> {connectMutation.isPending ? 'Connecting…' : 'Connect your first channel'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {ch.map((channel: any) => {
              const auth = authConfig[channel.auth_status] || authConfig.missing
              const stats = channelStats(channel)
              const isAuthBad = channel.auth_status === 'error' || channel.auth_status === 'missing'

              return (
                <div
                  key={channel.slug}
                  className={`app-surface app-surface-interactive p-5 flex flex-col gap-4 ${
                    isAuthBad ? 'border-[#FECDD3]' : 'border-[#E5E5E5] hover:border-[#A3A3A3]'
                  }`}
                >
                  {/* Identity */}
                  <div className="flex items-start gap-3">
                    <ChannelAvatar name={channel.name || channel.slug} />
                    <div className="min-w-0 flex-grow">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-[#0A0A0A] truncate">
                          {channel.name || channel.slug}
                        </p>
                        {channel.is_default && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FFFBEB] text-[#B45309] text-[10px] font-medium border border-[#FDE68A]">
                            <Star size={9} className="fill-[#F59E0B] text-[#F59E0B]" /> Default
                          </span>
                        )}
                        {/* Admins see every channel on the deployment, including other accounts'. Without
                            this the page looks like it invented channels the viewer never added. */}
                        {channel.is_mine === false && (
                          <span
                            className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#F5F5F5] text-[#525252] text-[10px] font-medium border border-[#E5E5E5]"
                            title="You are an admin, so every channel on the deployment is listed. This one belongs to another account."
                          >
                            {channel.owner_email || 'another account'}
                          </span>
                        )}
                      </div>
                      {channel.handle && (
                        <p className="text-xs text-[#A3A3A3] mt-0.5">{channel.handle}</p>
                      )}
                    </div>
                  </div>

                  {/* Auth status */}
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${auth.pill}`}>
                      {auth.icon} {auth.label}
                    </span>
                    {channel.channel_id && (
                      <a
                        href={`https://youtube.com/channel/${channel.channel_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-[#A3A3A3] hover:text-[#0A0A0A] inline-flex items-center gap-1 transition-colors min-h-11"
                      >
                        YouTube <ExternalLink size={10} strokeWidth={1.5} />
                      </a>
                    )}
                  </div>

                  {/* Job stats */}
                  <div className="bg-[#FAFAFA] rounded-md px-4 py-3 grid grid-cols-3 gap-2 border border-[#F5F5F5]">
                    <StatChip label="Total jobs" value={stats.total} />
                    <StatChip label="Published" value={stats.done} />
                    <StatChip label="Last job" value={stats.lastDate} />
                  </div>

                  {/* Footer actions */}
                  <div className="border-t border-[#F5F5F5] pt-3 flex flex-wrap items-center justify-between gap-2">
                    <code className="text-xs text-[#A3A3A3] bg-[#F5F5F5] px-2 py-1 rounded-md">
                      {channel.slug}
                    </code>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {!channel.is_default && (
                        <button
                          onClick={() => setDefaultMutation.mutate(channel.slug)}
                          disabled={setDefaultMutation.isPending}
                          title="Set as default"
                          className="text-xs text-[#A3A3A3] hover:text-[#0A0A0A] inline-flex items-center gap-1 transition-colors disabled:opacity-40 min-h-11"
                        >
                          <Pin size={11} strokeWidth={1.5} /> Set default
                        </button>
                      )}
                      {isAuthBad && (
                        <button
                          onClick={() => resetAuthMutation.mutate(channel.slug)}
                          disabled={resetAuthMutation.isPending}
                          className="text-xs text-[#BE123C] hover:text-[#9F1239] font-medium inline-flex items-center gap-1 transition-colors disabled:opacity-40 min-h-11"
                        >
                          <RotateCcw size={11} strokeWidth={1.5} /> Reconnect
                        </button>
                      )}
                      <Link
                        to={`/app/channels/${channel.slug}`}
                        className="text-xs text-[#525252] hover:text-[#0A0A0A] inline-flex items-center gap-0.5 transition-colors font-medium min-h-11"
                      >
                        Details <ChevronRight size={11} strokeWidth={1.5} />
                      </Link>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      </div>
    </div>
  )
}
