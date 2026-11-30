// 시간은 서버·DB 에서는 UTC, 화면에서만 KST 로 바꾼다.
const kstTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})
const kstShort = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false,
})
const kstDateTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})

const toDate = (v) => (v instanceof Date ? v : new Date(typeof v === 'number' ? v : Date.parse(v)))
const valid = (d) => d instanceof Date && !Number.isNaN(d.getTime())

export function fmtTime(v) {
  const d = toDate(v)
  return valid(d) ? kstTime.format(d) : '-'
}
export function fmtHM(v) {
  const d = toDate(v)
  return valid(d) ? kstShort.format(d) : '-'
}
export function fmtDateTime(v) {
  const d = toDate(v)
  return valid(d) ? kstDateTime.format(d) : '-'
}

// "3분 전", "15초 전"
export function fmtAgo(v, now = Date.now()) {
  const d = toDate(v)
  if (!valid(d)) return '-'
  const s = Math.round((now - d.getTime()) / 1000)
  if (s < 0) return `${-s}초 뒤`
  if (s < 60) return `${s}초 전`
  if (s < 3600) return `${Math.floor(s / 60)}분 전`
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`
  return `${Math.floor(s / 86400)}일 전`
}

export function fmtDuration(sec) {
  const n = Number(sec)
  if (!Number.isFinite(n)) return '-'
  const m = Math.floor(n / 60)
  const s = Math.round(n % 60)
  if (m === 0) return `${s}초`
  return s ? `${m}분 ${s}초` : `${m}분`
}

export function fmtNum(v, digits = 0) {
  const n = Number(v)
  if (v === null || v === undefined || !Number.isFinite(n)) return '-'
  return n.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
}

// SAD 4.2 reason_code
export const REASON_TEXT = {
  CO2_HIGH: 'CO2 농도가 높아요',
  PM_BAD_SPLIT: '바깥 미세먼지가 나빠서 짧게 나눠 환기해요',
  PM_VERY_BAD_HOLD: '바깥 미세먼지가 매우 나빠서 환기를 미뤄요',
  CO2_OVERRIDE: 'CO2가 매우 높아서 미세먼지와 상관없이 환기해요',
  UNREACHABLE: '목표 농도까지 낮추기 어려워요',
  PROTECT_OPEN: '보호 동작으로 열어요',
  // 팀원이 vent-notify(app.py)에 추가한 사유 — 알림 문구와 똑같이 맞춤
  PM_INDOOR_HIGH: '실내 미세먼지가 높아요',
  HUMIDITY_HIGH: '실내 습도가 높아요',
  TEMP_STOP: '실내 온도가 범위를 벗어났어요',
  NO_OCCUPANTS: '사람이 없어서 예측 환기를 취소했어요',
  PRE_VENTILATION_BEFORE_PRECIPITATION: '곧 비·눈 예보가 있어 미리 짧게 환기해요',
}

export const RESULT_TEXT = {
  OK: '성공',
  EXPIRED: '시간 초과로 무시됨 (30초 지난 명령)',
  DUPLICATE: '이미 처리한 명령',
  BLOCKED: '안전 규칙으로 거부됨',
}

export const STATE_TEXT = { OPEN: '열림', CLOSED: '닫힘', ERROR: '오류' }
export const TRIGGER_TEXT = { AUTO: '자동', MANUAL: '수동', SAFETY: '안전' }

// ───────── AI 예측 (팀 모델 ventilation_model.py 의 prediction) ─────────
// 파이가 보내는 모양이 정해지지 않아 아래를 모두 받는다.
//   ① 모델 forecast 를 그대로: { status, curves: { closed, open }, threshold_eta_sec, ... } + 공통 필드
//   ② update() 결과 통째로:   { prediction: { ...forecast }, recommendation, ... } + 공통 필드
//   ③ 예전 형식:              { co2_pred_ppm: [..] } / { predictions: [{horizon_min, co2_ppm}] } / { co2_5m_ppm: .. }
const HORIZONS = [5, 10, 15]

function curvePoints(curve, base) {
  if (!curve || !Array.isArray(curve.seconds) || !Array.isArray(curve.co2_ppm)) return []
  return curve.seconds
    .map((sec, i) => {
      const s = Number(sec)
      return {
        sec: s,
        min: s / 60,
        t: base + s * 1000,
        ppm: Number(curve.co2_ppm[i]),
        lo: Number(curve.lower_ppm?.[i]),
        hi: Number(curve.upper_ppm?.[i]),
      }
    })
    .filter((p) => Number.isFinite(p.sec) && Number.isFinite(p.ppm))
}

// 배열 예측: [{min, co2_ppm, lower_ppm?, upper_ppm?}] 또는 숫자 배열
function arrayPoints(arr, base, hz = HORIZONS) {
  return arr
    .map((v, i) => {
      const obj = typeof v === 'object' && v
      const secVal = obj ? v.sec ?? v.seconds : undefined
      const min = Number(obj ? v.min ?? v.horizon_min ?? (secVal != null ? secVal / 60 : hz[i]) : hz[i])
      const ppm = Number(obj ? v.co2_ppm ?? v.ppm ?? v.value : v)
      return { sec: min * 60, min, ppm, t: base + min * 60000, lo: Number(obj ? v.lower_ppm : NaN), hi: Number(obj ? v.upper_ppm : NaN) }
    })
    .filter((p) => Number.isFinite(p.ppm) && Number.isFinite(p.min))
    .sort((a, b) => a.min - b.min)
}

function legacyPoints(pred, base) {
  // 파이 팀 변환 형식: horizons: [{ min: 5, co2_ppm: 933.7 }, ...]
  const arr = pred.horizons ?? pred.co2_pred_ppm ?? pred.pred_co2_ppm ?? pred.co2_ppm_pred ?? (Array.isArray(pred.predictions) ? pred.predictions : null)
  if (Array.isArray(arr)) {
    return arrayPoints(arr, base, Array.isArray(pred.horizons_min) ? pred.horizons_min : HORIZONS)
  }
  const out = []
  for (const h of HORIZONS) {
    const re = new RegExp(`(^|[^0-9])${h}([^0-9]|$)`)
    const key = Object.keys(pred).find((k) => /co2/i.test(k) && re.test(k))
    const ppm = key ? Number(pred[key]) : NaN
    if (Number.isFinite(ppm)) out.push({ sec: h * 60, min: h, ppm, t: base + h * 60000, lo: NaN, hi: NaN })
  }
  return out
}

/**
 * 화면에서 쓰기 좋은 모양으로 바꾼다.
 * status: READY | OUT_OF_RANGE(학습 범위 밖, 참고용) | WARMING(5분 데이터 모으는 중) | STALE | UNAVAILABLE | NONE
 */
export function normalizePrediction(raw) {
  const empty = { status: 'NONE', closed: [], open: [] }
  if (!raw || typeof raw !== 'object') return empty
  const f = raw.curves || raw.status ? raw : raw.prediction && typeof raw.prediction === 'object' ? raw.prediction : raw
  const base = Date.parse(f.base_ts ?? raw.base_ts ?? raw.observed_at ?? raw.ts)
  const msgTs = Date.parse(raw.ts ?? raw.observed_at ?? f.base_ts)
  const out = {
    ...empty,
    ts: Number.isFinite(msgTs) ? msgTs : base,
    baseTs: base,
    modelVersion: f.model_version ?? raw.model_version ?? null,
    trainingSource: f.training_source ?? raw.model_training_source ?? null,
    inferenceMs: f.inference_ms ?? null,
    observedCo2: Number(f.observed_co2_ppm),
    historyCount: f.history_count ?? null,
    thresholdEta: f.threshold_eta_sec ?? null,
    targetEta: f.target_eta_sec ?? null,
    targetStatus: f.target_status ?? null,
    availableOpenSec: f.available_open_seconds ?? null,
    reasons: Array.isArray(f.reason_codes) ? f.reason_codes : [],
  }
  if (!Number.isFinite(base)) return out
  if (f.curves) {
    const c = f.curves.closed
    const o = f.curves.open
    out.closed = curvePoints(c, base)
    out.open = curvePoints(o, base)
    out.closedStatus = c?.status ?? null
    out.openStatus = o?.status ?? null
  } else {
    out.closed = legacyPoints(f, base)
    out.closedStatus = f.curve_status ?? f.closed_status ?? null
    const openArr = f.open_horizons ?? f.open_predictions
    if (Array.isArray(openArr)) out.open = arrayPoints(openArr, base)
  }
  const why = out.reasons.join(' ')
  if (out.closed.length) {
    out.status = out.closedStatus && out.closedStatus !== 'READY' ? 'OUT_OF_RANGE' : 'READY'
  } else if (/need \d+ readings|EMPTY_HISTORY|uninterrupted/i.test(why)) {
    out.status = 'WARMING'
  } else if (/STALE|FUTURE/i.test(why)) {
    out.status = 'STALE'
  } else {
    out.status = f.status === 'READY' ? 'READY' : 'UNAVAILABLE'
  }
  return out
}

// 예전 코드 호환: 닫아 두었을 때의 예측 점 [{min, ppm, t}]
export function predictionPoints(pred) {
  return normalizePrediction(pred).closed
}

// 팀 모델의 판단 이유 코드 (README '환기 판단 순서')
export const MODEL_REASON_TEXT = {
  MAXIMUM_OPEN_TIME: '최대 열림 시간(10분)이 지나 닫아요',
  TARGET_REACHED: '목표 농도(800ppm)에 도달했어요',
  PRECIPITATION: '비나 눈이 와서 창문을 열지 않아요',
  OUTDOOR_PM_VERY_HIGH: '바깥 미세먼지가 매우 나빠요',
  CO2_2000_PM_EXCEPTION: 'CO₂가 아주 높아 미세먼지가 나빠도 잠깐 열어요',
  REOPEN_COOLDOWN: '방금 닫아서 5분 동안은 다시 열지 않아요',
  PROTECTION_CO2: 'CO₂가 위험 수준이라 바로 환기해요',
  PRE_VENTILATION_BEFORE_PRECIPITATION: '곧 비·눈 예보가 있어 미리 짧게 환기해요',
  CO2_BELOW_THRESHOLD: 'CO₂가 기준보다 낮고, AI 예측도 기준을 넘지 않아요',
  MEASURED_RULE_FALLBACK: 'CO₂가 기준보다 낮아요',
  OUTDOOR_DATA_STALE: '바깥 공기 정보가 오래돼서 열지 않아요',
  SPLIT_VENTILATION: '바깥 미세먼지가 나빠 짧게(최대 2분) 열어요',
  VENTILATION_REQUIRED: '환기가 필요해요',
  PREDICTED_THRESHOLD_CROSSING: 'AI가 곧 기준을 넘을 것으로 예측했어요',
  NO_THRESHOLD_CROSSING: '예측상 기준을 넘지 않아요',
  OPEN_BUDGET_FINISHED: '정해 둔 환기 시간이 끝났어요',
  INVALID_SENSOR_INPUT: '센서 값을 확인하고 있어요',
  OUT_OF_ORDER_READING: '센서 값 순서를 확인하고 있어요',
  STALE_OR_FUTURE_READING: '센서 값이 오래돼 판단을 멈췄어요',
  NO_READING: '센서 값을 기다리고 있어요',
}

/**
 * 추천 메시지를 한 모양으로: SAD 형식(need_vent, start_ts, reason_code) 과 팀 모델 형식(action, start_at, reason_codes) 모두.
 * 반환: { kind: OPEN|SCHEDULED|KEEP_OPEN|CLOSE|HOLD, needVent, start, durationSec, remainingSec, code, text, method, ts, raw }
 */
export function normalizeRec(raw) {
  if (!raw || typeof raw !== 'object') return null
  const r = raw.recommendation && typeof raw.recommendation === 'object' && raw.recommendation.action ? { ...raw, ...raw.recommendation } : raw
  const ts = r.ts ?? r.observed_at ?? null
  if (r.action) {
    const code = (Array.isArray(r.reason_codes) ? r.reason_codes[0] : r.reason_code) || ''
    const kind = ['OPEN', 'SCHEDULED', 'KEEP_OPEN', 'CLOSE', 'HOLD'].includes(r.action) ? r.action : 'HOLD'
    return {
      kind,
      needVent: kind === 'OPEN' || kind === 'SCHEDULED' || kind === 'KEEP_OPEN',
      start: Date.parse(r.start_at ?? ts),
      durationSec: r.duration_sec ?? null,
      remainingSec: r.remaining_sec ?? null,
      code,
      text: MODEL_REASON_TEXT[code] || REASON_TEXT[code] || code,
      method: r.duration_method ?? null,
      targetMayNotBeReached: Boolean(r.target_may_not_be_reached),
      warnings: Array.isArray(r.warnings) ? r.warnings : [],
      ts,
      raw: r,
    }
  }
  const code = r.reason_code || ''
  const kind = code === 'PM_VERY_BAD_HOLD' ? 'HOLD' : r.need_vent ? 'OPEN' : 'HOLD'
  return {
    kind,
    needVent: Boolean(r.need_vent),
    start: Date.parse(r.start_ts),
    durationSec: r.duration_sec ?? null,
    remainingSec: null,
    code,
    text: REASON_TEXT[code] || MODEL_REASON_TEXT[code] || code,
    method: null,
    targetMayNotBeReached: false,
    warnings: Array.isArray(r.warnings) ? r.warnings : [],
    ts,
    raw: r,
  }
}

// 추천에 붙는 참고 경고
export const WARNING_TEXT = {
  HUMIDITY_LOW: '실내가 건조해요',
  HUMIDITY_HIGH: '실내가 습해요',
  TEMP_LOW: '실내가 추워요',
  TEMP_HIGH: '실내가 더워요',
  PM25_HIGH: '실내 미세먼지가 높아요',
}

// 열었을 때 예측에서 목표(ppm) 아래로 처음 내려가는 시각(초). 못 내려가면 null
export function fallingSec(startPpm, points, target) {
  if (!Number.isFinite(target) || !points.length) return null
  let prevS = 0
  let prev = Number.isFinite(startPpm) ? startPpm : points[0].ppm
  if (prev <= target) return 0
  for (const p of points) {
    if (p.ppm <= target) return prevS + ((prev - target) * (p.sec - prevS)) / (prev - p.ppm)
    prevS = p.sec
    prev = p.ppm
  }
  return null
}

// 예측 점들에서 기준(ppm)을 처음 넘는 시각(초)을 직선으로 이어 계산. 못 넘으면 null
export function crossingSec(startPpm, points, threshold) {
  if (!Number.isFinite(threshold) || !points.length) return null
  let prevS = 0
  let prev = Number.isFinite(startPpm) ? startPpm : points[0].ppm
  if (prev >= threshold) return 0
  for (const p of points) {
    if (p.ppm >= threshold) return prevS + ((threshold - prev) * (p.sec - prevS)) / (p.ppm - prev)
    prevS = p.sec
    prev = p.ppm
  }
  return null
}

// 팀 모델(ventilation_model.py Policy) 의 바깥 미세먼지 환기 기준, µg/m³
export const PM_VENT_OK = 35 // 이하면 보통대로 환기
export const PM_VENT_HOLD = 75 // 넘으면 환기 보류 (36~75 는 최대 2분만)

// 외부 PM2.5 등급 (팀 UI 시안 기준: 15 이하 좋음, 35 이하 보통, 75 이하 나쁨)
export function pmGrade(value) {
  const n = Number(value)
  if (value === null || value === undefined || !Number.isFinite(n)) return { label: '확인 불가', tone: 'gray' }
  if (n <= 15) return { label: '좋음', tone: 'green' }
  if (n < 36) return { label: '보통', tone: 'blue' }
  if (n < 76) return { label: '나쁨', tone: 'amber' }
  return { label: '매우 나쁨', tone: 'red' }
}

export function fmtDateLong(v = Date.now()) {
  return new Date(v).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
}

// actuator · recommendation 기록을 '최근 기록' 목록으로 합친다 (최신 순)
export function buildEvents(actuators = [], recs = []) {
  const ev = []
  for (const a of actuators) {
    ev.push({
      key: `a-${a.sk || a.ts}`,
      ts: a.ts,
      kind: a.state === 'OPEN' ? 'open' : a.state === 'CLOSED' ? 'close' : 'error',
      tone: a.result && a.result !== 'OK' ? 'amber' : a.state === 'ERROR' ? 'red' : 'green',
      title: `창문 ${STATE_TEXT[a.state] || a.state}`,
      detail: `${TRIGGER_TEXT[a.trigger] || a.trigger || '-'} · ${RESULT_TEXT[a.result] || a.result || '-'}`,
    })
  }
  for (const raw of recs) {
    const r = normalizeRec(raw)
    if (!r) continue
    const title = { OPEN: '환기 추천', SCHEDULED: '환기 예약 (AI 예측)', KEEP_OPEN: '환기 계속', CLOSE: '창문 닫기 추천', HOLD: '환기 대기' }[r.kind]
    ev.push({
      key: `r-${raw.sk || raw.ts}`,
      ts: raw.ts ?? r.ts,
      kind: 'rec',
      tone: r.kind === 'HOLD' && /PM|PRECIP|STALE/.test(r.code) ? 'amber' : 'blue',
      title,
      detail: `${r.text || '-'}${r.durationSec ? ` · ${fmtDuration(r.durationSec)}` : ''}`,
    })
  }
  return ev.sort((x, y) => Date.parse(y.ts) - Date.parse(x.ts))
}

// 측정값 이름 맞추기: 서버 약속(pm25_ugm3, occupancy)과 팀 모델(indoor_pm25_ugm3, occupancy_count) 둘 다 받기
export function normalizeTelemetry(t) {
  if (!t || typeof t !== 'object') return t
  const out = { ...t }
  out.pm25_ugm3 ??= t.indoor_pm25_ugm3
  out.occupancy ??= t.occupancy_count
  if (out.ts === undefined && t.timestamp !== undefined) {
    const n = Number(t.timestamp)
    out.ts = Number.isFinite(n) ? new Date(n * 1000).toISOString() : t.timestamp
  }
  return out
}
