import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { completeEntraLogin } from '@lib/entraAuth'
import { useAuthStore } from '@store/auth'

export default function EntraCallbackPage() {
  const navigate = useNavigate()
  const finish = useAuthStore(state => state.completeEntraLogin)
  const started = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (started.current) return
    started.current = true
    void completeEntraLogin()
      .then(async ({accessToken, refreshToken, returnTo}) => {
        await finish(accessToken, refreshToken)
        navigate(returnTo, {replace: true})
      })
      .catch(cause => setError(cause instanceof Error ? cause.message : 'Microsoft sign-in failed.'))
  }, [finish, navigate])

  return <main className="flex min-h-screen items-center justify-center bg-neutral-50 p-6">
    <div className="w-full max-w-sm rounded-lg border bg-white p-6 text-center shadow-sm">
      {!error ? <>
        <Loader2 className="mx-auto mb-3 animate-spin" aria-hidden="true" />
        <h1 className="font-semibold">Completing Microsoft sign-in…</h1>
      </> : <>
        <h1 className="font-semibold">Sign-in could not be completed</h1>
        <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>
        <button className="mt-4 underline" onClick={() => navigate('/login', {replace: true})}>Return to sign in</button>
      </>}
    </div>
  </main>
}
