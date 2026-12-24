import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ANIMATED_EPISODE, CREATOR_EXAMPLE, FREE_LIMITS, PLAN_CREDITS, PLAN_PRICE_ANNUAL_USD,
  PLAN_PRICE_USD, UNIT_CREDITS, channelLimit,
} from '@lib/creditCosts'
import { PLAN_NAMES } from '@lib/planBlock'
import { planAction } from '@lib/purchaseIntent'

const fields = [
  { key: 'shorts', label: 'Stock Shorts', min: 0 },
  { key: 'videos', label: 'Long-form videos', min: 0 },
  { key: 'episodes', label: 'Animated episodes', min: 0 },
  { key: 'channels', label: 'YouTube channels', min: 1 },
] as const

export default function PlanCalculator({ yearly }: { yearly: boolean }) {
  const [counts, setCounts] = useState({
    shorts: String(CREATOR_EXAMPLE.shorts), videos: String(CREATOR_EXAMPLE.videos), episodes: '0', channels: String(channelLimit('starter')),
  })
  const [premium, setPremium] = useState(false)
  const [full, setFull] = useState(false)
  const [recurring, setRecurring] = useState(false)
  const valid = fields.every(({ key, min }) => /^\d+$/.test(counts[key]) && Number(counts[key]) >= min)
  const voiceCost = premium ? UNIT_CREDITS.longformPremium : UNIT_CREDITS.longformStock
  const animationCost = full ? ANIMATED_EPISODE.fullCredits : ANIMATED_EPISODE.defaultCredits
  const total = Number(counts.shorts) * UNIT_CREDITS.shortStock + Number(counts.videos) * voiceCost
    + Number(counts.episodes) * animationCost
  const needsPaid = recurring || Number(counts.episodes) > 0 || (premium && Number(counts.videos) > 0)
  const plan = ['free', 'starter', 'pro', 'studio'].find(id =>
    (id !== 'free' || !needsPaid) && channelLimit(id) >= Number(counts.channels) && (PLAN_CREDITS[id] ?? 0) >= total)
  const annual = plan && yearly && PLAN_PRICE_ANNUAL_USD[plan]
  const remaining = plan ? (PLAN_CREDITS[plan] ?? 0) - total : 0

  return (
    <section id="calculator" className="public-pricing-section border-b border-gray-200" aria-labelledby="calculator-title">
      <div className="site-container py-[36px] grid gap-[24px] lg:grid-cols-[3fr_2fr] items-center">
        <div>
          <h2 id="calculator-title" className="text-2xl font-bold text-navy-600">Plan your publishing month</h2>
          <p className="mt-2 text-sm text-gray-600">Find the lowest hosted plan that covers your schedule without top-ups.</p>
          <div className="grid grid-cols-2 gap-[16px] mt-[20px]">
            {fields.map(({ key, label, min }) => (
              <label key={key} className="text-sm font-semibold text-navy-600 flex flex-col justify-between">
                {label}
                <input type="number" min={min} step="1" required inputMode="numeric" value={counts[key]}
                  onChange={event => setCounts({ ...counts, [key]: event.target.value })}
                  className="w-full mt-[6px] rounded-md border border-gray-500 p-[10px] text-base" />
              </label>
            ))}
          </div>
          <div className="mt-[18px] grid gap-[12px] text-sm text-gray-700">
            <label className="flex items-center gap-2"><input type="checkbox" checked={premium} onChange={e => setPremium(e.target.checked)} /> Premium narration for long-form videos</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={full} onChange={e => setFull(e.target.checked)} /> Animate every scene instead of about 30%</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={recurring} onChange={e => setRecurring(e.target.checked)} /> Recurring schedules or bulk queues</label>
          </div>
        </div>
        <div className="rounded-xl bg-[#F4F9FA] p-[20px] sm:p-[28px] text-navy-600">
          <div role="status" aria-atomic="true">
            {!valid || !Number.isSafeInteger(total) || !Number.isSafeInteger(Number(counts.channels)) ? (
              <p>Enter whole numbers, with at least one channel and no negative counts.</p>
            ) : total === 0 ? (
              <p>Add at least one video to estimate your month.</p>
            ) : (
              <>
                <p className="public-pricing-eyebrow">ESTIMATED USAGE</p>
                <p className="text-3xl font-bold mt-1">{total.toLocaleString('en-US')} credits</p>
                {plan ? (
                  <>
                    <p className="font-semibold mt-2">{PLAN_NAMES[plan]} · {annual ? `$${annual} billed yearly` : `$${PLAN_PRICE_USD[plan]}/month`}</p>
                    <p className="text-sm mt-1">{remaining} {remaining === 1 ? 'credit' : 'credits'} left from {PLAN_CREDITS[plan]}{plan === 'free' ? ` every 30 days. Free uses standard voice and 720p stock footage, up to ${FREE_LIMITS.shortSeconds} seconds per Short or ${FREE_LIMITS.longMinutes} minutes per video.` : ' per month.'}</p>
                  </>
                ) : <p className="mt-4">Your schedule exceeds Studio’s included capacity. Ask sales about Agency limits and pricing.</p>}
                <Link className="public-primary-action mt-2" to={planAction(plan ?? 'agency', yearly)}>
                  {plan ? (plan === 'free' ? 'Start free' : `Choose ${PLAN_NAMES[plan]}`) : 'Contact sales'}
                </Link>
              </>
            )}
          </div>
          <p className="mt-2 text-sm text-gray-600">
            Base settings: {UNIT_CREDITS.shortStock} per Short, {voiceCost} per long video and about {animationCost} per {ANIMATED_EPISODE.minutes}-minute, 720p episode.
            Models, scene count and extras can change the quote. Review it before rendering.
          </p>
        </div>
      </div>
    </section>
  )
}
