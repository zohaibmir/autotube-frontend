import { Link } from 'react-router-dom'
import Navbar from '@components/Navbar'
import Footer from '@components/Footer'
import SEO, { SITE_NAME, SITE_URL } from '@components/SEO'
import CinematicPreview from '@components/marketing/CinematicPreview'
import {
  ArrowRight, AtSign, BarChart3, CalendarClock, Check, Clapperboard, Cloud, Facebook,
  FileText, Film, Hash, Instagram, Languages, Layers3, Linkedin, MessageCircle,
  Music2, Pin, Radio, Send, SlidersHorizontal, Sparkles, Youtube,
} from 'lucide-react'
import { CREATOR_OUTCOME, CREATOR_SETTINGS, PLAN_PRICE_USD, channelPhrase, stockOutputs } from '@lib/creditCosts'
import { publisherSchema, websiteSchema } from '@lib/structuredData'

const steps = [
  { num: '01', title: 'Plan the story', description: 'Describe your idea and let the AI Director suggest scenes. Choose who appears in each shot and where it happens.' },
  { num: '02', title: 'Direct and approve', description: 'Control framing, camera movement, lighting, dialogue and visual references. Review the cost before animating a shot, then compare takes.' },
  { num: '03', title: 'Finish and release', description: 'Arrange your takes, mix dialogue with music and add captions. Export in widescreen for YouTube or portrait for Shorts.' },
]

const features = [
  { icon: Clapperboard, title: 'Cinematic Studio', description: 'Build original films from a story grid, reusable references, shot direction and a guided timeline. Planning and local editing are available free.' },
  { icon: SlidersHorizontal, title: 'Visible creative control', description: 'Edit action, framing, movement, lighting, dialogue, wardrobe, props and screen relationships instead of accepting one black-box generation.' },
  { icon: Layers3, title: 'Film Bible and storyboard', description: 'Organize cast, locations, props and visual references, then review approved opening frames and adjacent shots before animation begins.' },
  { icon: Sparkles, title: 'Model and take comparison', description: 'Compare supported animation models and inspect the exact estimate, provider cost and take status before you approve paid work.' },
  { icon: FileText, title: 'Audio, timeline and export', description: 'Add dialogue, recordings, music, effects and captions, then assemble portrait or widescreen cuts with reviewable delivery settings.' },
  { icon: Film, title: 'Repeatable channel production', description: `${CREATOR_OUTCOME} ${CREATOR_SETTINGS} Move from topic to script, narration, visuals, scheduling, publishing and analytics inside the same workspace.` },
]

const platformOperations = [
  { icon: Radio, title: 'Connected channels', description: 'Keep channel-specific language, audience, voice, music, publishing and metadata settings together.' },
  { icon: Languages, title: 'Multilingual production', description: 'Create scripts, narration, captions and metadata in the selected channel language instead of treating translation as an afterthought.' },
  { icon: CalendarClock, title: 'Queues and schedules', description: 'Plan topics, save production settings, run batches, recover failed jobs and schedule eligible releases from one calendar.' },
  { icon: BarChart3, title: 'Analytics and next actions', description: 'Review retention, traffic, publishing timing and freshness, then get prioritized recommendations to test rather than generic advice.' },
]

const distributionPlatforms = [
  { label: 'YouTube & YouTube Shorts', mode: 'Publish / schedule', icon: Youtube, color: '#FF0000' },
  { label: 'Instagram Reels', mode: 'Auto / manual', icon: Instagram, color: '#E1306C' },
  { label: 'TikTok', mode: 'Inbox draft / direct', icon: Music2, color: '#010101' },
  { label: 'Facebook Reels', mode: 'Auto / manual', icon: Facebook, color: '#1877F2' },
  { label: 'Threads', mode: 'Auto / manual', icon: AtSign, color: '#171717' },
  { label: 'X', mode: 'Auto / manual', icon: Hash, color: '#171717' },
  { label: 'LinkedIn', mode: 'Auto / manual', icon: Linkedin, color: '#0A66C2' },
  { label: 'Pinterest', mode: 'Auto / manual', icon: Pin, color: '#E60023' },
  { label: 'Bluesky', mode: 'Auto / manual', icon: Cloud, color: '#1185FE' },
  { label: 'Telegram', mode: 'Auto / manual', icon: Send, color: '#26A5E4' },
  { label: 'Reddit', mode: 'Manual share', icon: MessageCircle, color: '#FF4500' },
]

