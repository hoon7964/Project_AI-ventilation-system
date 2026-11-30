import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { Badge, Toggle } from '../ui.jsx'
import { getCommand, postActuator, putSettings } from '../api.js'
import { crossingSec, fallingSec, fmtAgo, fmtDuration, fmtHM, fmtNum, pmGrade, RESULT_TEXT, WARNING_TEXT } from '../format.js'

// ───────── AI 환기 추천 (SAD 형식·팀 모델 형식 모두 normalizeRec 으로 맞춘 값) ─────────
function viewRec(r, online, now) {
  if (!r) {
    return { tone: 'green', badge: '추천 대기', title: '아직 받은 추천이 없어요', desc: '파이가 환기 시점을 판단하면 여기에 표시돼요.' }
  }
  if (!online) {
    return { tone: 'gray', badge: '연결 대기', title: '장치의 연결을 기다리고 있어요', desc: `마지막으로 받은 추천이에요. ${r.text}` }
  }
  const start = r.start
  const end = Number.isFinite(start) && r.durationSec ? start + Number(r.durationSec) * 1000 : NaN
  switch (r.kind) {
    case 'SCHEDULED': {
      const mins = Number.isFinite(start) ? Math.max(1, Math.ceil((start - now) / 60000)) : null
      if (Number.isFinite(start) && start <= now) {
        return { tone: 'blue', badge: 'AI 예약', title: '지금, 공기를 바꿀 시간이에요', desc: 'AI가 예측한 시점이 되었어요. 열 때 환기 시간을 다시 계산해요.' }
      }
      return { tone: 'blue', badge: 'AI 예약', title: `${mins ?? '잠시'}분 후, 환기를 시작해요`, desc: `${r.text}. 기준을 넘기 1분 전에 미리 열어요.` }
    }
    case 'KEEP_OPEN':
      return {
        tone: 'blue',
        badge: '환기 중',
        title: r.remainingSec ? `환기 중 · ${fmtDuration(r.remainingSec)} 남았어요` : '환기하고 있어요',
        desc: `${r.text}.`,
      }
    case 'CLOSE':
      return { tone: 'gray', badge: '닫기', title: '창문을 닫을 때예요', desc: `${r.text}.` }
    case 'HOLD':
      if (/PM|PRECIP|STALE|COOLDOWN/.test(r.code)) {
        return { tone: 'amber', badge: '환기 보류', title: '지금은 환기를 잠시 미뤄요', desc: `${r.text}.` }
      }
      if (/INVALID|ORDER|READING/.test(r.code)) {
        return { tone: 'gray', badge: '확인 중', title: '센서 값을 확인하고 있어요', desc: `${r.text}.` }
      }
      return { tone: 'green', badge: '쾌적해요', title: '지금은 좋은 공기를 유지해요', desc: `${r.text}.` }
    default: {
      // OPEN
      if (Number.isFinite(end) && now > end + 60e3) {
        return { tone: 'gray', badge: '지난 추천', title: '최근 추천한 환기 시간이 지났어요', desc: `${r.text}. 새 추천이 오면 바로 바뀌어요.` }
      }
      if (r.code === 'PM_BAD_SPLIT' || r.code === 'SPLIT_VENTILATION') {
        return { tone: 'blue', badge: '나눠서 환기', title: '짧게 나누어 환기해 주세요', desc: `${r.text}.` }
      }
      if (Number.isFinite(start) && start > now + 30e3) {
        return { tone: 'blue', badge: '미리 준비해요', title: `${Math.ceil((start - now) / 60000)}분 후, 환기를 시작해요`, desc: `${r.text}.` }
      }
      const urgent = /OVERRIDE|PROTECTION|2000/.test(r.code)
      return { tone: urgent ? 'amber' : 'blue', badge: urgent ? '바로 환기' : '지금 환기', title: '지금, 공기를 바꿀 시간이에요', desc: `${r.text}.` }
    }
  }
}

