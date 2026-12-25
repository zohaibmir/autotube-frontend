// ── OAuth popup helper ────────────────────────────────────────────────────────
// The backend's OAuth callback page posts { type, ok, ... } back to window.opener and closes itself -
// wait for that message (or the popup being closed manually) before resolving.
//
// Shared by YouTube channel connect (type 'yt_channel_added') and social accounts ('social_connected').
// Only a message from the popup we opened counts, so another window cannot fake a "connected".

export interface PopupResult {
  ok: boolean
  data?: Record<string, any>
}

function waitForPopup(popup: Window, type: string): Promise<PopupResult> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: PopupResult) => {
      if (settled) return
      settled = true
      window.removeEventListener('message', onMessage)
      clearInterval(poll)
      resolve(result)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== popup || event.data?.type !== type) return
      finish({ ok: Boolean(event.data.ok), data: event.data })
    }
    window.addEventListener('message', onMessage)
    // Fallback: the user closed the popup without completing OAuth
    const poll = window.setInterval(() => { if (popup.closed) finish({ ok: false }) }, 500)
  })
}

export function openOAuthPopup(url: string): Promise<boolean> {
  const popup = window.open(url, 'yt-oauth', 'width=520,height=640')
  if (!popup) return Promise.resolve(false)
  return waitForPopup(popup, 'yt_channel_added').then((r) => r.ok)
}

/**
 * Open the popup synchronously (inside the click, so blockers allow it), then point it at the consent URL
 * once the API has produced one. Rejects with the API error if the URL cannot be created.
 */
export async function openSocialOAuthPopup(getUrl: () => Promise<string>): Promise<PopupResult> {
  const popup = window.open('about:blank', 'social-oauth', 'width=560,height=720')
  if (!popup) return { ok: false, data: { error: 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.' } }
  try {
    popup.location.href = await getUrl()
  } catch (err) {
    popup.close()
    throw err
  }
  return waitForPopup(popup, 'social_connected')
}
