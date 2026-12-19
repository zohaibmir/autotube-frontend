import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { kidsApi, type SavedRoughCut } from '@api/services'
import { CreativeHelp } from '@components/studio/CreativeHelp'
import { apiErrorMessage } from '@lib/apiError'
import { useAuthStore } from '@store/auth'

type Shot = {
  segment_number: number
  visual_keyword: string
  narration: string
  duration_seconds?: number
  speaker?: string
  visible_cast?: string[]
}

type CastReference = { profile_name: string; image_data_url?: string }

function useLocalMedia(file?: Blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file) {
      setUrl('')
      return
    }
    const source = URL.createObjectURL(file)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [file])
  return url
}

export function StoryboardRoughCut({ genId, shots, cast, settingImage, vertical, song, onApprovalChanged, onOpenSample }: {
  genId: string
  onApprovalChanged: (saved: SavedRoughCut | null) => void
  shots: Shot[]
  cast: CastReference[]
  settingImage?: string
  vertical: boolean
  song?: boolean
  onOpenSample?: (id: string) => Promise<void>
}) {
  const [stills, setStills] = useState<Record<number, File>>({})
  const [lengths, setLengths] = useState<Record<number, number>>({})
  const [soundtrack, setSoundtrack] = useState<File>()
  const [trackLength, setTrackLength] = useState(0)
  const [saving, setSaving] = useState(false)
  const [sampleCount, setSampleCount] = useState<1 | 2>(2)
  const [preparingSample, setPreparingSample] = useState(false)
  const [generatingSong, setGeneratingSong] = useState(false)
  const [provider, setProvider] = useState<'elevenlabs' | 'suno'>('elevenlabs')
  const [musicDirection, setMusicDirection] = useState('')

  const [open, setOpen] = useState(false)
  const owner = useAuthStore(state => state.user?.id)
  const client = useQueryClient()
  const key = ['kids-rough-cut', owner, genId]
  const songQuote = useQuery({
    queryKey: [...key, 'song-quote', shots.map(shot => [shot.segment_number, shot.duration_seconds, shot.narration])],
    queryFn: () => kidsApi.roughCutSongQuote(genId),
    enabled: open && !!owner && !!song, retry: false,
  })
  const approved = useQuery({
    queryKey: key, queryFn: () => kidsApi.getRoughCut(genId),
    enabled: open && !!owner, retry: false,
  }).data
  const savedTrack = useQuery({
    queryKey: [...key, approved?.id, 'audio'], queryFn: () => kidsApi.roughCutRecording(genId),
    enabled: open && !!approved?.id && !soundtrack, retry: false,
  })
  const savedBlob = savedTrack.data instanceof Blob ? savedTrack.data : undefined
  const [error, setError] = useState('')
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const clock = useRef({ time: 0, startedAt: 0 })
  const audio = useRef<HTMLAudioElement>(null)
  const playbackRequest = useRef(0)
  const soundtrackUrl = useLocalMedia(soundtrack ?? savedBlob)

  let duration = 0
  const timeline = shots.map((shot, index) => {
    const start = duration
    duration += lengths[shot.segment_number] ?? (!approved?.stale ? approved?.durations[index] : undefined) ?? shot.duration_seconds ?? 5
    return { shot, start, end: duration }
  })
  const active = timeline.find(item => time < item.end) ?? timeline[timeline.length - 1]
  const segment = active?.shot.segment_number
  const still = useLocalMedia(segment === undefined ? undefined : stills[segment])
  const castReference = cast.find(profile => profile.image_data_url &&
    (active?.shot.visible_cast?.includes(profile.profile_name) ??
     (active?.shot.speaker === profile.profile_name)))?.image_data_url
  const picture = still || settingImage || castReference

  useEffect(() => {
    if (!playing) return
    let frame = 0
    function tick(now: number) {
      const elapsed = clock.current.time + (now - clock.current.startedAt) / 1000
      if (elapsed >= duration) {
        audio.current?.pause()
        setTime(duration)
        setPlaying(false)
        return
      }
      setTime(elapsed)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, duration])

  function pause() {
    playbackRequest.current++
    audio.current?.pause()
    setPlaying(false)
  }

  function seek(next: number) {
    pause()
    setTime(Math.max(0, Math.min(next, duration)))
  }

  async function play() {
    const request = ++playbackRequest.current
    const start = time >= duration ? 0 : time
    const media = audio.current
    setError('')
    if ((soundtrack || approved) && (!media || !Number.isFinite(media.duration) || !media.duration)) {
      setError('The recording could not be loaded. Remove it or choose another audio file.')
      return
    }
    if (media && start < media.duration) {
      try {
        media.currentTime = start
        await media.play()
      } catch {
        if (playbackRequest.current === request) setError('The recording could not be played. Try a supported MP3 or WAV file.')
        return
      }
      if (!media.isConnected || media.paused) return
    }
    if (playbackRequest.current !== request) return
    clock.current = { time: start, startedAt: performance.now() }
    setTime(start)
    setPlaying(true)
  }

  function changeTrack(file?: File) {
    pause()
    setError('')
    setTrackLength(0)
    setSoundtrack(file)
  }

  const scaledTimings = trackLength > 0 && trackLength <= 180 && duration > 0
    ? timeline.map(item => ({
      id: item.shot.segment_number,
      duration: Math.round(item.end / duration * trackLength * 1000) / 1000 -
        Math.round(item.start / duration * trackLength * 1000) / 1000,
    })) : []
  const canFit = scaledTimings.length > 0 && scaledTimings.every(item => item.duration >= 1 && item.duration <= 60)

  async function generateSong() {
    pause()
    setGeneratingSong(true)
    setError('')
    try {
      const blob = await kidsApi.generateRoughCutSong(genId, provider, musicDirection)
      changeTrack(new File([blob], `${provider}-song.mp3`, {type: 'audio/mpeg'}))
      setTime(0)
    } catch (issue) {
      setError(apiErrorMessage(issue, 'Could not generate the song audition.'))
    } finally { setGeneratingSong(false) }
  }

  async function approveCut() {
    if (saving) return
    const recording = soundtrack ?? (savedBlob && approved && new File([savedBlob], approved.label))
    if (!recording) return
    pause()
    setSaving(true)
    setError('')
    try {
      const updated = await kidsApi.approveRoughCut(genId, timeline.map(item => item.end - item.start), recording)
      if (savedBlob) client.setQueryData([...key, updated.id, 'audio'], savedBlob)
      client.setQueryData(key, updated)
      setLengths({})
      onApprovalChanged(updated)
    } catch (issue) {
      setError(apiErrorMessage(issue, 'Could not approve this rough cut.'))
    } finally { setSaving(false) }
  }

  async function clearApproval() {
    if (!approved || saving) return
    pause()
    setSaving(true)
    setError('')
    try {
      await kidsApi.clearRoughCut(genId, approved.id)
      client.setQueryData(key, null)
      onApprovalChanged(null)
    } catch (issue) {
      setError(apiErrorMessage(issue, 'Could not clear approval.'))
    } finally { setSaving(false) }
  }

  async function prepareSample() {
    if (!approved || approved.stale || segment === undefined || !onOpenSample) return
    pause()
    setPreparingSample(true)
    setError('')
    try {
      const count = shots.findIndex(shot => shot.segment_number === segment) === shots.length - 1 ? 1 : sampleCount
      const result = await kidsApi.prepareRoughCutSample(genId, approved.id, segment, count)
      await onOpenSample(result.gen_id)
    } catch (issue) {
      setError(apiErrorMessage(issue, 'Could not prepare the animation sample.'))
    } finally {
      setPreparingSample(false)
    }
  }

  if (!active || segment === undefined) return null

  return (
    <details className="rounded-lg border bg-white" onToggle={event => {
      setOpen(event.currentTarget.open)
      if (!event.currentTarget.open) pause()
    }}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Rough-cut preview</summary>
      <section aria-label="Rough-cut preview" className="space-y-3 border-t p-4 text-sm">
        <p className="text-xs text-neutral-600">Play the storyboard with your recording and stills. Approve the recording and timing to use them in the final render. Stills are preview references.</p>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <div className={`relative flex items-center justify-center overflow-hidden rounded-md bg-neutral-900 text-white ${vertical ? 'mx-auto aspect-[9/16] w-full max-w-[180px]' : 'aspect-video'}`}>
              {picture ? <img src={picture} alt={still ? `Shot ${segment} still` : 'Story reference artwork'}
                className="h-full w-full object-contain" /> :
                <p className="max-w-prose overflow-auto p-4 text-center text-xs">{active.shot.visual_keyword || 'Add visual direction or a still for this shot.'}</p>}
              {picture && <span className="absolute bottom-2 left-2 rounded bg-black/75 px-2 py-1 text-xs">
                {still ? `Shot ${segment}` : settingImage ? 'Setting reference' : 'Cast reference'}
              </span>}
            </div>
            <div className="flex items-center gap-3">
              <button type="button" className="rounded border px-3 py-1.5" onClick={playing ? pause : () => void play()}>
                {playing ? 'Pause rough cut' : 'Play rough cut'}
              </button>
              <span className="text-xs tabular-nums">{Math.min(time, duration).toFixed(1)} / {duration.toFixed(1)} s</span>
            </div>
            <input aria-label="Rough-cut playhead" type="range" min={0} max={duration} step={0.1}
              value={Math.min(time, duration)} onChange={event => seek(Number(event.target.value))} className="w-full" />
            <ol aria-label="Rough-cut shots" className="flex flex-wrap gap-1">
              {timeline.map(item => (
                <li key={item.shot.segment_number}>
                  <button type="button" aria-pressed={item === active} onClick={() => seek(item.start)}
                    className={`rounded border px-2 py-1 text-xs ${item === active ? 'bg-neutral-900 text-white' : 'bg-white'}`}>
                    Shot {item.shot.segment_number}
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div className="space-y-3">
            <div>
              <h3 className="font-medium">Shot {segment}</h3>
              <p>{active.shot.visual_keyword}</p>
              {active.shot.narration && <p className="mt-1 whitespace-pre-line text-neutral-600">
                {active.shot.speaker && <strong>{active.shot.speaker} · </strong>}{active.shot.narration}
              </p>}
            </div>
            <label className="block text-xs">Shot length in preview
              <input type="number" min={1} max={60} step={0.5}
                value={Math.round((active.end - active.start) * 1000) / 1000}
                onChange={event => {
                  const value = Number(event.target.value)
                  if (value >= 1 && value <= 60) {
                    seek(active.start)
                    setLengths(previous => ({...previous, [segment]: value}))
                  }
                }} className="mt-1 block w-24 rounded border p-1" />
            </label>
            <label className="block text-xs">Shot {segment} still
              <input type="file" accept="image/png,image/jpeg,image/webp" className="mt-1 block w-full"
                onChange={event => {
                  const file = event.target.files?.[0]
                  if (file) setStills(previous => ({...previous, [segment]: file}))
                  event.target.value = ''
                }} />
            </label>
            {stills[segment] && <button type="button" className="text-xs underline" onClick={() =>
              setStills(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => id !== String(segment))))
            }>Remove shot still</button>}
            {song && <section aria-label="Continuous song audition" className="space-y-2 rounded border p-3">
              <h3 className="font-medium">Generate one continuous song</h3>
              <p className="text-xs text-neutral-600">Hear your storyboard lyrics as one recording. Approve the timing only after listening.</p>
              <label className="block text-xs">Music provider
                <select value={provider} disabled={generatingSong} className="mt-1 block w-full rounded border p-1"
                  onChange={event => setProvider(event.target.value as 'elevenlabs' | 'suno')}>
                  <option value="elevenlabs">ElevenLabs Music</option>
                  <option value="suno">Suno</option>
                </select>
              </label>
              <label className="block text-xs">Song direction (optional)
                <textarea value={musicDirection} maxLength={960} disabled={generatingSong}
                  onChange={event => setMusicDirection(event.target.value)} rows={2}
                  className="mt-1 block w-full rounded border p-1" placeholder="Playful melody, steady tempo and clear singing" />
              </label>
              <CreativeHelp field="music direction" projectId={genId} value={musicDirection}
                context={JSON.stringify({provider, duration, shots: shots.map(shot => ({
                  line: shot.narration, action: shot.visual_keyword,
                }))})} disabled={generatingSong || saving} onApply={setMusicDirection} />
              {songQuote.isError && <p className="text-xs text-red-700">Could not estimate the song. <button type="button" className="underline" onClick={() => void songQuote.refetch()}>Retry</button></p>}
              <button type="button" className="rounded border px-3 py-1 text-xs disabled:opacity-40"
                disabled={!songQuote.data || generatingSong || saving} onClick={() => void generateSong()}>
                {generatingSong ? 'Generating song…' : `Generate song audition${songQuote.data ? ` · ${songQuote.data.credits} credits` : ''}`}
              </button>
              {songQuote.data && <p className="text-xs">Target duration · {songQuote.data.duration_seconds}s. Actual song length may vary.</p>}
            </section>}
            <label className="block text-xs">Rough-cut soundtrack
              <input type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" className="mt-1 block w-full"
                onChange={event => {
                  if (event.target.files?.[0]) changeTrack(event.target.files[0])
                  event.target.value = ''
                }} />
            </label>
            {soundtrack && <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="break-all">{soundtrack.name}</span>
              <button type="button" className="underline" onClick={() => changeTrack()}>Remove recording</button>
              {soundtrackUrl && <a className="text-xs underline" href={soundtrackUrl} download={soundtrack.name}>Download recording</a>}
              {canFit && Math.abs(trackLength - duration) > .1 && <button type="button" className="text-xs underline"
                onClick={() => {
                  pause()
                  setLengths(Object.fromEntries(scaledTimings.map(item => [item.id, Math.round(item.duration * 1000) / 1000])))
                  setTime(0)
                }}>Fit shot timings to recording</button>}
              {trackLength > 0 && Math.abs(trackLength - duration) > 0.1 &&
                <p className="basis-full text-neutral-600">Recording {trackLength.toFixed(1)} s · storyboard {duration.toFixed(1)} s</p>}
            </div>}
            {approved && <p role="status" className="text-xs">
              {approved.stale ? 'Storyboard edited. Approve the rough cut again before rendering.' : `Approved recording · ${approved.label}`}
            </p>}
            {approved && !approved.stale && onOpenSample && <div className="space-y-2 rounded border p-2 text-xs">
              <p className="font-medium">Preview animation before the full episode</p>
              <p>Prepare a separate sample starting at shot {segment}. Review its render price before spending video credits.</p>
              <label>Sample length
                <select className="ml-1 rounded border p-1" value={active === timeline[timeline.length - 1] ? 1 : sampleCount}
                  disabled={active === timeline[timeline.length - 1] || preparingSample}
                  onChange={event => setSampleCount(Number(event.target.value) as 1 | 2)}>
                  <option value={1}>One shot</option><option value={2}>Two consecutive shots</option>
                </select>
              </label>
              <button type="button" disabled={saving || preparingSample || generatingSong} className="block rounded border px-2 py-1"
                onClick={() => void prepareSample()}>{preparingSample ? 'Preparing sample…' : 'Prepare animation sample'}</button>
            </div>}
            {savedTrack.isError && !soundtrack && <p className="text-xs text-red-700">Could not reload the recording. Attach a new copy to preview it.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="rounded border px-3 py-1.5 text-xs disabled:opacity-40"
                disabled={saving || generatingSong || (!soundtrack && !savedBlob)} onClick={() => void approveCut()}>
                {saving ? 'Saving…' : 'Approve rough cut for render'}
              </button>
              {approved && <button type="button" className="text-xs underline" disabled={saving}
                onClick={() => void clearApproval()}>Clear rough-cut approval</button>}
            </div>
            {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
            {soundtrackUrl && <audio ref={audio} src={soundtrackUrl} preload="metadata"
              onLoadedMetadata={event => setTrackLength(event.currentTarget.duration)}
              onError={() => setError('This recording could not be loaded. Choose another audio file.')} />}
          </div>
        </div>
      </section>
    </details>
  )
}
