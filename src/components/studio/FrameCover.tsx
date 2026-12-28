import { useState, type RefObject } from 'react'
import { composeThumbnail, defaultOverlayForAspect, prepareThumbnailImage, type OverlayPosition } from '@lib/thumbnailOverlay'
import { apiErrorMessage } from '@lib/apiError'
import { useAuthStore } from '@store/auth'
import apiClient from '@api/client'

type CoverStyling = {color: string; position: OverlayPosition | ''}
type CoverCandidate = {image: string; label: string; styling?: CoverStyling; reference?: string}
type ArtworkInput = {reference: string; direction: string; portrait: boolean; poster: boolean; poster_title: string; style_reference: string}
type ArtworkQuote = {signature: string; credits: number; byok: boolean; quality: string; takes: string[]; input: ArtworkInput}

const suggestedFrames = [
  {label: 'Opening', fraction: 0.15}, {label: 'Middle', fraction: 0.5}, {label: 'Ending', fraction: 0.85},
]

const cinematicPosterDirection = 'Create a dramatic film-poster composition based on this image. Make the main characters large and expressive on the right, with a striking setting behind them. Use cinematic light, rich color and strong contrast. Leave uncluttered space on the left for a large title. Preserve the reference characters and visual style; do not add characters.'

function seekFrame(player: HTMLVideoElement, time: number) {
  if (Math.abs(player.currentTime - time) < 0.005 && player.readyState >= 2 && !player.seeking) {
    return Promise.resolve()
  }
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout)
      player.removeEventListener('seeked', ready)
      player.removeEventListener('error', failed)
    }
    const ready = () => { cleanup(); resolve() }
    const failed = () => { cleanup(); reject(new Error('Could not read the suggested frame.')) }
    const timeout = setTimeout(failed, 5000)
    player.addEventListener('seeked', ready, {once: true})
    player.addEventListener('error', failed, {once: true})
    player.currentTime = time
  })
}

