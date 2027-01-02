import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CheckCircle, Copy, ExternalLink, Loader2, Lock, RotateCcw, Send, Share2, Sparkles, X as XIcon, XCircle } from 'lucide-react'
import { socialApi, type JobSharePost, type JobShareVideo, type SocialConnection, type TikTokPostApproval } from '@api/services'
import { TikTokExportOptions } from '@components/TikTokExportOptions'
import { SOCIAL_PLATFORMS } from '@components/SocialAccountsPanel'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'
import { PLAN_NAMES, upgradeHref } from '@lib/planBlock'

// Job page "Share to social": post one of this job's videos now or at a set time, cancel or retry,
// and rewrite captions with AI. Every post goes through the server's posting queue, which also
// carries the channel's automatic posts (channel → Distribution) — so this shows those too.

const POLL_MS = 4000

const btnPrimary = 'h-8 px-3 text-[12px] font-medium bg-[#0A0A0A] text-white rounded hover:bg-[#262626] disabled:opacity-40 transition-colors inline-flex items-center gap-1.5'
const btnGhost = 'h-8 px-3 text-[12px] font-medium text-[#525252] border border-[#E5E5E5] bg-white rounded hover:border-[#0A0A0A] disabled:opacity-40 transition-colors inline-flex items-center gap-1.5'

function takes(status: SocialConnection, video: JobShareVideo): boolean {
  if (video.kind === 'link') return status.formats.includes('link')
  return status.formats.includes('short') || (status.formats.includes('link') && Boolean(video.youtube_url))
}

function Dot({ platform }: { platform: string }) {
  const def = SOCIAL_PLATFORMS.find((p) => p.id === platform)
  return (
    <span className="w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-white text-[11px] font-semibold"
      style={{ backgroundColor: def?.color ?? '#525252' }}>
      {(def?.label ?? platform)[0].toUpperCase()}
    </span>
  )
}

// Queue times are UTC 'YYYY-MM-DD HH:MM:SS'.
function utc(ts: string | null): Date | null {
  return ts ? new Date(`${ts.replace(' ', 'T')}Z`) : null
}

