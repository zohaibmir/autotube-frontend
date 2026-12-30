import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { socialApi, type TikTokPostApproval } from '@api/services'
import { apiErrorMessage } from '@lib/apiError'

const PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Everyone',
  MUTUAL_FOLLOW_FRIENDS: 'Friends',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Only me',
}

export function TikTokExportOptions({ jobId, videoKey, caption, onApproval }: {
  jobId: string
  videoKey: string
  caption: string
  onApproval: (approval: TikTokPostApproval | undefined) => void
}) {
  const creator = useQuery({
    queryKey: ['tiktok-export', jobId, videoKey],
    queryFn: () => socialApi.tiktokPreview(jobId, videoKey),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const media = useQuery({
    queryKey: ['tiktok-export-video', jobId, videoKey],
    queryFn: () => socialApi.tiktokVideo(jobId, videoKey),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
  const [url, setUrl] = useState('')
  const [privacy, setPrivacy] = useState('')
  const [consent, setConsent] = useState(false)
  const [approvedCaption, setApprovedCaption] = useState<string>()
  const [comment, setComment] = useState(false)
  const [duet, setDuet] = useState(false)
  const [stitch, setStitch] = useState(false)
  const [disclosure, setDisclosure] = useState(false)
  const [ownBrand, setOwnBrand] = useState(false)
  const [partnerBrand, setPartnerBrand] = useState(false)
  const info = creator.data

  useEffect(() => {
    if (!media.data) return
    const objectUrl = URL.createObjectURL(media.data)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [media.data])

  useEffect(() => {
    setPrivacy('')
    setConsent(false)
    setComment(false)
    setDuet(false)
    setStitch(false)
    setDisclosure(false)
    setOwnBrand(false)
    setPartnerBrand(false)
  }, [info?.approval_token])

  useEffect(() => {
    const valid = info && url && !creator.isFetching && !creator.isError && !media.isFetching &&
      !media.isError && consent && approvedCaption === caption && info.privacy_level_options.includes(privacy) &&
      (!disclosure || ownBrand || partnerBrand) && !(disclosure && partnerBrand && privacy === 'SELF_ONLY')
    onApproval(valid ? {
      approval_token: info.approval_token,
      privacy_level: privacy,
      consent,
      allow_comment: comment && !info.comment_disabled,
      allow_duet: duet && !info.duet_disabled,
      allow_stitch: stitch && !info.stitch_disabled,
      brand_organic_toggle: disclosure && ownBrand,
      brand_content_toggle: disclosure && partnerBrand,
    } : undefined)
  }, [info, url, privacy, consent, approvedCaption, caption, comment, duet, stitch, disclosure, ownBrand, partnerBrand,
    creator.isFetching, creator.isError, media.isFetching, media.isError, onApproval])

  if (creator.isError || media.isError) return <p role="alert" className="text-sm text-red-700">
    {apiErrorMessage(creator.error || media.error, 'TikTok preview is unavailable.')}
    <button type="button" className="ml-2 underline" onClick={() => {void creator.refetch(); void media.refetch()}}>Retry</button>
  </p>
  if (!info || creator.isFetching || !url || media.isFetching) return <p role="status" className="text-sm">Loading TikTok creator and video preview…</p>

  const toggle = (label: string, checked: boolean, change: (checked: boolean) => void, disabled = false) => (
    <label className={`flex items-center gap-2 text-sm ${disabled ? 'text-neutral-400' : 'text-neutral-800'}`}>
      <input type="checkbox" checked={checked} disabled={disabled}
        onChange={event => {change(event.target.checked); setConsent(false)}} />
      {label}
    </label>
  )
  return <div className="space-y-3 rounded-md border border-neutral-200 bg-neutral-50 p-4">
    <div>
      <p className="text-sm font-semibold">Direct Post to {info.creator_nickname}</p>
      <p className="text-xs text-neutral-600">{info.creator_username ? `@${info.creator_username} · ` : ''}
        {Math.round(info.duration_seconds)}s video · {info.max_video_post_duration_sec}s limit</p>
    </div>
    <video src={url} controls playsInline preload="metadata" className="max-h-64 max-w-full rounded bg-black" aria-label="TikTok export video preview" />
    <label className="block text-sm">Who can watch?
      <select aria-label="TikTok privacy" className="mt-1 block w-full rounded border border-neutral-300 bg-white p-2"
        value={privacy} onChange={event => {setPrivacy(event.target.value); setConsent(false)}}>
        <option value="">Choose privacy</option>
        {info.privacy_level_options.map(option => <option key={option} value={option}
          disabled={disclosure && partnerBrand && option === 'SELF_ONLY'}>{PRIVACY_LABELS[option] || option}</option>)}
      </select>
    </label>
    {info.privacy_level_options.every(option => option === 'SELF_ONLY') && <p className="text-xs text-neutral-600">Private test publishing is available for this account.</p>}
    <fieldset className="space-y-2"><legend className="text-sm font-medium mb-1">Allow interactions</legend>
      {toggle('Comments', comment, setComment, info.comment_disabled)}
      {toggle('Duet', duet, setDuet, info.duet_disabled)}
      {toggle('Stitch', stitch, setStitch, info.stitch_disabled)}
    </fieldset>
    {toggle('Disclose promotional content', disclosure, setDisclosure)}
    {disclosure && <div className="pl-4 space-y-2">
      {toggle('Your brand (promotional content)', ownBrand, setOwnBrand)}
      {toggle('Another brand (paid partnership)', partnerBrand, setPartnerBrand, privacy === 'SELF_ONLY')}
      <p className="text-xs text-neutral-600">Paid partnerships require an eligible public or friends audience.</p>
    </div>}
    <p className="text-xs text-neutral-600">The video will be marked AI-generated. TikTok may take a few minutes to process it.</p>
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={consent && approvedCaption === caption} onChange={event => {setConsent(event.target.checked); setApprovedCaption(caption)}} />
      <span>I approve sharing this video and caption and agree to TikTok’s <a className="underline" href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">Music Usage Confirmation</a>
        {disclosure && partnerBrand && <> and <a className="underline" href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer">Branded Content Policy</a></>}.</span>
    </label>
  </div>
}
