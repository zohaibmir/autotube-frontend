import { useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { readConsent, saveConsent, CONSENT_EVENT } from '@lib/consent'

/**
 * Storage / cookie consent banner.
 *
 * Only appears while a non-essential purpose is still undecided — currently
 * just Sentry Session Replay. Everything else the app stores is strictly
 * necessary (sign-in tokens, your own drafts), so choosing "Essential only"
 * changes nothing about how the product works.
 *
 * Deliberate design choices, because dark patterns are what regulators
 * actually fine: both buttons carry the same visual weight, nothing is
 * pre-selected, the banner never blocks the page, and refusing is one click.
 */
export default function CookieBanner() {
  const [visible, setVisible] = useState(true)

  useLayoutEffect(() => {
    const sync = () => {
      const decided = readConsent() !== null
      document.documentElement.toggleAttribute('data-consent-decided', decided)
      setVisible(!decided)
    }
    sync()
    window.addEventListener(CONSENT_EVENT, sync)
    return () => window.removeEventListener(CONSENT_EVENT, sync)
  }, [])

  if (!visible) return null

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
          Essential storage keeps you signed in and remembers drafts. With your permission, we also
          record short screen replays when errors occur to help fix bugs.{' '}
          <Link to="/cookies" className="underline hover:text-[#0A0A0A]">
            What we store
          </Link>
        </p>
        <div className="grid grid-cols-2 sm:flex gap-[8px] sm:justify-end">
          <button
            type="button"
            onClick={() => saveConsent('denied')}
            className="h-[44px] px-[12px] text-sm font-medium rounded-md border border-[#E5E5E5] text-[#0A0A0A] hover:bg-[#F5F5F5] transition-colors"
          >
            Essential only
          </button>
          <button
            type="button"
            onClick={() => saveConsent('granted')}
            className="h-[44px] px-[12px] text-sm font-medium rounded-md bg-[#0A0A0A] text-white hover:bg-[#262626] transition-colors"
          >
            Accept all
          </button>
        </div>
      </div>
    </div>
  )
}
