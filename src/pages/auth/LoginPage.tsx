import React, { useLayoutEffect, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff, Loader } from 'lucide-react'
import Logo from '@components/Logo'
import { useAuthStore } from '@store/auth'
import { entraAuthEnabled, startEntraLogin } from '@lib/entraAuth'
import { purchaseIntent, purchaseSummary, purchaseUrl } from '@lib/purchaseIntent'
import { consumeReviewInvitation, reviewDestination } from '@lib/reviewInvitation'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const returnLocation = (location.state as {from?: {pathname: string; search?: string; hash?: string}} | null)?.from
  const invitation = reviewDestination(location.state)
  const purchase = purchaseIntent(new URLSearchParams(returnLocation?.pathname === '/app/billing' ? returnLocation.search : location.search))
  const from = returnLocation
    ? returnLocation.pathname + (returnLocation.search ?? '') + (returnLocation.hash ?? '')
    : purchase ? purchaseUrl('/app/billing', purchase) : '/app'
  const login = useAuthStore((s) => s.login)
  const resendVerification = useAuthStore((s) => s.resendVerification)
  const isLoading = useAuthStore((s) => s.isLoading)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [error, setError] = useState('')
  const [unverified, setUnverified] = useState(false)
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent'>('idle')
  const entraEnabled = entraAuthEnabled()

  // Keep the validated review destination in router state when session expiry
  // required a full-page redirect. Discard old email authentication fragments.
  useLayoutEffect(() => {
    if (location.hash || new URLSearchParams(location.search).has('access_token')) {
      const reviewState = { from: { pathname: '/app/cinematic', hash: location.hash } }
      navigate(purchaseUrl('/login', purchaseIntent(new URLSearchParams(location.search))), {
        replace: true, state: reviewDestination(reviewState) ? reviewState : location.state,
      })
    }
  }, [location.hash, location.search, location.state, navigate])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setUnverified(false)
    setResend('idle')
    try {
      if (entraEnabled) {
        await startEntraLogin(from)
        return
      }
      await login(email.trim(), password)
      const pending = !purchase && (!returnLocation || invitation)
        ? consumeReviewInvitation(useAuthStore.getState().user?.email) : undefined
      navigate(invitation ?? pending ?? from, { replace: true })
    } catch (err: any) {
      // Prefer the backend's actual error detail; never show the raw axios
      // message ("Request failed with status code 401") to the user.
      const detail = err?.response?.data?.detail
      setUnverified(err?.response?.data?.code === 'email_not_verified')
      setError(typeof detail === 'string' ? detail : 'Incorrect email or password.')
    }
  }

  const handleResend = async () => {
    setResend('sending')
    try {
      await resendVerification(email.trim())
    } finally {
      setResend('sent')
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col">
      <header className="px-[20px] py-[18px] flex items-center justify-between gap-[12px] border-b border-[#E5E5E5] bg-white">
        <Link to="/" aria-label="Plotfinch home" className="flex items-center">
          <Logo size={24} wordmarkSize={15} />
        </Link>
        <p className="text-sm text-right text-[#525252]">
          <span className="hidden sm:inline">No account? </span>
          <Link to={purchaseUrl('/signup', purchase)} state={location.state} className="text-[#0A0A0A] font-medium hover:underline">{purchase ? 'Sign up' : 'Sign up free'}</Link>
        </p>
      </header>

      <main className="flex-1 flex items-center justify-center px-[20px] py-[24px]">
        <div className="w-full max-w-sm">
          <div className="mb-[16px]">
            <h1 className="text-2xl font-semibold text-[#0A0A0A] tracking-tight">Sign in</h1>
            <p className="text-sm text-[#525252] mt-1">{invitation ? 'Sign in to open your film review invitation.' : purchase ? `Review ${purchaseSummary(purchase)} after sign-in.` : 'Welcome back.'}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-[16px]">
            {error && (
              <div role="alert" className="bg-[#FFF1F2] border border-[#FECDD3] rounded-md px-4 py-3 text-sm text-[#BE123C]">
                {error}
                {unverified && (
                  <div className="mt-2">
                    {resend === 'sent' ? (
                      <span className="text-[#525252]">Sent. Check your inbox and spam folder for the link.</span>
                    ) : (
                      <button type="button" onClick={() => void handleResend()} disabled={resend === 'sending'}
                        className="font-medium text-[#0A0A0A] underline disabled:opacity-50">
                        {resend === 'sending' ? 'Sending...' : 'Resend confirmation email'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="login-email" className="text-[11px] font-medium tracking-widest text-[#525252] uppercase">Email</label>
              <input
                id="login-email"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-white border border-[#888] rounded-md px-[12px] py-[10px] text-base text-[#0A0A0A] placeholder-[#6B6B6B] focus:border-[#0A0A0A] transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="text-[11px] font-medium tracking-widest text-[#525252] uppercase">Password</label>
                <Link to="/forgot-password" className="text-xs text-[#525252] hover:underline">Forgot?</Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPass ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your password"
                  className="w-full bg-white border border-[#888] rounded-md pl-[12px] pr-[44px] py-[10px] text-base text-[#0A0A0A] placeholder-[#6B6B6B] focus:border-[#0A0A0A] transition-colors"
                />
                <button
                  type="button"
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-0 top-1/2 -translate-y-1/2 text-[#525252] p-[14px]"
                >
                  {showPass ? <EyeOff size={15} strokeWidth={1.5} /> : <Eye size={15} strokeWidth={1.5} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || !email || !password}
              className="w-full bg-[#0A0A0A] hover:bg-[#262626] disabled:bg-[#E5E5E5] disabled:text-[#525252] text-white font-medium text-sm py-[12px] rounded-md flex items-center justify-center gap-2 transition-colors mt-2"
            >
              {isLoading ? (
                <><Loader size={14} strokeWidth={1.5} className="animate-spin" /> Signing in...</>
              ) : 'Sign in'}
            </button>
          </form>
          {entraEnabled && (
            <div className="mt-5">
              <div className="mb-4 flex items-center gap-3 text-[10px] uppercase tracking-widest text-neutral-400">
                <span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" />
              </div>
              <button
                type="button"
                onClick={() => void startEntraLogin(from)}
                disabled={isLoading}
                className="w-full bg-white hover:bg-neutral-50 disabled:opacity-50 text-[#0A0A0A] border border-neutral-300 font-medium text-sm py-2.5 rounded-md flex items-center justify-center gap-2 transition-colors"
              >
                Continue with Microsoft
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
