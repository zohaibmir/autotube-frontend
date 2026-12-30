type Reporter = Pick<typeof import('@sentry/react'), 'captureException'>
let loading: Promise<Reporter | null> | undefined

export function startMonitoring() {
  if (!import.meta.env.VITE_SENTRY_DSN) return
  if (!loading) {
    const onError = (event: ErrorEvent) => { if (event.error) captureException(event.error) }
    const onRejection = (event: PromiseRejectionEvent) => captureException(event.reason)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    loading = import('./monitoring').catch(() => {
      console.warn('Monitoring unavailable')
      return null
    }).finally(() => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    })
  }
  return loading
}

export function captureException(...args: Parameters<Reporter['captureException']>) {
  void startMonitoring()?.then(client => client?.captureException(...args))
}
