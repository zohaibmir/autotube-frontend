import { lazy, Suspense, useState } from 'react'
import { Navigate, Routes, Route } from 'react-router-dom'
import DashboardLayout from '@components/DashboardLayout'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToastProvider } from '@components/Toast'

import { useAuthStore } from '@store/auth'

// ── Lazy page imports - each route becomes its own JS chunk ──────────────────
const DashboardHome     = lazy(() => import('./dashboard/DashboardHome'))
const JobsList          = lazy(() => import('./dashboard/JobsList'))
const JobDetail         = lazy(() => import('./dashboard/JobDetail'))
const ChannelsPage      = lazy(() => import('./dashboard/ChannelsPage'))
const ChannelDetailPage = lazy(() => import('./dashboard/ChannelDetailPage'))
const Settings          = lazy(() => import('./dashboard/Settings'))
const Billing           = lazy(() => import('./dashboard/Billing'))
const QueuePage         = lazy(() => import('./dashboard/QueuePage'))
const AnalyticsPage     = lazy(() => import('./dashboard/AnalyticsPage'))
const SocialPage        = lazy(() => import('./dashboard/SocialPage'))
const StudioWorkspace   = lazy(() => import('./dashboard/StudioWorkspacePage'))
const CustomStudioPage  = lazy(() => import('./dashboard/CustomStudioPage'))
const CalendarPage      = lazy(() => import('./dashboard/CalendarPage'))
const CinematicPage = lazy(() => import('./dashboard/CinematicPage'))
const KidsPage          = lazy(() => import('./dashboard/KidsPage'))
const AdminPage         = lazy(() => import('./dashboard/AdminPage'))
const CommunityPage     = lazy(() => import('./dashboard/CommunityPage'))
const ShortsPage        = lazy(() => import('./dashboard/ShortsPage'))
const SeoGeneratorPage  = lazy(() => import('./dashboard/SeoGeneratorPage'))
const CreateLayout      = lazy(() => import('./create/CreateLayout'))
const ChannelIdentityPage = lazy(() => import('./create/ChannelIdentityPage'))
const IdeasPage         = lazy(() => import('./create/IdeasPage'))
const ScriptPage        = lazy(() => import('./create/ScriptPage'))
const VisualsPage       = lazy(() => import('./create/VisualsPage'))
const SeoPage           = lazy(() => import('./create/SeoPage'))
const ThumbnailPage     = lazy(() => import('./create/ThumbnailPage'))
const SubmitPage        = lazy(() => import('./create/SubmitPage'))

// ── Page loading skeleton ─────────────────────────────────────────────────────
function PageSkeleton() {
  return (
    <div className="p-6 max-w-[1200px]" aria-busy="true" aria-label="Loading page">
      <div className="h-6 w-48 bg-[#F5F5F5] rounded animate-pulse mb-2" />
      <div className="h-3 w-72 bg-[#F5F5F5] rounded animate-pulse mb-8" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 bg-[#F5F5F5] rounded-lg animate-pulse" />
        ))}
      </div>
      <div className="h-64 bg-[#F5F5F5] rounded-lg animate-pulse" />
    </div>
  )
}

export default function DashboardPage() {
  const accountId = useAuthStore(state => state.user?.id)
  return accountId ? <AccountDashboard key={accountId} /> : <PageSkeleton />
}

function AccountDashboard() {
  // A new account gets fresh queries and fresh route state, even in the same tab.
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
  }))
  return (
    <QueryClientProvider client={queryClient}>
    <ToastProvider>
    <DashboardLayout>
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/" element={<DashboardHome />} />
          <Route path="/dashboard" element={<Navigate to="/app" replace />} />
          <Route path="/jobs" element={<JobsList />} />
          <Route path="/jobs/new" element={<Navigate to="/app/create/ideas" replace />} />
          <Route path="/jobs/:jobId" element={<JobDetail />} />
          <Route path="/channels" element={<ChannelsPage />} />
          <Route path="/channels/:slug" element={<ChannelDetailPage />} />
          {/* Same page, with a section selected. Kept as a separate route rather than a query param so the
              tab is part of the path a creator bookmarks and shares. */}
          <Route path="/channels/:slug/:tab" element={<ChannelDetailPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/billing" element={<Billing />} />
          <Route path="/queue" element={<QueuePage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/social" element={<SocialPage />} />
          <Route path="/studio" element={<StudioWorkspace />} />
          <Route path="/studio/custom" element={<CustomStudioPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/cinematic" element={<CinematicPage />} />
          <Route path="/kids" element={<KidsPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/shorts" element={<ShortsPage />} />
          <Route path="/seo-generator" element={<SeoGeneratorPage />} />
          <Route path="/create" element={<CreateLayout />}>
            <Route index element={<IdeasPage />} />
            <Route path="setup" element={<ChannelIdentityPage />} />
            <Route path="ideas" element={<IdeasPage />} />
            <Route path="script" element={<ScriptPage />} />
            <Route path="visuals" element={<VisualsPage />} />
            <Route path="seo" element={<SeoPage />} />
            <Route path="thumbnail" element={<ThumbnailPage />} />
            <Route path="submit" element={<SubmitPage />} />
          </Route>
        </Routes>
      </Suspense>
    </DashboardLayout>
    </ToastProvider>
    </QueryClientProvider>
  )
}
