import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Music2, Play, RefreshCw, Save, Trash2 } from 'lucide-react'
import { channelProfilesApi, musicApi, type UserMusicAsset } from '@api/services'
import { useToast } from '@components/Toast'
import { apiErrorMessage } from '@lib/apiError'

export function MusicLibraryPanel({ channel }: { channel: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [mood, setMood] = useState('calm cinematic')
  const [duration, setDuration] = useState(90)
  const [prompt, setPrompt] = useState('')
  const [title, setTitle] = useState('')
  const [variation, setVariation] = useState('')
  const [busy, setBusy] = useState(false)
  const [candidate, setCandidate] = useState<UserMusicAsset & { cost_usd?: number } | null>(null)

  const history = useQuery({
    queryKey: ['studio-generated-music'],
    queryFn: musicApi.generatedHistory,
  })

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['studio-generated-music'] }),
      queryClient.invalidateQueries({ queryKey: ['music-uploads'] }),
    ])
  }

  const play = async (asset: Pick<UserMusicAsset, 'preview_url'>) => {
    const url = await musicApi.preview(asset.preview_url)
    const audio = new Audio(url)
    audio.onended = () => URL.revokeObjectURL(url)
    audio.onerror = () => URL.revokeObjectURL(url)
    void audio.play()
  }

  const saveAsDefault = async (asset: UserMusicAsset) => {
    if (!channel) {
      toast.error('Choose a destination channel first')
      return
    }
    const approved = asset.status === 'pending'
      ? (await musicApi.approveGeneration(asset.id, asset.title)).asset
      : asset
    await channelProfilesApi.update(channel, {
      background_music_mode: 'upload',
      background_music_asset_id: approved.id,
      background_music_track_id: null,
    })
    await refresh()
    toast.success(`Saved as the ${channel} music default`)
  }

  const generate = async () => {
    if (!prompt.trim()) return
    setBusy(true)
    try {
      const fullPrompt = `${mood} instrumental background music. ${prompt.trim()}`
      const quote = await musicApi.quoteGeneration({
        prompt: fullPrompt,
        duration_seconds: duration,
      })
      const result = await musicApi.generate({
        prompt: fullPrompt,
        duration_seconds: duration,
        title: title.trim() || `${mood} background`,
      })
      setCandidate(result.candidate)
      await refresh()
      toast.success(
        `Preview ready · ${quote.byok
          ? 'using your ElevenLabs key'
          : `${quote.credits} credits · ${quote.remaining ?? 0} platform generations left`}`,
      )
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Music generation failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E5E5E5] bg-white p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Music2 size={16} />
              <h2 className="text-sm font-semibold text-[#0A0A0A]">Music Library</h2>
            </div>
            <p className="text-xs text-[#737373] mt-1">
              Generate reusable ElevenLabs beds without starting a video. Platform tracks remain the free default.
            </p>
          </div>
          {channel && <span className="text-[10px] bg-[#F5F5F5] rounded px-2 py-1 text-[#525252]">Channel: {channel}</span>}
        </div>

        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          <label className="text-[11px] text-[#525252]">
            Track title
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Calm science bed"
              className="mt-1 w-full h-9 px-3 text-[12px] border border-[#E5E5E5] rounded"
            />
          </label>
          <label className="text-[11px] text-[#525252]">
            Mood
            <select
              value={mood}
              onChange={(event) => setMood(event.target.value)}
              className="mt-1 w-full h-9 px-3 text-[12px] border border-[#E5E5E5] rounded bg-white"
            >
              <option value="calm cinematic">Calm cinematic</option>
              <option value="suspenseful documentary">Suspenseful</option>
              <option value="uplifting hopeful">Uplifting</option>
              <option value="emotional reflective">Emotional</option>
              <option value="playful warm">Playful</option>
            </select>
          </label>
          <label className="sm:col-span-2 text-[11px] text-[#525252]">
            Style description
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              placeholder="Minimal piano, soft strings, restrained pulse, clear space for narration"
              className="mt-1 w-full px-3 py-2 text-[12px] border border-[#E5E5E5] rounded resize-none"
            />
          </label>
          <label className="text-[11px] text-[#525252]">
            Length
            <select
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
              className="mt-1 w-full h-9 px-3 text-[12px] border border-[#E5E5E5] rounded bg-white"
            >
              {[60, 90, 120, 180].map((value) => <option key={value} value={value}>{value} seconds</option>)}
            </select>
          </label>
          <div className="flex items-end justify-between gap-3">
            <p className="text-[11px] text-[#737373] pb-2">Instrumental · estimated ${(duration / 60 * 0.15).toFixed(2)}</p>
            <button
              onClick={generate}
              disabled={busy || !prompt.trim()}
              className="h-9 px-4 bg-[#0A0A0A] text-white text-[12px] font-medium rounded disabled:opacity-40 flex items-center gap-1.5"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Music2 size={12} />}
              Generate preview
            </button>
          </div>
        </div>

        {candidate && (
          <div className="mt-4 rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium">{candidate.title}</p>
              <p className="text-[10px] text-[#737373]">ElevenLabs · {Math.round(candidate.duration_seconds)}s · ${candidate.cost_usd?.toFixed(2)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void play(candidate)} className="h-8 px-3 text-[11px] border border-[#E5E5E5] rounded bg-white flex items-center gap-1.5">
                <Play size={11} /> Preview
              </button>
              <button
                onClick={async () => {
                  const approved = await musicApi.approveGeneration(candidate.id, candidate.title)
                  setCandidate(approved.asset)
                  await refresh()
                  toast.success('Saved to My Music')
                }}
                className="h-8 px-3 text-[11px] border border-[#E5E5E5] rounded bg-white flex items-center gap-1.5"
              >
                <Save size={11} /> Save
              </button>
              <button onClick={() => void saveAsDefault(candidate)} className="h-8 px-3 text-[11px] bg-[#0A0A0A] text-white rounded">
                Set channel default
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#E5E5E5] bg-white p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold">Generated music history</h3>
          <button onClick={() => void history.refetch()} className="h-7 px-2 text-[11px] border border-[#E5E5E5] rounded flex items-center gap-1.5">
            <RefreshCw size={11} /> Refresh
          </button>
        </div>
        {history.isLoading ? (
          <Loader2 size={18} className="animate-spin text-[#A3A3A3]" />
        ) : !history.data?.assets.length ? (
          <p className="text-xs text-[#737373]">No generated tracks yet.</p>
        ) : (
          <div className="space-y-2">
            {history.data.assets.map((asset) => (
              <div key={asset.id} className="border border-[#E5E5E5] rounded p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium truncate">{asset.title}</p>
                    <p className="text-[10px] text-[#737373]">
                      ElevenLabs · {Math.round(asset.duration_seconds)}s
                      {asset.generation_cost_usd != null ? ` · $${asset.generation_cost_usd.toFixed(2)}` : ''}
                      {asset.status === 'pending' ? ' · unsaved preview' : ''}
                    </p>
                    {asset.generation_prompt && (
                      <p className="text-[10px] text-[#A3A3A3] mt-1 line-clamp-1">{asset.generation_prompt}</p>
                    )}
                  </div>
                  <button
                    aria-label={`Delete ${asset.title}`}
                    onClick={async () => {
                      if (!window.confirm(`Delete “${asset.title}”?`)) return
                      await musicApi.deleteAsset(asset.id)
                      await refresh()
                    }}
                    className="text-[#A3A3A3] hover:text-[#DC2626]"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  <button onClick={() => void play(asset)} className="h-7 px-2.5 text-[10px] border border-[#E5E5E5] rounded flex items-center gap-1">
                    <Play size={10} /> Preview
                  </button>
                  <button onClick={() => void saveAsDefault(asset)} className="h-7 px-2.5 text-[10px] bg-[#0A0A0A] text-white rounded">
                    Set as channel default
                  </button>
                  <input
                    value={variation}
                    onChange={(event) => setVariation(event.target.value)}
                    placeholder="Variation note"
                    className="h-7 min-w-32 flex-1 px-2 text-[10px] border border-[#E5E5E5] rounded"
                  />
                  <button
                    onClick={async () => {
                      const quote = await musicApi.quoteGeneration({
                        prompt: asset.generation_prompt || mood,
                        duration_seconds: Math.round(asset.duration_seconds || 90),
                      })
                      if (!window.confirm(`Generate a variation for ${quote.byok ? 'your ElevenLabs account' : `${quote.credits} credits`}?`)) return
                      setBusy(true)
                      try {
                        const result = await musicApi.regenerate(asset.id, variation)
                        setCandidate(result.candidate)
                        setVariation('')
                        await refresh()
                      } finally {
                        setBusy(false)
                      }
                    }}
                    disabled={busy}
                    className="h-7 px-2.5 text-[10px] border border-[#E5E5E5] rounded disabled:opacity-40"
                  >
                    Regenerate
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
