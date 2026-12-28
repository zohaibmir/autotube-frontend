import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Loader, AlertTriangle, CheckCircle2 } from 'lucide-react'
import Logo from '@components/Logo'
import { useAuthStore } from '@store/auth'
import { purchaseIntent, purchaseUrl } from '@lib/purchaseIntent'
import { consumeReviewInvitation } from '@lib/reviewInvitation'

/** The token from the emailed link: `/verify-email?upgrade=..&interval=..#token=...`. */
function readLink() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const query = new URLSearchParams(window.location.search)
  const token = (hash.get('token') || '').trim() || null
  let email = ''
  try {
    // Only to prefill "send a new link"; the server validates the token itself.
    email = token ? JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '' : ''
  } catch { /* not a readable token */ }
  return { token, email, purchase: purchaseIntent(query) }
}

export default function VerifyEmailPage() {
  const navigate = useNavigate()
  const verifyEmail = useAuthStore((s) => s.verifyEmail)
  const resendVerification = useAuthStore((s) => s.resendVerification)
  const link = useMemo(readLink, [])
  const [state, setState] = useState<'working' | 'failed'>(link.token ? 'working' : 'failed')
  const [error, setError] = useState('')
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent'>('idle')
  const started = useRef(false)

  // Keep the token out of history and any later Referer header.
  useLayoutEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }, [])

  useEffect(() => {
    if (!link.token || started.current) return
    started.current = true
    verifyEmail(link.token)
      .then(() => {
        const destination = link.purchase ? purchaseUrl('/app/billing', link.purchase)
          : consumeReviewInvitation(useAuthStore.getState().user?.email) ?? '/app'
        navigate(destination, { replace: true })
      })
      .catch((err: any) => {
        const detail = err?.response?.data?.detail
        setError(typeof detail === 'string' ? detail : 'This link is invalid or has expired.')
        setState('failed')
      })
  }, [link, navigate, verifyEmail])

  const sendNew = async () => {
    setResend('sending')
    try { await resendVerification(link.email) } finally { setResend('sent') }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col">
      <header className="px-[20px] py-[18px] flex items-center border-b border-[#E5E5E5] bg-white">
        <Link to="/" aria-label="Plotfinch home" className="flex items-center">
          <Logo size={24} wordmarkSize={15} />
        </Link>
      </header>
      <main className="flex-1 flex items-center justify-center px-[20px] py-[24px]">
        <div className="w-full max-w-sm">
          {state === 'working' ? (
            <div role="status" className="flex items-center gap-3 text-sm text-[#525252]">
              <Loader size={16} strokeWidth={1.5} className="animate-spin" /> Confirming your email…
            </div>
          ) : (
            <>
              <div className="mb-6 flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#FFFBEB] border border-[#FEF08A] flex items-center justify-center flex-shrink-0">
                  <AlertTriangle size={16} strokeWidth={1.5} className="text-[#D97706]" />
                </div>
                <h1 className="text-xl font-semibold text-[#0A0A0A] tracking-tight">Link not valid</h1>
              </div>
              <p className="text-sm text-[#525252] leading-relaxed mb-6">
                {error || 'This confirmation link is missing its token.'} Confirmation links work for 3 days.
                If you already confirmed, just sign in.
              </p>
              {link.email && (resend === 'sent' ? (
                <p className="mb-4 flex items-center gap-2 text-sm text-[#16A34A]">
                  <CheckCircle2 size={14} strokeWidth={1.5} /> New link sent to {link.email}
                </p>
              ) : (
                <button type="button" onClick={() => void sendNew()} disabled={resend === 'sending'}
                  className="mb-4 w-full h-10 flex items-center justify-center gap-2 bg-[#0A0A0A] text-white text-sm font-medium rounded-md hover:bg-[#262626] disabled:opacity-40">
                  {resend === 'sending' && <Loader size={14} strokeWidth={1.5} className="animate-spin" />}
                  Send me a new link
                </button>
              ))}
              <Link to={purchaseUrl('/login', link.purchase)} className="text-sm text-[#0A0A0A] font-medium hover:underline">
                Sign in →
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
