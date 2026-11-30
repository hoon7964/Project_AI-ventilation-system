import { useState } from 'react'
import Icon from '../Icon.jsx'
import { Badge } from '../ui.jsx'
import { crossingSec, fallingSec, fmtAgo, fmtDuration, fmtHM, fmtNum } from '../format.js'
import Co2Chart, { ChartLegend } from './Co2Chart.jsx'

const RANGES = { '30분': 30 * 60e3, '1시간': 60 * 60e3 }
const PRED_STALE_SEC = 150 // 예측은 1분마다 -> 2분 30초 넘으면 '지난 예측'

const STATUS = {
  READY: { tone: 'green', text: 'AI 예측 중' },
  OUT_OF_RANGE: { tone: 'amber', text: '학습 범위 밖 · 참고용' },
  WARMING: { tone: 'gray', text: '예측 준비 중' },
  STALE: { tone: 'gray', text: '예측 멈춤' },
  UNAVAILABLE: { tone: 'gray', text: '예측 불가' },
  NONE: { tone: 'gray', text: '예측 데이터 없음' },
}

function closedSummary(p, now, threshold, startPpm) {
  if (!p.closed.length) return { main: '—', sub: '예측을 기다리고 있어요' }
  // 모델이 계산한 도달 시간이 없으면, 예측 점들로 화면의 환기 기준 도달 시각을 계산
  const fromModel = Number.isFinite(p.thresholdEta) || p.thresholdEta === 0
  const eta = fromModel ? p.thresholdEta : crossingSec(startPpm, p.closed, threshold)
  const label = fromModel ? '기준' : `기준(${fmtNum(threshold)}ppm)`
  if (eta === 0) return { main: `이미 ${label} 이상`, sub: '지금 환기가 필요한 상태예요' }
  if (Number.isFinite(eta)) {
    const at = p.baseTs + eta * 1000
    const left = Math.max(0, Math.round((at - now) / 60000))
    return { main: left <= 0 ? `곧 ${label} 도달` : `약 ${left}분 뒤 ${label} 도달`, sub: `예상 시각 ${fmtHM(at)}` }
  }
  const last = p.closed[p.closed.length - 1]
  return { main: `${Math.round(last.min)}분 안에는 괜찮아요`, sub: `닫아 두어도 ${label}을 넘지 않을 것으로 예측해요` }
}

function openSummary(p, target, startPpm) {
  if (!p.open.length) return { main: '—', sub: '열었을 때 예측이 없어요' }
  const t = fmtNum(target)
  if (p.targetStatus === 'ALREADY_AT_TARGET') return { main: '이미 목표 이하', sub: '지금은 열 필요가 없어요' }
  // 모델이 계산한 시간이 없으면 열었을 때 예측 점으로 직접 계산
  const eta = Number.isFinite(p.targetEta) ? p.targetEta : p.targetStatus ? null : fallingSec(startPpm, p.open, target)
  if (eta === 0) return { main: '이미 목표 이하', sub: '지금은 열 필요가 없어요' }
  if (Number.isFinite(eta)) return { main: `약 ${fmtDuration(Math.ceil(eta))} 열면 충분`, sub: `목표 농도(${t}ppm)까지 내려가요` }
  const last = p.open[p.open.length - 1]
  return { main: '목표까지 어려움', sub: `열 수 있는 시간(${fmtDuration(last.sec)}) 안에 ${t}ppm 아래로 내려가지 않을 수 있어요` }
}

