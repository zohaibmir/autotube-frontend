import { Check, CircleDashed, Film, Mic2, Play, Sparkles } from 'lucide-react'

/**
 * A code-drawn product preview for the hero.
 *
 * The hero was text-only, which is the main reason the page read as unfinished:
 * every reference in the space (Linear, Mentimeter, Epidemic Sound) shows the
 * product itself above the fold rather than describing it. Drawn with divs
 * instead of a screenshot so it stays sharp, themeable and honest — it mirrors
 * the real pipeline stages the product runs, and needs no asset pipeline.
 *
 * Sizing is explicit (inline px / arbitrary values) because tailwind.config.js
 * doubles spacing keys 0-16.
 */

const STAGES = [
  { label: 'Script', detail: 'Claude · 1,284 words', state: 'done' },
  { label: 'Voiceover', detail: 'Edge TTS · 4m 12s', state: 'done' },
  { label: 'Visuals', detail: '12 of 19 clips', state: 'running' },
  { label: 'Music bed', detail: 'Royalty-free · mixed', state: 'done' },
  { label: 'Thumbnail', detail: 'Generated + scored', state: 'done' },
  { label: 'Upload', detail: 'Queued · 18:00 UTC', state: 'queued' },
] as const

function StateIcon({ state }: { state: (typeof STAGES)[number]['state'] }) {
  if (state === 'done') {
    return (
      <span className="inline-flex items-center justify-center rounded-full" style={{ width: 18, height: 18, backgroundColor: '#EAF6EF' }}>
        <Check size={11} strokeWidth={3} color="#267361" />
      </span>
    )
  }
  if (state === 'running') {
    return (
      <span className="inline-flex items-center justify-center rounded-full" style={{ width: 18, height: 18, backgroundColor: '#E8F3F7' }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#006AA7' }} />
      </span>
    )
  }
  return (
    <span className="inline-flex items-center justify-center rounded-full" style={{ width: 18, height: 18, backgroundColor: '#F5F5F5' }}>
      <CircleDashed size={11} strokeWidth={3} color="#A3A3A3" />
    </span>
  )
}

export default function PipelinePreview() {
  return (
    <div className="w-full overflow-hidden bg-white">
      <div className="flex items-center border-b border-[#DEDAD2] bg-[#FBFAF7]" style={{ gap: 10, padding: '10px 14px' }}>
        <span className="flex" style={{ gap: 6 }}>
          <span className="rounded-full bg-[#D7D2C8]" style={{ width: 8, height: 8 }} />
          <span className="rounded-full bg-[#D7D2C8]" style={{ width: 8, height: 8 }} />
          <span className="rounded-full bg-[#D7D2C8]" style={{ width: 8, height: 8 }} />
        </span>
        <span className="font-medium text-[#69645D]" style={{ fontSize: 11 }}>Ocean systems / Episode 04</span>
        <span className="ml-auto text-[#69645D]" style={{ fontSize: 10.5 }}>Illustrative workspace</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[210px_minmax(0,1fr)]">
        <aside className="border-b border-[#DEDAD2] bg-[#F3F0E8] p-[14px] lg:border-r lg:border-b-0">
          <p className="font-semibold uppercase text-[#68635C]" style={{ fontSize: 9.5, letterSpacing: '0.1em' }}>Production</p>
          <p className="font-semibold text-[#191919]" style={{ fontSize: 13.5, lineHeight: 1.4, marginTop: 7 }}>
            Why the ocean is getting warmer
          </p>
          <dl className="hidden grid-cols-2 md:grid lg:grid-cols-1" style={{ gap: '8px 16px', marginTop: 14 }}>
            <div><dt className="text-[#69645D]" style={{ fontSize: 10 }}>Format</dt><dd className="text-[#36332E]" style={{ fontSize: 11.5 }}>Long form · 16:9</dd></div>
            <div><dt className="text-[#69645D]" style={{ fontSize: 10 }}>Language</dt><dd className="text-[#36332E]" style={{ fontSize: 11.5 }}>English</dd></div>
            <div><dt className="text-[#69645D]" style={{ fontSize: 10 }}>Visibility</dt><dd className="text-[#36332E]" style={{ fontSize: 11.5 }}>Review first</dd></div>
          </dl>
        </aside>

        <div style={{ padding: 14 }}>
          <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
            <div>
              <p className="font-semibold text-[#191919]" style={{ fontSize: 14 }}>Production board</p>
              <p className="text-[#7B756D]" style={{ fontSize: 10.5, marginTop: 2 }}>Six stages · one reviewable output</p>
            </div>
            <span className="inline-flex items-center bg-[#E8F3F7] text-[#006AA7]" style={{ gap: 6, padding: '4px 9px', fontSize: 10.5, borderRadius: 5 }}>
              <Play size={10} fill="currentColor" /> Running
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3" style={{ gap: 8 }}>
            {STAGES.map((stage, i) => (
              <div
                key={stage.label}
                className="public-preview-stage border border-[#E0DDD6] bg-white"
                style={{ padding: '9px 10px', borderRadius: 6, boxShadow: stage.state === 'running' ? 'inset 0 0 0 1px #006AA7' : undefined }}
              >
                <div className="flex items-center" style={{ gap: 8 }}>
                  <StateIcon state={stage.state} />
                  <span className="font-medium text-[#292722]" style={{ fontSize: 12 }}>{stage.label}</span>
                  <span className="ml-auto text-[#69645D]" style={{ fontSize: 9.5 }}>{String(i + 1).padStart(2, '0')}</span>
                </div>
                <p className="text-[#6C665E]" style={{ fontSize: 11, lineHeight: 1.4, marginTop: 7 }}>{stage.detail}</p>
              </div>
            ))}
          </div>

          <div className="hidden grid-cols-1 md:grid md:grid-cols-[1.05fr_0.95fr]" style={{ gap: 8, marginTop: 8 }}>
            <div className="border border-[#E0DDD6]" style={{ padding: 11, borderRadius: 6 }}>
              <div className="flex items-center" style={{ gap: 6 }}>
                <Sparkles size={12} color="#006AA7" />
                <span className="font-semibold uppercase text-[#6C665E]" style={{ fontSize: 9, letterSpacing: '0.08em' }}>Script beat</span>
              </div>
              <p className="text-[#33302B]" style={{ fontSize: 11, lineHeight: 1.55, marginTop: 7 }}>
                “The ocean has absorbed most of the extra heat we have created. The question is how much of that heat is now moving below the surface.”
              </p>
            </div>
            <div className="border border-[#E0DDD6]" style={{ padding: 11, borderRadius: 6 }}>
              <div className="flex items-center" style={{ gap: 6 }}>
                <Film size={12} color="#006AA7" />
                <span className="font-semibold uppercase text-[#6C665E]" style={{ fontSize: 9, letterSpacing: '0.08em' }}>Visual + audio</span>
              </div>
              <div className="flex" style={{ gap: 6, marginTop: 8 }}>
                <span style={{ flex: 1, height: 34, background: '#A9CBD7', borderRadius: 4 }} />
                <span style={{ flex: 1, height: 34, background: '#D7C5A1', borderRadius: 4 }} />
                <span style={{ flex: 1, height: 34, background: '#6E8D78', borderRadius: 4 }} />
              </div>
              <div className="flex items-center" style={{ gap: 7, marginTop: 8 }}>
                <Mic2 size={11} color="#6A645C" />
                <span className="flex items-center" style={{ flex: 1, gap: 2, height: 14 }}>
                  {[5, 11, 8, 14, 6, 12, 9, 5, 13, 7, 11, 4].map((height, index) => (
                    <i key={index} style={{ flex: 1, maxWidth: 5, height, background: '#006AA7', opacity: 0.62 }} />
                  ))}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