function WindowArt() {
  return (
    <svg className="hero-art" viewBox="0 0 260 220" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="glass" x1="40" y1="20" x2="200" y2="200" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff" stopOpacity=".95" />
          <stop offset="1" stopColor="#d1e6ff" stopOpacity=".5" />
        </linearGradient>
      </defs>
      <ellipse cx="139" cy="202" rx="83" ry="9" fill="#2772df" opacity=".06" />
      <path d="M56 35 178 21 201 37v153L76 204l-20-16Z" fill="#e5effd" stroke="#adc9ef" strokeWidth="2" />
      <path d="m76 51 125-14v153L76 204Z" fill="url(#glass)" stroke="#94b9ed" strokeWidth="2" />
      <path d="m87 62 102-11v128L87 191Z" stroke="#bfd3ee" strokeWidth="5" />
      <path d="m138 56 1 128m-51-60 100-11" stroke="#bfd3ee" strokeWidth="4" />
      <path d="m139 56 48 14v111l-48 3Z" fill="#fff" fillOpacity=".85" stroke="#83afe9" strokeWidth="2" />
      <path d="m148 68 30 9v94l-30 2Z" fill="#e5f2ff" />
      <path d="M161 121v14" stroke="#78a2d9" strokeWidth="3" strokeLinecap="round" />
      <g stroke="#6a9ef4" strokeWidth="3" strokeLinecap="round">
        <path d="M29 102h62c20 0 20-25 3-25-8 0-11 4-12 8" />
        <path d="M17 117h102c17 0 19 25 2 25-8 0-11-4-12-8" />
        <path d="M37 132h42" />
      </g>
      <path d="m57 35 19 16m102-30 23 16M56 188l20 16" stroke="#adc9ef" strokeWidth="2" />
      <circle cx="218" cy="76" r="5" fill="#b6d0f6" />
      <circle cx="39" cy="167" r="3" fill="#91b8f4" />
      <path d="m216 144 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill="#82b0f4" />
    </svg>
  )
}

// 파이는 '지금은 괜찮다(HOLD)' 인데 AI 예측은 곧 기준을 넘는다고 할 때, 카드에 참고값으로 보여 준다
function aiHint(r, v, online, prediction, threshold, target, co2, now) {
  if (!online || !prediction?.closed?.length) return null
  const calmHold = !r || (r.kind === 'HOLD' && v.tone === 'green')
  if (!calmHold) return null
  const start = Number.isFinite(prediction.observedCo2) ? prediction.observedCo2 : co2
  const eta = Number.isFinite(prediction.thresholdEta) ? prediction.thresholdEta : crossingSec(start, prediction.closed, threshold)
  if (eta === null || !Number.isFinite(eta)) return null
  const at = prediction.baseTs + eta * 1000
  const mins = Math.max(0, Math.round((at - now) / 60000))
  const need = Number.isFinite(prediction.targetEta)
    ? prediction.targetEta
    : prediction.open?.length
      ? fallingSec(Math.max(start, threshold), prediction.open, target)
      : null
  return { mins, at, need }
}

