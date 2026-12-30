import { CONFIG_EVENT, measurementId } from './publicConfig'
import { CONSENT_EVENT, readConsent } from './consent'
import { tokenStore } from './tokenStore'

const pages = new Map([
  ['/guides/api-keys', 'API key guide'],
  ['/', 'Home'], ['/pricing', 'Pricing'], ['/how-it-works', 'How it works'],
  ['/about', 'About'], ['/faq', 'FAQ'], ['/blog', 'Blog'], ['/extension', 'Extension'],
])
const campaignValues = {
  source: ['google', 'youtube', 'instagram', 'facebook', 'linkedin', 'newsletter', 'plotfinch'],
  medium: ['organic', 'social', 'email', 'referral', 'video', 'cpc'],
  campaign: ['launch', 'tutorial', 'cinematic', 'kids', 'extension', 'newsletter'],
}

// Memory only. Never persist URLs, source IDs or another account's referral.
let campaign: string | undefined
export function signupCampaign() {
  const direct = new URLSearchParams(location.search).get('utm_campaign')?.toLowerCase()
  if (direct && campaignValues.campaign.includes(direct)) return direct
  return readConsent()?.analytics === 'granted' ? campaign : undefined
}

export function forgetCampaign() { campaign = undefined }

function attribution() {
  const values: Record<string, string> = {}
  const query = new URLSearchParams(location.search)
  for (const [key, allowed] of Object.entries(campaignValues)) {
    const value = query.get('utm_' + key)?.toLowerCase()
    if (value) values[key === 'campaign' ? 'campaign_name' : 'campaign_' + key] = allowed.includes(value) ? value : 'other'
  }
  return values
}

// The blog route registers only slugs resolved from the published catalog.
let articlePath = ''
export function registerArticle(slug: string) {
  articlePath = '/blog/' + slug
  window.dispatchEvent(new Event('plotfinch:route'))
  return () => { articlePath = '' }
}

function publicPath(path: string) {
  return pages.has(path) ? path : '/blog/article'
}

function allowedPage() {
  try {
    if (!measurementId || readConsent()?.analytics !== 'granted' || tokenStore.hasToken() || tokenStore.getRefresh() || tokenStore.getUser()) return
    return location.pathname === articlePath ? 'Blog article' : pages.get(location.pathname)
  } catch {
    return
  }
}

function forgetCookies() {
  try {
    for (const pair of document.cookie.split(';')) {
      const key = pair.trim().split('=')[0]
      if (/^pf_ga(?:_[a-zA-Z0-9]+)?$/.test(key)) {
        document.cookie = key + '=; Path=/; Max-Age=0; SameSite=Lax'
      }
    }
  } catch { /* Cookies are disabled. */ }
}

type TagWindow = Window & {gtag?: (...args: unknown[]) => void}

// Keep the tag's document and history separate from the editor, OAuth and review links.
// This is a lifecycle boundary, not a sandbox for untrusted scripts.
export function startAudience() {
  let frame: HTMLIFrameElement | undefined
  let previousPath = ''
  let granted = readConsent()?.analytics === 'granted'

  function stop() {
    frame?.remove()
    frame = undefined
    previousPath = ''
  }

  function send(name: 'page_view' | 'signup_click' | 'pricing_click' | 'contact_click' | 'seo_tool_click' | 'extension_store_click') {
    const tag = (frame?.contentWindow as TagWindow | null)?.gtag
    const page = allowedPage()
    if (!tag || !page) return
    const path = location.pathname
    if (name === 'page_view' && previousPath === path) return
    tag('event', name, {
      send_to: measurementId, page_title: page, page_location: location.origin + publicPath(path),
      page_referrer: previousPath ? location.origin + publicPath(previousPath) : '',
      ...(!previousPath ? attribution() : {}),
    })
    previousPath = path
  }

  function sync() {
    const consented = readConsent()?.analytics === 'granted'
    if (!consented || tokenStore.getUser()) forgetCampaign()
    if (allowedPage()) {
      const current = attribution().campaign_name
      if (current) campaign = campaignValues.campaign.includes(current) ? current : undefined
    }
    if (granted && !consented) forgetCookies()
    granted = consented
    if (!allowedPage()) {
      stop()
      return
    }
    if (frame) return send('page_view')
    const child = document.createElement('iframe')
    frame = child
    child.hidden = true
    child.title = 'Audience measurement'
    child.referrerPolicy = 'no-referrer'
    child.src = '/measurement.html'
    child.addEventListener('load', () => {
      if (frame !== child || !allowedPage()) return
      const win = child.contentWindow as TagWindow | null
      if (!win?.gtag || win.location.pathname !== '/measurement.html') return
      win.gtag('consent', 'default', {
        analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
      })
      // Set defaults before initialization so the frame itself never counts as a visit.
      const settings = {
        send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
        cookie_domain: 'none', cookie_prefix: 'pf', cookie_expires: 90 * 86400, cookie_update: false,
        page_title: allowedPage(), page_location: location.origin + publicPath(location.pathname), page_referrer: '',
      }
      win.gtag('set', settings)
      win.gtag('js', new Date())
      win.gtag('config', measurementId, settings)
      send('page_view')
      const script = win.document.createElement('script')
      script.async = true
      script.referrerPolicy = 'no-referrer'
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId
      win.document.head.appendChild(script)
    }, {once: true})
    document.body.appendChild(child)
  }

  document.addEventListener('click', event => {
    const link = event.target instanceof Element ? event.target.closest('a') : null
    if (!link) return
    if (link.hasAttribute('data-extension-store') && location.pathname === '/extension') {
      send('extension_store_click')
      return
    }
    if (link.origin !== location.origin) return
    switch (link.pathname) {
      case '/signup': send('signup_click'); break
      case '/pricing': send('pricing_click'); break
      case '/contact': send('contact_click'); break
      case '/tools/seo-analyzer': send('seo_tool_click'); break
    }
  }, true)
  window.addEventListener(CONFIG_EVENT, () => {
    stop()
    forgetCampaign()
    if (!measurementId) forgetCookies()
    sync()
  })
  window.addEventListener(CONSENT_EVENT, sync)
  window.addEventListener('storage', sync)
  window.addEventListener('pagehide', stop)
  window.addEventListener('plotfinch:route', sync)
  sync()
}
