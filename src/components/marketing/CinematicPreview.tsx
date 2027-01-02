import { useState } from 'react'
import { films } from '../../content/showcase'
import { Link } from 'react-router-dom'
import { Check, Clapperboard, Film, SlidersHorizontal, Sparkles } from 'lucide-react'

const REVIEW_STEPS = [
  { number: '01', label: 'Story', detail: 'Scenes and shot intent' },
  { number: '02', label: 'Frame', detail: 'Approved storyboard' },
  { number: '03', label: 'Take', detail: 'Compare model output' },
  { number: '04', label: 'Finish', detail: 'Audio, captions, export' },
] as const

export default function CinematicPreview() {
  const [playing, setPlaying] = useState(false)
  return (
    <div className="cinematic-preview w-full overflow-hidden bg-white">
      <div className="flex items-center border-b border-[#DEDAD2] bg-[#FBFAF7]" style={{ gap: 10, padding: '10px 14px' }}>
        <span className="flex" style={{ gap: 6 }}>
          <span className="rounded-full bg-[#D7D2C8]" style={{ width: 8, height: 8 }} />
          <span className="rounded-full bg-[#D7D2C8]" style={{ width: 8, height: 8 }} />
          <span className="rounded-full bg-[#D7D2C8]" style={{ width: 8, height: 8 }} />
        </span>
        <span className="font-medium text-[#69645D]" style={{ fontSize: 11 }}>The Last Dragon Mage</span>
        <span className="ml-auto text-[#69645D]" style={{ fontSize: 10.5 }}>Sample frame</span>
      </div>

      <div className="cinematic-preview-layout">
        <aside className="cinematic-preview-sidebar">
          <p className="font-semibold uppercase text-[#68635C]" style={{ fontSize: 9.5, letterSpacing: '0.1em' }}>Production flow</p>
          <div className="cinematic-preview-steps">
            {REVIEW_STEPS.map((step, index) => (
              <div className={index === 2 ? 'cinematic-preview-step is-active' : 'cinematic-preview-step'} key={step.number}>
                <span>{step.number}</span>
                <div>
                  <strong>{step.label}</strong>
                  <small>{step.detail}</small>
                </div>
                {index < 2 && <Check size={13} color="#267361" aria-hidden="true" />}
              </div>
            ))}
          </div>
          <div className="cinematic-preview-project-meta">
            <div><span>Format</span><strong>9:16 · Portrait</strong></div>
            <div><span>Delivery</span><strong>1080p export</strong></div>
            <div><span>Rights</span><strong>Review before publish</strong></div>
          </div>
        </aside>

        <div className="cinematic-preview-frame">
          {playing ? <video className="absolute inset-0 w-full h-full" controls autoPlay playsInline muted
            src={films[0].src} aria-label="The Last Dragon Mage, silent preview" /> : <>
          <img
            src="/images/blog/the-last-dragon-mage-768.webp"
            srcSet="/images/blog/the-last-dragon-mage-768.webp 768w, /images/blog/the-last-dragon-mage.webp 1080w"
            sizes="(max-width: 767px) calc(100vw - 50px), 570px"
            alt="A wizard facing a dragon in a ruined fantasy city from a Plotfinch cinematic sample"
            width="768"
            height="1365"
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
          <div className="cinematic-preview-frame-shade" />
          <div className="cinematic-preview-frame-top">
            <span>THE LAST DRAGON MAGE</span>
            <span>9:16</span>
          </div>
          <div className="cinematic-preview-frame-copy">
            <button type="button" className="film-play" onClick={() => setPlaying(true)}>▶ Play 18s preview</button>
            <span>Silent excerpt · Portrait</span>
          </div>
          </>}
        </div>

        <aside className="cinematic-preview-review">
          <div className="flex items-center justify-between" style={{ gap: 8 }}>
            <div>
              <p className="font-semibold text-[#191919]" style={{ fontSize: 14 }}>Review take</p>
              <p className="text-[#69645D]" style={{ fontSize: 10.5, marginTop: 2 }}>Frame approved · ready to compare</p>
            </div>
            <span className="cinematic-preview-badge"><Check size={10} /> Approved</span>
          </div>

          <div className="cinematic-preview-control-grid">
            <div><Clapperboard size={13} /><span>Framing<strong>Low angle</strong></span></div>
            <div><SlidersHorizontal size={13} /><span>Motion<strong>Slow push in</strong></span></div>
            <div><Film size={13} /><span>Model<strong>LTX 2.3 Pro</strong></span></div>
            <div><Sparkles size={13} /><span>Estimate<strong>Quoted first</strong></span></div>
          </div>

          <div className="cinematic-preview-quote">
            <p>Generate only after review</p>
            <strong>One take or the full film</strong>
            <span>Credits and provider costs are shown before paid work starts.</span>
          </div>

          <Link className="cinematic-case-link" to="/blog/cinematic-studio-last-dragon-mage-ai-short-film">
            See how we made all 18 shots →
          </Link>
        </aside>
      </div>
    </div>
  )
}
