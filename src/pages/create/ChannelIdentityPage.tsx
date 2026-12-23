import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { channelProfilesApi, voiceApi } from '@api/services'
import { useChannels } from '@hooks/useJobs'
import { apiErrorMessage } from '@lib/apiError'
import { channelCategories } from '@lib/channelCategories'
import { useCreateStore } from '@store/create'
import type { Channel } from '../../types/api'

export default function ChannelIdentityPage() {
  const [params] = useSearchParams()
  const { data: channels = [], isLoading, isError, refetch } = useChannels(false, true)
  if (isLoading) return <p className="app-page" role="status">Loading channel identity…</p>
  if (isError) return <button className="app-button" onClick={() => refetch()}>Retry loading channels</button>
  const requested = params.get('channel')
  const profile = requested ? channels.find(c => c.slug === requested)
    : channels.find(c => c.is_default) ?? channels[0]
  if (requested && !profile) return <p className="app-page">Channel unavailable.</p>
  return <IdentityForm key={profile?.slug ?? 'new'} profile={profile} returnToChannel={params.get('return') === 'channel' && !!profile} />
}

function IdentityForm({ profile, returnToChannel }: { profile?: Channel; returnToChannel: boolean }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [slug] = useState(() => profile?.slug || `preview-${crypto.randomUUID()}`)
  const [name, setName] = useState(profile?.name ?? '')
  const [niche, setNiche] = useState(profile?.niche ?? '')
  const [audience, setAudience] = useState(profile?.audience ?? '')
  const [language, setLanguage] = useState(profile?.language || 'english')
  const [category, setCategory] = useState(profile?.category_id || '27')
  const [tone, setTone] = useState(profile?.tone || 'Conversational')
  const [voice, setVoice] = useState(profile?.preview_voice_id || '')
  const [format, setFormat] = useState(profile?.default_format || 'longform')
  const { data: languages } = useQuery({ queryKey: ['dubbing-languages'], queryFn: voiceApi.languages })
  const { data: voices } = useQuery({ queryKey: ['voice-list'], queryFn: voiceApi.list })
  const save = useMutation({
    mutationFn: () => channelProfilesApi.update(slug, {
      channel_name: name.trim(), niche: niche.trim(), audience: audience.trim(), language,
      category_id: category, tone: tone.trim(), preview_voice_id: voice, default_format: format,
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['channels'] }),
        queryClient.invalidateQueries({ queryKey: ['channel-profile', slug] }),
      ])
      if (returnToChannel) {
        navigate(`/app/channels/${encodeURIComponent(slug)}/content-generation`)
        return
      }
      const draft = useCreateStore.getState()
      draft.setChannel(slug)
      draft.setVoiceId(voice)
      draft.setContentType('longform')
      navigate(`/app/create/ideas?preview=1&channel=${encodeURIComponent(slug)}`)
    },
  })
  const field = 'w-full rounded-md border border-[#D4D4D4] px-3 py-2 text-sm bg-white'
  return (
    <main className="app-page max-w-2xl mx-auto">
      <h1 className="app-page-title">Channel identity</h1>
      <p className="app-page-description">Set the audience and narration for your first preview. You can connect YouTube when you publish.</p>
      <form className="app-surface p-5 mt-5 grid sm:grid-cols-2 gap-4 text-sm" onSubmit={event => {
        event.preventDefault()
        if (!save.isPending) save.mutate()
      }}>
        <label className="sm:col-span-2">Channel name<input required maxLength={120} className={field} value={name} onChange={e => setName(e.target.value)} /></label>
        <label>Niche<input required maxLength={250} placeholder="e.g. Nordic wildlife" className={field} value={niche} onChange={e => setNiche(e.target.value)} /></label>
        <label>Audience<input required maxLength={250} placeholder="e.g. Beginner birdwatchers" className={field} value={audience} onChange={e => setAudience(e.target.value)} /></label>
        <label>Language<select className={field} value={language} onChange={e => { setLanguage(e.target.value); setVoice('') }}>
          {Array.from(new Set([language, ...(languages || [])])).map(l => <option key={l} value={l}>{l}</option>)}
        </select></label>
        <label>Category<select className={field} value={category} onChange={e => setCategory(e.target.value)}>
          {!channelCategories.some(c => c.id === category) && <option value={category}>Category {category}</option>}
          {channelCategories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select></label>
        <label>Narration tone<input required maxLength={160} className={field} value={tone} onChange={e => setTone(e.target.value)} /></label>
        <label>Narration voice<select className={field} value={voice} onChange={e => setVoice(e.target.value)}>
          <option value="">Language default</option>
          {voices?.tts_provider === 'edge' && voices.groups.map(g => <optgroup key={g.id} label={g.label}>{g.voices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</optgroup>)}
          {voice && !voices?.groups.some(g => g.voices.some(v => v.id === voice)) && <option value={voice}>{voice}</option>}
        </select></label>
        <label>Default format<select className={field} value={format} onChange={e => setFormat(e.target.value === 'short' ? 'short' : 'longform')}>
          <option value="longform">Long-form video</option><option value="short">YouTube Short</option>
        </select></label>
        <p className="text-xs text-[#525252] self-end">Your first preview uses long-form. Future projects use your saved format.</p>
        {save.isError && <p className="sm:col-span-2 text-red-700" role="alert">{apiErrorMessage(save.error, 'Could not save your channel identity.')}</p>}
        <button className="app-button app-button-primary sm:col-span-2" disabled={save.isPending || !name.trim() || !niche.trim() || !audience.trim() || !tone.trim()}>
          {save.isPending ? 'Saving…' : returnToChannel ? 'Save channel identity' : 'Save and choose a preview topic'}
        </button>
      </form>
    </main>
  )
}