export function RecommendationCard({ rec: r, online, now, prediction, telemetry, threshold = 1000, target = 800 }) {
  let v = viewRec(r, online, now)
  const co2 = Number(telemetry?.co2_ppm)
  const hint = aiHint(r, v, online, prediction, threshold, target, co2, now)
  if (hint) {
    v = {
      tone: 'amber',
      badge: '곧 환기 필요 · AI 예측',
      title: hint.mins <= 0 ? 'AI는 지금 기준을 넘었다고 봐요' : `약 ${hint.mins}분 뒤 기준을 넘을 것 같아요`,
      desc: `AI는 곧 환기 기준(${fmtNum(threshold)}ppm)을 넘을 것으로 예측했어요. 다만 파이는 아직 창문을 열지 않아요.`,
    }
  }
  const start = r ? r.start : NaN
  const startText = hint
    ? hint.mins <= 0
      ? '지금'
      : `약 ${hint.mins}분 뒤`
    : !r || !Number.isFinite(start) || r.kind === 'HOLD' || r.kind === 'CLOSE'
      ? '—'
      : start > now + 30e3
        ? `${Math.ceil((start - now) / 60000)}분 후`
        : now - start < 90e3
          ? '지금'
          : fmtHM(start)
  const durText = hint
    ? Number.isFinite(hint.need) && hint.need > 0
      ? `약 ${fmtDuration(Math.ceil(hint.need))}`
      : '—'
    : r?.kind === 'KEEP_OPEN' && r.remainingSec
      ? `${fmtDuration(r.remainingSec)} 남음`
      : r?.durationSec
        ? fmtDuration(r.durationSec)
        : r?.kind === 'SCHEDULED'
          ? '열 때 계산'
          : '—'
  const p10 = prediction?.closed?.find((p) => Math.round(p.min) === 10)
  const pm = pmGrade(telemetry?.outdoor_pm25_ugm3)
  const method = r?.method === 'LEARNED_OPEN_CURVE' ? 'AI 예측으로 시간 계산' : r?.method === 'PHYSICS_FALLBACK' ? '물리식으로 시간 계산' : null
  return (
    <section className={`recommendation rec-${v.tone}`}>
      <div className="rec-top">
        <span>
          <Icon name="sparkles" />
          AI 환기 추천
        </span>
        <Badge tone={v.tone}>{v.badge}</Badge>
      </div>
      <div className="rec-body">
        <div>
          <h2>{v.title}</h2>
          <p>{v.desc}</p>
          <div className="recommend-numbers">
            <div>
              <small>
                {hint ? 'AI 예상 기준 도달' : '권장 시작'}
                {hint && <em className="ref-tag">참고</em>}
              </small>
              <strong>{startText}</strong>
            </div>
            <span />
            <div>
              <small>
                {hint ? '열면 필요한 시간' : '권장 환기 시간'}
                {hint && <em className="ref-tag">참고</em>}
              </small>
              <strong>{durText}</strong>
            </div>
          </div>
          {(method || r?.targetMayNotBeReached || r?.warnings?.length > 0) && (
            <div className="rec-method">
              {method && (
                <span>
                  <Icon name={r.method === 'LEARNED_OPEN_CURVE' ? 'sparkles' : 'sliders-horizontal'} size={13} />
                  {method}
                </span>
              )}
              {r?.warnings?.map((w) => (
                <span key={w} className="note">
                  <Icon name="info" size={13} />
                  {WARNING_TEXT[w] || w}
                </span>
              ))}
              {r?.targetMayNotBeReached && (
                <span className="warn">
                  <Icon name="triangle-alert" size={13} />
                  최대 시간 안에 목표에 못 미칠 수 있어요
                </span>
              )}
            </div>
          )}
        </div>
        <WindowArt />
      </div>
      <div className="rec-reasons">
        <span>
          <Icon name="circle-dot" size={14} />
          {p10 ? `+10분 CO₂ ${fmtNum(p10.ppm)} ppm 예상` : '예측 대기 중'}
        </span>
        <span>
          <Icon name="leaf" size={14} />
          바깥 공기 {pm.label}
        </span>
        <span className="rec-age">
          <Icon name="clock-3" size={14} />
          {r?.ts ? `${fmtAgo(r.ts, now)} 받음` : '-'}
        </span>
      </div>
    </section>
  )
}

// ───────── 환기 창문 (모터 상태 + 수동 열기/닫기 + 자동 환기) ─────────
const NO_RESPONSE_MS = 30000 // SAD 4.2: 30초 전에는 '응답 없음' 을 띄우지 않는다
const DURATIONS = [30, 60, 120, 180, 300, 600]

