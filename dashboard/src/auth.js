// D. Cognito 로그인 (Authorization Code + PKCE, 별도 라이브러리 없이)
// .env: VITE_COGNITO_DOMAIN, VITE_COGNITO_CLIENT_ID (sam deploy Outputs 의 CognitoDomain, DashboardClientId)
const DOMAIN = (import.meta.env.VITE_COGNITO_DOMAIN || '').replace(/\/$/, '')
const CLIENT_ID = import.meta.env.VITE_COGNITO_CLIENT_ID || ''
export const AUTH_ENABLED = Boolean(DOMAIN && CLIENT_ID)
// 로그인 후 돌아올 주소 = Cognito 앱 클라이언트의 CallbackURLs 와 정확히 같아야 함
const REDIRECT = import.meta.env.VITE_REDIRECT_URI || `${window.location.origin}/`

const KEY = 'vent.auth'
const PKCE = 'vent.pkce'

// 토큰은 이 탭에서만 보관 (탭을 닫으면 사라짐). 저장이 막힌 환경에서도 앱이 죽지 않게 try/catch
const store = {
  get(k) {
    try {
      return JSON.parse(sessionStorage.getItem(k))
    } catch {
      return null
    }
  },
  set(k, v) {
    try {
      sessionStorage.setItem(k, JSON.stringify(v))
    } catch {
      /* 무시 */
    }
  },
  del(k) {
    try {
      sessionStorage.removeItem(k)
    } catch {
      /* 무시 */
    }
  },
}

function b64url(bytes) {
  let s = ''
  bytes.forEach((b) => (s += String.fromCharCode(b)))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function randomString(n = 48) {
  const a = new Uint8Array(n)
  crypto.getRandomValues(a)
  return b64url(a)
}
async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return b64url(new Uint8Array(d))
}

export function decodeJwt(token) {
  try {
    const p = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4))
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return {}
  }
}

// AWS 기본 로그인 화면으로 이동
export async function login() {
  const verifier = randomString()
  const state = randomString(16)
  store.set(PKCE, { verifier, state, back: window.location.hash || '#dashboard' })
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    scope: 'openid email profile',
    code_challenge_method: 'S256',
    code_challenge: await sha256(verifier),
    state,
  })
  window.location.assign(`${DOMAIN}/oauth2/authorize?${q}`)
}

async function tokenRequest(params) {
  const res = await fetch(`${DOMAIN}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error_description || data.error || `HTTP ${res.status}`)
  return data
}

function save(t, prevRefresh) {
  const s = {
    idToken: t.id_token,
    accessToken: t.access_token,
    refreshToken: t.refresh_token || prevRefresh,
    expiresAt: Date.now() + (t.expires_in || 3600) * 1000,
  }
  store.set(KEY, s)
  return s
}

// 로그인 화면에서 돌아왔을 때 (?code=...&state=...) 토큰으로 바꾼다. 해당 없으면 null
export async function handleRedirect() {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('code')
  const err = url.searchParams.get('error')
  if (!code && !err) return null
  const p = store.get(PKCE)
  store.del(PKCE)
  window.history.replaceState(null, '', `${url.pathname}${p?.back || '#dashboard'}`)
  if (err) throw new Error(url.searchParams.get('error_description') || err)
  if (!p || p.state !== url.searchParams.get('state')) throw new Error('로그인 요청이 맞지 않아요. 다시 로그인해 주세요.')
  return save(await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: p.verifier }))
}

// API 호출용 토큰. 만료 1분 전이면 refresh token 으로 새로 받는다. 없으면 null
let refreshing = null
export async function getAccessToken() {
  const s = store.get(KEY)
  if (!s) return null
  if (Date.now() < s.expiresAt - 60e3) return s.accessToken
  if (!s.refreshToken) return null
  if (!refreshing) {
    refreshing = tokenRequest({ grant_type: 'refresh_token', refresh_token: s.refreshToken })
      .then((t) => save(t, s.refreshToken).accessToken)
      .catch(() => {
        store.del(KEY)
        return null
      })
      .finally(() => {
        refreshing = null
      })
  }
  return refreshing
}

// 지금 로그인한 사람: 이메일, 그룹, 역할(ADMIN / VIEW / NONE)
export function currentUser() {
  const s = store.get(KEY)
  if (!s) return null
  const c = decodeJwt(s.idToken)
  const groups = Array.isArray(c['cognito:groups']) ? c['cognito:groups'] : []
  return {
    email: c.email || c['cognito:username'] || '',
    groups,
    role: groups.includes('ADMIN') ? 'ADMIN' : groups.includes('VIEW') ? 'VIEW' : 'NONE',
  }
}

export function clearSession() {
  store.del(KEY)
}

export function logout() {
  store.del(KEY)
  const q = new URLSearchParams({ client_id: CLIENT_ID, logout_uri: REDIRECT })
  window.location.assign(`${DOMAIN}/logout?${q}`)
}
