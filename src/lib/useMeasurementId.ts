import { useSyncExternalStore } from 'react'
import { CONFIG_EVENT, measurementId } from './publicConfig'

function subscribe(update: () => void) {
  window.addEventListener(CONFIG_EVENT, update)
  return () => window.removeEventListener(CONFIG_EVENT, update)
}

export function useMeasurementId() {
  return useSyncExternalStore(subscribe, () => measurementId, () => null)
}
