import * as Sentry from '@sentry/react'
import { replayConsent, CONSENT_EVENT } from './consent'

export const captureException = Sentry.captureException
const replayAllowed = () => replayConsent() === 'granted'

let replay: ReturnType<typeof import('@sentry/replay').replayIntegration> | undefined
let replayStopping: Promise<unknown> | undefined
let replayStopped = false
let replayLoading = false
async function attachReplay() {
  if (replay || replayLoading || !import.meta.env.VITE_SENTRY_DSN) return
  replayLoading = true
  try {
    const { replayIntegration } = await import('@sentry/replay')
    if (!replayAllowed()) return
    const integration = replayIntegration({
      maskAllText: true,     // never capture text, including user content
      maskAllInputs: true,   // never capture what is typed into forms
      blockAllMedia: true,   // never capture images, audio or video
    })
    Sentry.addIntegration(integration)
    replay = integration
  } catch (error) {
    Sentry.captureException(error)
    console.error('Unable to load consented error replay.', error)
  } finally {
    replayLoading = false
  }
}

if (import.meta.env.VITE_SENTRY_DSN) {
  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: import.meta.env.MODE,        // 'development' | 'production'
    tracesSampleRate: import.meta.env.PROD ? 0.2 : 0,
    // Sampling only takes effect once the integration is attached below.
    replaysOnErrorSampleRate: import.meta.env.PROD ? 1.0 : 0,
    integrations: [Sentry.browserTracingIntegration()],
  })
  if (replayAllowed()) attachReplay()
}

// The user can change their mind from the banner or the Cookie Policy page.
window.addEventListener(CONSENT_EVENT, () => {
  if (replayAllowed()) {
    if (!replay) void attachReplay()
    else if (replayStopped && !replayStopping && import.meta.env.PROD) {
      replay.startBuffering()
      replayStopped = false
    }
  } else if (replay && !replayStopped && !replayStopping) {
    replayStopping = replay.stop().catch(error => Sentry.captureException(error)).finally(() => {
      replayStopping = undefined
      replayStopped = !replayAllowed()
      if (import.meta.env.PROD && !replayStopped) replay?.startBuffering()
    })
  }
})
