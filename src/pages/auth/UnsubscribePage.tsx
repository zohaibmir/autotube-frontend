import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader, MailX } from 'lucide-react'
import Logo from '@components/Logo'
import { notificationsApi } from '@api/services'
import { apiErrorMessage } from '@lib/apiError'

/**
 * Target of the "Unsubscribe" link in lifecycle emails (welcome, tips, credit reminders).
 *
 * The link is signed per account, so no sign-in is needed. It takes one click on this page rather
 * than happening on load: mail security scanners open links, and must not unsubscribe anyone.
 */
export default function UnsubscribePage() {
  const [params] = useSearchParams()
  const u = params.get('u') || ''
  const t = params.get('t') || ''
  const [state, setState] = useState<'idle' | 'saving' | 'done'>('idle')
  const [error, setError] = useState('')

  const handleUnsubscribe = async () => {
    setState('saving')
    setError('')
    try {
      await notificationsApi.unsubscribe(u, t)
      setState('done')
    } catch (err) {
      setError(apiErrorMessage(err, "We couldn't update your email preferences. Please try again."))
      setState('idle')
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col">
      <header className="px-8 py-5 flex items-center border-b border-[#E5E5E5] bg-white">
        <Link to="/" aria-label="Plotfinch home" className="flex items-center">
          <Logo size={24} wordmarkSize={15} />
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm">
          {!u || !t ? (
            <>
              <h1 className="text-2xl font-semibold text-[#0A0A0A] tracking-tight mb-2">Link not valid</h1>
              <p className="text-sm text-[#525252] leading-relaxed mb-6">
                This unsubscribe link is incomplete. You can change which emails you get in your settings.
              </p>
              <Link to="/app/settings" className="text-sm text-[#0A0A0A] font-medium hover:underline">
                Open email settings
              </Link>
            </>
          ) : state === 'done' ? (
            <>
              <div className="mb-6 flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#F5F5F5] border border-[#E5E5E5] flex items-center justify-center flex-shrink-0">
                  <MailX size={16} strokeWidth={1.5} className="text-[#525252]" />
                </div>
                <h1 className="text-xl font-semibold text-[#0A0A0A] tracking-tight">You're unsubscribed</h1>
              </div>
              <p className="text-sm text-[#525252] leading-relaxed mb-2">
                We won't send you tips or credit reminders any more.
              </p>
              <p className="text-sm text-[#A3A3A3] leading-relaxed mb-6">
                Billing notices, such as a failed payment, still reach you. You can turn these emails back on
                in your settings at any time.
              </p>
              <Link to="/app/settings" className="text-sm text-[#0A0A0A] font-medium hover:underline">
                Open email settings
              </Link>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-semibold text-[#0A0A0A] tracking-tight mb-2">Unsubscribe from Plotfinch emails</h1>
              <p className="text-sm text-[#525252] leading-relaxed mb-6">
                Stop welcome tips and credit reminders. Billing notices about your account are still sent.
              </p>
              {error && (
                <p role="alert" className="text-sm text-[#B91C1C] mb-4">{error}</p>
              )}
              <button
                onClick={handleUnsubscribe}
                disabled={state === 'saving'}
                className="w-full flex items-center justify-center gap-2 bg-[#0A0A0A] text-white text-sm font-medium rounded-md py-2.5 hover:bg-[#262626] transition-colors disabled:opacity-50"
              >
                {state === 'saving' && <Loader size={14} className="animate-spin" />}
                Unsubscribe
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
