/**
 * What one unit of output costs, and what each plan allows.
 *
 * These numbers are duplicated from the backend deliberately -- the pricing page
 * is static and must render without an API call -- but a duplicate that can drift
 * is a bug, so `scripts/test_marketing_credit_costs.py` fails if anything here
 * disagrees with `core/pricing.RECIPE_CREDITS`, `core/pricing.episode_quote()` or
 * `core/metering.PLAN_CREDITS`.
 *
 * That guard is not hypothetical. This table shipped `short_stock` at **5**
 * credits long after the backend lowered it to **3**, so the Free tier was
 * advertised as buying **8** Shorts when it buys **13**. `core/pricing.py:337`
 * records exactly why the number changed: 5 carried an 89% margin, which
 * overpriced the entry-level action and suppressed activation.
 */

/** `core/metering.PLAN_CREDITS`. `null` means unmetered. */
export const PLAN_CREDITS: Record<string, number | null> = {
  free: 21,
  own_keys: 0, // runs on the user's own API keys; only top-up credits spend
  starter: 300,
  pro: 900,
  studio: 2200,
  agency: 8000,
  enterprise: null,
}

/** `core/pricing.PLAN_PRICE_USD` -- monthly list price. */
export const PLAN_PRICE_USD: Record<string, number> = {
  free: 0,
  own_keys: 10,
  starter: 19,
  pro: 49,
  studio: 99,
  agency: 299,
}

/** `core/pricing.OWN_KEYS_MONTHLY_RENDER_CAP` -- fair-use renders a month on Own Keys. */
export const OWN_KEYS_RENDER_CAP = 40

export function renderLimitReached(usage?: { renders_limit?: number | null; renders_used?: number | null }) {
  return usage?.renders_limit != null && usage.renders_used != null && usage.renders_used >= usage.renders_limit
}

export function spendableCredits(usage?: {
  credits_total?: number | null
  credits_remaining?: number | null
  credits_topup?: number | null
}) {
  if (usage?.credits_total != null) return usage.credits_total
  if (usage?.credits_remaining == null) return null
  return usage.credits_remaining + (usage.credits_topup ?? 0)
}

export const FREE_LIMITS = {
  shortSeconds: 60,
  longMinutes: 5,
}

export function stockOutputs(plan: string): string {
  const videos = perMonth(plan, UNIT_CREDITS.longformStock)
  return `${perMonth(plan, UNIT_CREDITS.shortStock)} stock Shorts or ${videos} standard video${videos === 1 ? '' : 's'}`
}

/** `core/pricing.PLAN_PRICE_ANNUAL_USD` -- yearly price; credits are still granted monthly. */
export const PLAN_PRICE_ANNUAL_USD: Record<string, number> = {
  own_keys: 96,
  starter: 190,
  pro: 490,
  studio: 990,
  agency: 2990,
}

/**
 * `core/pricing.PLAN_CHANNELS` -- the connected-channel allowance. `null` means
 * unlimited.
 *
 * These were hardcoded in three places (PricingPage, HomePage and
 * dashboard/Billing) while `core/pricing.py` claimed those pages read
 * PLAN_CHANNELS. They did not, so what we advertise and what `add_channel`
 * enforces were free to drift apart. `dashboard/Billing.tsx` also falls back to
 * its own copy for the usage bar's "used X of Y", so a drift would misreport a
 * customer's own limit back to them.
 */
export const PLAN_CHANNELS: Record<string, number | null> = {
  free: 1,
  own_keys: 1,
  starter: 1,
  pro: 5,
  studio: 10,
  agency: null,
  enterprise: null,
}

/** The count alone -- "1", "5", "Unlimited" -- for a table cell. */
export function channelCount(plan: string): string {
  const n = PLAN_CHANNELS[plan]
  return n == null ? 'Unlimited' : String(n)
}

/** "1 channel" / "5 channels" / "Unlimited channels". */
export function channelPhrase(plan: string, noun = 'channel'): string {
  const n = PLAN_CHANNELS[plan]
  if (n == null) return `Unlimited ${noun}s`
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

/** The allowance as a number, `Infinity` for unlimited (Billing's usage bar). */
export function channelLimit(plan: string): number {
  const n = PLAN_CHANNELS[plan]
  return n == null ? Infinity : n
}

/** `core/pricing.RECIPE_CREDITS` -- the fixed-price recipes. */
export const UNIT_CREDITS = {
  shortStock: 3, // "short_stock"
  longformStock: 20, // "longform_stock"
  longformPremium: 35, // "longform_premium_voice"
  animeScene: 15, // "anime_scene" / "scene_reroll" -- one 5s Kling scene
  byokPlatformFee: 2, // "byok_platform_fee"
} as const

/**
 * An animated episode is **not** a flat price. Its cost is dominated by one Kling
 * clip per generated scene, so it scales with `segments x coverage`, and
 * `core/pricing.episode_quote()` is the single source of truth for the price
 * shown to the user. The same formula runs at completion, so the quote and the
 * charge cannot drift (`core/pricing.py:535`).
 *
 * Quoting the flat `anime_longform` gate of 180 in this table was wrong: that is
 * the up-front affordability gate, not the charge. It also contradicted this
 * page's own prose.
 *
 * A 2-minute episode is 24 segments; these are its real quotes, priced at the
 * resolution the Kling client actually renders (720p by default).
 */
export const ANIMATED_EPISODE = {
  minutes: 2,
  segments: 24,
  defaultCoverage: 0.3,
  /** `episode_quote(24)` -- the recommended ~30% coverage. */
  defaultCredits: 226,
  /*  * `episode_quote(24, 1.0)` -- every scene animated with Kling 4.0 Flash at 720p. */
  fullCredits: 642,
} as const

export const CREATOR_EXAMPLE = {
  shorts: 30,
  videos: 4,
  get credits() { return this.shorts * UNIT_CREDITS.shortStock + this.videos * UNIT_CREDITS.longformStock },
}

export const CREATOR_OUTCOME = `Publish a Short every day and a long video every week for $${PLAN_PRICE_USD.starter}/month.`
export const CREATOR_SETTINGS = 'With stock footage and standard narration. Premium options cost extra credits.'

export const OWN_KEY_CHARGES = `Creator, Pro and Studio already support optional API keys. Own Keys is a separate subscription, not an add-on. Top-ups do not add renders to its monthly limit. Your providers bill you directly for use of your keys. Stock renders on credit plans keep their quoted price. For own-key animation, hosted services still cost credits. Creator adds a ${UNIT_CREDITS.byokPlatformFee}-credit platform fee per episode or animated Short; other paid plans waive that fee.`

export const OWN_KEYS_DESCRIPTION = `Own Keys costs $${PLAN_PRICE_USD.own_keys}/month or $${PLAN_PRICE_ANNUAL_USD.own_keys}/year for ${channelPhrase('own_keys')} and up to ${OWN_KEYS_RENDER_CAP} renders a month. Connect a Claude, OpenAI or Gemini API key for scripts. Provider bills are separate. There are no included hosted credits. Top-ups pay for supported hosted services, not extra renders.`

/** How many of a unit a plan's monthly allowance buys. */
export function perMonth(
  plan: keyof typeof PLAN_CREDITS | string,
  unitCredits: number,
): number {
  const allowance = PLAN_CREDITS[plan]
  if (allowance == null || unitCredits <= 0) return 0
  return Math.floor(allowance / unitCredits)
}