// Both columns derive from @lib/creditCosts. They were typed literals ('40
// credits', '5 channels') and the E3 guard did not reach them, because it only
// scanned PricingPage.tsx and dashboard/Billing.tsx -- so "no credit figure is
// hardcoded in the marketing UI" was not yet true. HomePage is now in that list.
const plans = [
  { name: 'Free', price: '$0', period: '', vids: 'Plan and edit a film locally', channels: channelPhrase('free') },
  { name: 'Creator', price: `$${PLAN_PRICE_USD.starter}`, period: '/mo', vids: 'Cinematic Studio · own-key rendering', channels: channelPhrase('starter'), highlight: true },
  { name: 'Pro', price: `$${PLAN_PRICE_USD.pro}`, period: '/mo', vids: 'Cinematic Studio · hosted rendering credits', channels: channelPhrase('pro') },
  { name: 'Studio', price: `$${PLAN_PRICE_USD.studio}`, period: '/mo', vids: 'More hosted credits and cinematic tools', channels: channelPhrase('studio') },
]

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white flex flex-col">
      <Navbar />
      <SEO
        title="AI Video Studio for Films and YouTube | Plotfinch"
        description="Create AI films, YouTube videos and Shorts with Plotfinch. Plan a storyboard for free, reuse characters across shots and edit dialogue, music and captions."
        path="/"
        noSuffix
        jsonLd={[{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          '@id': `${SITE_URL}/#application`,
          name: SITE_NAME,
          url: SITE_URL,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          offers: {
            '@type': 'Offer',
            name: 'Free plan',
            price: '0',
            priceCurrency: 'USD',
            url: `${SITE_URL}/pricing`,
            description: `${stockOutputs('free')} free every 30 days; Creator from $${PLAN_PRICE_USD.starter}/mo billed monthly.`,
          },
          description: 'AI filmmaking workspace for shot planning, storyboard review, model comparison, audio mixing, cinematic export, review links, and channel-aware publishing.',
        }, { '@context': 'https://schema.org', ...publisherSchema() }, websiteSchema()]}
      />

      {/* The public site leads with the production workspace as the product,
          rather than framing it as another split-layout SaaS landing page. */}
      <main className="flex flex-1 flex-col">
      <section className="public-hero">
        <div className="site-container public-hero-inner">
          <div className="public-hero-copy">
            <p className="public-kicker">
              <span className="public-kicker-dot" />
              Plotfinch Cinematic Studio
            </p>

            <h1 className="public-display-title">
              Make AI films,{' '}
              <span>shot by shot.</span>
            </h1>

            <div className="public-hero-intro">
              <p>
                Plotfinch is an AI video studio for films, YouTube videos and Shorts. Reuse characters across scenes, direct the camera and edit dialogue, music and captions in one timeline.
              </p>
              <div className="public-hero-actions">
                <Link to="/signup" className="public-primary-action">
                  Plan a film for free <ArrowRight size={18} />
                </Link>
                <a href="#product-tour" className="public-text-action">
                  See the studio workflow <span aria-hidden="true">↓</span>
                </a>
              </div>
            </div>
            <p className="public-hero-note">
              Free story planning. Storyboard images, animation and export require a paid plan.
            </p>
          </div>

          <figure className="public-hero-workbench" aria-label="Illustrative Plotfinch Cinematic Studio workflow">
            <div className="public-hero-workbench-bar">
              <span>CINEMATIC STUDIO · STORYBOARD</span>
              <span className="public-live-indicator"><i /> Sample workflow</span>
            </div>
            <CinematicPreview />
          </figure>
          <nav className="film-links" aria-label="Create and explore">
            <Link to="/gallery">Watch film previews →</Link>
            <Link to="/ai-film-generator">AI film generator</Link>
            <Link to="/youtube-shorts-maker">YouTube Shorts maker</Link>
            <Link to="/faceless-video-generator">Faceless videos</Link>
          </nav>
        </div>
      </section>

      {/* ── Delivery ────────────────────────────────────────────────────── */}
      <section className="border-b border-gray-100 bg-[#FAFBFC]">
        <div className="site-container" style={{ paddingTop: 22, paddingBottom: 22 }}>
          <div className="flex flex-wrap items-center" style={{ gap: '12px 26px' }}>
            <p className="font-semibold uppercase text-gray-600" style={{ fontSize: 11, letterSpacing: '0.1em' }}>
              Deliver the finished film
            </p>
            <div className="flex flex-wrap items-center" style={{ gap: '10px 22px' }}>
              {['9:16 portrait', '16:9 widescreen', 'Private review links', 'YouTube upload'].map((format) => (
                <span key={format} className="font-semibold text-navy-600" style={{ fontSize: 15 }}>
                  {format}
                </span>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between" style={{ gap: '8px 20px', marginTop: 12, fontSize: 12.5 }}>
            <p className="text-gray-600">
              Review the cut, confirm rights and metadata, then export, share for feedback or publish explicitly.
            </p>
            <Link to="/how-it-works#publishing" className="font-semibold text-sky-700">
              Explore review and publishing <ArrowRight size={13} className="inline" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* ── How It Works ─────────────────────────────────────────────────── */}
      <section id="product-tour" className="scroll-mt-24 border-b border-gray-100 public-story-section">
        <div className="site-container public-home-section">
          <div style={{ marginBottom: 48 }}>
            <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 12 }}>
              How it works
            </p>
            <h2 className="font-bold text-navy-600" style={{ fontSize: 'clamp(1.75rem, 3vw, 2.25rem)', lineHeight: 1.2, letterSpacing: '-0.02em' }}>
              How to make an AI film in Plotfinch
            </h2>
            <p className="text-gray-600" style={{ fontSize: 17, marginTop: 12, maxWidth: 620 }}>
              Start with a scene. Choose the shots that tell the story, then assemble them into a finished film.
            </p>
          </div>

          <div className="public-step-list">
            {steps.map((step) => (
              <div key={step.num} className="public-step">
                {/* Measured at 1.10:1 against white as `text-gray-100` (rgb(243
                    244 246) on #fff) -- effectively invisible at any size, so the
                    section rendered as three empty columns. Now a deliberate,
                    legible accent. Still decorative: the reading order and the
                    "Three steps" line above carry the meaning, so it is hidden
                    from assistive tech rather than announced as content. */}
                <p
                  aria-hidden="true"
                  className="text-7xl font-bold text-gray-600 leading-none mb-4 select-none"
                >
                  {step.num}
                </p>
                <h3 className="font-semibold text-navy-600" style={{ fontSize: 18, marginBottom: 8 }}>{step.title}</h3>
                <p className="text-gray-600" style={{ fontSize: 14.5, lineHeight: 1.65 }}>{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Features ─────────────────────────────────────────────────────── */}
      <section className="border-b border-gray-100 bg-[#FAFBFC]">
        <div className="site-container public-home-section">
          <div style={{ marginBottom: 44 }}>
            <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 12 }}>
              What is included
            </p>
            <h2 className="font-bold text-navy-600" style={{ fontSize: 'clamp(1.75rem, 3vw, 2.25rem)', lineHeight: 1.2, letterSpacing: '-0.02em' }}>
              A studio for original films, with a channel workflow when you need it.
            </h2>
            <p className="text-gray-600" style={{ fontSize: 17, marginTop: 12, maxWidth: 680 }}>
              Cinematic Studio handles deliberate visual storytelling. The same product also supports faster stock-footage videos, Shorts, queues and channel analytics.
            </p>
          </div>

          <div className="public-feature-list">
            {features.map((f) => (
              <div key={f.title} className="public-feature-item">
                <span
                  className="inline-flex items-center justify-center rounded-[10px] bg-navy-50 text-navy-600"
                  style={{ width: 38, height: 38, marginBottom: 16 }}
                >
                  <f.icon size={19} strokeWidth={1.9} />
                </span>
                <h3 className="font-semibold text-navy-600" style={{ fontSize: 16.5, marginBottom: 8 }}>
                  {f.title}
                </h3>
                <p className="text-gray-600" style={{ fontSize: 14.5, lineHeight: 1.65 }}>{f.description}</p>
              </div>
            ))}
          </div>
          <div className="border-t border-gray-200" style={{ marginTop: 32, paddingTop: 24 }}>
            <p className="font-semibold uppercase text-gray-600" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 14 }}>
              Explore the guides
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: '12px 24px' }}>
              {[
                { label: 'Make your first cinematic film', to: '/blog/cinematic-studio-create-your-first-ai-film' },
                { label: 'Plan a content queue', to: '/blog/queue-a-month-of-content-with-plotfinch' },
                { label: 'Improve YouTube SEO', to: '/blog/plotfinch-chrome-extension-youtube-seo-in-studio' },
              ].map((guide) => (
                <Link key={guide.to} to={guide.to} className="inline-flex items-center font-semibold text-sky-700 hover:underline" style={{ gap: 6, fontSize: 14 }}>
                  {guide.label} <ArrowRight size={15} aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Connected creator operations ─────────────────────────────────── */}
      <section className="border-b border-gray-100 public-platform-section">
        <div className="site-container public-home-section">
          <div className="public-platform-heading">
            <div>
              <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 12 }}>
                The system around the film
              </p>
              <h2 className="font-bold text-navy-600" style={{ fontSize: 'clamp(1.75rem, 3vw, 2.25rem)', lineHeight: 1.2 }}>
                One workspace for production, channels and distribution.
              </h2>
            </div>
            <p className="text-gray-600" style={{ fontSize: 15.5, lineHeight: 1.7, maxWidth: 520 }}>
              Cinematic Studio remains the flagship, while channel defaults, language workflows, automation and performance learning keep the finished work moving.
            </p>
          </div>

          <div className="public-platform-operations">
            {platformOperations.map((item) => (
              <div key={item.title} className="public-platform-operation">
                <item.icon size={21} strokeWidth={1.8} aria-hidden="true" />
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </div>
            ))}
          </div>

          <div className="public-distribution">
            <div className="public-distribution-heading">
              <div>
                <p className="font-semibold uppercase text-gray-600" style={{ fontSize: 11, letterSpacing: '0.1em' }}>Publishing &amp; sharing</p>
                <h3>Publish to YouTube and explore optional sharing.</h3>
              </div>
              <p>
                YouTube and Shorts are available at launch. Other destinations depend on provider approval and may still be in testing.
              </p>
            </div>
            <div className="public-distribution-platforms">
              {distributionPlatforms.map((platform) => (
                <div className="public-distribution-platform" key={platform.label}>
                  <span style={{ color: platform.color }} aria-hidden="true"><platform.icon size={22} strokeWidth={1.9} /></span>
                  <strong>{platform.label}</strong>
                  <small>{platform.mode}</small>
                </div>
              ))}
            </div>
            <p className="public-distribution-note">
              Availability depends on account permissions, plan and provider approval. TikTok defaults to an inbox draft; direct posting requires approval. Reddit opens a manual share. Automatic posts are queued after production.{' '}
              <Link className="underline" to="/how-it-works#publishing">Explore publishing and social sharing</Link>
            </p>
          </div>
        </div>
      </section>

      {/* ── Product proof ───────────────────────────────────────────────────
          Checkable capabilities replace invented traction, ratings and testimonials. */}
      <section className="border-b border-gray-100 public-proof-band">
        <div
          className="site-container grid grid-cols-2 lg:grid-cols-4"
          style={{ paddingTop: 44, paddingBottom: 44, gap: 28 }}
        >
          {[
            { value: 'Shot-level', label: 'Camera, dialogue, references and take control' },
            { value: 'Review first', label: 'Frames, generated takes, quotes and release metadata' },
            { value: '9:16 or 16:9', label: 'Portrait and widescreen delivery formats' },
            { value: 'Plan free', label: 'Paid generation starts only after you approve a quote' },
          ].map((stat) => (
            <div key={stat.label}>
              <p
                className="font-bold text-navy-600"
                style={{ fontSize: 30, lineHeight: 1, letterSpacing: '-0.02em' }}
              >
                {stat.value}
              </p>
              <p className="text-gray-600" style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 8 }}>
                {stat.label}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Pricing Teaser ───────────────────────────────────────────────── */}
      <section className="border-b border-gray-100">
        <div className="site-container public-home-section">
          <div style={{ marginBottom: 40 }}>
            <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 12 }}>
              Pricing
            </p>
            <h2 className="font-bold text-navy-600" style={{ fontSize: 'clamp(1.75rem, 3vw, 2.25rem)', lineHeight: 1.2, letterSpacing: '-0.02em' }}>
              Plan for free. Pay only for the production work you approve.
            </h2>
            <p className="text-gray-600" style={{ fontSize: 17, marginTop: 12, maxWidth: 680 }}>
              Free supports local film planning and editing. Creator adds the full Cinematic Studio with own-key rendering; Pro adds hosted rendering credits.
            </p>
          </div>

          <div className="public-plan-list">
            {plans.map((plan) => (
              <div
                key={plan.name}
                className={`public-plan ${plan.highlight ? 'public-plan-featured' : ''}`}
              >
                {plan.highlight && (
                  <p className="font-bold text-navy-600 uppercase" style={{ fontSize: 10.5, letterSpacing: '0.1em', marginBottom: 14 }}>
                    Recommended
                  </p>
                )}
                <p className="font-semibold text-gray-600" style={{ fontSize: 13.5, marginBottom: 6 }}>{plan.name}</p>
                <p className="font-bold text-navy-600" style={{ fontSize: 34, lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                  {plan.price}
                  <span className="font-normal text-gray-600" style={{ fontSize: 15 }}>{plan.period}</span>
                </p>
                <div style={{ marginTop: 18, display: 'grid', gap: 8 }}>
                  {[plan.vids, plan.channels].map((feat) => (
                    <div key={feat} className="flex items-center text-gray-600" style={{ gap: 8, fontSize: 13.5 }}>
                      <Check size={14} className="text-green-500 flex-shrink-0" /> {feat}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <Link
            to="/pricing"
            className="inline-flex items-center font-semibold text-navy-600 hover:underline"
            style={{ gap: 6, fontSize: 14 }}
          >
            Compare plans and estimate your month <ArrowRight size={15} />
          </Link>
        </div>
      </section>

      <section className="site-container public-home-section film-faq">
        <h2>Before you make your first video</h2>
        {[
          ['What can I do for free?', 'Plan your film, edit the story and organize your shots for free. Creator supports rendering with your own provider keys. Pro includes hosted rendering credits. Check the estimate before generating.'],
          ['How do I keep a character consistent?', 'Save a character reference in the Film Bible and reuse it across shots. Compare the face, hair and clothes in adjacent frames before animation. Models can still vary, so test one shot first.'],
          ['Can I make a Short from a longer video?', 'Yes. Choose a moment, review the vertical framing and check the captions before publishing the separate cut.'],
          ['Does Plotfinch publish automatically?', 'You can review and export your work without posting. Automatic publishing requires a connected account and an enabled schedule or sharing rule.'],
        ].map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
        <nav className="film-links" aria-label="Compare video tools">
          <Link to="/faq">All questions →</Link>
          <Link to="/compare/plotfinch-vs-ltx-studio">Plotfinch vs LTX Studio</Link>
          <Link to="/compare/plotfinch-vs-invideo">Plotfinch vs InVideo AI</Link>
        </nav>
      </section>

      <section className="bg-navy-600">
        <div className="site-container text-center" style={{ paddingTop: 80, paddingBottom: 80 }}>
          <h2 className="font-bold text-white" style={{ fontSize: 'clamp(1.9rem, 3.4vw, 2.5rem)', lineHeight: 1.15, letterSpacing: '-0.025em' }}>
            Make the film you have in mind.
          </h2>
          <p className="text-sky-200" style={{ fontSize: 17, lineHeight: 1.6, marginTop: 14, marginInline: 'auto', maxWidth: 560 }}>
            Start with the story, cast and shots for free. Upgrade only when you are ready to create frames, test takes and finish the cut.
          </p>
          <div className="flex flex-col sm:flex-row justify-center" style={{ gap: 12, marginTop: 30 }}>
            <Link to="/signup" className="btn-primary btn-lg btn-inverse">
              Start planning <ArrowRight size={17} />
            </Link>
            <Link to="/blog/cinematic-studio-create-your-first-ai-film" className="btn-secondary btn-lg btn-outline-inverse">
              Read the first-film guide
            </Link>
          </div>
          <p className="text-sky-200" style={{ fontSize: 13, marginTop: 18 }}>
            Free local planning · No credit card required
          </p>
        </div>
      </section>

      </main>
      <Footer />
    </div>
  )
}
