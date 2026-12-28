import { CONSENT_EVENT, measurementId, readConsent } from './consent'
import { tokenStore } from './tokenStore'

const pages = new Map([
  ['/', 'Home'], ['/pricing', 'Pricing'], ['/how-it-works', 'How it works'],
  ['/about', 'About'], ['/faq', 'FAQ'], ['/blog', 'Blog'], ['/extension', 'Extension'],
])
const campaignValues = {
  source: ['google', 'youtube', 'instagram', 'facebook', 'linkedin', 'newsletter', 'plotfinch'],
  medium: ['organic', 'social', 'email', 'referral', 'video', 'cpc'],
  campaign: ['launch', 'tutorial', 'cinematic', 'kids', 'extension', 'newsletter'],
}

function attribution() {
  const values: Record<string, string> = {}
  const query = new URLSearchParams(location.search)
  for (const [key, allowed] of Object.entries(campaignValues)) {
    const value = query.get('utm_' + key)?.toLowerCase()
    if (value) values[key === 'campaign' ? 'campaign_name' : 'campaign_' + key] = allowed.includes(value) ? value : 'other'
  }
  return values
}

function allowedPage() {
  try {
    if (readConsent()?.analytics !== 'granted' || tokenStore.hasToken() || tokenStore.getRefresh() || tokenStore.getUser()) return
    return pages.get(location.pathname)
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

type TagWindow = Window & {dataLayer?: IArguments[]; gtag?: (...args: unknown[]) => void}

// Keep the tag's document and history separate from the editor, OAuth and review links.
// This is a lifecycle boundary, not a sandbox for untrusted scripts.
export function startAudience() {
  if (!measurementId) return
  let frame: HTMLIFrameElement | undefined
  let previousPath = ''
  let granted = readConsent()?.analytics === 'granted'

  function stop() {
    frame?.remove()
    frame = undefined
    previousPath = ''
  }

  function send(name: 'page_view' | 'signup_click') {
    const tag = (frame?.contentWindow as TagWindow | null)?.gtag
    const page = allowedPage()
    if (!tag || !page) return
    const path = location.pathname
    if (name === 'page_view' && previousPath === path) return
    tag('event', name, {
      send_to: measurementId, page_title: page, page_location: location.origin + path,
      page_referrer: previousPath ? location.origin + previousPath : '',
      ...(!previousPath ? attribution() : {}),
    })
    previousPath = path
  }

  function sync() {
    const consented = readConsent()?.analytics === 'granted'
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
      if (!win || win.location.pathname !== '/measurement.html') return
      win.dataLayer = []
      win.gtag = function () { win.dataLayer?.push(arguments) }
      win.gtag('consent', 'default', {
        analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
      })
      win.gtag('js', new Date())
      win.gtag('config', measurementId, {
        send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
        cookie_domain: 'none', cookie_prefix: 'pf', cookie_expires: 90 * 86400, cookie_update: false,
        page_title: allowedPage(), page_location: location.origin + location.pathname, page_referrer: '',
      })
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
    if (link?.origin === location.origin && link.pathname === '/signup') send('signup_click')
  }, true)
  window.addEventListener(CONSENT_EVENT, sync)
  window.addEventListener('storage', sync)
  window.addEventListener('pagehide', stop)
  window.addEventListener('plotfinch:route', sync)
  sync()
}
