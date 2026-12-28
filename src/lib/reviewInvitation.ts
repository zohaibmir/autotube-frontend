const prefix = 'vidora_pending_review:'
const validityMs = 3 * 24 * 60 * 60 * 1000
const reviewPath = /^\/app\/cinematic#review=[A-Za-z0-9_-]{43}$/

export function reviewDestination(state: unknown): string | undefined {
  const from = (state as { from?: { pathname?: string; hash?: string; search?: string } } | null)?.from
  if (from?.pathname !== '/app/cinematic' || from.search) return undefined
  const destination = from.pathname + (from.hash ?? '')
  return reviewPath.test(destination) ? destination : undefined
}

function keyFor(email: string) {
  return prefix + email.trim().toLowerCase()
}

// Email confirmation can open a different tab. Keep the invitation in this
// browser, scoped to the signup address, until that account authenticates.
export function rememberReviewInvitation(email: string, destination: string) {
  if (!email.trim() || !reviewPath.test(destination)) return
  try {
    localStorage.setItem(keyFor(email), JSON.stringify({ destination, expiresAt: Date.now() + validityMs }))
  } catch { /* the original invitation and sign-in route still work */ }
}

export function consumeReviewInvitation(email?: string): string | undefined {
  if (!email?.trim()) return undefined
  try {
    const key = keyFor(email)
    const pending = JSON.parse(localStorage.getItem(key) ?? 'null')
    localStorage.removeItem(key)
    if (pending && pending.expiresAt > Date.now() && typeof pending.destination === 'string' && reviewPath.test(pending.destination)) {
      return pending.destination
    }
  } catch { /* a missing or invalid invitation must not prevent authentication */ }
  return undefined
}
