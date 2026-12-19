const TENANT_ID = import.meta.env.VITE_ENTRA_TENANT_ID
const CLIENT_ID = import.meta.env.VITE_ENTRA_CLIENT_ID
const API_SCOPE = import.meta.env.VITE_ENTRA_API_SCOPE

const STATE_KEY = 'vidora_entra_state'
const VERIFIER_KEY = 'vidora_entra_verifier'
const RETURN_KEY = 'vidora_entra_return'

function randomUrlSafe(length = 64) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

async function challenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function entraAuthEnabled() {
  return import.meta.env.VITE_AUTH_PROVIDER === 'entra'
}

export function entraRedirectUri() {
  return `${window.location.origin}/auth/callback`
}

export async function startEntraLogin(returnTo = '/app') {
  if (!TENANT_ID || !CLIENT_ID || !API_SCOPE) {
    throw new Error('Microsoft Entra login is not configured for this frontend.')
  }
  const state = randomUrlSafe(24)
  const verifier = randomUrlSafe(64)
  sessionStorage.setItem(STATE_KEY, state)
  sessionStorage.setItem(VERIFIER_KEY, verifier)
  sessionStorage.setItem(RETURN_KEY, returnTo)

  const url = new URL(`https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/authorize`)
  url.search = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: entraRedirectUri(),
    response_mode: 'query',
    scope: `openid profile email offline_access ${API_SCOPE}`,
    state,
    code_challenge: await challenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString()
  window.location.assign(url.toString())
}

export async function completeEntraLogin() {
  const params = new URLSearchParams(window.location.search)
  const expectedState = sessionStorage.getItem(STATE_KEY)
  const verifier = sessionStorage.getItem(VERIFIER_KEY)
  const returnTo = sessionStorage.getItem(RETURN_KEY) || '/app'
  sessionStorage.removeItem(STATE_KEY)
  sessionStorage.removeItem(VERIFIER_KEY)
  sessionStorage.removeItem(RETURN_KEY)

  const error = params.get('error_description') || params.get('error')
  if (error) throw new Error(error)
  if (!expectedState || params.get('state') !== expectedState) {
    throw new Error('The sign-in response did not match this browser session.')
  }
  const code = params.get('code')
  if (!code || !verifier || !TENANT_ID || !CLIENT_ID || !API_SCOPE) {
    throw new Error('The Microsoft sign-in response is incomplete.')
  }

  const response = await fetch(
    `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        grant_type: 'authorization_code',
        code,
        redirect_uri: entraRedirectUri(),
        code_verifier: verifier,
        scope: `openid profile email offline_access ${API_SCOPE}`,
      }),
    },
  )
  const data = await response.json()
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || 'Microsoft sign-in failed.')
  }
  return {
    accessToken: String(data.access_token),
    refreshToken: String(data.refresh_token || ''),
    returnTo,
  }
}

export async function refreshEntraToken(refreshToken: string) {
  if (!TENANT_ID || !CLIENT_ID || !API_SCOPE) return null
  const response = await fetch(
    `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: `openid profile email offline_access ${API_SCOPE}`,
      }),
    },
  )
  const data = await response.json()
  if (!response.ok || !data.access_token) return null
  return {
    access_token: String(data.access_token),
    refresh_token: String(data.refresh_token || refreshToken),
  }
}
