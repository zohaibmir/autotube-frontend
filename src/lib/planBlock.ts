// Structured "you can't do that on your plan" API errors (PRICING_STRATEGY.md §11.4).
// The backend names the cheapest plan that removes the block as `upgrade_to`; the API client turns every
// such error into a `plan:blocked` window event, and DashboardLayout shows it as one upgrade banner.

export const PLAN_NAMES: Record<string, string> = {
  free: 'Free',
  own_keys: 'Own Keys',
  starter: 'Creator',
  pro: 'Pro',
  studio: 'Studio',
  agency: 'Agency',
}

const TITLES: Record<string, string> = {
  insufficient_credits: 'Not enough credits.',
  plan_feature_locked: 'Not included in your plan.',
  plan_locked: 'Not included in your plan.',
  assist_budget_reached: 'AI assistant limit reached.',
  free_capacity_paused: 'Free plan is busy.',
  own_keys_render_cap: 'Monthly render limit reached.',
  own_keys_missing_key: 'Script API key required.',
  channel_limit_reached: 'Channel limit reached.',
  cost_throttled: 'Usage limit reached.',
  social_destination_limit: 'Free plan: one social account per channel.',
  social_paid_only: 'Included in paid plans.',
}

export const PLAN_BLOCK_EVENT = 'plan:blocked'

export interface PlanBlock {
  code: string
  message?: string
  upgrade_to?: string | null
  cost_credits?: number
  credits_remaining?: number
}

export function planBlockFromError(status: number | undefined, detail: unknown): PlanBlock | null {
  if (!status || ![402, 403, 429, 503].includes(status)) return null
  if (!detail || typeof detail !== 'object') return null
  const d = detail as Record<string, unknown>
  if (typeof d.code !== 'string' || !(d.code in TITLES)) return null
  return {
    code: d.code,
    message: typeof d.message === 'string' ? d.message : undefined,
    upgrade_to: typeof d.upgrade_to === 'string' && d.upgrade_to in PLAN_NAMES ? d.upgrade_to : null,
    cost_credits: typeof d.cost_credits === 'number' ? d.cost_credits : undefined,
    credits_remaining: typeof d.credits_remaining === 'number' ? d.credits_remaining : undefined,
  }
}

export function planBlockTitle(block: PlanBlock): string {
  return TITLES[block.code] ?? 'Not available on your plan.'
}

export function planBlockMessage(block: PlanBlock): string {
  if (block.message) return block.message
  if (block.cost_credits != null && block.credits_remaining != null) {
    return `This costs ${block.cost_credits} credits and you have ${block.credits_remaining}.`
  }
  return ''
}

// Billing reads `?upgrade=<plan>` to highlight the plan that unlocks what the customer just tried.
export function upgradeHref(plan: string | null | undefined): string {
  return plan ? `/app/billing?upgrade=${encodeURIComponent(plan)}` : '/app/billing'
}
