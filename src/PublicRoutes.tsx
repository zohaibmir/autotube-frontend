import { lazy, Suspense, useEffect, type ComponentType } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import Navbar from '@components/Navbar'

const creatorRoutes = [
  '/ai-film-generator', '/youtube-shorts-maker', '/faceless-video-generator',
  '/compare/plotfinch-vs-ltx-studio', '/compare/plotfinch-vs-invideo',
  '/gallery', '/gallery/the-last-dragon-mage', '/gallery/the-last-sky-guardian',
].map(path => ({ path, source: 'src/pages/CreatorPage.tsx', load: () => import('./pages/CreatorPage') }))

export const PUBLIC_PAGES = [
  { path: '/', source: 'src/pages/HomePage.tsx', load: () => import('./pages/HomePage') },
  ...creatorRoutes,
  { path: '/how-it-works', source: 'src/pages/HowItWorksPage.tsx', load: () => import('./pages/HowItWorksPage') },
  { path: '/pricing', source: 'src/pages/PricingPage.tsx', load: () => import('./pages/PricingPage') },
  { path: '/about', source: 'src/pages/AboutPage.tsx', load: () => import('./pages/AboutPage') },
  { path: '/contact', source: 'src/pages/ContactPage.tsx', load: () => import('./pages/ContactPage') },
  { path: '/faq', source: 'src/pages/FAQPage.tsx', load: () => import('./pages/FAQPage') },
  { path: '/guides/api-keys', source: 'src/pages/ApiKeyGuidesPage.tsx', load: () => import('./pages/ApiKeyGuidesPage') },
  { path: '/blog', source: 'src/pages/BlogListPage.tsx', load: () => import('./pages/BlogListPage') },
  { path: '/blog/:slug', source: 'src/pages/BlogPostPage.tsx', load: () => import('./pages/BlogPostPage') },
  { path: '/tools/seo-analyzer', source: 'src/pages/SeoAnalyzerPage.tsx', load: () => import('./pages/SeoAnalyzerPage') },
  { path: '/extension', source: 'src/pages/ExtensionPage.tsx', load: () => import('./pages/ExtensionPage') },
  { path: '/extension/privacy', source: 'src/pages/ExtensionPrivacyPage.tsx', load: () => import('./pages/ExtensionPrivacyPage') },
  { path: '/terms', source: 'src/pages/TermsPage.tsx', load: () => import('./pages/TermsPage') },
  { path: '/privacy', source: 'src/pages/PrivacyPage.tsx', load: () => import('./pages/PrivacyPage') },
  { path: '/cookies', source: 'src/pages/CookiePolicyPage.tsx', load: () => import('./pages/CookiePolicyPage') },
]

export function publicRoute(path: string, Page: ComponentType) {
  return {
    path,
    element: <PublicPage Page={Page} />,
  }
}

function PublicPage({ Page }: { Page: ComponentType }) {
  const { pathname, hash } = useLocation()
  const navigationType = useNavigationType()

  useEffect(() => {
    if (navigationType !== 'POP' && !hash) window.scrollTo(0, 0)
  }, [pathname, navigationType, hash])

  return (
    <Suspense fallback={
      <div className="min-h-screen flex flex-col bg-white">
        <Navbar />
        <main className="site-container flex flex-1 items-start" style={{ paddingTop: 72 }}>
          <div role="status" className="text-gray-600">
            <p className="font-semibold text-navy-600" style={{ fontSize: 20 }}>Loading page...</p>
            <p style={{ fontSize: 14, marginTop: 8 }}>Preparing the next page for you.</p>
          </div>
        </main>
      </div>
    }><Page /></Suspense>
  )
}

export const PUBLIC_ROUTES = PUBLIC_PAGES.map((page) => publicRoute(page.path, lazy(page.load)))
