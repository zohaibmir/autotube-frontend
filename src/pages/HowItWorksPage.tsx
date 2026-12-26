import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import Navbar from '@components/Navbar'
import Footer from '@components/Footer'
import SEO from '@components/SEO'
import { ArrowRight } from 'lucide-react'

const pipeline = [
  {
    step: '01', title: 'Topic & Script', time: 'Plan and review',
    description: 'Enter a topic or keyword. Plotfinch helps research, outline, and draft a script matched to the selected channel voice and audience.',
    details: ['SEO-optimised title & description', 'Hook, body, and CTA structure', 'Audience-specific tone adjustment'],
  },
  {
    step: '02', title: 'Audio Generation', time: 'Voice and music',
    description: 'Generate narration with the selected channel voice, preview music, and check the audio choices before the render.',
    details: ['Channel voice defaults', 'Music bed controls', 'Selected-language workflow'],
  },
  {
    step: '03', title: 'Visual Assembly', time: 'Produce and inspect',
    description: 'Approved visuals, narration, captions, and thumbnails are assembled into a reviewable production.',
    details: ['Visual source selection', 'Caption generation', 'Thumbnail generation'],
  },
  {
    step: '04', title: 'Review & Publish', time: 'Private by choice',
    description: 'Review the finished output, then deliberately upload it to the connected YouTube channel as private or public.',
    details: ['Explicit publish action', 'Scheduled publishing', 'Upload failure recovery'],
  },
  {
    step: '05', title: 'Monitor & Iterate', time: 'Measured updates',
    description: 'Review synchronized performance data, its freshness, and practical next actions for the selected channel.',
    details: ['Channel analytics', 'Data freshness shown', 'Prioritized recommendations'],
  },
]

const faqs = [
  { q: 'How long does a video take?', a: 'Generation time depends on script length, provider availability, visual source, and render capacity. The Jobs page shows each run’s current stage and result; we do not guarantee a fixed render time.' },
  { q: 'Can I edit the script before it renders?', a: 'Yes. Every job has a review step where you can modify the script, change the title, or swap visuals before rendering starts.' },
  { q: 'What languages are supported?', a: 'The app lists the currently available script and voice languages. Select the channel language before review so the script, narration, captions, metadata, and upload language stay aligned.' },
]

