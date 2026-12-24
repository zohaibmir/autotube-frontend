import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  CheckCircle2,
  ArrowRight,
  CreditCard,
  AlertCircle,
  Zap,
  Building2,
  Rocket,
  KeyRound,
  Loader2,
  ExternalLink,
  X,
} from 'lucide-react'
import { billingApi } from '@api/services'
import { SALES_EMAIL } from '@lib/site'
import { apiErrorMessage } from '@lib/apiError'
import { purchaseIntent } from '@lib/purchaseIntent'
import { ANIMATED_EPISODE, stockOutputs, OWN_KEYS_RENDER_CAP, PLAN_CREDITS, PLAN_PRICE_USD, UNIT_CREDITS, channelLimit, channelPhrase, perMonth } from '@lib/creditCosts'

// ── Plan definitions ──────────────────────────────────────────────────────────

// Must match core/pricing.PLAN_PRICE_USD and core/metering.PLAN_CREDITS (§5.3).
// Claims are limited to SHIPPED capability -- 4K, voice cloning, fine-tuning and
// a public API are not built yet and are not advertised here.
//
// The credit figures come from @lib/creditCosts rather than being typed here
// twice; `scripts/test_marketing_credit_costs.py` checks them against the backend.
const _fmt = (n: number | null) => (n == null ? 'Unlimited' : n.toLocaleString('en-US'))

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: 0,
    credits: `${PLAN_CREDITS.free} credits every 30 days`,
    channels: channelLimit('free'),
    features: [stockOutputs('free'), channelPhrase('free'), '720p, standard voice, captions and SEO', 'Manual publishing + one scheduled post trial', 'No animation, premium media or own keys'],
    icon: Rocket,
  },
  {
    id: 'own_keys',
    name: 'Own Keys',
    price: PLAN_PRICE_USD.own_keys,
    credits: `${OWN_KEYS_RENDER_CAP} renders / month`,
    channels: channelLimit('own_keys'),
    features: ['Standalone plan, not an add-on', 'Claude, OpenAI or Gemini API key required', 'Provider bills separate; no hosted credits', channelPhrase('own_keys'), 'Animation on your Kling / MiniMax key', 'Top-ups fund hosted services only'],
    icon: KeyRound,
  },
  {
    id: 'starter',
    name: 'Creator',
    price: PLAN_PRICE_USD.starter,
    credits: `${_fmt(PLAN_CREDITS.starter)} credits / month`,
    channels: channelLimit('starter'),
    features: ['Daily Short + weekly long video at base stock settings', stockOutputs('starter'), channelPhrase('starter'), 'Recurring scheduling and bulk queues', 'Premium AI voice and animation at extra credit cost', `Optional API keys: ${UNIT_CREDITS.byokPlatformFee}-credit animation fee plus hosted extras`, 'Credits roll over 1 month'],
    recommended: true,
    icon: Rocket,
  },
  {
    id: 'pro',
    name: 'Pro',
    price: PLAN_PRICE_USD.pro,
    credits: `${_fmt(PLAN_CREDITS.pro)} credits / month`,
    channels: channelLimit('pro'),
    features: [stockOutputs('pro'), channelPhrase('pro'), `About ${perMonth('pro', ANIMATED_EPISODE.defaultCredits)} two-minute episodes at 720p, 30% animation`, 'Own-key animation: no platform fee', 'Scheduler, queue & calendar', 'Analytics and YouTube publishing'],
    icon: Zap,
  },
  {
    id: 'studio',
    name: 'Studio',
    price: PLAN_PRICE_USD.studio,
    credits: `${_fmt(PLAN_CREDITS.studio)} credits / month`,
    channels: channelLimit('studio'),
    features: [stockOutputs('studio'), channelPhrase('studio'), `About ${perMonth('studio', ANIMATED_EPISODE.defaultCredits)} two-minute episodes at 720p, 30% animation`, 'Own-key animation: no platform fee', 'Custom Studio (own clips)', 'Character profiles'],
    icon: Zap,
  },
  {
    id: 'agency',
    name: 'Agency',
    price: null,
    credits: `${_fmt(PLAN_CREDITS.agency)} credits / month`,
    channels: channelLimit('agency'),
    features: ['Channel capacity and usage agreed with sales', 'Onboarding', 'Priority support'],
    icon: Building2,
  },
] as const

