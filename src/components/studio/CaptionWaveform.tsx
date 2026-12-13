import {useEffect, useRef, useState} from 'react'
import type {CaptionAudio} from '@lib/captionTimingSuggestions'

type Waveform = CaptionAudio & {peaks: Float32Array; duration: number}

export function useCaptionWaveform(previewUrl: string, enabled: boolean) {
  const [result, setResult] = useState<{url: string; waveform?: Waveform; unavailable?: boolean}>()
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()

    async function readWaveform() {
      const response = await fetch(previewUrl, {signal: controller.signal})
      if (!response.ok) throw new Error('Could not read the preview')
      const audio = await response.arrayBuffer()
      if (controller.signal.aborted) return
      const context = new OfflineAudioContext(1, 1, 12000)
      const buffer = await context.decodeAudioData(audio)
      if (controller.signal.aborted) return

      const samplesPerPeak = Math.round(buffer.sampleRate / 100)
      const peaks = new Float32Array(Math.ceil(buffer.length / samplesPerPeak))
      const activity = new Float32Array(peaks.length)
      // Emphasize the voice band, then measure sustained energy rather than waveform peaks.
      const bassSmoothing = 1 - Math.exp(-2 * Math.PI * 180 / buffer.sampleRate)
      const trebleSmoothing = 1 - Math.exp(-2 * Math.PI * 3400 / buffer.sampleRate)
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const samples = buffer.getChannelData(channel)
        let bass = 0
        let band = 0
        for (let bucket = 0; bucket < peaks.length; bucket++) {
          const first = bucket * samplesPerPeak
          const end = Math.min(first + samplesPerPeak, samples.length)
          let energy = 0
          let peak = 0
          for (let index = first; index < end; index++) {
            const sample = samples[index]
            peak = Math.max(peak, Math.abs(sample))
            bass += bassSmoothing * (sample - bass)
            band += trebleSmoothing * (sample - bass - band)
            energy += band * band
          }
          peaks[bucket] = Math.max(peaks[bucket], peak)
          activity[bucket] = Math.max(activity[bucket], Math.sqrt(energy / (end - first)))
        }
      }
      setResult({url: previewUrl, waveform: {
        peaks, activity, frameSeconds: samplesPerPeak / buffer.sampleRate, duration: buffer.duration,
      }})
    }

    void readWaveform().catch(() => {
      if (!controller.signal.aborted) setResult({url: previewUrl, unavailable: true})
    })
    return () => controller.abort()
  }, [enabled, previewUrl])

  return result?.url === previewUrl ? result : undefined
}

export function CaptionWaveform({waveform, unavailable, viewStart, viewEnd, start, end, disabled, player, line, onChange}: {
  waveform?: Waveform
  unavailable?: boolean
  viewStart: number
  viewEnd: number
  start: number
  end: number
  disabled: boolean
  player: React.RefObject<HTMLVideoElement | null>
  line: number
  onChange: (field: 'start' | 'end', value: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [playhead, setPlayhead] = useState(() => player.current?.currentTime ?? 0)
  const span = viewEnd - viewStart
  const position = (time: number) => 100 * Math.max(0, Math.min(1, (time - viewStart) / span))

  useEffect(() => {
    const media = player.current
    if (!media) return
    const update = () => setPlayhead(media.currentTime)
    media.addEventListener('timeupdate', update)
    return () => media.removeEventListener('timeupdate', update)
  }, [player])

  useEffect(() => {
    const target = canvas.current
    const context = target?.getContext('2d')
    if (!target || !context || !waveform || span <= 0) return
    const {width, height} = target
    context.clearRect(0, 0, width, height)
    context.fillStyle = '#525252'
    const peakIndex = (time: number) => Math.round(time / waveform.duration * waveform.peaks.length)
    for (let x = 0; x < width; x += 4) {
      const first = peakIndex(viewStart + x * span / width)
      const last = Math.max(first + 1, peakIndex(viewStart + (x + 4) * span / width))
      let amplitude = 0
      for (let i = first; i < Math.min(last, waveform.peaks.length); i++) {
        amplitude = Math.max(amplitude, waveform.peaks[i])
      }
      const bar = Math.max(1, amplitude * (height - 8))
      context.fillRect(x, (height - bar) / 2, 2, bar)
    }
  }, [waveform, viewStart, span])

  if (unavailable) return <p role="status" className="text-xs text-neutral-600">
    This browser could not read the audio waveform. You can still use the time fields or the playhead.
  </p>
  if (!waveform) return <p role="status" className="text-xs text-neutral-600">Reading the saved recording…</p>
  if (span <= 0) return null

  return <section aria-label={`Waveform for line ${line}`} className="space-y-2 rounded-md border bg-neutral-50 p-3">
    <div className="relative overflow-hidden rounded border bg-white" aria-hidden="true">
      <div className="absolute inset-y-0 border-x border-blue-600 bg-blue-100/70"
        style={{left: `${position(start)}%`, width: `${Math.max(0, position(end) - position(start))}%`}} />
      <canvas ref={canvas} width={720} height={96} className="relative block h-16 w-full" />
      {playhead >= viewStart && playhead <= viewEnd && <span className="absolute inset-y-0 w-px bg-neutral-900"
        style={{left: `${position(playhead)}%`}} />}
    </div>
    <div className="flex justify-between text-xs tabular-nums text-neutral-600" aria-hidden="true">
      <span>{viewStart.toFixed(2)} s</span><span>{viewEnd.toFixed(2)} s</span>
    </div>
    {(['start', 'end'] as const).map(field => {
      const time = field === 'start' ? start : end
      return <label key={field} className="flex min-h-8 flex-wrap items-center gap-x-3 text-xs">
        <span className="w-24 tabular-nums">{field === 'start' ? 'Start' : 'End'} · {time.toFixed(2)} s</span>
        <input type="range" min={viewStart} max={viewEnd} step="0.001" value={time} disabled={disabled}
          aria-label={`Line ${line} waveform ${field}`} aria-valuetext={`${time.toFixed(3)} seconds`}
          className="h-8 min-w-24 flex-1 accent-blue-700"
          onChange={event => onChange(field, Number(event.currentTarget.value))} />
      </label>
    })}
  </section>
}