export default function PredictionPanel({ prediction: p, readings, telemetry, threshold, target = 800, now }) {
  const [range, setRange] = useState('30분')
  const [showOpen, setShowOpen] = useState(true)
  const st = STATUS[p.status] || STATUS.NONE
  const age = Number.isFinite(p.ts) ? (now - p.ts) / 1000 : null
  const stale = age !== null && age > PRED_STALE_SEC
  const hasCurve = p.closed.length > 0
  const canOpen = p.open.length > 0
  const measuredModel = p.trainingSource === 'MEASURED'
  const co2 = Number(telemetry?.co2_ppm)
  const band = p.closed.some((x) => Number.isFinite(x.lo))
  const start = Number.isFinite(p.observedCo2) ? p.observedCo2 : co2
  const cs = closedSummary(p, now, threshold, start)
  const os = openSummary(p, target, start)

  return (
    <section className="panel trend-panel">
      <div className="panel-head">
        <h2>CO₂ 변화와 AI 예측</h2>
        <div className="segmented">
          {Object.keys(RANGES).map((k) => (
            <button key={k} className={range === k ? 'selected' : ''} onClick={() => setRange(k)}>
              {k}
            </button>
          ))}
        </div>
      </div>

      <div className="pred-meta">
        <Badge tone={stale ? 'gray' : st.tone} dot>
          {stale ? '지난 예측' : st.text}
          {p.status === 'WARMING' && Number.isFinite(p.historyCount) ? ` ${p.historyCount}/31` : ''}
        </Badge>
        {p.trainingSource && (
          <span className={`pred-chip ${measuredModel ? 'ok' : ''}`} title="모델이 배운 데이터">
            <Icon name={measuredModel ? 'shield-check' : 'info'} size={13} />
            {measuredModel ? '실측 데이터로 학습' : '합성 데이터로 학습 · 판단에는 미사용'}
          </span>
        )}
        {p.modelVersion && <span className="pred-chip mono">{p.modelVersion}</span>}
        {age !== null && <span className="pred-age">{fmtAgo(p.ts, now)} 계산</span>}
        {canOpen && (
          <button className={`pred-toggle ${showOpen ? 'on' : ''}`} onClick={() => setShowOpen((v) => !v)} aria-pressed={showOpen}>
            <Icon name="door-open" size={14} />
            지금 열면
          </button>
        )}
      </div>

      <ChartLegend prediction={hasCurve} band={hasCurve && band} open={canOpen && showOpen} />
      <Co2Chart
        readings={readings}
        latestTelemetry={telemetry}
        prediction={hasCurve ? p : null}
        showOpen={showOpen}
        threshold={threshold}
        target={target}
        rangeMs={RANGES[range]}
        height={230}
      />

      {hasCurve ? (
        <>
          <div className={`ai-insights ${canOpen ? '' : 'single'}`}>
            <div className="ai-insight closed">
              <span className="ai-insight-icon">
                <Icon name="door-closed" size={17} />
              </span>
              <div>
                <small>창문을 닫아 두면</small>
                <strong>{cs.main}</strong>
                <p>{cs.sub}</p>
              </div>
            </div>
            {canOpen && (
              <div className="ai-insight open">
                <span className="ai-insight-icon">
                  <Icon name="door-open" size={17} />
                </span>
                <div>
                  <small>지금 창문을 열면</small>
                  <strong>{os.main}</strong>
                  <p>{os.sub}</p>
                </div>
              </div>
            )}
          </div>
          <div className="forecast-row">
            {[5, 10, 15].map((m) => {
              const x = p.closed.find((f) => Math.round(f.min) === m)
              return (
                <div key={m}>
                  <span>{m}분 후</span>
                  <strong>
                    {x ? fmtNum(x.ppm) : '—'}
                    <small>ppm</small>
                  </strong>
                  {x && Number.isFinite(co2) && <Icon name={x.ppm >= co2 ? 'arrow-up-right' : 'arrow-right'} size={16} />}
                  {x && Number.isFinite(x.lo) && (
                    <em className="range" title="검증 오차 90% 범위">
                      {fmtNum(x.lo)}~{fmtNum(x.hi)}
                    </em>
                  )}
                </div>
              )
            })}
          </div>
          <p className="pred-note">
            {band ? '예측 범위는 검증 오차의 90% 구간이에요(보장된 값은 아니에요). ' : ''}창문을 닫아 두고 바깥 공기가 그대로라고 가정한 예측이에요.
            {Number.isFinite(p.inferenceMs) ? ` · 계산 ${fmtNum(p.inferenceMs, 1)}ms` : ''}
          </p>
        </>
      ) : (
        <div className="pred-empty">
          <Icon name="sparkles" size={20} />
          <div>
            <strong>
              {p.status === 'WARMING'
                ? '예측을 준비하고 있어요'
                : p.status === 'NONE'
                  ? '아직 받은 AI 예측이 없어요'
                  : '지금은 예측을 계산하지 못했어요'}
            </strong>
            <p>
              {p.status === 'WARMING'
                ? `파이가 측정값을 5분(31개) 모으면 예측이 시작돼요${Number.isFinite(p.historyCount) ? ` · 지금 ${p.historyCount}개` : ''}.`
                : p.status === 'NONE'
                  ? '파이가 prediction 메시지를 보내면 1분마다 여기에 표시돼요.'
                  : p.reasons.length
                    ? `이유: ${p.reasons.join(', ')}`
                    : '센서 값이나 연결 상태를 확인해 주세요.'}
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
