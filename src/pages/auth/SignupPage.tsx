import { signupCampaign, forgetCampaign } from '@lib/audience'
import React, { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Loader, CheckCircle2 } from 'lucide-react'
import Logo from '@components/Logo'
import { useAuthStore } from '@store/auth'
import { purchaseIntent, purchaseSummary, purchaseUrl } from '@lib/purchaseIntent'
import { tokenStore } from '@lib/tokenStore'
import { stockOutputs } from '@lib/creditCosts'
import { consumeReviewInvitation, rememberReviewInvitation, reviewDestination } from '@lib/reviewInvitation'

export default function SignupPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const purchase = purchaseIntent(params)
  const invitation = reviewDestination(location.state)
  const signIn = purchaseUrl('/login', purchase)
  const destination = invitation ?? (purchase ? purchaseUrl('/app/billing', purchase) : '/app')
  const [alreadySignedIn] = useState(() => tokenStore.hasToken())
  const signup = useAuthStore((s) => s.signup)
  const resendVerification = useAuthStore((s) => s.resendVerification)
  const isLoading = useAuthStore((s) => s.isLoading)

  const [campaign] = useState(signupCampaign)
  const [shareCampaign, setShareCampaign] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [error, setError] = useState('')
  const [confirmEmail, setConfirmEmail] = useState(false)
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent'>('idle')

  if (alreadySignedIn) return <Navigate to={destination} replace />

  const strength = password.length === 0 ? 0 : password.length < 8 ? 1 : password.length < 12 ? 2 : 3
  const strengthLabel = ['', 'Weak', 'Good', 'Strong'][strength]
  const strengthColor = ['', 'bg-[#DC2626]', 'bg-[#D97706]', 'bg-[#16A34A]'][strength]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return }
    try {
      const result = await signup(email.trim(), password, name.trim() || undefined, purchase,
        shareCampaign && campaign === signupCampaign() ? campaign : undefined)
      forgetCampaign()
      if (result.confirmEmail) {
        if (invitation) rememberReviewInvitation(email, invitation)
        setConfirmEmail(true)
      } else {
        if (invitation) consumeReviewInvitation(useAuthStore.getState().user?.email)
        navigate(destination, { replace: true })
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail
      setError(typeof detail === 'string' ? detail : 'Sign up failed. Please try again.')
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col">
      <header className="px-[20px] py-[18px] flex items-center justify-between gap-[12px] border-b border-[#E5E5E5] bg-white">
        <Link to="/" aria-label="Plotfinch home" className="flex items-center">
          <Logo size={24} wordmarkSize={15} />
        </Link>
        <p className="text-sm text-right text-[#525252]">
          <span className="hidden sm:inline">Have an account? </span>
          <Link to={signIn} state={location.state} className="text-[#0A0A0A] font-medium hover:underline">Sign in</Link>
        </p>
      </header>

      <main className="flex-1 flex items-center justify-center px-[20px] py-[24px]">
        <div className="w-full max-w-sm">
          {purchase && (
            <div className="mb-[20px] rounded-lg bg-sky-50 p-[16px] text-sm text-sky-900">
              <strong>{purchaseSummary(purchase)}</strong>
              <p className="mt-[6px]">Review your plan in Billing after sign-in. No charge until you confirm checkout.</p>
              <Link to="/pricing" className="mt-[8px] inline-block underline">Change plan</Link>
            </div>
          )}
          {confirmEmail ? (
            <div className="text-center">
              <div className="w-12 h-12 bg-[#F0FDF4] rounded-full flex items-center justify-center mx-auto mb-5">
                <CheckCircle2 size={22} strokeWidth={1.5} className="text-[#16A34A]" />
              </div>
              <h2 className="text-xl font-semibold text-[#0A0A0A] mb-2">Check your email</h2>
              <p className="text-sm text-[#525252] mb-2">We sent a confirmation link to</p>
              <p className="text-sm font-medium text-[#0A0A0A] break-words mb-6">{email}</p>
              <p className="text-xs text-[#525252] mb-4">
                Click the link to activate your account. It signs you straight in{invitation ? ' and opens your film review in this browser' : purchase ? ' and takes you to checkout' : ''}.
                The link works for 3 days.
              </p>
              <p className="text-xs text-[#525252] mb-8">
                {resend === 'sent' ? 'Sent again. Check your spam folder too.' : (
                  <>Nothing yet?{' '}
                    <button type="button" disabled={resend === 'sending'}
                      onClick={() => { setResend('sending'); void resendVerification(email.trim()).finally(() => setResend('sent')) }}
                      className="font-medium text-[#0A0A0A] underline disabled:opacity-50">
                      {resend === 'sending' ? 'Sending...' : 'Resend the email'}
                    </button>
                  </>
                )}
              </p>
              <Link
                to={signIn}
                state={location.state}
                className="bg-[#0A0A0A] hover:bg-[#262626] text-white px-6 py-2.5 rounded-md text-sm font-medium transition-colors"
              >
                Go to sign in
              </Link>
            </div>
          ) : (
            <>
              <div className="mb-[16px]">
                <h1 className="text-2xl font-semibold text-[#0A0A0A] tracking-tight">Create account</h1>
                {invitation ? <p className="text-sm text-[#525252] mt-1">Create a free account to open your film review invitation.</p> : !purchase && <p className="text-sm text-[#525252] mt-1">{stockOutputs('free')} every 30 days. No credit card required.</p>}
              </div>

              <form onSubmit={handleSubmit} className="space-y-[16px]">
                {error && (
                  <div role="alert" className="bg-[#FFF1F2] border border-[#FECDD3] rounded-md px-4 py-3 text-sm text-[#BE123C]">
                    {error}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="signup-name" className="text-[11px] font-medium tracking-widest text-[#525252] uppercase">
                    Name <span className="normal-case tracking-normal font-normal">(optional)</span>
                  </label>
                  <input
                    id="signup-name"
                    type="text"
                    autoFocus
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full bg-white border border-[#888] rounded-md px-[12px] py-[10px] text-base text-[#0A0A0A] placeholder-[#6B6B6B] focus:border-[#0A0A0A] transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="signup-email" className="text-[11px] font-medium tracking-widest text-[#525252] uppercase">Email</label>
                  <input
                    id="signup-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-white border border-[#888] rounded-md px-[12px] py-[10px] text-base text-[#0A0A0A] placeholder-[#6B6B6B] focus:border-[#0A0A0A] transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="signup-password" className="text-[11px] font-medium tracking-widest text-[#525252] uppercase">Password</label>
                  <div className="relative">
                    <input
                      id="signup-password"
                      type={showPass ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 8 characters"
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
                  {password.length > 0 && (
                    <div className="flex items-center gap-2 mt-1">
                      <div className="flex gap-1 flex-1">
                        {[1, 2, 3].map((i) => (
                          <div
                            key={i}
                            className={`h-1 flex-1 rounded-full transition-colors ${
                              i <= strength ? strengthColor : 'bg-[#E5E5E5]'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-xs text-[#525252] w-10">{strengthLabel}</span>
                    </div>
                  )}
                </div>

                {campaign && <label className="flex items-start gap-2 text-xs leading-relaxed text-neutral-600">
                  <input type="checkbox" className="mt-1" checked={shareCampaign}
                    onChange={event => setShareCampaign(event.target.checked)} />
                  <span>Optional. Let Plotfinch link the {campaign} campaign to my signup and first payment for 90 days. Delete this history in Cookies. No account data goes to Google.</span>
                </label>}
                <button
                  type="submit"
                  disabled={isLoading || !email || !password}
                  className="w-full bg-[#0A0A0A] hover:bg-[#262626] disabled:bg-[#E5E5E5] disabled:text-[#525252] text-white font-medium text-sm py-[12px] rounded-md flex items-center justify-center gap-2 transition-colors mt-2"
                >
                  {isLoading ? (
                    <><Loader size={14} strokeWidth={1.5} className="animate-spin" /> Creating account...</>
                  ) : purchase ? 'Create account and review plan' : 'Create free account'}
                </button>

                <p className="text-xs text-[#525252] text-center">
                  By signing up you agree to our{' '}
                  <Link to="/terms" className="underline hover:text-[#525252]">Terms</Link>{' '}and{' '}
                  <Link to="/privacy" className="underline hover:text-[#525252]">Privacy Policy</Link>.
                </p>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
