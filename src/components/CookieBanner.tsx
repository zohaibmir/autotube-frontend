import { useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMeasurementId } from '@lib/useMeasurementId'
import { readConsent, needsConsent, saveConsent, CONSENT_EVENT } from '@lib/consent'

export default function CookieBanner() {
  const measurementId = useMeasurementId()
  const [visible, setVisible] = useState(true)

  const [custom, setCustom] = useState(false)
  const [analytics, setAnalytics] = useState(false)
  const [product, setProduct] = useState(false)
  const [replay, setReplay] = useState(false)

  useLayoutEffect(() => {
    const sync = () => {
      const saved = readConsent()
      const decided = !needsConsent()
      setProduct(saved?.product === 'granted')
      setReplay(saved?.replay === 'granted')
      setAnalytics(saved?.analytics === 'granted')
      setCustom(false)
      document.documentElement.toggleAttribute('data-consent-decided', decided)
      setVisible(!decided)
    }
    sync()
    window.addEventListener(CONSENT_EVENT, sync)
    return () => window.removeEventListener(CONSENT_EVENT, sync)
  }, [measurementId])

  if (measurementId === null || !visible) return null

  return (
    <div
      data-consent-banner=""
      role="dialog"
      aria-live="polite"
      aria-label="Cookies and stored data"
      className="fixed inset-x-0 bottom-0 z-50 px-[12px] pb-[12px] pointer-events-none"
    >
      <div className="max-w-3xl max-h-[80vh] max-h-[80dvh] overflow-y-auto mx-auto bg-white border border-[#E5E5E5] rounded-lg shadow-lg p-[16px] pointer-events-auto">
        <p className="text-sm font-semibold text-[#0A0A0A] mb-[4px]">Cookies and stored data</p>
        <p className="text-sm text-[#525252] leading-relaxed mb-[16px]">
          Essential storage keeps you signed in and remembers drafts. Optional usage counts help improve the editors. Error replays help us fix bugs.
          {measurementId && ' Google Analytics measures public page visits and signup link clicks.'}{' '}
          <Link to="/cookies" className="underline hover:text-[#0A0A0A]">
            What we store
          </Link>
        </p>
        {custom && <fieldset className="mb-3 space-y-3 text-sm">
          <legend className="sr-only">Optional purposes</legend>
          <label className="flex items-start gap-2">
            <input className="mt-1" type="checkbox" checked={product} onChange={e => setProduct(e.target.checked)} />
            <span>Product usage <span className="block text-xs text-neutral-600">Let Plotfinch count editing steps for your account for 90 days. No scripts, project names or media.</span></span>
          </label>
          {measurementId && <label className="flex items-start gap-2">
            <input className="mt-1" type="checkbox" checked={analytics} onChange={e => setAnalytics(e.target.checked)} />
            <span>Audience measurement <span className="block text-xs text-neutral-600">Google Analytics on public marketing pages only. No advertising or workspace activity.</span></span>
          </label>}
          <label className="flex items-start gap-2">
            <input className="mt-1" type="checkbox" checked={replay} onChange={e => setReplay(e.target.checked)} />
            <span>Error replays <span className="block text-xs text-neutral-600">Sentry can record masked screen activity when an error occurs.</span></span>
          </label>
        </fieldset>}
        <div className="grid grid-cols-2 sm:flex gap-[8px] sm:justify-end">
          {!custom && <button type="button" className="col-span-2 h-11 px-3 text-sm underline"
            onClick={() => setCustom(true)}>Customize</button>}
          <button
            type="button"
            onClick={() => saveConsent('denied', 'denied', 'denied')}
            className="h-[44px] px-[12px] text-sm font-medium rounded-md border border-[#E5E5E5] text-[#0A0A0A] hover:bg-[#F5F5F5] transition-colors"
          >
            Essential only
          </button>
          <button
            type="button"
            onClick={() => custom ? saveConsent(replay ? 'granted' : 'denied', analytics ? 'granted' : 'denied', product ? 'granted' : 'denied') : saveConsent('granted', 'granted', 'granted')}
            className="h-[44px] px-[12px] text-sm font-medium rounded-md border border-[#E5E5E5] text-[#0A0A0A] hover:bg-[#F5F5F5] transition-colors"
          >
            {custom ? 'Save choices' : 'Accept all'}
          </button>
        </div>
      </div>
    </div>
  )
}
