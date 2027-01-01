import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import { tokenStore } from '@lib/tokenStore'
import { captureException } from './lib/monitoringLoader'
import './index.css'

import { PUBLIC_ROUTES } from './PublicRoutes'
import NotFoundPage from './pages/NotFoundPage'
import SEO from '@components/SEO'
import CookieBanner from '@components/CookieBanner'

// Auth Pages
const LoginPage = lazy(() => import('./pages/auth/LoginPage'))
const SignupPage = lazy(() => import('./pages/auth/SignupPage'))
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'))
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage'))
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmailPage'))
const EntraCallbackPage = lazy(() => import('./pages/auth/EntraCallbackPage'))
const UnsubscribePage = lazy(() => import('./pages/auth/UnsubscribePage'))

// App Dashboard
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
import ProtectedRoute from './components/ProtectedRoute'

const loadingWorkspace = <main className="min-h-screen flex items-center justify-center" role="status">Loading your workspace...</main>

function PrivateSEO() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    window.dispatchEvent(new Event('plotfinch:route'))
  }, [pathname])
  if (!/^\/app(?:\/|$)/.test(pathname) && !['/login', '/auth/callback', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/unsubscribe'].includes(pathname)) {
    return null
  }
  return <SEO title="Your workspace" noIndex />
}

function App() {
  useEffect(() => {
    async function syncSession() {
      try {
        if (!tokenStore.hasToken() && !tokenStore.getUser()) return
        const { useAuthStore } = await import('@store/auth')
        await useAuthStore.getState().syncSession()
      } catch (error) {
        captureException(error)
        console.error('Unable to synchronize your session.', error)
      }
    }
    void syncSession()
    const changed=async(event:StorageEvent)=>{
      if(event.storageArea!==localStorage||!tokenStore.isSessionKey(event.key))return
      try{
        const {useAuthStore}=await import('@store/auth')
        const owner=useAuthStore.getState().verifiedUserId
        if(tokenStore.hasToken()&&owner&&tokenStore.getUser()?.id===owner&&tokenStore.isOwnerVerified(owner))return
        useAuthStore.setState({user:null,verifiedUserId:null})
        const {clearCinematicDrafts}=await import('@lib/cinematicDraftStorage')
        if((!tokenStore.hasToken()||tokenStore.getUser()?.id!==owner)&&!clearCinematicDrafts())window.alert('Browser draft copies could not be cleared. Close this tab before sharing this browser.')
        await syncSession()
      }catch{
        console.error('Unable to synchronize an account change. Reload and verify your current account.')
      }
    }
    window.addEventListener('storage',changed)
    return ()=>window.removeEventListener('storage',changed)
  }, [])

  return (
    <BrowserRouter>
      <PrivateSEO />
      <Routes>
        {PUBLIC_ROUTES.map((route) => <Route key={route.path} {...route} />)}
        <Route path="/login" element={<Suspense fallback={loadingWorkspace}><LoginPage /></Suspense>} />
        <Route path="/auth/callback" element={<Suspense fallback={loadingWorkspace}><EntraCallbackPage /></Suspense>} />
        <Route path="/signup" element={<Suspense fallback={loadingWorkspace}><SignupPage /></Suspense>} />
        {/* Password recovery. LoginPage links to /forgot-password; the reset
            email links to /reset-password. */}
        <Route path="/forgot-password" element={<Suspense fallback={loadingWorkspace}><ForgotPasswordPage /></Suspense>} />
        <Route path="/reset-password" element={<Suspense fallback={loadingWorkspace}><ResetPasswordPage /></Suspense>} />
        {/* The signup confirmation link. Confirming signs the user in. */}
        <Route path="/verify-email" element={<Suspense fallback={loadingWorkspace}><VerifyEmailPage /></Suspense>} />
        {/* The signed opt-out link in lifecycle emails. Works without signing in. */}
        <Route path="/unsubscribe" element={<Suspense fallback={loadingWorkspace}><UnsubscribePage /></Suspense>} />
        <Route path="/app/*" element={
          <ProtectedRoute>
            <Suspense fallback={loadingWorkspace}><DashboardPage /></Suspense>
          </ProtectedRoute>
        } />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      {/* Shown on every route until the user decides, including the dashboard —
          consent has to be collected wherever non-essential storage might run. */}
      <CookieBanner />
    </BrowserRouter>
  )
}

export default App