// ── Usage bar ─────────────────────────────────────────────────────────────────

function UsageBar({
  label,
  used,
  limit,
}: {
  label: string
  used: number
  limit: number | typeof Infinity
}) {
  const isUnlimited = limit === Infinity || limit >= 9999
  const pct = isUnlimited ? 0 : Math.round((used / limit) * 100)
  const over80 = pct > 80

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-sm text-[#525252]">{label}</span>
        <span className="text-sm font-medium text-[#0A0A0A]">
          {used} / {isUnlimited ? '∞' : limit}
        </span>
      </div>
      <div className="h-1.5 bg-[#F5F5F5] rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${over80 ? 'bg-[#F59E0B]' : 'bg-[#0A0A0A]'}`}
          style={{ width: isUnlimited ? '0%' : `${Math.min(pct, 100)}%` }}
        />
      </div>
      {over80 && (
        <p className="text-xs text-[#B45309] mt-1.5 flex items-center gap-1">
          <AlertCircle size={11} strokeWidth={1.5} />
          {pct}% used - consider upgrading for more headroom
        </p>
      )}
    </div>
  )
}

// ── Plan card ─────────────────────────────────────────────────────────────────

function PlanCard({
  plan,
  isCurrent,
  manageSubscription,
  isLoading,
  onUpgrade,
  annual,
  suggested = false,
  selection,
  unavailable,
}: {
  plan: (typeof PLANS)[number]
  isCurrent: boolean
  manageSubscription: boolean
  isLoading: boolean
  onUpgrade: () => void
  annual?: { price_usd: number; monthly_equivalent_usd: number }
  suggested?: boolean
  selection?: boolean
  unavailable?: string
}) {
  const Icon = plan.icon
  return (
    <div
      id={`plan-${plan.id}`}
      className={`bg-white rounded-md border p-5 ${suggested
        ? 'border-[#0369A1] ring-2 ring-[#0369A1]/20'
        : 'recommended' in plan && plan.recommended
        ? 'border-[#0A0A0A]'
        : isCurrent
        ? 'border-[#A3A3A3]'
        : 'border-[#E5E5E5]'
      }`}
    >
      {suggested && (
        <span className="inline-block text-[10px] font-bold tracking-widest uppercase bg-[#0369A1] text-white px-2.5 py-0.5 rounded-full mb-3">
          {selection ? 'Your selection' : 'Unlocks what you tried'}
        </span>
      )}
      {!suggested && 'recommended' in plan && plan.recommended && (
        <span className="inline-block text-[10px] font-bold tracking-widest uppercase bg-[#0A0A0A] text-white px-2.5 py-0.5 rounded-full mb-3">
          Recommended
        </span>
      )}
      {isCurrent && !suggested && !('recommended' in plan && plan.recommended) && (
        <span className="inline-block text-[10px] font-bold tracking-widest uppercase bg-[#F5F5F5] text-[#525252] px-2.5 py-0.5 rounded-full mb-3 border border-[#E5E5E5]">
          Current plan
        </span>
      )}

      <div className="flex items-center gap-2 mb-1">
        <Icon size={15} strokeWidth={1.5} className="text-[#525252]" />
        <p className="font-semibold text-[#0A0A0A]">{plan.name}</p>
      </div>

      <p className="text-2xl font-semibold text-[#0A0A0A] mt-2 mb-4">
        {unavailable ? (
          <span className="text-sm text-[#92400E]" role="status">{unavailable}</span>
        ) : plan.price === null ? (
          `From $${PLAN_PRICE_USD.agency}/mo`
        ) : plan.price === 0 ? (
          'Free'
        ) : (
          <>
            ${annual ? annual.monthly_equivalent_usd.toFixed(Number.isInteger(annual.monthly_equivalent_usd) ? 0 : 2) : plan.price}
            <span className="text-sm font-normal text-[#A3A3A3]">/mo</span>
          </>
        )}
      </p>
      {annual && !unavailable && (
        <p className="-mt-3 mb-4 text-[11px] text-[#525252]">
          ${annual.price_usd.toLocaleString('en-US')} billed yearly · allowance renews monthly
        </p>
      )}

      <p className="text-xs font-semibold text-sky-800 mb-2">{plan.credits}</p>
      <ul className="space-y-1.5 mb-5">
        {plan.features.map((f, idx) => (
          <li key={`${plan.id}-feat-${idx}`} className="flex items-center gap-2 text-xs text-[#525252]">
            <CheckCircle2 size={11} strokeWidth={2} className="text-[#0A0A0A] flex-shrink-0" />
            {f}
          </li>
        ))}
      </ul>

      {isCurrent ? (
        <div className="w-full py-2 rounded-md border border-[#E5E5E5] text-center text-xs text-[#A3A3A3] font-medium">
          Active
        </div>
      ) : plan.price === null ? (
        <a
          href={`mailto:${SALES_EMAIL}?subject=Agency plan enquiry`}
          className="flex items-center justify-center gap-1.5 w-full py-2 rounded-md border border-[#0A0A0A] text-xs font-medium text-[#0A0A0A] hover:bg-[#F5F5F5] transition-colors"
        >
          Contact Sales <ArrowRight size={12} strokeWidth={1.5} />
        </a>
      ) : unavailable && !manageSubscription ? null : (
        <button
          onClick={onUpgrade}
          disabled={isLoading}
          className={`flex items-center justify-center gap-1.5 w-full py-2 rounded-md text-xs font-medium transition-colors disabled:opacity-50 ${'recommended' in plan && plan.recommended
            ? 'bg-[#0A0A0A] text-white hover:bg-[#262626]'
            : 'border border-[#0A0A0A] text-[#0A0A0A] hover:bg-[#F5F5F5]'
          }`}
        >
          {isLoading
            ? <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
            : <>
                {manageSubscription ? 'Manage subscription' : `Upgrade to ${plan.name}`} <ArrowRight size={12} strokeWidth={1.5} />
              </>
          }
        </button>
      )}
    </div>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`bg-[#F5F5F5] rounded animate-pulse ${className}`} />
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Billing() {
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null)
  const [portalLoading, setPortalLoading] = useState(false)
  const [loadingTopup, setLoadingTopup] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [activeInterval, setActiveInterval] = useState<'month' | 'year'>('month')

  // Parse Stripe redirect query params
  // Reactive, so an in-app link to ?upgrade=<plan> updates the page that is already open.
  const [params, setParams] = useSearchParams()
  const purchase = purchaseIntent(params)
  const billingInterval = purchase?.interval ?? activeInterval
  const stripeSuccess = params.get('success') === '1'
  const stripeCanceled = params.get('canceled') === '1'
  const topupSuccess = params.get('topup') === '1'
  // /app/billing?upgrade=<plan>: the plan an upgrade prompt recommended (lib/planBlock.ts)
  const suggestedPlan = params.has('interval') ? purchase?.upgrade : params.get('upgrade')

  const { data: me, isLoading, isError: meError, refetch: refetchMe } = useQuery({
    queryKey: ['billing-me'],
    queryFn: () => billingApi.getMe(),
    staleTime: 30_000,
  })

  // `videos_used_this_month` / `videos_limit` are gone: credits are the
  // currency, and nothing increments or reads the video counter any more.
  const channels: any[] = me?.channels ?? []

  // W8/W9: credits are the real currency, so the page leads with them.
  const { data: creditsUsage, isError: usageError, isFetching: updatingUsage, refetch: retryUsage } = useQuery({
    queryKey: ['billing-usage'],
    queryFn: () => billingApi.usage(),
    staleTime: 30_000,
  })
  const planId: string = creditsUsage?.plan ?? me?.plan ?? 'free'
  const showOffers = !!creditsUsage && !usageError && !meError && !isLoading && planId !== 'unlimited'
  const isPaidPlan = showOffers && planId !== 'free'
  const creditsRemaining = creditsUsage?.credits_remaining ?? null
  const planCredits = creditsUsage?.plan_credits ?? null
  const creditsTopup = creditsUsage?.credits_topup ?? 0
  const creditsUsed = (creditsRemaining != null && planCredits != null)
    ? Math.max(0, planCredits - creditsRemaining)
    : null

  // Top-up packages. Empty is a normal state (no Stripe price IDs configured);
  // `stripe_configured` tells us whether to explain why.
  const { data: topupData } = useQuery({
    queryKey: ['billing-packages'],
    queryFn: () => billingApi.packages(),
    staleTime: 5 * 60_000,
  })
  const topupPackages = topupData?.packages ?? []

  // Which plans Stripe sells yearly. Empty until annual price IDs are configured, so the toggle stays hidden.
  const { data: planData, isError: pricingError, refetch: retryPricing } = useQuery({
    queryKey: ['billing-plan'],
    queryFn: () => billingApi.plan(),
    staleTime: 60_000,
  })
  const annualPlans = planData?.annual_plans ?? {}
  const hasAnnual = Object.keys(annualPlans).length > 0
  const currentYearly = planData?.billing_interval === 'year'

  function unavailable(plan: string) {
    if (plan === 'free' || plan === 'agency') return
    if (!planData || pricingError) return pricingError ? 'Prices unavailable. Retry above.' : 'Checking prices...'
    if (plan === planId) return currentYearly && !annualPlans[plan] ? 'Billed yearly' : undefined
    if (planData.stripe_configured === false && !isPaidPlan) return 'Checkout is temporarily unavailable.'
    if (billingInterval === 'year' && !annualPlans[plan]) return 'Yearly billing is unavailable. Select Monthly to see monthly prices.'
    if (billingInterval === 'month' && planData.monthly_plans && !planData.monthly_plans.includes(plan)) {
      return 'Monthly billing is unavailable for this plan.'
    }
  }

  const currentPlan = PLANS.find((p) => p.id === planId) ?? {
    name: planId === 'unlimited' ? 'Unlimited' : planId, credits: `${_fmt(null)} credits`, price: null,
    channels: Infinity, features: [] as string[],
  }

  const plansReady = !isLoading && !!planData && !!creditsUsage
  useEffect(() => {
    if (!suggestedPlan || !plansReady) return
    document.getElementById(`plan-${suggestedPlan}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [suggestedPlan, plansReady])

  const paymentProblem = Boolean(creditsUsage?.payment_failed_at) || creditsUsage?.subscription_status === 'past_due'
  const cancelAt = creditsUsage?.subscription_cancel_at ? new Date(creditsUsage.subscription_cancel_at) : null

  async function handleUpgrade(targetPlanId: string) {
    if (targetPlanId === 'agency') {
      window.location.href = `mailto:${SALES_EMAIL}?subject=Agency plan enquiry`
      return
    }
    setLoadingPlan(targetPlanId)
    setErrorMsg(null)
    try {
      const { checkout_url } = await billingApi.checkout(targetPlanId, billingInterval)
      window.location.href = checkout_url
    } catch (err: any) {
      setLoadingPlan(null)
      // Already subscribed (e.g. the plan changed in another tab): change it in the portal, never a 2nd checkout.
      if (err?.response?.status === 409 && err?.response?.data?.detail?.code === 'already_subscribed') {
        await handlePortal()
        return
      }
      setErrorMsg(apiErrorMessage(err, 'Could not start checkout. Try again.'))
    }
  }

  async function handleTopup(packageId: string) {
    setLoadingTopup(packageId)
    setErrorMsg(null)
    try {
      const { checkout_url } = await billingApi.topup(packageId)
      window.location.href = checkout_url
    } catch (err: any) {
      setErrorMsg(apiErrorMessage(err, 'Could not start top-up checkout. Try again.'))
      setLoadingTopup(null)
    }
  }

  async function handlePortal() {
    setPortalLoading(true)
    setErrorMsg(null)
    try {
      const { portal_url } = await billingApi.portal()
      window.location.href = portal_url
    } catch (err: any) {
      setErrorMsg(apiErrorMessage(err, 'Could not open billing portal. Try again.'))
      setPortalLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F7F6]">
      {/* Header */}
      <div className="app-page !pb-0">
        <div className="app-page-header mb-5">
          <div>
            <h1 className="app-page-title">Billing</h1>
            <p className="app-page-description">Manage your plan, credit balance, and payment details.</p>
          </div>
          {isPaidPlan && (
            <button
              onClick={handlePortal}
              disabled={portalLoading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#E5E5E5] text-[13px] text-[#525252] hover:border-[#D4D4D4] hover:text-[#0A0A0A] transition-colors disabled:opacity-40"
            >
              {portalLoading
                ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
                : <ExternalLink size={13} strokeWidth={1.5} />}
              Manage Billing
            </button>
          )}
        </div>

        {paymentProblem && (
          <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-md">
            <div className="flex items-center gap-2.5">
              <AlertCircle size={15} strokeWidth={1.5} className="text-[#B45309] flex-shrink-0" />
              <p className="text-[13px] text-[#B45309]">
                <strong>Your last payment didn't go through.</strong> Your plan stays active while we retry the card,
                but your next monthly credits arrive only once it is paid.
              </p>
            </div>
            <button onClick={handlePortal} disabled={portalLoading} className="app-button app-button-secondary">
              Update payment method
            </button>
          </div>
        )}
        {cancelAt && !paymentProblem && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#F5F5F5] border border-[#E5E5E5] rounded-md">
            <p className="text-[13px] text-[#525252]">
              Your {currentPlan.name} plan ends on <strong>{cancelAt.toLocaleDateString()}</strong>. After that the account
              moves to Free; purchased credits stay.
            </p>
            <button onClick={handlePortal} disabled={portalLoading} className="app-button app-button-secondary">
              Keep my plan
            </button>
          </div>
        )}
        {/* Stripe redirect banners */}
        {(stripeSuccess || topupSuccess) && (
          <div role="status" className="mt-4 flex flex-wrap items-center gap-2.5 px-4 py-3 bg-[#F4F9FA] border rounded-md">
            <p className="text-[13px]">
              {topupSuccess ? 'Purchased credits appear after payment confirmation and never expire.'
                : 'Your subscription and balance update after payment confirmation.'}
              {' '}If your payment is still processing, refresh here instead of paying again.
            </p>
            <button className="underline text-sm" disabled={updatingUsage}
              onClick={() => { void retryUsage(); void retryPricing(); void refetchMe() }}>
              {updatingUsage ? 'Checking balance...' : 'Refresh balance'}
            </button>
          </div>
        )}
        {stripeCanceled && (
          <div className="mt-4 flex items-center gap-2.5 px-4 py-3 bg-[#FFF7ED] border border-[#FED7AA] rounded-md">
            <AlertCircle size={15} strokeWidth={1.5} className="text-[#C2410C] flex-shrink-0" />
            <p className="text-[13px] text-[#C2410C]">Checkout was canceled - your plan has not changed.</p>
          </div>
        )}
        {errorMsg && (
          <div className="mt-4 flex items-center justify-between gap-2.5 px-4 py-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} strokeWidth={1.5} className="text-[#DC2626] flex-shrink-0" />
              <p className="text-[13px] text-[#DC2626]">{errorMsg}</p>
            </div>
            <button onClick={() => setErrorMsg(null)} className="text-[#DC2626] hover:opacity-70">
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        )}
        {(meError || usageError) && (
          <div role="alert" className="mt-4 app-surface px-4 py-3 flex items-center justify-between gap-3">
            <p className="text-[13px] text-[#B45309]">Could not load your plan and payment details.</p>
            <button onClick={() => { if (usageError) void retryUsage(); if (meError) void refetchMe() }} className="app-button app-button-secondary">Retry</button>
          </div>
        )}
      </div>

      <div className="app-page !pt-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">

          {/* ── LEFT: Current plan + Usage + Keys + Invoices ── */}
          <div className="lg:col-span-2 space-y-5">

            {/* Current plan card */}
            <div className="bg-white border border-[#E5E5E5] rounded-md p-6">
              {isLoading || !creditsUsage ? (
                <div className="space-y-3">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-7 w-32" />
                  <div className="flex flex-wrap gap-2 mt-4">
                    {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-6 w-28 rounded-full" />)}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium tracking-widest text-[#A3A3A3] uppercase mb-1">
                        Current Plan
                      </p>
                      <h2 className="text-2xl font-semibold text-[#0A0A0A]">{currentPlan.name}</h2>
                      <p className="text-[12px] font-medium text-[#0369A1] mt-1">
                        {currentPlan.credits}
                        {creditsUsage?.credits_reset_at && planCredits != null && (
                          <> · Allowance resets {new Date(creditsUsage.credits_reset_at).toLocaleDateString()}</>
                        )}
                      </p>
                    </div>
                    <span className="text-2xl font-semibold text-[#0A0A0A]">
                      {currentPlan.price === 0
                        ? 'Free'
                        : currentPlan.price === null
                        ? 'Custom'
                        : !planData || pricingError
                        ? null
                        : currentYearly
                        ? (annualPlans[planId] ? `$${annualPlans[planId].price_usd}/yr` : 'Billed yearly')
                        : `$${currentPlan.price}/mo`}
                    </span>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    {currentPlan.features.map((f, idx) => (
                      <span
                        key={`current-feat-${idx}`}
                        className="inline-flex items-center gap-1.5 text-xs text-[#525252] bg-[#F5F5F5] px-2.5 py-1 rounded-full"
                      >
                        <CheckCircle2 size={10} strokeWidth={2} className="text-[#0A0A0A]" />
                        {f}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Usage meters */}
            <div className="bg-white border border-[#E5E5E5] rounded-md p-6">
              <p className="text-[11px] font-medium tracking-widest text-[#A3A3A3] uppercase mb-5">
                This Month's Usage
              </p>
              {isLoading || !creditsUsage ? (
                <div className="space-y-5">
                  {[1, 2].map((i) => (
                    <div key={i} className="space-y-2">
                      <div className="flex justify-between">
                        <Skeleton className="h-3 w-32" />
                        <Skeleton className="h-3 w-16" />
                      </div>
                      <Skeleton className="h-1.5 w-full" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Credits first: they are what actually gates rendering. The
                      older "Videos generated" bar was driven by
                      videos_used_this_month, which nothing increments any more,
                      so it always read 0. */}
                  {creditsUsage?.renders_limit != null && (
                    <UsageBar
                      label="Renders this month"
                      used={creditsUsage.renders_used ?? 0}
                      limit={creditsUsage.renders_limit}
                    />
                  )}
                  {creditsUsage?.renders_limit != null ? null : creditsRemaining != null ? (
                    <UsageBar
                      label={`Credits used (${planCredits ?? 0}/period)`}
                      used={creditsUsed ?? 0}
                      limit={planCredits ?? 0}
                    />
                  ) : (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-[#525252]">Credits</span>
                      <span className="text-sm font-medium text-[#0A0A0A]">Unlimited</span>
                    </div>
                  )}
                  {creditsTopup > 0 && (
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="text-[#525252]">Purchased credits</span>
                      <span className="font-medium text-[#0A0A0A]">
                        {creditsTopup.toLocaleString()}{' '}
                        <span className="text-[#A3A3A3] font-normal">(never expire)</span>
                      </span>
                    </div>
                  )}
                  <UsageBar
                    label="Channels connected"
                    used={channels.length}
                    limit={
                      creditsUsage?.channels_limit != null
                        ? creditsUsage.channels_limit
                        : (currentPlan.channels === Infinity ? Infinity : currentPlan.channels)
                    }
                  />
                </div>
              )}
            </div>

            {/* Credit top-ups */}
            {showOffers && <div className="bg-white border border-[#E5E5E5] rounded-md p-6">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[11px] font-medium tracking-widest text-[#A3A3A3] uppercase">
                  Buy credits
                </p>
                {creditsTopup > 0 && (
                  <span className="text-[11px] text-[#A3A3A3]">
                    {creditsTopup.toLocaleString()} purchased
                  </span>
                )}
              </div>
              <p className="text-xs text-[#525252] mb-4">
                {planId === 'own_keys'
                  ? 'Top-ups do not add renders or replace your script API key. Purchased credits never expire and pay for supported hosted services.'
                  : 'One-off credit packs never expire. They are spent after your included allowance and do not unlock paid features.'}
              </p>
              {topupPackages.length === 0 ? (
                <p className="text-[13px] text-[#A3A3A3]">
                  {topupData && !topupData.stripe_configured
                    ? 'Credit top-ups are not available yet on this deployment.'
                    : 'No credit packs are available right now.'}
                </p>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {topupPackages.map((pkg) => (
                    <button
                      key={pkg.id}
                      onClick={() => handleTopup(pkg.id)}
                      disabled={loadingTopup !== null}
                      className="text-left p-4 rounded-md border border-[#E5E5E5] hover:border-[#0A0A0A] transition-colors disabled:opacity-40"
                    >
                      <p className="text-sm font-semibold text-[#0A0A0A]">
                        {pkg.credits.toLocaleString()}
                      </p>
                      <p className="text-[11px] text-[#A3A3A3] mb-2">credits</p>
                      <p className="text-[13px] text-[#525252] flex items-center gap-1.5">
                        {loadingTopup === pkg.id
                          ? <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
                          : <Zap size={12} strokeWidth={1.5} />}
                        ${pkg.price_usd.toFixed(2)}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>}

            {/* BYOK key status summary */}
            {!isLoading && me?.api_keys_set && (
              <div className="bg-white border border-[#E5E5E5] rounded-md p-6">
                <p className="text-[11px] font-medium tracking-widest text-[#A3A3A3] uppercase mb-4">
                  API Keys (BYOK)
                </p>
                <div className="grid grid-cols-2 gap-x-6">
                  {Object.entries(me.api_keys_set as Record<string, boolean>).map(([service, isSet]) => (
                    <div
                      key={service}
                      className="flex items-center justify-between py-2.5 border-b border-[#F5F5F5] last:border-0"
                    >
                      <span className="text-sm capitalize text-[#0A0A0A]">{service}</span>
                      <span className={`text-[11px] font-medium ${isSet ? 'text-[#16A34A]' : 'text-[#A3A3A3]'}`}>
                        {isSet ? '● Active' : '○ Not set'}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-[#A3A3A3] mt-3">
                  Manage keys in{' '}
                  <a href="/app/settings" className="underline hover:text-[#0A0A0A] transition-colors">
                    Settings → API Keys
                  </a>
                </p>
              </div>
            )}

            {/* Invoices */}
            <div className="bg-white border border-[#E5E5E5] rounded-md overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
                <p className="text-[11px] font-medium tracking-widest text-[#A3A3A3] uppercase">
                  Billing History
                </p>
                {isPaidPlan && (
                  <button
                    onClick={handlePortal}
                    disabled={portalLoading}
                    className="flex items-center gap-1 text-[11px] text-[#525252] hover:text-[#0A0A0A] transition-colors disabled:opacity-40"
                  >
                    View all invoices <ExternalLink size={11} strokeWidth={1.5} />
                  </button>
                )}
              </div>
              <div className="px-6 py-10 text-center text-sm text-[#A3A3A3]">
                <CreditCard size={20} strokeWidth={1.5} className="mx-auto mb-3 text-[#D4D4D4]" />
                {isPaidPlan
                  ? 'Invoice history is available in the Stripe billing portal.'
                  : 'No invoices yet. Invoices appear here after upgrading to a paid plan.'}
              </div>
            </div>
          </div>

          {/* ── RIGHT: Plan cards ── */}
          {showOffers && <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium tracking-widest text-[#A3A3A3] uppercase">Plans</p>
              {(hasAnnual || billingInterval === 'year') && (
                <div className="flex rounded-md border border-[#E5E5E5] p-0.5 text-[11px]" role="group" aria-label="Billing interval">
                  {(['month', 'year'] as const).map((iv) => (
                    <button
                      key={iv}
                      onClick={() => {
                        if (purchase) setParams({ ...purchase, interval: iv }, { replace: true })
                        else setActiveInterval(iv)
                      }}
                      aria-pressed={billingInterval === iv}
                      className={`px-2.5 py-1 rounded ${billingInterval === iv ? 'bg-[#0A0A0A] text-white' : 'text-[#525252] hover:text-[#0A0A0A]'}`}
                    >
                      {iv === 'month' ? 'Monthly' : 'Yearly'}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {pricingError && (
              <p role="alert" className="text-sm text-[#92400E]">Could not load prices. <button className="underline" onClick={() => retryPricing()}>Retry</button></p>
            )}
            {['Hosted plans', 'Own keys and agency plans'].map((group, index) => (
              <section key={group} className="space-y-3">
                <h3 className="font-semibold">{group}</h3>
                {index === 0 && <p className="text-xs text-[#525252]">
                  Examples use the same balance. Mix formats or spend it all on one. Stock estimates use standard narration.
                </p>}
                {PLANS.filter(p => ['agency', 'own_keys'].includes(p.id) === (index === 1)).map((plan) => (
                  <PlanCard
                    key={plan.id}
                    plan={plan}
                    isCurrent={plan.id === planId}
                    manageSubscription={isPaidPlan}
                    isLoading={portalLoading || loadingPlan !== null}
                    onUpgrade={() => isPaidPlan ? handlePortal() : handleUpgrade(plan.id)}
                    annual={(plan.id === planId ? currentYearly : billingInterval === 'year') ? annualPlans[plan.id] : undefined}
                    suggested={plan.id === suggestedPlan && plan.id !== planId}
                    selection={!!purchase}
                    unavailable={unavailable(plan.id)}
                  />
                ))}
              </section>
            ))}

            {/* Payment / manage billing */}
            <div className="bg-white border border-[#E5E5E5] rounded-md p-5">
              <div className="flex items-center gap-2 mb-2">
                <CreditCard size={14} strokeWidth={1.5} className="text-[#A3A3A3]" />
                <span className="text-xs font-medium text-[#0A0A0A]">Payment &amp; Invoices</span>
              </div>
              {isPaidPlan ? (
                <>
                  <p className="text-xs text-[#525252] mb-3">
                    View invoices, update your card, or cancel your subscription via the Stripe portal.
                  </p>
                  <button
                    onClick={handlePortal}
                    disabled={portalLoading}
                    className="flex items-center justify-center gap-1.5 w-full py-2 rounded-md bg-[#0A0A0A] text-white text-xs font-medium hover:bg-[#262626] transition-colors disabled:opacity-40"
                  >
                    {portalLoading
                      ? <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
                      : <ExternalLink size={12} strokeWidth={1.5} />}
                    Open Billing Portal
                  </button>
                </>
              ) : (
                <p className="text-xs text-[#A3A3A3]">
                  No card on file. Subscribe to a paid plan above to add payment details.
                </p>
              )}
            </div>
          </div>}
        </div>
      </div>
    </div>
  )
}

