import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { jobsApi } from '@api/services'
import { apiErrorMessage } from '@lib/apiError'
import { useToast } from '@components/Toast'
import type { JobPublicationAsset } from '@/types/api'

export function useJobPublication(jobId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['job-publication', jobId],
    queryFn: () => {
      if (!jobId) throw new Error('Choose a job before checking delivery receipts.')
      return jobsApi.publication(jobId)
    },
    enabled: enabled && Boolean(jobId),
    staleTime: 5_000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

function ReceiptRow({ asset, busy, onPublish, onReconcile }: {
  asset: JobPublicationAsset
  busy: boolean
  onPublish: () => void
  onReconcile: (id: string) => void
}) {
  const [videoId, setVideoId] = useState('')
  const name = asset.asset_key === 'main' ? 'main video' : `Short ${(asset.short_index ?? 0) + 1}`
  const uncertain = asset.status === 'uploading' || asset.status === 'unconfirmed'
  return <article aria-label={`Publish ${name}`} className="border border-[#E5E5E5] rounded-md p-3 space-y-2">
    <p className="text-sm font-semibold">{name === 'main video' ? 'Main video' : name}</p>
    <p className="text-xs">{asset.status === 'accepted' ? 'Upload received; processing is checked separately.'
      : uncertain ? 'Upload active or outcome unconfirmed. Check Studio before continuing.'
        : asset.status === 'blocked' ? 'Delivery needs manual review.' : 'Ready for independent upload.'}</p>
    {asset.message && <p role="alert" className="text-xs text-[#B45309]">{asset.message}</p>}
    {asset.youtube_id && <a className="text-xs underline" target="_blank" rel="noreferrer"
      href={`https://studio.youtube.com/video/${encodeURIComponent(asset.youtube_id)}/edit`}>Open delivery in Studio</a>}
    {!['accepted', 'blocked', 'uploading', 'unconfirmed'].includes(asset.status) && <button
      type="button" className="text-sm underline disabled:opacity-50" disabled={busy} onClick={onPublish}>
      {asset.status === 'failed' || asset.status === 'preparing' ? `Retry ${name} upload` : `Upload ${name}`}
    </button>}
    {uncertain && <div className="space-y-2">
      <a className="text-xs underline block" href="https://studio.youtube.com/" target="_blank" rel="noreferrer">Find the upload in Studio</a>
      <label className="block text-xs">YouTube video ID for {name}
        <input className="block border rounded px-2 py-1 mt-1" value={videoId}
          onChange={event => setVideoId(event.target.value)} />
      </label>
      <button type="button" className="text-xs underline disabled:opacity-50"
        disabled={busy || !/^[a-zA-Z0-9_-]{11}$/.test(videoId.trim())}
        onClick={() => onReconcile(videoId.trim())}>Check and link {name}</button>
    </div>}
  </article>
}

export function JobPublicationPanel({ jobId, query, channels, defaultChannel }: {
  jobId: string
  query: ReturnType<typeof useJobPublication>
  channels: Array<{ slug: string; name?: string }>
  defaultChannel: string
}) {
  const [channel, setChannel] = useState('')
  const [privacy, setPrivacy] = useState<'public' | 'unlisted' | 'private'>('public')
  const client = useQueryClient()
  const toast = useToast()
  const assets = query.data?.version === 1 && Array.isArray(query.data.assets) ? query.data.assets : []
  const pinnedChannel = assets.find(asset => asset.status !== 'ready' && asset.channel_slug)?.channel_slug
  const selectedChannel = pinnedChannel || channel || defaultChannel
  const mutation = useMutation({
    mutationFn: ({ asset, videoId }: { asset: JobPublicationAsset; videoId?: string }) => videoId
      ? jobsApi.reconcileAsset(jobId, asset.asset_key, videoId)
      : jobsApi.publishAsset(jobId, { asset_key: asset.asset_key, channel_slug: selectedChannel, privacy_status: privacy }),
    onSuccess: result => {
      if (result.warnings.length) toast.warning(result.warnings.join(' '))
      else toast.success('Upload receipt saved; YouTube may still be processing.')
    },
    onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Delivery failed. Refresh its status before retrying.')),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['job-publication', jobId] }),
        client.invalidateQueries({ queryKey: ['job', jobId] }),
        client.invalidateQueries({ queryKey: ['jobs'] }),
        client.invalidateQueries({ queryKey: ['youtube-processing', jobId] }),
      ])
    },
  })
  return <section aria-label="Independent YouTube uploads" className="bg-white border border-[#E5E5E5] rounded-md p-5 space-y-4">
    <h2 className="text-sm font-semibold">Publish videos separately</h2>
    <p className="text-xs text-[#525252]">Each button uploads only that video. A receipt is saved before covers and other finishing steps.</p>
    {mutation.isPending && <p role="status" className="text-sm">
      {mutation.variables?.videoId ? 'Checking the existing YouTube upload…' : 'Uploading the selected video… Other uploads are locked until it finishes.'}
    </p>}
    {query.isPending ? <p className="text-sm">Checking delivery receipts…</p>
      : query.isError || query.data?.version !== 1 || !assets.length
        ? <p role="alert" className="text-sm">Separate uploads are unavailable. Update the API and publication database migration; no bundled upload will be attempted.
          {query.isError && <span className="block text-xs">{apiErrorMessage(query.error, 'Could not load delivery receipts.')}</span>}
        </p>
        : channels.length === 0 ? <Link className="text-sm underline" to="/app/channels">Connect YouTube to publish these videos</Link>
          : <>
            <div className="flex flex-wrap gap-4 text-xs">
              <div><label htmlFor={`publication-channel-${jobId}`}>Channel</label>
                <select id={`publication-channel-${jobId}`} className="block border rounded p-1" value={selectedChannel}
                disabled={mutation.isPending || Boolean(pinnedChannel)} onChange={event => setChannel(event.target.value)}>
                {channels.map(item => <option key={item.slug} value={item.slug}>{item.name || item.slug}</option>)}
              </select></div>
              <div><label htmlFor={`publication-privacy-${jobId}`}>Privacy</label>
                <select id={`publication-privacy-${jobId}`} className="block border rounded p-1" value={privacy} disabled={mutation.isPending}
                onChange={event => {
                  const value = event.target.value
                  if (value === 'public' || value === 'unlisted' || value === 'private') setPrivacy(value)
                }}>
                <option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option>
              </select></div>
            </div>
            <p className="text-xs text-[#737373]">Privacy applies only to the next upload. Existing videos are unchanged.</p>
            {assets.map(asset => <ReceiptRow key={asset.asset_key} asset={asset}
              busy={mutation.isPending || !selectedChannel} onPublish={() => mutation.mutate({ asset })}
              onReconcile={videoId => mutation.mutate({ asset, videoId })} />)}
          </>}
    <button type="button" className="text-xs underline disabled:opacity-50"
      disabled={query.isFetching || mutation.isPending} onClick={() => void query.refetch()}>Refresh delivery receipts</button>
  </section>
}
