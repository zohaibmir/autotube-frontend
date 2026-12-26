import { Link } from 'react-router-dom'
import Navbar from '@components/Navbar'
import Footer from '@components/Footer'
import SEO, { SITE_NAME, SITE_URL } from '@components/SEO'
import PipelinePreview from '@components/marketing/PipelinePreview'
import { ArrowRight, CalendarClock, Check, Film, LineChart, Mic, Share2, Sparkles } from 'lucide-react'
import { CREATOR_OUTCOME, CREATOR_SETTINGS, stockOutputs, PLAN_CREDITS, PLAN_PRICE_USD, channelPhrase } from '@lib/creditCosts'
import { LAUNCH_DESTINATIONS, DESTINATION_COUNT } from '@lib/destinations'
import { publisherSchema, websiteSchema } from '@lib/structuredData'

const steps = [
  { num: '01', title: 'Enter a topic', description: 'Type any topic or keyword. The AI researches, outlines, and writes a full script for your channel.' },
  { num: '02', title: 'Choose and produce', description: 'Script, voiceover, visuals and thumbnails are produced with your selected or channel-default background music.' },
  { num: '03', title: 'Review & publish', description: 'Preview the finished video, make any tweaks, then publish to YouTube with one click.' },
]

const features = [
  { icon: Sparkles, title: 'AI Script Generation', description: 'Draft scripts tuned to your niche, tone, and audience, with a review step before production.' },
  { icon: Mic, title: 'Narration-First Music Workflow', description: 'Preview 10 licensed platform tracks, set a channel default and choose Low, Balanced or High music for each video.' },
  { icon: Share2, title: 'Channel-Aware Publishing', description: 'Publish long-form videos and Shorts to YouTube with channel defaults, metadata review, and explicit visibility control.' },
  { icon: LineChart, title: 'AI Growth Coach', description: 'Not just charts - AI reviews your real retention, traffic sources, and publish timing and tells you exactly what to fix next.' },
  { icon: CalendarClock, title: 'Queue Management', description: 'Review, schedule, run, and recover batches of content without losing the production settings you approved.' },
  { icon: Film, title: 'Cinematic Studio', description: 'Plan a story, approve storyboard frames and assemble animated shots. Generated frames and animation require an eligible paid plan.' },
]

// 40 -> "40", 8000 -> "8,000". The same formatter PricingPage and Billing use.
const _fmt = (n: number | null) => (n == null ? 'Unlimited' : n.toLocaleString('en-US'))

// Both columns derive from @lib/creditCosts. They were typed literals ('40
// credits', '5 channels') and the E3 guard did not reach them, because it only
// scanned PricingPage.tsx and dashboard/Billing.tsx -- so "no credit figure is
// hardcoded in the marketing UI" was not yet true. HomePage is now in that list.
const plans = [
  { name: 'Free', price: '$0', period: '', vids: `${stockOutputs('free')} every 30 days`, channels: channelPhrase('free') },
  { name: 'Creator', price: `$${PLAN_PRICE_USD.starter}`, period: '/mo', vids: stockOutputs('starter'), channels: channelPhrase('starter'), highlight: true },
  { name: 'Pro', price: `$${PLAN_PRICE_USD.pro}`, period: '/mo', vids: stockOutputs('pro'), channels: channelPhrase('pro') },
  { name: 'Studio', price: `$${PLAN_PRICE_USD.studio}`, period: '/mo', vids: stockOutputs('studio'), channels: channelPhrase('studio') },
]

