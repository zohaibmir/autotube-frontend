import React, { useState, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, ListOrdered, Briefcase, Tv, Settings, CreditCard,
  LogOut, ChevronLeft, Menu, BarChart2, Share2, CalendarDays, ShieldCheck, MessageSquare, Clapperboard,
  AlertCircle, ArrowRight, X, Zap, ChevronDown, Plus, LibraryBig, Search, Baby, Film,
} from 'lucide-react'
import Logo from '@components/Logo'
import { useAuthStore } from '@store/auth'
import { useQuery } from '@tanstack/react-query'
import { useDashboardJobs, useQueue } from '@hooks/useJobs'
import { billingApi } from '@api/services'
import NotificationBell from '@components/NotificationBell'

interface DashboardLayoutProps {
  children: React.ReactNode
}

// ─── Nav structure ────────────────────────────────────────────────────────────

const PLAN_LABELS: Record<string, string> = {
  free: 'Free',
  own_keys: 'Own Keys',
  starter: 'Starter',
  pro: 'Pro',
  studio: 'Studio',
  agency: 'Agency',
}

const NAV_SECTIONS = [
  { label: 'Workspace', items: [
    { path: '/app', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    { path: '/app/channels', label: 'Channels', icon: Tv, exact: false },
  ] },
  { label: 'Create', items: [
    { path: '/app/shorts', label: 'Shorts Studio', icon: Clapperboard, exact: false },
    { path: '/app/kids', label: 'Kids Studio', icon: Baby, exact: false },
    { path: '/app/cinematic', label: 'Cinematic Studio', icon: Film, exact: false },
  ] },
  { label: 'Content & publishing', items: [
    { path: '/app/studio', label: 'Content Library', icon: LibraryBig, exact: false },
    { path: '/app/calendar', label: 'Calendar', icon: CalendarDays, exact: false },
    { path: '/app/queue', label: 'Queue', icon: ListOrdered, exact: false },
    { path: '/app/jobs', label: 'Jobs', icon: Briefcase, exact: false },
  ] },
  { label: 'Growth', items: [
    { path: '/app/analytics', label: 'Analytics', icon: BarChart2, exact: false },
    { path: '/app/seo-generator', label: 'SEO Generator', icon: Search, exact: false },
    { path: '/app/social', label: 'Social', icon: Share2, exact: false },
    { path: '/app/community', label: 'Community', icon: MessageSquare, exact: false },
  ] },
]

const BOTTOM_NAV = [
  { path: '/app/settings', label: 'Settings', icon: Settings, exact: false },
  { path: '/app/billing', label: 'Billing', icon: CreditCard, exact: false },
  { path: '/app/admin', label: 'Admin', icon: ShieldCheck, exact: false, adminOnly: true },
]

const SIDEBAR_PREFERENCES = 'vidora_sidebar_preferences'
function readSidebarPreferences(): { open: boolean; collapsed: string[] } {
  try {
    const stored = JSON.parse(localStorage.getItem(SIDEBAR_PREFERENCES) || '{}')
    return { open: stored.open !== false, collapsed: Array.isArray(stored.collapsed) ? stored.collapsed : [] }
  } catch { return { open: true, collapsed: [] } }
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(() => readSidebarPreferences().open)
  const [collapsedSections, setCollapsedSections] = useState<string[]>(() => readSidebarPreferences().collapsed)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const showLabels = sidebarOpen || mobileMenuOpen
  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_PREFERENCES, JSON.stringify({ open: sidebarOpen, collapsed: collapsedSections })) } catch { /* optional UI preference */ }
  }, [sidebarOpen, collapsedSections])
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null)
  const [bannerDismissed, setBannerDismissed] = useState(false)
  // W8: structured 402s (insufficient credits) dispatched by api/client.ts land
  // here as an upgrade banner, regardless of which page fired the render.
  const [creditBlock, setCreditBlock] = useState<{
    cost_credits: number
    credits_remaining: number
    message?: string
  } | null>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuthStore()
  const userEmail = user?.email ?? ''
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin'

  useEffect(() => { setMobileMenuOpen(false) }, [location.pathname, location.search])
  useEffect(() => {
    const section = NAV_SECTIONS.find(group => group.items.some(item => item.exact ? location.pathname === item.path : location.pathname === item.path || location.pathname.startsWith(item.path + '/')))
    if (section) setCollapsedSections(previous => previous.filter(label => label !== section.label))
  }, [location.pathname])

  useEffect(() => {
    if (!mobileMenuOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false)
        window.setTimeout(() => mobileMenuButtonRef.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [mobileMenuOpen])

  // Reset banner when usage drops (e.g. plan upgrade)
  useEffect(() => { setBannerDismissed(false) }, [])

  useEffect(() => {
    const onInsufficient = (e: Event) => {
      const d = (e as CustomEvent).detail ?? {}
      if (typeof d.cost_credits === 'number' && typeof d.credits_remaining === 'number') {
        setCreditBlock({ cost_credits: d.cost_credits, credits_remaining: d.credits_remaining, message: d.message })
      }
    }
    window.addEventListener('credits:insufficient', onInsufficient)
    return () => window.removeEventListener('credits:insufficient', onInsufficient)
  }, [])

  const { data: usageData } = useQuery({
    queryKey: ['billing-usage'],
    queryFn: () => billingApi.usage(),
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: false,
  })

  // Queue depth for the sidebar badge (TEST §3.6). Shares the Queue page's own
  // query key, so the badge and the page can never disagree.
  const { data: queueItems } = useQueue()
  const queueCount = Array.isArray(queueItems) ? queueItems.length : 0
  const { data: jobSummary } = useDashboardJobs(30_000)
  const activeJobs = Math.max(0, jobSummary?.running ?? 0)

  const handleSignOut = async () => {
    await logout()
    navigate('/login')
  }

  const isActive = (path: string, exact: boolean) => {
    if (exact) return location.pathname === path || location.pathname === path + '/'
    return location.pathname === path || location.pathname.startsWith(path + '/')
  }

  const userInitial = userEmail ? userEmail[0].toUpperCase() : 'U'

  return (
    <div className="flex h-screen bg-[#F7F7F6]">
      {/* Skip to main content - visible only on keyboard focus */}
      <a href="#main-content" className="skip-link">Skip to main content</a>

      {/* ── Sidebar ─────────────────────────────────────────────────────── */}
      {mobileMenuOpen && <button type="button" aria-label="Close navigation" onClick={() => setMobileMenuOpen(false)}
        className="fixed inset-0 z-40 bg-black/30 md:hidden" />}
      <aside
        id="dashboard-navigation"
        className={`${mobileMenuOpen ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-50 w-[248px] md:static md:z-auto md:flex ${sidebarOpen ? 'md:w-[248px]' : 'md:w-[58px]'} flex-shrink-0 bg-white border-r border-[#E7E7E4] flex-col transition-all duration-200 overflow-hidden`}
      >
        {/* Logo row */}
        <div className="h-[64px] flex items-center justify-between px-3 flex-shrink-0">
          {showLabels && (
            <span className="pl-1 flex items-center">
              <Logo size={22} wordmarkSize={13} />
            </span>
          )}
          <button
            onClick={() => {
              if (window.matchMedia('(max-width: 767px)').matches) setMobileMenuOpen(false)
              else setSidebarOpen(!sidebarOpen)
            }}
            className="w-[34px] h-[34px] flex items-center justify-center text-[#A3A3A3] hover:text-[#0A0A0A] hover:bg-[#F5F5F5] rounded-md transition-colors flex-shrink-0"
            aria-label={mobileMenuOpen ? 'Close sidebar' : sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={showLabels}
          >
            {showLabels ? <ChevronLeft size={15} strokeWidth={1.5} /> : <Menu size={15} strokeWidth={1.5} />}
          </button>
        </div>

        {/* Main navigation */}
        <nav className="flex-1 overflow-y-auto overscroll-contain px-[10px] pb-[8px]" aria-label="Main navigation">
          <div className="sticky top-0 z-10 bg-white pb-[6px]">
            <Link to="/app/create/ideas" aria-label="New Video" aria-current={location.pathname.startsWith('/app/create') ? 'page' : undefined}
              title={!showLabels ? 'New Video' : undefined}
              className={`flex h-[40px] items-center rounded-lg bg-[#171717] px-[12px] text-white shadow-sm transition-colors hover:bg-[#333333] ${showLabels ? 'gap-[10px]' : 'justify-center px-0'}`}>
              <Plus size={18} strokeWidth={2} className="shrink-0" />
              {showLabels && <span className="text-[13px] font-semibold">New Video</span>}
            </Link>
          </div>
          {NAV_SECTIONS.map((section) => {
            const expanded = !showLabels || !collapsedSections.includes(section.label)
            const sectionId = `sidebar-${section.label.toLowerCase().replace(/[^a-z]+/g, '-')}`
            return <div key={section.label} className="mb-[4px]">
              {showLabels ? <button type="button" aria-expanded={expanded} aria-controls={sectionId}
                onClick={() => setCollapsedSections(previous => expanded ? [...previous, section.label] : previous.filter(label => label !== section.label))}
                className="flex w-full items-center justify-between rounded-md px-[10px] py-[5px] text-left text-[10px] font-semibold uppercase tracking-wide text-[#737373] hover:bg-[#F5F5F5]">
                {section.label}<ChevronDown size={13} className={`transition-transform ${expanded ? '' : '-rotate-90'}`} />
              </button> : <div className="mx-2 my-2 border-t border-[#E5E5E5]" />}
              <div id={sectionId} hidden={!expanded}>
                {section.items.map(item => {
                  const Icon = item.icon
                  const active = isActive(item.path, item.exact)
                  const badge = item.path === '/app/queue' ? queueCount : item.path === '/app/jobs' ? activeJobs : 0
                  return <Link key={item.path} to={item.path} title={!showLabels ? item.label : undefined}
                    aria-label={item.label} aria-current={active ? 'page' : undefined}
                    className={`relative mb-[2px] flex h-[32px] items-center gap-[10px] rounded-lg px-[10px] transition-colors ${!showLabels ? 'justify-center px-0' : ''} ${active ? 'bg-[#EFEFEC] font-semibold text-[#171717]' : 'text-[#525252] hover:bg-[#F5F5F5] hover:text-[#171717]'}`}>
                    <Icon size={16} strokeWidth={1.7} className={`shrink-0 ${active ? 'text-[#171717]' : 'text-[#737373]'}`} />
                    {showLabels && <span className="truncate text-[13px]">{item.label}</span>}
                    {badge > 0 && (showLabels ? <span title={`${badge} ${item.path === '/app/jobs' ? 'active jobs' : 'queued topics'}`} className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${item.path === '/app/jobs' ? 'bg-blue-50 text-blue-700' : 'bg-[#E5E5E5] text-[#525252]'}`}>{badge > 999 ? '999+' : badge}</span> : <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600" />)}
                  </Link>
                })}
              </div>
            </div>
          })}
        </nav>

        {/* Bottom nav: settings / billing */}
        <div className="px-[8px] py-[6px] border-t border-[#E5E5E5] flex-shrink-0">
          {showLabels && <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[#737373]">Account</p>}
          {BOTTOM_NAV.filter(item => !('adminOnly' in item && item.adminOnly) || isAdmin).map((item) => {
            const Icon   = item.icon
            const active = isActive(item.path, item.exact)
            return (
              <Link
                key={item.path}
                to={item.path}
                title={!showLabels ? item.label : undefined}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={[
                  'flex items-center gap-2.5 px-2.5 h-[32px] rounded-lg mb-0.5 transition-colors',
                  !showLabels ? 'justify-center' : '',
                  active
                    ? 'border-l-2 border-[#0A0A0A] bg-[#F5F5F5] text-[#0A0A0A] font-semibold rounded-l-none'
                    : 'text-[#525252] hover:bg-[#F5F5F5] hover:text-[#0A0A0A]',
                ].join(' ')}
              >
                <Icon
                  size={14}
                  strokeWidth={1.5}
                  className={`flex-shrink-0 ${active ? 'text-[#0A0A0A]' : 'text-[#A3A3A3]'}`}
                />
                {showLabels && <span className="text-[13px]">{item.label}</span>}
              </Link>
            )
          })}
        </div>

        {/* User footer */}
        <div className="px-[8px] py-[6px] border-t border-[#E5E5E5] flex-shrink-0">
          {/* Usage mini-bar (sidebar expanded only) */}
          {showLabels && usageData && usageData.plan !== 'enterprise' && usageData.plan !== 'unlimited' && (
            <div className="px-2 pb-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] text-[#A3A3A3] uppercase tracking-widest font-medium">
                  {PLAN_LABELS[usageData.plan] ?? usageData.plan}
                </span>
                <span className={`text-[10px] font-medium ${usageData.pct >= 100 ? 'text-[#DC2626]' : usageData.pct >= 80 ? 'text-[#B45309]' : 'text-[#A3A3A3]'}`}>
                  {usageData.renders_limit != null
                    ? `${usageData.renders_used ?? 0}/${usageData.renders_limit} renders`
                    : `${usageData.used}/${usageData.limit}`}
                </span>
              </div>
              <div className="h-1 bg-[#F5F5F5] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${usageData.pct >= 100 ? 'bg-[#DC2626]' : usageData.pct >= 80 ? 'bg-[#F59E0B]' : 'bg-[#0A0A0A]'}`}
                  style={{ width: `${Math.min(usageData.pct, 100)}%` }}
                />
              </div>
              {usageData.plan === 'free' && usageData.pct >= 80 && (
                <Link
                  to="/app/billing"
                  className="flex items-center gap-0.5 mt-1.5 text-[10px] text-[#525252] hover:text-[#0A0A0A] transition-colors"
                >
                  Upgrade <ArrowRight size={9} strokeWidth={1.5} />
                </Link>
              )}
              {/* W8: credit balance — the real spend limit now that credits are
                  the currency. Amber below 25% of the plan allowance, red below
                  the cost of a stock long-form. */}
              {usageData.renders_limit != null ? (
                (usageData.credits_topup ?? 0) > 0 && (
                  <div className="flex items-center mt-1.5 pt-1.5 border-t border-[#F5F5F5]">
                    <span className="flex items-center gap-1 text-[10px] font-medium text-[#A3A3A3]">
                      <Zap size={9} strokeWidth={1.5} />
                      {usageData.credits_topup} top-up credits
                    </span>
                  </div>
                )
              ) : usageData.credits_remaining != null && (
                <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-[#F5F5F5]">
                  <span className="flex items-center gap-1 text-[10px] font-medium text-[#A3A3A3]">
                    <Zap size={9} strokeWidth={1.5} />
                    {usageData.credits_remaining} credits
                  </span>
                  {(() => {
                    const rem = usageData.credits_remaining ?? 0
                    const allowance = usageData.plan_credits
                    const low = allowance != null && rem <= allowance * 0.25
                    return low ? (
                      <Link
                        to="/app/billing"
                        className="flex items-center gap-0.5 text-[10px] font-medium text-[#B45309] hover:text-[#0A0A0A] transition-colors"
                      >
                        Top up <ArrowRight size={9} strokeWidth={1.5} />
                      </Link>
                    ) : null
                  })()}
                </div>
              )}
            </div>
          )}

          <div className={`flex items-center gap-2 px-2 mb-0.5 h-[32px] ${!showLabels ? 'justify-center' : ''}`}>
            <div className="w-6 h-6 rounded-full bg-[#0A0A0A] text-white flex items-center justify-center text-[10px] font-bold flex-shrink-0">
              {userInitial}
            </div>
            {showLabels && (
              <p className="text-[12px] text-[#525252] truncate flex-1 min-w-0">
                {userEmail || 'User'}
              </p>
            )}
          </div>
          <button
            onClick={handleSignOut}
            aria-label="Sign out"
            className={`w-full flex items-center gap-2.5 px-2.5 h-[32px] rounded-lg transition-colors text-[#A3A3A3] hover:text-[#DC2626] hover:bg-[#FEF2F2] ${!showLabels ? 'justify-center' : ''}`}
          >
            <LogOut size={14} strokeWidth={1.5} className="flex-shrink-0" />
            {showLabels && <span className="text-[13px]">Sign out</span>}
          </button>
        </div>
      </aside>

      {/* ── Main content ─────────────────────────────────────────────────── */}
      <main id="main-content" className="flex-1 overflow-auto min-w-0" tabIndex={-1}>
        <div className="sticky top-0 z-30 h-[56px] md:h-[60px] flex items-center border-b border-[#E7E7E4] bg-white/95 px-4 md:px-6 backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" aria-label="Open navigation" aria-controls="dashboard-navigation" aria-expanded={mobileMenuOpen}
              ref={mobileMenuButtonRef}
              className="md:hidden w-[40px] h-[40px] flex items-center justify-center rounded-md border border-[#E5E5E5]" onClick={() => setMobileMenuOpen(true)}>
              <Menu size={18} />
            </button>
            <div className="md:hidden"><Logo size={22} wordmarkSize={13} /></div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <NotificationBell />
          </div>
        </div>
        {/* W8: insufficient-credits banner — fired by the global 402 interceptor
            whenever a render is blocked by the credit gate on ANY page */}
        {creditBlock && location.pathname !== '/app/billing' && (
          <div className="flex items-center justify-between gap-3 px-4 md:px-6 py-2 border-b text-[13px] bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]">
            <div className="flex items-center gap-2">
              <Zap size={14} strokeWidth={1.5} className="flex-shrink-0" />
              <span>
                <strong>Not enough credits.</strong>{' '}
                {creditBlock.message ??
                  `This render costs ${creditBlock.cost_credits} credits and you have ${creditBlock.credits_remaining}.`}{' '}
                <Link to="/app/billing" className="underline font-medium hover:opacity-80">Upgrade or top up</Link>{' '}
                to keep rendering.
              </span>
            </div>
            <button
              onClick={() => setCreditBlock(null)}
              className="flex-shrink-0 hover:opacity-60 transition-opacity"
              aria-label="Dismiss"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        )}
        {/* Usage warning banner - shown at ≥80%, hidden if dismissed or on billing page */}
        {usageData && usageData.plan !== 'enterprise' && usageData.plan !== 'unlimited' && usageData.pct >= 80 && !bannerDismissed && location.pathname !== '/app/billing' && (
          <div className={`flex items-center justify-between gap-3 px-4 md:px-6 py-2 border-b text-[13px] ${
            usageData.pct >= 100
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
          }`}>
            <div className="flex items-center gap-2">
              <AlertCircle size={14} strokeWidth={1.5} className="flex-shrink-0" />
              {usageData.pct >= 100
                ? <span>You've used all <strong>{usageData.renders_limit ?? usageData.limit}</strong> {usageData.renders_limit != null ? 'renders' : 'credits'} for this month. <Link to="/app/billing" className="underline font-medium hover:opacity-80">Upgrade or top up</Link> to continue generating.</span>
                : <span>You're at <strong>{usageData.pct}%</strong> of your monthly limit ({usageData.renders_limit != null ? `${usageData.renders_used ?? 0}/${usageData.renders_limit} renders` : `${usageData.used}/${usageData.limit} credits`}). <Link to="/app/billing" className="underline font-medium hover:opacity-80">Upgrade for more headroom →</Link></span>
              }
            </div>
            <button
              onClick={() => setBannerDismissed(true)}
              className="flex-shrink-0 hover:opacity-60 transition-opacity"
              aria-label="Dismiss"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        )}
        <div className="app-content min-h-full">{children}</div>
      </main>
    </div>
  )
}
