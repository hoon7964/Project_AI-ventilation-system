import { useCallback, useEffect, useRef, useState } from 'react'
import { API_URL, DEVICE_ID, getHistory, getLatest, getSettings, setUnauthorizedHandler } from './api.js'
import { AUTH_ENABLED, currentUser, getAccessToken, handleRedirect, logout } from './auth.js'
import { buildEvents, fmtDateLong, fmtAgo, normalizeTelemetry } from './format.js'
import Icon from './Icon.jsx'
import { Toast } from './ui.jsx'
import Dashboard from './pages/Dashboard.jsx'
import History from './pages/History.jsx'
import Settings from './pages/Settings.jsx'
import LoginScreen from './components/Login.jsx'

const LATEST_EVERY_MS = 5000 // SAD: 화면 15초 이내
const SETTINGS_EVERY_MS = 30000
const EVENTS_EVERY_MS = 30000
const SPARK_EVERY_MS = 15000

const ROLE_LABEL = { ADMIN: '관리자', VIEW: '조회 전용', NONE: '권한 없음' }

const NAV = [
  ['dashboard', 'layout-dashboard', '대시보드'],
  ['history', 'chart-no-axes-combined', '측정 이력'],
  ['settings', 'settings-2', '장치 설정'],
]
const HEAD = {
  dashboard: ['실내 공기, 한눈에.', '지금의 공기부터 다음 환기까지, 열어조가 함께 살펴볼게요.'],
  history: ['공기의 변화를 기록해요.', '측정값과 환기 기록을 비교하며 흐름을 확인하세요.'],
  settings: ['우리 모형에 맞게 설정해요.', '환기 기준과 자동 환기를 실험 환경에 맞게 조정하세요.'],
}
const pageFromHash = () => {
  const p = window.location.hash.slice(1)
  return NAV.some(([id]) => id === p) ? p : 'dashboard'
}