// This section previously showed three invented testimonials -- complete with
// names, subscriber counts and quotes ("Sarah K., YouTuber - 340K subscribers")
// -- under the heading "Trusted by creators". On a pre-launch product those were
// fabricated endorsements: a credibility risk and, more importantly, a legal one
// (fabricated testimonials are what the FTC's fake-review rule targets).
//
// Replaced with commitments that are true today and checkable by anyone:
// pricing is displayed before the render and matches the charge (W8 +
// core/pricing.episode_quote), BYOK is real (key_resolver), failed renders are
// not charged (the charge runs only after the pipeline completes), and credits
// roll over for a month (_reset_monthly_usage with roll_unused).
const commitments = [
  { title: 'The price is the price', body: 'The exact credit cost is shown before every render, and that is the number you are charged.' },
  { title: 'Your keys, your spend', body: 'Connect your own Anthropic, ElevenLabs or Kling key and pay the provider directly instead of our markup.' },
  { title: 'No dark patterns', body: 'One-click cancel. Unused credits roll over for a month. A failed render costs you nothing.' },
]

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white flex flex-col">
      <Navbar />
      <SEO
        title="Plotfinch - AI Video Production & YouTube Automation"
        description="Create scripts, voiceovers and videos from a topic. Review your content, schedule YouTube uploads and track connected-channel analytics with Plotfinch."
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
          description: 'YouTube production workspace for channel-aware scripts, voiceovers, visuals, thumbnails, review, publishing, queueing, and analytics.',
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
              From first idea to scheduled upload
            </p>

            <h1 className="public-display-title">
              Your AI video studio{' '}
              <span>for YouTube.</span>
            </h1>

            <div className="public-hero-intro">
              <p>
                Turn a topic into a script, voiceover and finished video.
                Review the result, then publish or schedule it from one workspace.
              </p>
              <div className="public-hero-actions">
                <Link to="/signup" className="public-primary-action">
                  Start creating <ArrowRight size={18} />
                </Link>
                <a href="#product-tour" className="public-text-action">
                  See the workflow <span aria-hidden="true">↓</span>
                </a>
              </div>
            </div>
            <p className="public-hero-note">
              {stockOutputs('free')} every 30 days · No credit card
            </p>
          </div>

          <figure className="public-hero-workbench" aria-label="Illustrative Plotfinch production workflow">
            <div className="public-hero-workbench-bar">
              <span>WORKSPACE PREVIEW</span>
              <span className="public-live-indicator"><i /> Example</span>
            </div>
            <PipelinePreview />
          </figure>
        </div>
      </section>

      {/* ── Destinations ─────────────────────────────────────────────────── */}
      <section className="border-b border-gray-100 bg-[#FAFBFC]">
        <div className="site-container" style={{ paddingTop: 22, paddingBottom: 22 }}>
          <div className="flex flex-wrap items-center" style={{ gap: '12px 26px' }}>
            <p className="font-semibold uppercase text-gray-500" style={{ fontSize: 11, letterSpacing: '0.1em' }}>
              Publishing &amp; sharing
            </p>
            <div className="flex flex-wrap items-center" style={{ gap: '10px 22px' }}>
              {LAUNCH_DESTINATIONS.map((platform) => (
                <span key={platform} className="font-semibold text-navy-600" style={{ fontSize: 15 }}>
                  {platform}
                </span>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between" style={{ gap: '8px 20px', marginTop: 12, fontSize: 12.5 }}>
            <p className="text-gray-500">
              Publish or schedule · TikTok defaults to an inbox draft · Social account and plan eligibility apply
            </p>
            <Link to="/how-it-works#publishing" className="font-semibold text-sky-700">
              Explore publishing and social sharing <ArrowRight size={13} className="inline" aria-hidden="true" />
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
              From idea to review, in one workflow.
            </h2>
            <p className="text-gray-500" style={{ fontSize: 17, marginTop: 12, maxWidth: 520 }}>
              Three steps. No timeline, no editor, no exporting.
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
                  className="text-7xl font-bold text-gray-500 leading-none mb-4 select-none"
                >
                  {step.num}
                </p>
                <h3 className="font-semibold text-navy-600" style={{ fontSize: 18, marginBottom: 8 }}>{step.title}</h3>
                <p className="text-gray-500" style={{ fontSize: 14.5, lineHeight: 1.65 }}>{step.description}</p>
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
              Everything you need to scale.
            </h2>
            <p className="text-gray-500" style={{ fontSize: 17, marginTop: 12, maxWidth: 520 }}>
              One platform for the whole workflow — from a blank page to a scheduled upload.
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
                <p className="text-gray-500" style={{ fontSize: 14.5, lineHeight: 1.65 }}>{f.description}</p>
              </div>
            ))}
          </div>
          <div className="border-t border-gray-200" style={{ marginTop: 32, paddingTop: 24 }}>
            <p className="font-semibold uppercase text-gray-500" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 14 }}>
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

      {/* ── Numbers ────────────────────────────────────────────────────────
          Real, checkable figures, which is what this space normally fills with a
          logo wall or testimonials. This page used to show three invented
          testimonials; they were removed as fabricated endorsements, and these
          numbers come from the same registry the product itself reads. The free
          credit figure is derived so it cannot drift from the charge. */}
      <section className="border-b border-gray-100 public-proof-band">
        <div
          className="site-container grid grid-cols-2 lg:grid-cols-4"
          style={{ paddingTop: 44, paddingBottom: 44, gap: 28 }}
        >
          {[
            { value: 'Channel-aware', label: 'Language, audience, and production defaults' },
            { value: 'Review first', label: 'Script, visuals, metadata, and quote' },
            { value: String(DESTINATION_COUNT), label: 'Publishing formats and services' },
            { value: `${_fmt(PLAN_CREDITS.free)}`, label: 'Free credits every 30 days, no card' },
          ].map((stat) => (
            <div key={stat.label}>
              <p
                className="font-bold text-navy-600"
                style={{ fontSize: 30, lineHeight: 1, letterSpacing: '-0.02em' }}
              >
                {stat.value}
              </p>
              <p className="text-gray-500" style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 8 }}>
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
              {CREATOR_OUTCOME}
            </h2>
            <p className="text-gray-500" style={{ fontSize: 17, marginTop: 12 }}>
              {CREATOR_SETTINGS} Start free, then choose Creator for recurring schedules and bulk production.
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
                <p className="font-semibold text-gray-500" style={{ fontSize: 13.5, marginBottom: 6 }}>{plan.name}</p>
                <p className="font-bold text-navy-600" style={{ fontSize: 34, lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                  {plan.price}
                  <span className="font-normal text-gray-500" style={{ fontSize: 15 }}>{plan.period}</span>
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

      {/* ── Commitments (was: fabricated testimonials) ────────────────────── */}
      <section className="border-b border-gray-100 bg-[#FAFBFC]">
        <div className="site-container public-home-section">
          <div style={{ marginBottom: 36 }}>
            <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 12 }}>
              Our commitments
            </p>
            <h2 className="font-bold text-navy-600" style={{ fontSize: 'clamp(1.75rem, 3vw, 2.25rem)', lineHeight: 1.2, letterSpacing: '-0.02em' }}>
              What we commit to.
            </h2>
            <p className="text-gray-500" style={{ fontSize: 16.5, lineHeight: 1.65, marginTop: 12, maxWidth: 620 }}>
              Plotfinch is new, so we are not going to show you testimonials we do not have yet.
              Here is what we hold ourselves to instead — all of it verifiable from inside the product.
            </p>
          </div>

          <div className="public-commitment-list">
            {commitments.map((c) => (
              <div key={c.title} className="public-commitment">
                <span
                  className="inline-flex items-center justify-center rounded-full"
                  style={{ width: 26, height: 26, backgroundColor: '#EAF6EF', marginBottom: 14 }}
                >
                  <Check size={14} strokeWidth={3} color="#267361" />
                </span>
                <p className="font-semibold text-navy-600" style={{ fontSize: 15.5, marginBottom: 8 }}>{c.title}</p>
                <p className="text-gray-500" style={{ fontSize: 14, lineHeight: 1.65 }}>{c.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Final CTA ────────────────────────────────────────────────────── */}
      <section className="bg-navy-600">
        <div className="site-container text-center" style={{ paddingTop: 80, paddingBottom: 80 }}>
          <h2 className="font-bold text-white" style={{ fontSize: 'clamp(1.9rem, 3.4vw, 2.5rem)', lineHeight: 1.15, letterSpacing: '-0.025em' }}>
            Ready to automate your channel?
          </h2>
          <p className="text-sky-200" style={{ fontSize: 17, lineHeight: 1.6, marginTop: 14, marginInline: 'auto', maxWidth: 520 }}>
            Publish more, edit less. One topic is enough to see the whole pipeline run.
          </p>
          <div className="flex flex-col sm:flex-row justify-center" style={{ gap: 12, marginTop: 30 }}>
            <Link to="/signup" className="btn-primary btn-lg btn-inverse">
              Start free <ArrowRight size={17} />
            </Link>
            <Link to="/how-it-works" className="btn-secondary btn-lg btn-outline-inverse">
              See how it works
            </Link>
          </div>
          <p className="text-sky-200" style={{ fontSize: 13, marginTop: 18 }}>
            {_fmt(PLAN_CREDITS.free)} free credits · No credit card required
          </p>
        </div>
      </section>

      </main>
      <Footer />
    </div>
  )
}