export function FrameCover({ video, save, load, name, aiArtwork = false, posterTitle }: {
  video: RefObject<HTMLVideoElement | null>
  load: () => Promise<string | null>
  save: (image: string) => Promise<void>
  name: string
  aiArtwork?: boolean
  posterTitle?: string
}) {
  const owner = useAuthStore(state => state.user?.id)
  const preferenceKey = owner ? `vidora.cover-styling.${owner}` : undefined
  const [preferences] = useState<CoverStyling | undefined>(() => {
    if (!preferenceKey) return undefined
    try {
      const stored: {color?: string; position?: OverlayPosition} = JSON.parse(localStorage.getItem(preferenceKey) || '{}')
      return {
        color: stored.color === '#FFFFFF' || stored.color === '#FFDC32' ? stored.color : '',
        position: stored.position && ['top', 'middle', 'bottom'].includes(stored.position) ? stored.position : '',
      }
    } catch { return undefined }
  })
  const [headline, setHeadline] = useState('')
  const [titleColor, setTitleColor] = useState(preferences?.color ?? '')
  const [titlePosition, setTitlePosition] = useState<OverlayPosition | ''>(preferences?.position ?? '')
  const [preview, setPreview] = useState('')
  const [savedImage, setSavedImage] = useState('')
  const [candidates, setCandidates] = useState<CoverCandidate[]>([])
  const saved = !!preview && savedImage === preview
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [direction, setDirection] = useState('')
  const [poster, setPoster] = useState(false)
  const [styleReference, setStyleReference] = useState('')
  const [quote, setQuote] = useState<ArtworkQuote | null>(null)
  const selectedReference = candidates.find(item => item.image === preview)?.reference || preview
  const quoteMatches = !!quote && quote.input.reference === selectedReference &&
    quote.input.direction === direction && quote.input.poster === poster &&
    quote.input.poster_title === (poster ? headline.trim() : '') &&
    quote.input.style_reference === (poster ? styleReference : '')

  const [loaded, setLoaded] = useState(false)
  const [duration, setDuration] = useState(0)
  async function open() {
    if (loaded || busy) return
    setBusy(true)
    setDuration(video.current?.duration || 0)
    try {
      const current = await load()
      if (current) {
        setPreview(current)
        setSavedImage(current)
        setCandidates([{image: current, label: 'Cover on opening'}])
      }
      setLoaded(true)
    } catch (e) { setError(apiErrorMessage(e, 'Could not load the saved cover.')) }
    finally { setBusy(false) }
  }
  async function composeFrame(player: HTMLVideoElement) {
    const portrait = player.videoHeight > player.videoWidth
    const canvas = document.createElement('canvas')
    canvas.width = portrait ? 720 : 1280
    canvas.height = portrait ? 1280 : 720
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Frame capture is unavailable.')
    context.drawImage(player, 0, 0, canvas.width, canvas.height)
    const style = defaultOverlayForAspect(portrait, headline)
    style.fontSize = portrait ? 72 : 80
    if (titleColor) style.color = titleColor
    if (titlePosition) style.position = titlePosition
    const reference = canvas.toDataURL('image/jpeg', 0.9)
    const image = await composeThumbnail(reference, style, {w: canvas.width, h: canvas.height})
    return {image, reference}
  }

  async function capture() {
    const player = video.current
    if (!player || player.readyState < 2) {
      setError('Play or scrub the video to a frame first.')
      return
    }
    if (player.seeking) { setError('Wait for the selected frame to appear, then capture it.'); return }
    player.pause()
    setBusy(true)
    setError('')
    try {
      const {image, reference} = await composeFrame(player)
      const label = `Frame at ${player.currentTime.toFixed(1)}s${headline ? ' · ' + headline : ''}`
      const styling = headline.trim() ? {color: titleColor, position: titlePosition} : undefined
      setCandidates(items => items.some(item => item.image === image) ? items : [...items, {image, reference, label, styling}])
      setPreview(image)
    } catch (e) { setError(apiErrorMessage(e, 'Could not capture this frame.')) }
    finally { setBusy(false) }
  }

  async function compareSuggestedFrames() {
    const player = video.current
    if (!player || !Number.isFinite(player.duration) || !player.duration) return
    const originalTime = player.currentTime
    player.pause()
    setBusy(true)
    setError('')
    try {
      const suggestions: CoverCandidate[] = []
      const styling = headline.trim() ? {color: titleColor, position: titlePosition} : undefined
      for (const {label, fraction} of suggestedFrames) {
        const time = player.duration * fraction
        await seekFrame(player, time)
        const {image, reference} = await composeFrame(player)
        suggestions.push({image, reference, label: `${label} · ${time.toFixed(1)}s`, styling})
      }
      setCandidates(items => {
        const unique = new Map(items.map(item => [item.image, item]))
        for (const item of suggestions) unique.set(item.image, item)
        return Array.from(unique.values())
      })
      setPreview(current => current || suggestions[0].image)
    } catch (e) {
      setError(apiErrorMessage(e, 'Could not load suggested frames. You can still capture a frame from the player.'))
    } finally {
      player.currentTime = originalTime
      setBusy(false)
    }
  }

  async function approve() {
    setBusy(true)
    setError('')
    try {
      await save(preview)
      setSavedImage(preview)
      const styling = candidates.find(item => item.image === preview)?.styling
      if (preferenceKey && styling) {
        try { localStorage.setItem(preferenceKey, JSON.stringify(styling)) }
        catch { /* The approved JPEG was already saved. */ }
      }
    }
    catch (e) { setError(apiErrorMessage(e, 'Could not save this cover.')) }
    finally { setBusy(false) }
  }
  async function reviewArtwork() {
    if (!preview) return
    const player = video.current
    const input = {reference: selectedReference, direction, portrait: !!player && player.videoHeight > player.videoWidth,
      poster, poster_title: poster ? headline.trim() : '', style_reference: poster ? styleReference : ''}
    setBusy(true)
    setError('')
    setQuote(null)
    try {
      const {data} = await apiClient.post<Omit<ArtworkQuote, 'input'>>('/api/cinematic/frames/thumbnail/review', input)
      setQuote({...data, input})
    } catch (e) { setError(apiErrorMessage(e, 'Could not review the image cost.')) }
    finally { setBusy(false) }
  }

  async function useArtwork(id: string, input: ArtworkInput) {
    const response = await apiClient.get<Blob>(`/api/cinematic/frames/${encodeURIComponent(id)}`, {responseType:'blob'})
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the artwork.'))
      reader.onerror = () => reject(new Error('Could not read the artwork.'))
      reader.readAsDataURL(response.data)
    })
    const style = defaultOverlayForAspect(input.portrait, input.poster ? '' : headline)
    style.fontSize = input.portrait ? 72 : 80
    if (titleColor) style.color = titleColor
    if (titlePosition) style.position = titlePosition
    const composed = await composeThumbnail(image, style, input.portrait ? {w:720,h:1280} : {w:1280,h:720})
    const styling = headline.trim() ? {color:titleColor, position:titlePosition} : undefined
    setCandidates(items => [...items, {image:composed, label:'AI artwork', styling}])
    setPreview(composed)
    setQuote(null)
  }

  async function generateArtwork() {
    if (!quote || !quoteMatches) return
    setBusy(true)
    setError('')
    try {
      const {data} = await apiClient.post<{id:string}>('/api/cinematic/frames/thumbnail/generate',
        {...quote.input, signature:quote.signature, attempt:crypto.randomUUID()}, {timeout:205000})
      await useArtwork(data.id, quote.input)
    } catch (e) {
      setQuote(null)
      setError(apiErrorMessage(e, 'Generation could not be confirmed. Review previous results and provider history before retrying.'))
    } finally { setBusy(false) }
  }
  return <details onToggle={event => { if (event.currentTarget.open) void open() }} className="rounded border bg-white p-2 text-xs">
    <summary>Create cover</summary>
    <p className="my-2">Pause on a frame in the player above.</p>
    <fieldset disabled={busy} className="space-y-2">
      <label className="block">Optional cover text<input value={headline} maxLength={70}
        onChange={event => setHeadline(event.target.value)}
        className="block w-full rounded border p-1" /></label>
      {headline.trim() && <div className="flex flex-wrap gap-2">
        <label>Text color<select value={titleColor} onChange={event => setTitleColor(event.target.value)}
          className="block rounded border p-1">
          <option value="">Default</option><option value="#FFFFFF">White</option><option value="#FFDC32">Yellow</option>
        </select></label>
        <label>Text position<select value={titlePosition} onChange={event => setTitlePosition(event.target.value as OverlayPosition | '')}
          className="block rounded border p-1">
          <option value="">Default</option><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option>
        </select></label>
      </div>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className="underline" onClick={() => void capture()}>Use current frame</button>
        {Number.isFinite(duration) && duration > 0 && <button type="button" className="underline"
          onClick={() => void compareSuggestedFrames()}>Compare suggested frames</button>}
      </div>
      {aiArtwork && <div className="space-y-2 rounded border p-2">
        <p className="font-medium">Create AI artwork from your selected cover</p>
        <p>The selected image is sent to OpenAI as a reference. Check character consistency before saving.</p>
        <button type="button" className="underline" onClick={() => {
          if (direction.trim() && direction !== cinematicPosterDirection && !confirm('Replace your artwork direction with the cinematic poster style?')) return
          setDirection(cinematicPosterDirection)
          setPoster(true)
          setQuote(null)
          if (!headline.trim() && posterTitle) setHeadline(posterTitle.slice(0, 70))
        }}>Use cinematic poster style</button>
        <p>Creates a character-focused poster. Check the generated title and character likeness before saving.</p>
        <label className="block"><input type="checkbox" checked={poster}
          onChange={event => { setPoster(event.target.checked); setQuote(null) }} /> Generate a cinematic poster with the title in the artwork</label>
        {poster && <div className="space-y-2">
          <label className="block">Style reference (optional, JPEG or PNG)
            <input type="file" accept="image/jpeg,image/png" onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              setBusy(true)
              setError('')
              setQuote(null)
              void prepareThumbnailImage(file).then(setStyleReference)
                .catch(e => setError(apiErrorMessage(e, 'Could not load the style reference.')))
                .finally(() => setBusy(false))
            }} />
          </label>
          {styleReference && <div>
            <img src={styleReference} alt="Style reference" className="max-h-24 max-w-full" />
            <button type="button" className="underline" onClick={() => { setStyleReference(''); setQuote(null) }}>Remove style reference</button>
          </div>}
          <p>The selected film image and optional style reference are sent to OpenAI. Use images you have rights to use.
            The title is generated into the picture and may need correction; clear the title for artwork without text.</p>
        </div>}
        <label className="block">Artwork direction (optional)<textarea value={direction} maxLength={500}
          onChange={event => {setDirection(event.target.value); setQuote(null)}} className="block w-full rounded border p-1"
          placeholder="Describe the mood, action and composition" /></label>
        <button type="button" className="underline" disabled={!preview} onClick={() => void reviewArtwork()}>
          Review AI artwork cost
        </button>
        {quote && quoteMatches && <div className="space-y-2">
          <p>One {quote.quality}-quality image · {quote.credits} credits{quote.byok ? ' · your OpenAI account is billed separately' : ''}.</p>
          <p>Provider costs are estimated; image inputs may affect actual OpenAI billing.</p>
          <button type="button" className="block underline" onClick={() => void generateArtwork()}>
            Generate AI artwork · {quote.credits} credits
          </button>
          {quote.takes.length > 0 && <button type="button" className="block underline" onClick={() => {
            setBusy(true); setError('')
            void useArtwork(quote.takes[0], quote.input).catch(e => setError(apiErrorMessage(e, 'Could not load previous artwork.')))
              .finally(() => setBusy(false))
          }}>Use latest previous artwork</button>}
        </div>}
      </div>}
      {candidates.length > 1 && <div aria-label="Cover candidates" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {candidates.map(item => <div key={item.image} className="min-w-0">
          <button type="button" aria-pressed={preview === item.image}
            className={preview === item.image ? 'w-full rounded border-2 border-blue-600 p-1' : 'w-full rounded border p-1'}
            onClick={() => setPreview(item.image)}>
            <img src={item.image} alt="" className="mx-auto max-h-32 max-w-full" />
            <span className="block truncate">{item.label}</span>
          </button>
          <button type="button" aria-label={`Remove ${item.label} from comparison`} className="underline" onClick={() => {
            const remaining = candidates.filter(candidate => candidate.image !== item.image)
            setCandidates(remaining)
            if (preview === item.image) setPreview(remaining[0]?.image ?? '')
          }}>Remove</button>
        </div>)}
      </div>}
      {preview && <div className="space-y-2">
        {candidates.length <= 1 && <img src={preview} alt="Selected cover" className="max-h-40 max-w-full" />}
        <button type="button" disabled={saved} className="underline" onClick={() => void approve()}>
          {saved ? 'Cover saved' : 'Save cover for upload'}
        </button>
        <a href={preview} download={`${name}-cover.jpg`} className="block underline">Download JPEG</a>
      </div>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </details>
}
