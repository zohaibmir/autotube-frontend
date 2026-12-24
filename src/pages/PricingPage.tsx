import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import Navbar from '@components/Navbar'
import Footer from '@components/Footer'
import SEO from '@components/SEO'
import PlanCalculator from '@components/marketing/PlanCalculator'
import { planAction } from '@lib/purchaseIntent'
import { ArrowRight, Check, Minus } from 'lucide-react'
import { SUPPORT_EMAIL } from '@lib/site'
import {
  ANIMATED_EPISODE,
  CREATOR_EXAMPLE,
  CREATOR_OUTCOME,
  CREATOR_SETTINGS,
  OWN_KEYS_DESCRIPTION,
  FREE_LIMITS,
  OWN_KEY_CHARGES,
  stockOutputs,
  OWN_KEYS_RENDER_CAP,
  PLAN_CREDITS,
  PLAN_PRICE_ANNUAL_USD,
  PLAN_PRICE_USD,
  UNIT_CREDITS,
  channelCount,
  channelPhrase,
  perMonth,
} from '@lib/creditCosts'

// Packages from docs/PACKAGING_AND_ANIMATION_STUDIO_PLAN.md §5.3. Prices must
// match core/pricing.PLAN_PRICE_USD and core/metering.PLAN_CREDITS -- those are
// what the products (and the server-side gate) actually use.
//
// Every claim here is a SHIPPED capability. Deliberately absent, because they are
// not built yet: 4K output, voice cloning, custom model fine-tuning, priority
// processing, and public API access for integrators. Advertising those pre-launch
// is a refund/chargeback vector.
// 2200 -> "2,200". `null` (unmetered) renders as "Unlimited".
const _fmt = (n: number | null) => (n == null ? 'Unlimited' : n.toLocaleString('en-US'))

type Plan = {
  id: string
  name: string
  creditsLine: string
  description: string
  cta: string
  highlight: boolean
  badge?: string
  features: string[]
  limits?: string[]
}

const plans: Plan[] = [
  {
    id: 'free', name: 'Free',
    creditsLine: `${PLAN_CREDITS.free} credits every 30 days`,
    description: 'Make your first videos free. No card required.',
    cta: 'Start free', highlight: false,
    features: [
      stockOutputs('free'),
      `720p · Shorts up to ${FREE_LIMITS.shortSeconds}s, videos up to ${FREE_LIMITS.longMinutes} min`,
      channelPhrase('free', 'YouTube channel'),
      'AI scripts, titles, descriptions & tags',
      'Standard voiceovers (no key needed)',
      'Manual publishing + one scheduled post trial',
    ],
    limits: ['No animation, premium media or own keys', 'No recurring schedules'],
  },
  {
    id: 'own_keys', name: 'Own Keys',
    creditsLine: `${OWN_KEYS_RENDER_CAP} renders / month on your keys`,
    description: 'A standalone alternative to a hosted plan. Provider bills are separate; no hosted credits included.',
    cta: 'Start Own Keys', highlight: false,
    features: [
      'Your own Claude, OpenAI or Gemini key writes the scripts',
      `${OWN_KEYS_RENDER_CAP} renders / month`,
      channelPhrase('own_keys', 'YouTube channel'),
      'Animated episodes on your own Kling or MiniMax key',
      'Scheduler and connected-channel analytics',
      'No platform fee for own-key animation',
      'Top-ups fund hosted services, not extra renders',
    ],
  },
  {
    id: 'starter', name: 'Creator', badge: 'Recommended',
    creditsLine: `${_fmt(PLAN_CREDITS.starter)} credits / month`,
    description: `${CREATOR_EXAMPLE.shorts} stock Shorts and ${CREATOR_EXAMPLE.videos} standard videos leave ${Number(PLAN_CREDITS.starter) - CREATOR_EXAMPLE.credits} credits at base settings.`,
    cta: 'Start Creator', highlight: true,
    features: [
      `Or use the full allowance for ${stockOutputs('starter')}`,
      channelPhrase('starter', 'YouTube channel'),
      'Recurring schedules and bulk queues',
      `Optional API keys · ${UNIT_CREDITS.byokPlatformFee} credits per own-key animated episode or Short, plus hosted extras`,
      'Premium AI voiceovers (ElevenLabs)',
      'Animated episodes (credit-limited)',
      'Vertical Shorts from one script',
      'Unused credits roll over one month',
    ],
  },
  {
    id: 'pro', name: 'Pro',
    creditsLine: `${_fmt(PLAN_CREDITS.pro)} credits / month`,
    description: 'For creators scaling across channels.',
    cta: 'Start Pro', highlight: false,
    features: [
      stockOutputs('pro'),
      channelPhrase('pro', 'YouTube channel'),
      'Everything in Creator',
      `~${perMonth('pro', ANIMATED_EPISODE.defaultCredits)} animated episodes / month`,
      'No platform fee for own-key animation',
      'Scheduler, queue & content calendar',
      'Analytics, queue, and verified YouTube publishing',
      'Email support',
    ],
  },
  {
    id: 'studio', name: 'Studio',
    creditsLine: `${_fmt(PLAN_CREDITS.studio)} credits / month`,
    description: 'For animation-led channels.',
    cta: 'Start Studio', highlight: false,
    features: [
      stockOutputs('studio'),
      channelPhrase('studio', 'YouTube channel'),
      'Everything in Pro',
      `~${perMonth('studio', ANIMATED_EPISODE.defaultCredits)} animated episodes / month`,
      'Custom Studio (use your own clips)',
      'Character profiles for series consistency',
    ],
  },
  {
    id: 'agency', name: 'Agency',
    creditsLine: 'Sales-assisted plans',
    description: 'Agree on channel capacity and usage with sales before subscribing.',
    cta: 'Contact sales', highlight: false,
    features: [
      `${_fmt(PLAN_CREDITS.agency)} credits / month`,
      'Everything in Studio',
      'Onboarding + priority support',
    ],
  },
]

