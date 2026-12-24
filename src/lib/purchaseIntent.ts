import { PLAN_PRICE_ANNUAL_USD, PLAN_PRICE_USD } from './creditCosts'
import { PLAN_NAMES } from './planBlock'

export type PurchaseIntent = {
  upgrade: 'starter' | 'pro' | 'studio' | 'own_keys'
  interval: 'month' | 'year'
}

function isSelfServe(plan: string | null): plan is PurchaseIntent['upgrade'] {
  return plan === 'starter' || plan === 'pro' || plan === 'studio' || plan === 'own_keys'
}

export function purchaseIntent(params: URLSearchParams): PurchaseIntent | undefined {
  const upgrade = params.get('upgrade')
  const interval = params.get('interval')
  if (isSelfServe(upgrade) && (interval === 'month' || interval === 'year')) {
    return { upgrade, interval }
  }
}

export function purchaseUrl(path: '/signup' | '/login' | '/app/billing', choice?: PurchaseIntent) {
  return choice ? `${path}?${new URLSearchParams(choice)}` : path
}

export function planAction(plan: string, yearly: boolean) {
  if (plan === 'free') return '/signup'
  if (!isSelfServe(plan)) return '/contact'
  return purchaseUrl('/signup', { upgrade: plan, interval: yearly ? 'year' : 'month' })
}

export function purchaseSummary({ upgrade, interval }: PurchaseIntent) {
  const price = interval === 'year' ? `$${PLAN_PRICE_ANNUAL_USD[upgrade]} billed yearly` : `$${PLAN_PRICE_USD[upgrade]} billed monthly`
  return `${PLAN_NAMES[upgrade]} · ${price}`
}