export function WindowPanel({ actuator, online, settings, canControl, recDuration, outdoorPm, now, notify, onChanged }) {
  const [cmd, setCmd] = useState({ phase: 'idle' })
  const [dur, setDur] = useState(60)
  const sentAt = useRef(0)
  const touched = useRef(false)

  // 추천 시간이 있으면 기본값으로 (사용자가 바꾸기 전까지)
  useEffect(() => {
    if (!touched.current && recDuration) {
      const n = Number(recDuration)
      setDur(DURATIONS.includes(n) ? n : 60)
    }
  }, [recDuration])

  async function send(action) {
    setCmd({ phase: 'pending', action, cmdId: null })
    sentAt.current = Date.now()
    try {
      const r = await postActuator(action, dur)
      setCmd({ phase: 'pending', action, cmdId: r.cmd_id })
    } catch (e) {
      setCmd({ phase: 'error', action, message: e.message })
      notify(`명령을 보내지 못했어요: ${e.message}`, 'error')
    }
  }

  useEffect(() => {
    if (cmd.phase !== 'pending' || !cmd.cmdId) return
    let stop = false
    const tick = async () => {
      try {
        const r = await getCommand(cmd.cmdId)
        if (stop) return
        if (r.status === 'DONE') {
          const sec = ((Date.now() - sentAt.current) / 1000).toFixed(1)
          setCmd((c) => ({ ...c, phase: 'done', result: r.result, state: r.state }))
          notify(r.result === 'OK' ? `창문이 ${r.state === 'OPEN' ? '열렸어요' : '닫혔어요'} (${sec}초)` : `장치가 명령을 처리하지 않았어요: ${RESULT_TEXT[r.result] || r.result}`, r.result === 'OK' ? 'ok' : 'error')
          onChanged?.()
          return
        }
      } catch {
        /* 다음 tick 에 다시 */
      }
      if (!stop && Date.now() - sentAt.current >= NO_RESPONSE_MS) {
        setCmd((c) => ({ ...c, phase: 'timeout' }))
        notify('30초 동안 장치 응답이 없어요. 연결을 확인해 주세요.', 'error')
      }
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [cmd.phase, cmd.cmdId, notify, onChanged])

  async function toggleAuto(next) {
    try {
      await putSettings({ auto_actuate: next })
      notify(`자동 환기를 ${next ? '켰어요' : '껐어요'}. 파이가 다음 동기화 때 반영해요.`)
      onChanged?.()
    } catch (e) {
      notify(`자동 환기 설정 실패: ${e.message}`, 'error')
    }
  }

  const pending = cmd.phase === 'pending'
  const state = pending ? 'PENDING' : actuator?.state || 'UNKNOWN'
  const stateLabel = { OPEN: '열림', CLOSED: '닫힘', ERROR: '오류', PENDING: '확인 중', UNKNOWN: '기록 없음' }[state] || state
  const stateTone = state === 'OPEN' ? 'blue' : state === 'ERROR' ? 'red' : state === 'PENDING' ? 'amber' : 'gray'
  const auto = Boolean(settings?.effective?.auto_actuate ?? true)
  const disabled = !canControl || !online || pending
  const openFor = actuator?.state === 'OPEN' && actuator?.ts ? fmtAgo(actuator.ts, now).replace(' 전', '') : null

  let summary = '다음 환기를 기다리고 있어요'
  if (pending) summary = `장치의 응답을 기다려요 (${Math.floor((now - sentAt.current) / 1000)}초)`
  else if (state === 'OPEN') summary = '신선한 공기가 들어와요'
  else if (state === 'ERROR') summary = '모터 상태를 확인해 주세요'

  let caption = '열림 시간은 파이가 최대 10분으로 제한해요.'
  let captionClass = ''
  if (Number(outdoorPm) >= 76) {
    caption = '바깥 미세먼지가 매우 나빠요. 열기 명령은 파이가 거부할 수 있어요.'
    captionClass = 'caption-warn'
  }
  if (!canControl) caption = '조회 권한에서는 제어할 수 없어요.'
  else if (!online) caption = '장치가 오프라인이라 제어할 수 없어요.'
  else if (cmd.phase === 'timeout') caption = '응답 없음 (30초). 파이 연결을 확인해 주세요.'
  else if (cmd.phase === 'error') caption = `보내지 못했어요: ${cmd.message}`

  return (
    <section className="panel window-panel">
      <div className="panel-head">
        <h2>환기 창문</h2>
        <Badge tone={stateTone} dot>
          {stateLabel}
        </Badge>
      </div>
      <div className="window-summary">
        <span className={`window-mini ${state === 'OPEN' ? 'is-open' : ''}`}>
          <Icon name={state === 'OPEN' ? 'door-open' : 'door-closed'} size={42} />
        </span>
        <div>
          <strong>{summary}</strong>
          <small>
            {actuator
              ? `${{ AUTO: '자동', MANUAL: '수동', SAFETY: '안전' }[actuator.trigger] || actuator.trigger} · ${openFor ? `열린 지 ${openFor}` : fmtAgo(actuator.ts, now)}`
              : '아직 모터 기록이 없어요'}
          </small>
        </div>
      </div>
      <div className="auto-mode">
        <div>
          <span>자동 환기</span>
          <small>{auto ? '추천 시점에 맞춰 파이가 자동으로 열어요' : '버튼으로 직접 창문을 제어해요'}</small>
        </div>
        <Toggle checked={auto} label="자동 환기" disabled={!canControl || !settings} onChange={toggleAuto} />
      </div>
      <label className="duration-field">
        열림 시간
        <select
          value={dur}
          disabled={disabled}
          onChange={(e) => {
            touched.current = true
            setDur(Number(e.target.value))
          }}
        >
          {DURATIONS.map((s) => (
            <option key={s} value={s}>
              {fmtDuration(s)}
            </option>
          ))}
        </select>
      </label>
      <div className="window-buttons">
        <button className="button primary" disabled={disabled} onClick={() => send('OPEN')}>
          <Icon name="door-open" size={16} />
          열기
        </button>
        <button className="button secondary" disabled={disabled} onClick={() => send('CLOSE')}>
          <Icon name="door-closed" size={16} />
          닫기
        </button>
      </div>
      <p className={`control-caption ${cmd.phase === 'timeout' || cmd.phase === 'error' ? 'caption-alert' : captionClass}`}>{caption}</p>
    </section>
  )
}