const paidHosted = plans.filter(p => ['starter', 'pro', 'studio'].includes(p.id))

// $96 -> "96", $82.5 -> "82.50": whole dollars stay whole, cents always show two digits.
const _usd = (n: number) =>
  n.toLocaleString('en-US', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// What the server enforces per plan (PRICING_STRATEGY.md §5.3, core/pricing.PLAN_FEATURES).
// Credits are still the main currency; these rows are the few things credits cannot express.
type EntRow = { feature: string } & Record<string, string | boolean>
const entitlements: EntRow[] = [
  {
    feature: 'Hosted credits / month',
    free: `${PLAN_CREDITS.free} every 30 days`,
    own_keys: 'Top-ups only',
    starter: _fmt(PLAN_CREDITS.starter),
    pro: _fmt(PLAN_CREDITS.pro),
    studio: _fmt(PLAN_CREDITS.studio),
    agency: _fmt(PLAN_CREDITS.agency),
  },
  { feature: 'YouTube channels', free: channelCount('free'), own_keys: channelCount('own_keys'), starter: channelCount('starter'), pro: channelCount('pro'), studio: channelCount('studio'), agency: 'Negotiated' },
  { feature: 'Renders / month', free: 'Credit-bound', own_keys: String(OWN_KEYS_RENDER_CAP), starter: 'Credit-bound', pro: 'Credit-bound', studio: 'Credit-bound', agency: 'Credit-bound' },
  { feature: 'Animated episodes', free: false, own_keys: 'On your key', starter: true, pro: true, studio: true, agency: true },
  { feature: '720p or 1080p animation', free: false, own_keys: true, starter: true, pro: true, studio: true, agency: true },
  { feature: 'Premium AI voice (hosted)', free: false, own_keys: 'Via top-up', starter: true, pro: true, studio: true, agency: true },
  { feature: 'Choose the script model (Claude, OpenAI, Gemini)', free: false, own_keys: true, starter: true, pro: true, studio: true, agency: true },
  { feature: 'Bring your own API keys', free: false, own_keys: 'Required', starter: 'Optional', pro: 'Optional', studio: 'Optional', agency: 'Optional' },
  { feature: 'Platform fee on own-key animation', free: false, own_keys: 'None', starter: `${UNIT_CREDITS.byokPlatformFee} credits`, pro: 'None', studio: 'None', agency: 'None' },
  { feature: 'Credit top-ups available', free: true, own_keys: true, starter: true, pro: true, studio: true, agency: true },
  { feature: 'Unused credits roll over', free: false, own_keys: false, starter: '1 month', pro: '1 month', studio: '1 month', agency: '1 month' },
  { feature: 'Scheduled publishing', free: 'One trial post', own_keys: true, starter: true, pro: true, studio: true, agency: true },
  { feature: 'Recurring schedules and bulk queues', free: false, own_keys: true, starter: true, pro: true, studio: true, agency: true },
  { feature: 'Character profiles and Custom Studio', free: false, own_keys: true, starter: true, pro: true, studio: true, agency: true },
  { feature: 'AI-generated images', free: false, own_keys: 'By provider', starter: 'By provider', pro: 'By provider', studio: 'By provider', agency: 'By provider' },
  { feature: 'Yearly billing', free: false, own_keys: true, starter: true, pro: true, studio: true, agency: true },
  { feature: 'Support', free: 'Community', own_keys: 'Email', starter: 'Email', pro: 'Email', studio: 'Priority', agency: 'Priority + onboarding' },
]

// What a credit actually buys. Every number comes from @lib/creditCosts, which
// `scripts/test_marketing_credit_costs.py` checks against core/pricing.py, so this
// table can no longer advertise a price the backend does not charge.
//
// The per-month columns are derived, not hand-computed: floor(allowance / cost).
const recipes = [
  {
    output: 'Vertical Short (stock footage)',
    credits: UNIT_CREDITS.shortStock,
    free: perMonth('free', UNIT_CREDITS.shortStock),
  },
  {
    output: 'Long-form video, standard voice',
    credits: UNIT_CREDITS.longformStock,
    free: perMonth('free', UNIT_CREDITS.longformStock),
  },
  {
    output: 'Long-form video, premium AI voice',
    credits: UNIT_CREDITS.longformPremium,
    free: null,
  },
  // Animated episodes are priced per generated scene, not per episode, so these
  // are quotes for a stated length rather than one price. Showing the flat
  // `anime_longform` gate of 180 here is what contradicted the note above.
  {
    output: `Animated episode (${ANIMATED_EPISODE.minutes} min, ~30% of scenes)`,
    credits: ANIMATED_EPISODE.defaultCredits,
    free: null,
  },
  {
    output: `Animated episode (${ANIMATED_EPISODE.minutes} min, every scene)`,
    credits: ANIMATED_EPISODE.fullCredits,
    free: null,
  },
]

function Cell({ val }: { val: string | boolean | undefined }) {
  if (val === true) return <><span className="sr-only">Included</span><Check size={16} aria-hidden="true" className="text-green-500 mx-auto" /></>
  if (val === false) return <><span className="sr-only">Not included</span><Minus size={16} aria-hidden="true" className="text-gray-500 mx-auto" /></>
  return <span className="text-sm text-gray-600">{val}</span>
}

export default function PricingPage() {
  const [yearly, setYearly] = useState(false)
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])
  return (
    <div className="min-h-screen bg-white flex flex-col">
      <Navbar />
      <SEO
        title="Pricing"
        description={`Make ${stockOutputs('free')} free every 30 days. Creator includes recurring schedules for $${PLAN_PRICE_USD.starter}/mo. Compare plans, annual prices and animation costs.`}
        path="/pricing"
      />

      {/* Hero */}
      <main className="flex flex-1 flex-col">
      <section className="border-b border-gray-100 public-pricing-hero">
        <div className="site-container py-[28px] sm:py-[40px]">
          <p className="font-semibold uppercase text-sky-700" style={{ fontSize: 11, letterSpacing: '0.1em', marginBottom: 14 }}>
            Pricing
          </p>
          <h1
            className="font-bold text-navy-600"
            style={{ fontSize: 'clamp(2.25rem, 4.6vw, 3.5rem)', lineHeight: 1.04, letterSpacing: '0', maxWidth: 940, textWrap: 'balance' }}
          >
            Start free. Publish at your pace.
          </h1>
          <p className="text-gray-600" style={{ fontSize: 17, lineHeight: 1.6, marginTop: 14, maxWidth: 720 }}>
            Make {stockOutputs('free')} every 30 days. No credit card.
          </p>
          <p className="text-gray-600 mt-[10px] text-sm" style={{ maxWidth: 720 }}>
            <strong className="block text-base text-navy-600">Creator: {CREATOR_OUTCOME}</strong>
            {CREATOR_SETTINGS}
          </p>

          <div className="public-hero-actions mt-[20px]">
            <Link to="/signup" className="public-primary-action">Start free <ArrowRight size={17} /></Link>
            <a href="#calculator" className="public-text-action">Calculate my plan</a>
          </div>
        </div>
      </section>

      {/* Plan cards */}
      <section id="plans" className="border-b border-gray-100 public-pricing-section">
        <div className="mx-auto max-w-7xl px-[24px] py-[28px] sm:py-[40px]">
          <div className="public-pricing-plans-heading">
            <div>
              <h2>Compare plans</h2>
              <a href="#plan-entitlements" className="public-pricing-compare">Compare all plan features <ArrowRight size={15} aria-hidden="true" /></a>
            </div>
            <div className="public-pricing-billing" role="group" aria-label="Billing interval">
              {[false, true].map((y) => (
                <button
                  key={String(y)}
                  type="button"
                  onClick={() => setYearly(y)}
                  aria-pressed={yearly === y}
                  className="public-pricing-billing-option"
                >
                  {y ? 'Yearly · 2 months free' : 'Monthly'}
                </button>
              ))}
            </div>
          </div>
          {['Hosted plans', 'Own keys and agency plans'].map((group, index) => (
            <section key={group} aria-label={group} className="max-w-7xl mx-auto">
              {index === 1 && <>
                <h2 className="font-bold text-xl mt-[36px] mb-[8px]">{group}</h2>
                <p className="text-sm text-gray-600 mb-[18px]">
                  Already on Creator, Pro or Studio? Connect your API keys in Settings. You do not need a second subscription.
                </p>
              </>}
              <div className={`grid grid-cols-1 sm:grid-cols-2 ${index === 0 ? 'xl:grid-cols-4' : ''}`} style={{ gap: 16 }}>
            {plans.filter(p => ['agency', 'own_keys'].includes(p.id) === (index === 1)).map((plan) => {
              const monthly = PLAN_PRICE_USD[plan.id] ?? 0
              const annual = yearly ? PLAN_PRICE_ANNUAL_USD[plan.id] : undefined
              const shown = annual ? annual / 12 : monthly
              return (
                <article
                  key={plan.name}
                  className={`public-pricing-card ${plan.highlight ? 'public-pricing-card-featured' : ''}`}
                  aria-labelledby={`plan-${plan.id}`}
                >
                  <div className="public-pricing-card-summary">
                  <div className="public-pricing-card-heading">
                    <h3 id={`plan-${plan.id}`}>{plan.name}</h3>
                  {plan.badge && (
                    <span className="public-pricing-card-badge">
                      {plan.badge}
                    </span>
                  )}
                  </div>
                  <p className="public-pricing-card-price">
                    {plan.id === 'agency' && <span>From </span>}
                    {monthly === 0 ? '$0' : `$${_usd(shown)}`}
                    {monthly > 0 && (
                      <span>/mo</span>
                    )}
                  </p>
                  {annual ? (
                    <p className="public-pricing-card-annual">
                      {plan.id === 'agency' ? 'From ' : ''}${_usd(annual)} billed yearly
                    </p>
                  ) : null}
                  <p className="public-pricing-card-credits">
                    {plan.creditsLine}
                  </p>
                  <p className="public-pricing-card-description">
                    {plan.description}
                  </p>
                  </div>
                  <Link to={planAction(plan.id, yearly)} className="public-pricing-card-action">
                    {plan.cta}
                  </Link>
                  <p className="public-pricing-card-details">Plan details</p>
                  <ul className="public-pricing-card-features">
                    {plan.features.map((f) => (
                      <li
                        key={f}
                      >
                        <Check size={15} aria-hidden="true" className="text-green-500 flex-shrink-0" /> {f}
                      </li>
                    ))}
                    {plan.limits?.map((f) => (
                      <li
                        key={f}
                      >
                        <Minus size={15} aria-hidden="true" className="text-gray-500 flex-shrink-0" /> {f}
                      </li>
                    ))}
                  </ul>
                </article>
              )
            })}
              </div>
            </section>
          ))}
          <p
            className="max-w-7xl mx-auto text-center text-gray-500"
            style={{ fontSize: 12.5, lineHeight: 1.65, marginTop: 20 }}
          >
            Yearly plans are billed once a year; allowances renew every month.
            Prices are in USD. Review the total, including any applicable VAT or sales tax,
            before confirming payment.
          </p>
        </div>
      </section>

      <PlanCalculator yearly={yearly} />

      {/* What credits buy */}
      <section id="credit-costs" className="public-pricing-section border-y border-gray-100 bg-[#FAFBFC]">
        <div className="site-container" style={{ maxWidth: 1000, paddingTop: 56, paddingBottom: 64 }}>
          <h2 className="font-bold text-navy-600" style={{ fontSize: 22, letterSpacing: '-0.02em', marginBottom: 8 }}>
            What your credits buy
          </h2>
          <p className="text-gray-500" style={{ fontSize: 14, marginBottom: 32 }}>
            For example, {CREATOR_EXAMPLE.shorts} stock Shorts and {CREATOR_EXAMPLE.videos} standard videos use {CREATOR_EXAMPLE.credits} of
            {' '}{PLAN_CREDITS.starter} Creator credits. Counts are alternatives, not separate allowances.
          </p>
          <p className="text-xs text-gray-500 mb-2 lg:hidden">Scroll sideways to see the full table.</p>
          <div className="overflow-x-auto" role="region" aria-label="What your credits buy" tabIndex={0}>
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200">
                  <th scope="col" className="text-left py-3 pr-6 text-sm font-semibold text-gray-500">Output</th>
                  <th scope="col" className="py-3 px-4 text-center text-sm font-semibold text-navy-600">Credits each</th>
                  <th scope="col" className="py-3 px-4 text-center text-sm font-semibold text-navy-600">Free ({PLAN_CREDITS.free})</th>
                  {paidHosted.map(p => (
                    <th key={p.id} scope="col" className="py-3 px-4 text-center text-sm font-semibold text-navy-600">{p.name} ({_fmt(PLAN_CREDITS[p.id])})</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recipes.map((r, i) => (
                  <tr key={r.output} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}>
                    <th scope="row" className="py-3 pr-6 text-left text-sm font-normal text-gray-600">{r.output}</th>
                    <td className="py-3 px-4 text-center text-sm font-semibold text-navy-600">{r.credits}</td>
                    <td className="relative py-3 px-4 text-center text-sm text-gray-600">
                      {r.free === null ? <><span className="sr-only">Not available</span><Minus size={16} aria-hidden="true" className="text-gray-500 mx-auto" /></> : `~${r.free}`}
                    </td>
                    {paidHosted.map(({ id }) => (
                      <td key={id} className={`py-3 px-4 text-center text-sm ${id === 'starter' ? 'font-semibold text-sky-700' : 'text-gray-600'}`}>{perMonth(id, r.credits)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-gray-500 mt-4">
            Counts are examples at base settings. Premium options can change the quote, and a
            re-render of an individual animated scene costs {UNIT_CREDITS.animeScene}.
          </p>
          <p className="text-sm text-gray-600 mt-3" style={{ lineHeight: 1.7 }}>
            <strong className="text-navy-600">Using your own keys?</strong> {OWN_KEY_CHARGES}{' '}
            <Link to="/guides/api-keys" className="text-sky-700 underline hover:no-underline">How to get each API key</Link>.
          </p>
        </div>
      </section>

      {/* Entitlements table */}
      <section id="plan-entitlements" className="public-pricing-section">
        <div className="site-container" style={{ maxWidth: 1000, paddingTop: 56, paddingBottom: 64 }}>
          <h2 className="font-bold text-navy-600" style={{ fontSize: 22, letterSpacing: '-0.02em', marginBottom: 28 }}>
            Plan entitlements
          </h2>
          <p className="text-xs text-gray-500 mb-2 lg:hidden">Scroll sideways to see the full table.</p>
          <div className="overflow-x-auto" role="region" aria-label="Plan entitlements" tabIndex={0}>
            <table className="w-full" style={{ minWidth: 820 }}>
              <thead>
                <tr className="border-b border-gray-200">
                  <th scope="col" className="text-left py-3 pr-6 text-sm font-semibold text-gray-500">Feature</th>
                  {plans.map((p) => (
                    <th key={p.name} scope="col" className="py-3 px-3 text-center text-sm font-semibold text-navy-600">{p.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {entitlements.map((row, i) => (
                  <tr key={row.feature} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}>
                    <th scope="row" className="py-3 pr-6 text-left text-sm font-normal text-gray-600" style={{ minWidth: 200 }}>{row.feature}</th>
                    {plans.map((p) => (
                      <td key={p.id} className="relative py-3 px-3 text-center"><Cell val={row[p.id]} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* FAQ strip */}
      <section className="border-b border-gray-100">
        <div className="site-container" style={{ paddingTop: 72, paddingBottom: 72 }}>
          <h2
            className="font-bold text-navy-600"
            style={{ fontSize: 'clamp(1.5rem, 2.6vw, 1.9rem)', lineHeight: 1.2, letterSpacing: '-0.02em', marginBottom: 28 }}
          >
            Billing questions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: '28px 40px' }}>
            {[
              { q: 'What is a credit?', a: `At base settings, a stock Short costs ${UNIT_CREDITS.shortStock} credits, a standard long video ${UNIT_CREDITS.longformStock} and a premium-voice video ${UNIT_CREDITS.longformPremium}. A ${ANIMATED_EPISODE.minutes}-minute 720p episode is about ${ANIMATED_EPISODE.defaultCredits} credits at 30% coverage or ${ANIMATED_EPISODE.fullCredits} with every scene animated. Check the quote: measured jobs show a starting estimate, not a fixed total.` },
              { q: 'What happens when I run out of credits?', a: 'Wait for renewal, buy a top-up or upgrade. Purchases take effect after payment confirmation. Top-ups do not unlock paid features.' },
              { q: 'Can I use my own API keys?', a: OWN_KEY_CHARGES },
              { q: 'What is the Own Keys plan?', a: OWN_KEYS_DESCRIPTION },
              { q: 'Is animation on the Free plan?', a: 'No. Free includes stock footage and standard narration. Animation requires a paid plan.' },
              { q: 'Do unused credits roll over?', a: `Paid hosted credits roll over for one month. Free resets to ${PLAN_CREDITS.free} every 30 days. Top-ups survive resets but do not unlock paid features.` },
              { q: 'Is there yearly billing?', a: `Yes. Hosted plans cost ten monthly payments per year. Own Keys costs $${PLAN_PRICE_ANNUAL_USD.own_keys}/year. Allowances renew monthly.` },
              { q: 'Can I cancel at any time?', a: 'Yes. Cancel from your billing settings in one click. You keep access until the end of your billing period and there are no fees.' },
              { q: 'Do you offer refunds?', a: `14-day money-back guarantee on the first charge of any paid plan. Contact ${SUPPORT_EMAIL} within 14 days.` },
            ].map((item) => (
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
            Start with the free credits.
          </h2>
          <p className="text-sky-200" style={{ fontSize: 16.5, lineHeight: 1.6, marginTop: 12 }}>
            {_fmt(PLAN_CREDITS.free)} credits every 30 days, no card
            required — and the exact cost is shown before every render.
          </p>
          <div className="flex flex-col sm:flex-row justify-center" style={{ gap: 12, marginTop: 26 }}>
            <Link to="/signup" className="btn-primary btn-lg btn-inverse">
              Start free <ArrowRight size={17} />
            </Link>
            <Link to="/contact" className="btn-secondary btn-lg btn-outline-inverse">
              Contact sales
            </Link>
          </div>
        </div>
      </section>

      </main>
      <Footer />
    </div>
  )
}
