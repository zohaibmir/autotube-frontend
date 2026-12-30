import { measurementId } from './publicConfig'

export type ConsentState = 'granted' | 'denied' | 'unset'
type Decision = Exclude<ConsentState, 'unset'>
const KEY = 'vidora_consent'
export const CONSENT_EVENT = 'vidora:consent'
let storageFailed = false

export interface ConsentRecord {
  version: number
  replay: Decision
  product?: Decision
  analytics?: Decision
  decidedAt: string
}

export function readConsent(): ConsentRecord | null {
  if (storageFailed) return null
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

export function offerProductChoice() {
  const saved = readConsent()
  return !!saved && saved.version < 3 && !saved.product && (!measurementId || !!saved.analytics)
}

export function chooseProductUsage(product: Decision) {
  const saved = readConsent()
  if (saved && offerProductChoice()) writeConsent(saved.replay, saved.analytics, product)
}

export function replayConsent(): ConsentState {
  return readConsent()?.replay ?? 'unset'
}

function notify() {
  window.dispatchEvent(new Event(CONSENT_EVENT))
}

export function saveConsent(replay: Decision, analytics?: Decision, product: Decision = readConsent()?.product ?? 'denied') {
  writeConsent(replay, measurementId ? analytics : undefined, product)
}

function writeConsent(replay: Decision, analytics: Decision | undefined, product: Decision) {
  const record: ConsentRecord = {
    version: 3, replay, product, analytics,
    decidedAt: new Date().toISOString(),
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(record))
    storageFailed = false
  } catch {
    // A previous grant must not survive a failed withdrawal (for example a full quota).
    clearConsent()
    return
  }
  notify()
}

export function clearConsent() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    storageFailed = true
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