export default function HowItWorksPage() {
  const { hash } = useLocation()

  useEffect(() => {
    if (hash === '#publishing') document.getElementById('publishing')?.scrollIntoView()
  }, [hash])

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <Navbar />
      <SEO
        title="How It Works"
        description="See how Plotfinch turns a topic into a reviewed video, with YouTube publishing, scheduling and optional social sharing."
        path="/how-it-works"
      />

      {/* Hero */}
      <main className="flex flex-1 flex-col">
      <section className="border-b border-gray-100">
        <div className="site-container public-workflow-hero">
          <div>
          <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 14 }}>
            How it works
          </p>
          <h1
            className="font-bold text-navy-600"
            style={{ fontSize: 'clamp(2.25rem, 4.6vw, 3.25rem)', lineHeight: 1.06, letterSpacing: '-0.03em', maxWidth: 760 }}
          >
            Five stages. Creator controlled.
          </h1>
          <p className="text-gray-500" style={{ fontSize: 18.5, lineHeight: 1.65, marginTop: 18, maxWidth: 620 }}>
            From a topic to a reviewed, publishable video, with the important decisions visible
            and controlled by the creator.
          </p>
          <div className="flex flex-col sm:flex-row" style={{ gap: 12, marginTop: 30 }}>
            <Link to="/signup" className="btn-primary btn-lg">
              Start free <ArrowRight size={17} />
            </Link>
            <Link to="/pricing" className="btn-secondary btn-lg">
              See pricing
            </Link>
          </div>
          </div>

          <nav className="public-workflow-map" aria-label="Workflow stages">
            <div className="public-workflow-map-heading">
              <span>THE WORKFLOW</span>
              <span>05 STAGES</span>
            </div>
            <ol>
              {pipeline.map((stage) => (
                <li key={stage.step}>
                  <a href={`#stage-${stage.step}`} className="public-workflow-map-link">
                    <span className="public-workflow-map-number">{stage.step}</span>
                    <span>{stage.title}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ol>
            <p className="public-workflow-map-note">From the first idea to the next iteration.</p>
          </nav>
        </div>
      </section>

      {/* Stages */}
      <section className="border-b border-gray-100">
        <div className="site-container" style={{ paddingTop: 72, paddingBottom: 72 }}>
          <div className="relative">
            {/* Connector. The nodes used to be 40px grey circles with a
                text-gray-500 number and a `text-gray-500 border-gray-200` time
                chip — the whole ladder sat at the lightest end of the palette,
                so a five-stage pipeline read as decoration. */}
            <div
              className="absolute hidden sm:block"
              style={{ left: 19, top: 24, bottom: 24, width: 2, backgroundColor: '#E8EDF2' }}
            />
            <div>
              {pipeline.map((stage, i) => (
                <div
                  key={stage.step}
                  id={`stage-${stage.step}`}
                  className="public-workflow-stage relative flex"
                  style={{ gap: 26, paddingBottom: i === pipeline.length - 1 ? 0 : 40 }}
                >
                  <div
                    className="relative z-10 flex flex-shrink-0 items-center justify-center rounded-full bg-white"
                    style={{ width: 40, height: 40, border: '2px solid #C2D1E0' }}
                  >
                    <span className="font-bold text-navy-600" style={{ fontSize: 13 }}>{stage.step}</span>
                  </div>

                  <div className="flex-1" style={{ paddingTop: 2 }}>
                    <div className="flex flex-wrap items-center" style={{ gap: 10, marginBottom: 8 }}>
                      <h2 className="font-semibold text-navy-600" style={{ fontSize: 19 }}>{stage.title}</h2>
                      <span
                        className="rounded-full bg-navy-50 font-semibold text-navy-600"
                        style={{ fontSize: 11, padding: '3px 10px' }}
                      >
                        {stage.time}
                      </span>
                    </div>
                    <p className="text-gray-500" style={{ fontSize: 15, lineHeight: 1.7, marginBottom: 14, maxWidth: 620 }}>
                      {stage.description}
                    </p>
                    <ul className="flex flex-wrap" style={{ gap: '8px 24px' }}>
                      {stage.details.map((d) => (
                        <li key={d} className="flex items-center text-gray-600" style={{ gap: 8, fontSize: 13.5 }}>
                          <span className="flex-shrink-0 rounded-full bg-sky-500" style={{ width: 5, height: 5 }} />
                          {d}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="publishing" className="scroll-mt-24 border-b border-gray-100 bg-[#FAFBFC]">
        <div className="site-container" style={{ paddingTop: 72, paddingBottom: 72 }}>
          <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 12 }}>
            Publishing and sharing
          </p>
          <h2 className="font-bold text-navy-600" style={{ fontSize: 'clamp(1.5rem, 2.6vw, 1.9rem)', lineHeight: 1.2 }}>
            Publish with control, share with context.
          </h2>
          <p className="text-gray-500" style={{ fontSize: 16, lineHeight: 1.7, marginTop: 14, maxWidth: 760 }}>
            Connect your YouTube channel to publish long videos and Shorts, or schedule an upload for later.
            Review the account, metadata and visibility before publishing.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: '26px 40px', marginTop: 30 }}>
            <div>
              <h3 className="font-semibold text-navy-600" style={{ fontSize: 15, marginBottom: 6 }}>Choose how to share</h3>
              <p className="text-gray-500" style={{ fontSize: 14, lineHeight: 1.7 }}>
                Connect eligible Instagram, Facebook, Threads or TikTok accounts and choose whether to enable automatic
                posting or share from a finished job. Availability depends on your account, plan and provider approval.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-navy-600" style={{ fontSize: 15, marginBottom: 6 }}>Match the destination</h3>
              <p className="text-gray-500" style={{ fontSize: 14, lineHeight: 1.7 }}>
                Share Shorts to Instagram Reels, Facebook Reels or Threads. TikTok defaults to an inbox draft you finish in
                the app; direct posting requires provider approval. Facebook and Threads can share a long-video link announcement.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-navy-600" style={{ fontSize: 15, marginBottom: 6 }}>See what happened</h3>
              <p className="text-gray-500" style={{ fontSize: 14, lineHeight: 1.7 }}>
                Where social sharing is available, check each post&apos;s status on the job, correct connection or permission
                problems and retry failed posts. Automatic posts are queued rather than sent during rendering.
              </p>
            </div>
          </div>
          <Link to="/blog/publish-one-video-to-more-platforms-with-plotfinch" className="inline-flex items-center font-semibold text-sky-700" style={{ gap: 6, marginTop: 28, fontSize: 14 }}>
            Read the social distribution guide <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section className="border-b border-gray-100 bg-[#FAFBFC]">
        <div className="site-container" style={{ paddingTop: 72, paddingBottom: 72 }}>
          <h2
            className="font-bold text-navy-600"
            style={{ fontSize: 'clamp(1.5rem, 2.6vw, 1.9rem)', lineHeight: 1.2, letterSpacing: '-0.02em', marginBottom: 28 }}
          >
            Common questions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: '26px 40px' }}>
            {faqs.map((item) => (
              <div key={item.q}>
                <p className="font-semibold text-navy-600" style={{ fontSize: 15, marginBottom: 6 }}>{item.q}</p>
                <p className="text-gray-500" style={{ fontSize: 14, lineHeight: 1.7 }}>{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-navy-600">
        <div className="site-container text-center" style={{ paddingTop: 72, paddingBottom: 72 }}>
          <h2
            className="font-bold text-white"
            style={{ fontSize: 'clamp(1.7rem, 3vw, 2.2rem)', lineHeight: 1.15, letterSpacing: '-0.025em' }}
          >
            Ready to try it?
          </h2>
          <p className="text-sky-200" style={{ fontSize: 16.5, lineHeight: 1.6, marginTop: 12 }}>
            Start free — no credit card required.
          </p>
          <div className="flex flex-col sm:flex-row justify-center" style={{ gap: 12, marginTop: 26 }}>
            <Link to="/signup" className="btn-primary btn-lg btn-inverse">
              Start free <ArrowRight size={17} />
            </Link>
            <Link to="/contact" className="btn-secondary btn-lg btn-outline-inverse">
              Talk to us
            </Link>
          </div>
        </div>
      </section>

      </main>
      <Footer />
    </div>
  )
}