function when(date: Date): string {
  return date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const isLive = (post?: JobSharePost) => post?.status === 'queued' || post?.status === 'posting'

function LastPost({ post, onCancel, cancelling }: { post?: JobSharePost; onCancel: () => void; cancelling: boolean }) {
  if (!post || post.status === 'cancelled') return <span className="text-[11px] text-[#A3A3A3]">Not posted yet</span>
  if (post.status === 'draft') return <span className="text-xs text-blue-800">Sent to TikTok inbox · finish in TikTok</span>
  if (post.status === 'unconfirmed') return <span className="text-xs text-amber-800">Delivery unconfirmed · check the account before posting again</span>
  if (post.status === 'review') return <span className="text-xs text-amber-800">
    {post.error_message || 'Review the video and caption before sharing.'}
    <button type="button" className="ml-2 underline" disabled={cancelling} onClick={onCancel}>Dismiss</button>
  </span>
  if (post.status === 'posting') return <span className="text-[11px] text-[#525252] inline-flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> Posting…</span>
  if (post.status === 'queued') {
    const at = utc(post.scheduled_at)
    const later = at && at.getTime() > Date.now() + 60_000
    return (
      <span className="text-[11px] text-[#525252] inline-flex items-center gap-1 flex-wrap">
        <CalendarClock size={11} />
        {post.error_message ? `Retrying${at ? ` at ${when(at)}` : ''} — ${post.error_message}`
          : later && at ? `Scheduled for ${when(at)}` : 'Queued — posting shortly'}
        <button type="button" onClick={onCancel} disabled={cancelling}
          className="ml-1 text-[#A3A3A3] hover:text-[#BE123C] inline-flex items-center gap-0.5 disabled:opacity-40">
          <XIcon size={10} /> Cancel
        </button>
      </span>
    )
  }
  if (post.status === 'published') {
    return post.post_url
      ? <a href={post.post_url} target="_blank" rel="noreferrer" className="text-[11px] text-[#16A34A] inline-flex items-center gap-1 hover:underline">
          <CheckCircle size={11} /> Posted <ExternalLink size={10} />
        </a>
      : <span className="text-[11px] text-[#16A34A] inline-flex items-center gap-1"><CheckCircle size={11} /> Posted</span>
  }
  return (
    <span className="text-[11px] text-[#BE123C] inline-flex items-start gap-1" title={post.error_message ?? undefined}>
      <XCircle size={11} className="mt-0.5 flex-shrink-0" />
      <span className="line-clamp-2">Failed{post.error_message ? `: ${post.error_message}` : ''}</span>
    </span>
  )
}

// Places a creator posts to themselves: no connection and no plan needed, never automated.
function ShareYourself({ video }: { video: JobShareVideo }) {
  const toast = useToast()
  const url = video.youtube_url
  if (!url) return null
  const title = video.title
  const links = [
    { label: 'Reddit', href: `https://www.reddit.com/submit?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}` },
    { label: 'X', href: `https://x.com/intent/post?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}` },
    { label: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}` },
  ]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied.')
    } catch {
      toast.error('Could not copy — select the link instead.')
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      <span className="text-[11px] text-[#A3A3A3] mr-1">Share it yourself:</span>
      {links.map((l) => (
        <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className={btnGhost}>
          {l.label} <ExternalLink size={10} />
        </a>
      ))}
      <button type="button" className={btnGhost} onClick={copy}><Copy size={11} /> Copy link</button>
    </div>
  )
}

export function JobSharePanel({ jobId, manualOnly = false }: { jobId: string; manualOnly?: boolean }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [videoKey, setVideoKey] = useState<string>()
  const [selected, setSelected] = useState<string[]>([])
  const [captions, setCaptions] = useState<Record<string, string>>({})
  const [scheduleOn, setScheduleOn] = useState(false)
  const [scheduleAt, setScheduleAt] = useState('')
  const [tiktokDirect, setTikTokDirect] = useState(false)
  const [tiktokApproval, setTikTokApproval] = useState<TikTokPostApproval>()

  const share = useQuery({
    queryKey: ['job-share', jobId],
    queryFn: () => socialApi.jobShare(jobId),
    refetchInterval: (q) => {
      const due = (q.state.data?.posts ?? []).some((p) => p.status === 'posting' || (p.status === 'queued' &&
        (utc(p.scheduled_at)?.getTime() ?? 0) <= Date.now() + 60_000))
      return due ? POLL_MS : false
    },
  })
  const data = share.data
  const videos = data?.videos ?? []
  const video = videos.find((v) => v.key === videoKey) ?? videos.find((v) => v.available)
  const channel = data?.channel_slug

  // Newest post per platform for this video (stories are listed with their platform's Reel).
  const lastPost = useMemo(() => {
    const out: Record<string, JobSharePost> = {}
    for (const post of data?.posts ?? []) {
      if (post.asset_key === video?.key && post.post_type !== 'story' && !out[post.platform]) out[post.platform] = post
    }
    return out
  }, [data?.posts, video?.key])

  const rows = (data?.platforms ?? []).filter((p) => video && takes(p, video))
  const usable = (p: SocialConnection) => p.connected && p.active && !p.needs_reconnect
  const busy = (p: string) => isLive(lastPost[p]) || ['published', 'draft', 'unconfirmed'].includes(lastPost[p]?.status ?? '')

  // Require explicit selection for shared or inherited destinations.
  useEffect(() => {
    if (!video) return
    setCaptions({})
    setTikTokDirect(false)
    setTikTokApproval(undefined)
    setSelected(rows.filter((p) => usable(p) && !p.shared_destination && !p.inherited && !busy(p.platform) && lastPost[p.platform]?.status !== 'review').map((p) => p.platform))
  }, [video?.key, data?.platforms?.length])

  const missing = selected.filter((p) => captions[p] === undefined)
  const templates = useQuery({
    queryKey: ['job-share-captions', jobId, video?.key, missing.join(',')],
    queryFn: () => socialApi.jobCaptions(jobId, video!.key, missing),
    enabled: Boolean(video && missing.length),
    staleTime: Infinity,
  })
  useEffect(() => {
    if (templates.data) setCaptions((c) => ({ ...templates.data.captions, ...c }))
  }, [templates.data])

  const ai = useMutation({
    mutationFn: () => socialApi.jobCaptions(jobId, video!.key, selected, true),
    onSuccess: (res) => {
      setCaptions((c) => ({ ...c, ...res.captions }))
      if (res.warning) toast.info(res.warning)
      else toast.success('Captions written for each platform. Edit anything before posting.')
    },
    onError: (err) => toast.error(apiErrorMessage(err, 'The AI writer could not write captions right now.')),
  })

  const post = useMutation({
    mutationFn: ({ platforms, at }: { platforms: string[]; at?: string }) => socialApi.shareJob(jobId, video!.key,
      platforms, Object.fromEntries(platforms.map((p) => [p, captions[p] ?? ''])), at,
      tiktokDirect && platforms.includes('tiktok') ? tiktokApproval : undefined),
    onSuccess: (res) => {
      const n = res.queued.length
      const names = `${n} platform${n === 1 ? '' : 's'}`
      const at = utc(res.scheduled_at)
      toast.success(at ? `Scheduled for ${when(at)} on ${names}.` : `Posting to ${names}. Video posts can take a minute or two.`)
      if (res.duplicates.length) toast.info(`Already scheduled or posted on ${res.duplicates.join(', ')}.`)
      setSelected((s) => s.filter((p) => !res.queued.includes(p)))
      setScheduleOn(false)
      qc.invalidateQueries({ queryKey: ['job-share', jobId] })
    },
    onError: (err) => toast.error(apiErrorMessage(err, 'Could not start posting.')),
  })

  const cancel = useMutation({
    mutationFn: (postId: number) => socialApi.cancelPost(postId),
    onSuccess: () => {
      toast.success('Post cancelled.')
      qc.invalidateQueries({ queryKey: ['job-share', jobId] })
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err, 'Could not cancel — it may already be posting.'))
      qc.invalidateQueries({ queryKey: ['job-share', jobId] })
    },
  })

  const submit = (platforms: string[]) => {
    if (platforms.includes('tiktok') && tiktokDirect && !tiktokApproval) {
      toast.error('Review and approve the TikTok direct post first.')
      return
    }
    if (!scheduleOn) return post.mutate({ platforms })
    const at = new Date(scheduleAt)
    if (!scheduleAt || Number.isNaN(at.getTime()) || at.getTime() < Date.now()) {
      toast.error('Pick a time in the future.')
      return
    }
    post.mutate({ platforms, at: at.toISOString() })
  }

  if (share.isLoading) return null
  if (share.isError) return <p role="alert" className="text-sm text-red-700">
    {apiErrorMessage(share.error, 'Could not load social sharing.')} <button className="underline" onClick={() => void share.refetch()}>Retry</button>
  </p>
  if (!data?.ready) return null

  const channelHref = channel ? `/app/channels/${channel}/distribution` : '/app/settings'
  const ready = selected.filter((p) => !busy(p) && rows.some(r => r.platform === p && usable(r)))
  const limits = data.caption_limits ?? {}

  return (
    <section aria-label="Share to social" className="bg-white border border-[#E5E5E5] rounded-md p-5 space-y-4">
      <div className="flex items-start gap-3">
        <Share2 size={16} strokeWidth={1.5} className="text-[#0A0A0A] flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-[#0A0A0A] mb-0.5">Share to social</p>
          <p className="text-[12px] text-[#525252]">
            Post this video to your channel&apos;s social accounts — now or at a time you pick — with a caption
            written for each platform. {!manualOnly && <>Want it hands-off? <Link to={channelHref} className="underline">Turn on auto-post</Link> and
            eligible public releases will be queued for you.</>}
          </p>
        </div>
        {manualOnly && !channel && <p className="text-[12px] text-[#B45309]">
          Choose and save a channel in the film&apos;s YouTube settings before sharing.
        </p>}
        {manualOnly && <p className="text-[12px] text-[#525252]">
          Portrait films can be sent to compatible video destinations. Landscape films are shared as YouTube links after upload.
          Review each destination&apos;s format and duration requirements.
        </p>}
      </div>

      {videos.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Video to share">
          {videos.map((v) => (
            <button key={v.key} type="button" role="radio" aria-checked={v.key === video?.key}
              disabled={!v.available} title={v.reason ?? v.title}
              onClick={() => setVideoKey(v.key)}
              className={`h-7 px-2.5 text-[11px] rounded border transition-colors disabled:opacity-40 ${
                v.key === video?.key ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]' : 'bg-white text-[#525252] border-[#E5E5E5] hover:border-[#0A0A0A]'}`}>
              {v.label}
            </button>
          ))}
        </div>
      )}
      {video && !video.available && <p className="text-[12px] text-[#B45309]">{video.reason}</p>}
      {!video && videos.length > 0 && <p className="text-[12px] text-[#B45309]">{videos[0].reason}</p>}
      {video?.youtube_url && video.youtube_upload_privacy === 'private' && (
        <p role="status" className="text-[12px] text-[#B45309]">
          This video was uploaded as private. Most recipients cannot watch its link; check its current visibility on YouTube before sharing.
        </p>
      )}

      {video && (
        <ul className="divide-y divide-[#F5F5F5] border border-[#F5F5F5] rounded">
          {rows.map((p) => {
            const on = selected.includes(p.platform)
            const canUse = usable(p)
            return (
              <li key={p.platform} className="flex items-center gap-3 px-3 py-2">
                <input type="checkbox" className="accent-[#0A0A0A]" aria-label={`Post to ${p.label}`}
                  checked={on} disabled={!canUse || busy(p.platform)}
                  onChange={(e) => {
                    if (p.platform === 'tiktok') setTikTokApproval(undefined)
                    setSelected((s) => e.target.checked ? [...s, p.platform] : s.filter((x) => x !== p.platform))
                  }} />
                <Dot platform={p.platform} />
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] text-[#0A0A0A] truncate">
                    {p.label}{p.account_name ? <span className="text-[#A3A3A3]"> · {p.account_name}</span> : null}
                  </p>
                  {canUse && (p.shared_destination || p.inherited) && <span className="block text-xs text-amber-800">
                    {p.inherited ? 'Account default' : 'Shared destination'} · Check the account before sharing.
                  </span>}
                  {p.platform === 'linkedin' && canUse && <span className="block text-xs text-amber-800">{p.destination_kind === "organization" ? "Company Page" : "Personal profile"}</span>}
                  {(canUse || lastPost[p.platform]) && (
                    <LastPost post={lastPost[p.platform]} cancelling={cancel.isPending}
                      onCancel={() => lastPost[p.platform] && cancel.mutate(lastPost[p.platform].id)} />
                  )}
                  {!canUse && p.connected && p.needs_reconnect && <span className="text-[11px] text-[#B45309]">Reconnect needed</span>}
                  {!canUse && !p.plan_allowed && <span className="text-[11px] text-[#525252] inline-flex items-center gap-1"><Lock size={10} /> Included in every paid plan</span>}
                  {!canUse && p.plan_allowed && p.connected && !p.needs_reconnect && !p.active && (
                    <span className="text-[11px] text-[#525252] inline-flex items-center gap-1">
                      <Lock size={10} /> {p.enabled ? `Free posts to ${p.destination_limit ?? 1} account per channel` : 'Paused for this channel'}
                    </span>
                  )}
                  {!canUse && p.plan_allowed && !p.connected && <span className="text-[11px] text-[#A3A3A3]">Not connected</span>}
                </div>
                {canUse && lastPost[p.platform]?.status === 'failed' && (
                  <button type="button" className={btnGhost} disabled={post.isPending || (p.platform === 'tiktok' && !on)} onClick={() => submit([p.platform])}>
                    <RotateCcw size={11} /> Retry
                  </button>
                )}
                {!canUse && (p.needs_reconnect || (p.plan_allowed && !p.connected)) && (
                  <Link to={channelHref} className={btnGhost}>{p.needs_reconnect ? 'Reconnect' : 'Connect'}</Link>
                )}
                {!canUse && (!p.plan_allowed || (p.connected && !p.active && p.enabled && !p.needs_reconnect)) && (
                  <Link to={upgradeHref('starter')} className={btnGhost}>Upgrade to {PLAN_NAMES.starter}</Link>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {video && selected.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-medium text-[#A3A3A3] uppercase tracking-widest">Captions</p>
            <button type="button" className={btnGhost} disabled={ai.isPending} onClick={() => ai.mutate()}>
              {ai.isPending ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />} Write with AI
            </button>
          </div>
          {selected.map((p) => {
            const label = SOCIAL_PLATFORMS.find((d) => d.id === p)?.label ?? p
            const text = captions[p] ?? ''
            const limit = limits[p] ?? 2200
            return (
              <label key={p} className="block">
                <span className="flex items-center justify-between text-[11px] text-[#525252] mb-1">
                  <span>{label}</span>
                  <span className={text.length > limit ? 'text-[#BE123C]' : 'text-[#A3A3A3]'}>{text.length}/{limit}</span>
                </span>
                <textarea rows={p === 'x' || p === 'bluesky' ? 3 : 4} value={text}
                  placeholder={templates.isFetching ? 'Writing…' : ''}
                  onChange={(e) => setCaptions((c) => ({ ...c, [p]: e.target.value }))}
                  className="w-full px-3 py-2 text-[12px] bg-white border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A] resize-y" />
              </label>
            )
          })}
          <p className="text-[11px] text-[#A3A3A3]">
            Links are added where they are clickable (Facebook, Threads, LinkedIn, Bluesky, Telegram); Instagram and TikTok captions skip them.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {selected.includes('tiktok') && (
              <div className="w-full space-y-2">
                <label className="block text-sm font-medium">TikTok delivery
                  <select className="mt-1 block w-full rounded border border-neutral-300 p-2" value={tiktokDirect ? 'direct' : 'draft'}
                    onChange={event => {setTikTokApproval(undefined); setTikTokDirect(event.target.value === 'direct')}}>
                    <option value="draft">Send to TikTok inbox</option>
                    <option value="direct">Direct Post (review this video)</option>
                  </select>
                </label>
                {tiktokDirect && <TikTokExportOptions key={`${jobId}:${video.key}`} jobId={jobId} videoKey={video.key}
                  caption={captions.tiktok ?? ""} onApproval={setTikTokApproval} />}
              </div>
            )}
            <button type="button" className={btnPrimary} disabled={!ready.length || post.isPending ||
              (ready.includes('tiktok') && tiktokDirect && !tiktokApproval)} onClick={() => submit(ready)}>
              {post.isPending ? <Loader2 size={12} className="animate-spin" /> : scheduleOn ? <CalendarClock size={12} /> : <Send size={12} />}
              {scheduleOn ? 'Schedule for' : 'Post to'} {ready.length} platform{ready.length === 1 ? '' : 's'}
            </button>
            <label className="inline-flex items-center gap-1.5 text-[12px] text-[#525252]">
              <input type="checkbox" className="accent-[#0A0A0A]" checked={scheduleOn}
                onChange={(e) => setScheduleOn(e.target.checked)} />
              Schedule
            </label>
            {scheduleOn && (
              <input type="datetime-local" aria-label="Post at" value={scheduleAt}
                onChange={(e) => setScheduleAt(e.target.value)}
                className="h-8 px-2 text-[12px] border border-[#E5E5E5] rounded focus:outline-none focus:border-[#0A0A0A]" />
            )}
          </div>
        </div>
      )}

      {video && <ShareYourself video={video} />}

      {video && rows.length > 0 && !rows.some(usable) && (
        <p className="text-[12px] text-[#525252]">
          No social accounts connected to this channel yet. <Link to={channelHref} className="underline">Connect one in a click</Link> — Free includes one.
        </p>
      )}
    </section>
  )
}
