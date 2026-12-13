type CueRange = {start: number; end: number}

export type CaptionAudio = {
  activity: Float32Array
  frameSeconds: number
}

export type CaptionTimingSuggestion = CueRange & {index: number}

type TimedWord = CueRange & {word: string; confident: boolean}

function lyricWords(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

export function suggestTimingFromTranscript(
  transcript: unknown, duration: number, cues: (CueRange & {text: string})[],
): CaptionTimingSuggestion[] {
  const entries = transcript && typeof transcript === 'object' && 'words' in transcript ? transcript.words : null
  if (!Array.isArray(entries) || entries.length > 5000) throw new Error('Invalid timed words')
  const words: TimedWord[] = []
  for (const entry of entries) {
    if (!entry || typeof entry.word !== 'string' || typeof entry.start !== 'number' ||
        typeof entry.end !== 'number' || !Number.isFinite(entry.start) || !Number.isFinite(entry.end) ||
        entry.start < (words[words.length - 1]?.start ?? 0) || entry.end <= entry.start || entry.end > duration + 0.05) {
      throw new Error('Invalid word timestamps')
    }
    const tokens = lyricWords(entry.word)
    // Some recognizers return a syllable group or hyphenated word with shared boundaries.
    for (const word of tokens) words.push({word, start: entry.start, end: Math.min(entry.end, duration),
      confident: entry.confidence === undefined || (typeof entry.confidence === 'number' && entry.confidence >= 0.45)})
  }

  return cues.flatMap((cue, index) => {
    const expected = lyricWords(cue.text)
    if (!expected.length) return []
    // Divide the gap between adjacent lines. Every suggestion can be applied on its own.
    const first = index ? (cues[index - 1].end + cue.start) / 2 : 0
    const last = index + 1 < cues.length ? (cue.end + cues[index + 1].start) / 2 : duration
    const matches: CueRange[] = []
    for (let offset = 0; offset <= words.length - expected.length; offset++) {
      const start = words[offset].start
      const end = words[offset + expected.length - 1].end
      if (start < first || end > last || end <= start) continue
      if (expected.every((word, i) => words[offset + i].confident && words[offset + i].word === word && words[offset + i].end <= end)) {
        matches.push({start, end})
      }
    }
    if (matches.length !== 1 || (matches[0].start === cue.start && matches[0].end === cue.end)) return []
    return [{index, ...matches[0]}]
  })
}

const SEARCH_SECONDS = 0.85
const ACTIVITY_WINDOW_SECONDS = 0.12
const MIN_CHANGE_SECONDS = 0.04

export function suggestCaptionTiming(
  {activity, frameSeconds}: CaptionAudio,
  duration: number,
  cues: CueRange[],
): CaptionTimingSuggestion[] {
  if (!activity.length || !Number.isFinite(frameSeconds) || frameSeconds <= 0 ||
      !Number.isFinite(duration) || duration <= 0) return []

  // Treat invalid draft timings as an editing issue. Suggestions must be safe to apply independently.
  if (cues.some((cue, index) => !Number.isFinite(cue.start) || !Number.isFinite(cue.end) ||
      cue.start < (cues[index - 1]?.end ?? 0) || cue.end <= cue.start || cue.end > duration)) return []

  const window = Math.max(1, Math.round(ACTIVITY_WINDOW_SECONDS / frameSeconds))
  const sums = new Float64Array(activity.length + 1)
  for (let frame = 0; frame < activity.length; frame++) sums[frame + 1] = sums[frame] + activity[frame]

  function findBoundary(anchor: number, min: number, max: number, edge: 'start' | 'end') {
    const first = Math.max(window, Math.ceil(Math.max(min, anchor - SEARCH_SECONDS) / frameSeconds))
    const last = Math.min(activity.length - window, Math.floor(Math.min(max, anchor + SEARCH_SECONDS) / frameSeconds))
    if (first > last) return anchor

    // A local reference keeps the search useful on both quiet and loud recordings.
    const nearby = activity.slice(first - window, last + window).sort()
    const reference = nearby[Math.floor((nearby.length - 1) * 0.85)]
    if (reference < 0.0005) return anchor

    let bestTime = anchor
    let bestScore = 0
    for (let frame = first; frame <= last; frame++) {
      const before = (sums[frame] - sums[frame - window]) / window
      const after = (sums[frame + window] - sums[frame]) / window
      const [quiet, voiced] = edge === 'start' ? [before, after] : [after, before]
      // Require a sustained change. A loud sample or continuous music is insufficient.
      if (quiet > reference * 0.22 || voiced < Math.max(reference * 0.45, quiet * 3)) continue
      const time = frame * frameSeconds
      const score = Math.min(1, (voiced - quiet) / reference) - Math.abs(time - anchor) * 0.18
      if (score > bestScore) {
        bestScore = score
        bestTime = time
      }
    }

    return Math.abs(bestTime - anchor) >= MIN_CHANGE_SECONDS
      ? Math.max(min, Math.min(max, Math.round(bestTime * 1000) / 1000))
      : anchor
  }

  return cues.flatMap((cue, index) => {
    const previous = cues[index - 1]
    const next = cues[index + 1]
    // Give each line its half of an existing pause so any subset of suggestions can be applied.
    const first = previous ? (previous.end + cue.start) / 2 : 0
    const last = next ? (cue.end + next.start) / 2 : duration
    const minimumLength = Math.min(0.18, cue.end - cue.start)
    const start = findBoundary(cue.start, first, cue.end - minimumLength, 'start')
    const end = findBoundary(cue.end, cue.start + minimumLength, last, 'end')

    if (end - start < minimumLength - 0.000001 || (start === cue.start && end === cue.end)) return []
    return [{index, start, end}]
  })
}