export default function App() {
  const [page, setPage] = useState(pageFromHash)
  const [navOpen, setNavOpen] = useState(false)
  const [latest, setLatest] = useState(null)
  const [settings, setSettings] = useState(null)
  const [events, setEvents] = useState([])
  const [spark, setSpark] = useState([])
  const [error, setError] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  // D. 로그인 상태: checking → signed-in / signed-out. .env 에 Cognito 설정이 없으면 disabled (로그인 없이)
  const [auth, setAuth] = useState(() => ({ status: AUTH_ENABLED ? 'checking' : 'disabled', user: null, error: null }))
  const ready = auth.status === 'signed-in' || auth.status === 'disabled'

  useEffect(() => {
    if (!AUTH_ENABLED) return
    setUnauthorizedHandler(() =>
      setAuth((a) => (a.status === 'signed-in' ? { status: 'signed-out', user: null, error: '로그인이 만료됐어요. 다시 로그인해 주세요.' } : a)),
    )
    ;(async () => {
      try {
        await handleRedirect()
      } catch (e) {
        setAuth({ status: 'signed-out', user: null, error: `로그인하지 못했어요: ${e.message}` })
        return
      }
      const token = await getAccessToken()
      setAuth(token ? { status: 'signed-in', user: currentUser(), error: null } : { status: 'signed-out', user: null, error: null })
    })()
  }, [])

  const notify = useCallback((text, tone = 'ok') => {
    clearTimeout(toastTimer.current)
    setToast({ text, tone })
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }, [])

  const loadLatest = useCallback(async () => {
    if (document.hidden) return
    try {
      const d = await getLatest()
      setLatest(d && { ...d, telemetry: normalizeTelemetry(d.telemetry) })
      setError(null)
    } catch (e) {
      setError(`최신값을 받지 못했어요 (${e.message})`)
    }
  }, [])

  const loadSettings = useCallback(async () => {
    try {
      setSettings(await getSettings())
    } catch (e) {
      setError(`설정을 받지 못했어요 (${e.message})`)
    }
  }, [])

  const loadEvents = useCallback(async () => {
    if (document.hidden) return
    const to = new Date()
    const from = new Date(to.getTime() - 24 * 3600e3)
    try {
      const [acts, recs] = await Promise.all([
        getHistory('actuator', from.toISOString(), to.toISOString(), 2),
        getHistory('recommendations', from.toISOString(), to.toISOString(), 2),
      ])
      setEvents(buildEvents(acts, recs))
    } catch {
      /* 기록은 실패해도 화면은 계속 */
    }
  }, [])

  // 카드 안의 작은 추세선용 (최근 1시간)
  const loadSpark = useCallback(async () => {
    if (document.hidden) return
    const to = new Date()
    const from = new Date(to.getTime() - 3600e3)
    try {
      setSpark((await getHistory('readings', from.toISOString(), to.toISOString(), 1)).map(normalizeTelemetry))
    } catch {
      /* 무시 */
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    loadLatest()
    loadSettings()
    loadEvents()
    loadSpark()
    const timers = [
      setInterval(loadLatest, LATEST_EVERY_MS),
      setInterval(loadSettings, SETTINGS_EVERY_MS),
      setInterval(loadEvents, EVENTS_EVERY_MS),
      setInterval(loadSpark, SPARK_EVERY_MS),
      setInterval(() => setNow(Date.now()), 1000),
    ]
    const onVisible = () => !document.hidden && loadLatest()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      timers.forEach(clearInterval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ready, loadLatest, loadSettings, loadEvents, loadSpark])

  useEffect(() => {
    const onHash = () => setPage(pageFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const go = useCallback((p) => {
    window.location.hash = p
    setPage(p)
    setNavOpen(false)
    window.scrollTo(0, 0)
  }, [])

  const refreshAll = useCallback(() => {
    loadLatest()
    loadSettings()
    loadEvents()
  }, [loadLatest, loadSettings, loadEvents])

  const status = latest?.status
  const online = Boolean(status?.online)
  const lastSeen = status?.last_seen_ts ?? latest?.last_seen_ts ?? status?.last_heartbeat_ts
  const role = auth.status === 'disabled' ? 'ADMIN' : auth.user?.role || 'NONE'
  const canControl = role === 'ADMIN'
  const userName = auth.user?.email || '열어조 팀'
  const initial = (auth.user?.email || '열').slice(0, 1).toUpperCase()
  const ctx = { latest, settings, events, spark, now, online, lastSeen, canControl, notify, refreshAll, go, loadSettings, loadLatest }

  const [title, sub] = HEAD[page]
  const navLabel = NAV.find(([id]) => id === page)?.[2]

  // 브라우저 탭 제목: 페이지 이름 + 오프라인 표시
  useEffect(() => {
    document.title = `${latest && !online ? '● 오프라인 · ' : ''}${navLabel} · 열어조 환기 대시보드`
  }, [navLabel, latest, online])

  if (!ready) return <LoginScreen status={auth.status} error={auth.error} />

  return (
    <div className="app-shell">
      {navOpen && <button className="sidebar-scrim" aria-label="메뉴 닫기" onClick={() => setNavOpen(false)} />}
      <aside className={`sidebar ${navOpen ? 'mobile-open' : ''}`}>
        <a className="brand" href="#dashboard" onClick={(e) => (e.preventDefault(), go('dashboard'))}>
          <span className="brand-icon">
            <Icon name="wind" size={25} />
          </span>
          <div>
            <strong>
              열어조<span className="brand-dot">.</span>
            </strong>
            <small>더 나은 공기의 시작</small>
          </div>
        </a>
        <div className="workspace-tag">
          <span className="workspace-icon">
            <Icon name="flask-conical" size={17} />
          </span>
          <div>
            열어조 실험실<small>클라우드 AIoT 프로젝트</small>
          </div>
          <span className="badge gray">LAB</span>
        </div>
        <span className="nav-heading">WORKSPACE</span>
        <nav aria-label="주 메뉴">
          {NAV.map(([id, ic, label]) => (
            <button
              key={id}
              className={`nav-item ${page === id ? 'active' : ''}`}
              aria-current={page === id ? 'page' : undefined}
              onClick={() => go(id)}
            >
              <Icon name={ic} size={19} />
              {label}
              {page === id && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="air-note">
            <div className="air-note-icon">
              <Icon name="leaf" size={22} />
            </div>
            <strong>작은 환기, 좋은 변화</strong>
            <p>
              공기를 확인하는 습관으로
              <br />더 쾌적한 순간을 만들어요.
            </p>
            <span>AI 기반 환기 시점 추천</span>
          </div>
          <div className="profile">
            <span className="avatar">{initial}</span>
            <div>
              <strong title={userName}>{userName}</strong>
              <small>{auth.status === 'disabled' ? '로그인 설정 전' : ROLE_LABEL[role]}</small>
            </div>
            {auth.status === 'signed-in' ? (
              <button className="icon-button logout-button" onClick={logout} aria-label="로그아웃" title="로그아웃">
                <Icon name="arrow-up-right" size={17} />
              </button>
            ) : (
              <Icon name="shield-check" size={17} />
            )}
          </div>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button className="icon-button mobile-menu" aria-label="메뉴 열기" onClick={() => setNavOpen(true)}>
              <Icon name="menu" size={22} />
            </button>
            <span>워크스페이스</span>
            <Icon name="chevron-right" size={14} />
            <strong>{navLabel}</strong>
          </div>
          <div className="topbar-actions">
            <span className="topbar-date">{fmtDateLong(now)}</span>
            <span className="top-avatar" title={`${userName} · ${ROLE_LABEL[role]}`}>
              {initial}
            </span>
          </div>
        </header>

        <main id="main">
          <div className="page-heading">
            <div>
              <div className="page-kicker">BREATHE BETTER, LIVE BETTER</div>
              <h1>{title}</h1>
              <p>{sub}</p>
            </div>
            <button className="device-select" onClick={() => go('settings')}>
              <span className={`device-dot ${online ? '' : 'offline'}`} />
              <div>
                <small>현재 디바이스 · {latest ? (online ? '온라인' : '오프라인') : '확인 중'}</small>
                <strong>{DEVICE_ID}</strong>
              </div>
              <Icon name="chevron-down" size={16} />
            </button>
          </div>

          {!API_URL && (
            <div className="state-warning">
              <Icon name="triangle-alert" />
              dashboard/.env 에 VITE_API_URL 을 넣고 npm run dev 를 다시 실행해 주세요.
            </div>
          )}
          {!AUTH_ENABLED && (
            <div className="state-warning">
              <Icon name="triangle-alert" />
              로그인 설정이 없어요. dashboard/.env 에 VITE_COGNITO_DOMAIN, VITE_COGNITO_CLIENT_ID 를 넣어 주세요.
            </div>
          )}
          {auth.status === 'signed-in' && role === 'NONE' && (
            <div className="state-warning">
              <Icon name="triangle-alert" />
              이 계정은 아직 그룹(ADMIN/VIEW)이 없어요. 관리자에게 그룹 추가를 요청해 주세요.
            </div>
          )}
          {error && (
            <div className="state-warning">
              <Icon name="triangle-alert" />
              {error}
            </div>
          )}

          {page === 'dashboard' && <Dashboard {...ctx} />}
          {page === 'history' && <History {...ctx} />}
          {page === 'settings' && <Settings {...ctx} />}

          <footer>
            <span>
              <Icon name="wind" size={13} />
              열어조 · AI 기반 실내 환기 시점 추천 시스템
            </span>
            <span>
              마지막 연결 {lastSeen ? fmtAgo(lastSeen, now) : '-'} <i /> 시간은 모두 KST <i /> UI v1.9
            </span>
          </footer>
        </main>
      </div>
      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
