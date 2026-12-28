export type ConsentState = 'granted' | 'denied' | 'unset'
type Decision = Exclude<ConsentState, 'unset'>
const KEY = 'vidora_consent'
export const CONSENT_EVENT = 'vidora:consent'
const id = import.meta.env.VITE_GA4_MEASUREMENT_ID?.trim() ?? ''
export const measurementId = /^G-[A-Z0-9]{6,20}$/.test(id) ? id : ''

export interface ConsentRecord {
  version: number
  replay: Decision
  product?: Decision
  analytics?: Decision
  decidedAt: string
}

export function readConsent(): ConsentRecord | null {
  try {
    const record = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ConsentRecord | null
    if (!record || ![1, 2, 3].includes(record.version)) return null
    if (record.replay !== 'granted' && record.replay !== 'denied') return null
    // A previous consent version cannot authorize a newly introduced purpose.
    if (record.version !== 3 || !['granted', 'denied'].includes(record.product ?? '')) {
      delete record.product
    }
    if (record.version === 1 || !['granted', 'denied'].includes(record.analytics ?? '')) {
      return {...record, analytics: undefined}
    }
    return record
  } catch {
    return null
  }
}

export function needsConsent(): boolean {
  const saved = readConsent()
  return !saved || (!!measurementId && !saved.analytics)
}

export function replayConsent(): ConsentState {
  return readConsent()?.replay ?? 'unset'
}

function notify() {
  window.dispatchEvent(new Event(CONSENT_EVENT))
}

export function saveConsent(replay: Decision, analytics?: Decision, product: Decision = readConsent()?.product ?? 'denied') {
  const record: ConsentRecord = {
    version: 3, replay, product, analytics: measurementId ? analytics : undefined,
    decidedAt: new Date().toISOString(),
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(record))
  } catch {
    // No persistent choice, no new permission.
  }
  notify()
}

export function clearConsent() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Reading blocked storage also fails closed.
  }
  notify()
}

export function syncConsentTabs() {
  window.addEventListener('storage', event => {
    if (event.key === KEY || event.key === null) notify()
  })
  window.addEventListener('pageshow', event => {
    if (event.persisted) notify()
  })
}
