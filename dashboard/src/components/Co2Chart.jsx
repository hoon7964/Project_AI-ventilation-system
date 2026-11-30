import { Chart as ChartJS, Filler, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js'
import { Line } from 'react-chartjs-2'
import { fmtHM, fmtNum, fmtTime } from '../format.js'

ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Filler)
ChartJS.defaults.font.family = "'Noto Sans KR', -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif"

// 팀 UI 시안 색
const C = {
  measured: '#4b80e4',
  measuredFill: 'rgba(73,128,230,0.06)',
  closed: '#7f9fe6', // AI: 닫아 두면
  band: 'rgba(127,159,230,0.14)', // AI 예측 범위
  open: '#3f9a7d', // AI: 지금 열면
  threshold: '#dfb67b',
  target: '#9fcbb8',
  forecastBg: '#f5f8ff',
  grid: '#edf1f6',
  tick: '#6f7f98',
}

// 예측 구간 배경 (예측 시작 ~ 끝)
const forecastShade = {
  id: 'forecastShade',
  beforeDatasetsDraw(chart, _args, opts) {
    if (!opts?.from) return
    const { ctx, chartArea, scales } = chart
    const x0 = Math.max(scales.x.getPixelForValue(opts.from), chartArea.left)
    if (x0 >= chartArea.right) return
    ctx.save()
    ctx.fillStyle = C.forecastBg
    ctx.fillRect(x0, chartArea.top, chartArea.right - x0, chartArea.bottom - chartArea.top)
    ctx.restore()
  },
}

const HIDDEN = new Set(['band-lo', 'band-hi', 'threshold', 'target'])

/**
 * readings: [{ts, co2_ppm}] (오래된 순)
 * prediction: normalizePrediction() 결과 (없으면 예측선 없이)
 * showOpen: '지금 열면' 예측선도 그릴지
 */
export default function Co2Chart({ readings, latestTelemetry, prediction, showOpen = false, threshold = 1000, target = 800, rangeMs, height = 210 }) {
  const pts = (readings || [])
    .map((r) => ({ x: Date.parse(r.ts), y: Number(r.co2_ppm) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  const t = latestTelemetry
  const tx = t ? Date.parse(t.ts) : NaN
  if (Number.isFinite(tx) && Number.isFinite(Number(t.co2_ppm)) && (!pts.length || tx > pts[pts.length - 1].x)) {
    pts.push({ x: tx, y: Number(t.co2_ppm) })
  }
  pts.sort((a, b) => a.x - b.x)

  const pr = prediction && prediction.closed?.length ? prediction : null
  const closed = pr ? pr.closed : []
  const open = pr && showOpen ? pr.open : []
  // 예측의 출발점: 모델이 계산한 시각의 CO2 (없으면 마지막 측정점)
  const origin = pr
    ? { x: pr.baseTs, y: Number.isFinite(pr.observedCo2) ? pr.observedCo2 : pts.length ? pts[pts.length - 1].y : closed[0].ppm }
    : null
  const withOrigin = (arr, key) => (origin ? [{ x: origin.x, y: origin.y }, ...arr.map((p) => ({ x: p.t, y: p[key] }))] : [])
  const hasBand = closed.some((p) => Number.isFinite(p.lo) && Number.isFinite(p.hi))

  const now = Date.now()
  const xMin = now - rangeMs
  const xMax = Math.max(now, ...closed.map((p) => p.t), ...open.map((p) => p.t)) + 30e3
  const ys = [...pts.map((p) => p.y), ...closed.map((p) => (hasBand ? p.hi : p.ppm)), ...open.map((p) => p.ppm), threshold + 200]
  const yMax = Math.ceil(Math.max(...ys.filter(Number.isFinite)) / 200) * 200
  const yMinData = Math.min(400, ...closed.map((p) => p.lo).filter(Number.isFinite), ...open.map((p) => p.ppm))
  const yMin = Math.floor(yMinData / 200) * 200

  const datasets = [
    {
      id: 'measured',
      label: '측정',
      data: pts,
      borderColor: C.measured,
      backgroundColor: C.measuredFill,
      fill: 'start',
      borderWidth: 2.4,
      pointRadius: 0,
      pointHoverRadius: 4,
      tension: 0.25,
    },
    {
      id: 'band-lo',
      label: '예측 범위 하한',
      data: hasBand ? withOrigin(closed, 'lo') : [],
      borderWidth: 0,
      pointRadius: 0,
      pointHoverRadius: 0,
      fill: false,
      tension: 0.25,
    },
    {
      id: 'band-hi',
      label: '예측 범위 상한',
      data: hasBand ? withOrigin(closed, 'hi') : [],
      borderWidth: 0,
      pointRadius: 0,
      pointHoverRadius: 0,
      backgroundColor: C.band,
      fill: '-1', // 하한과의 사이를 칠함
      tension: 0.25,
    },
    {
      id: 'closed',
      label: 'AI 예측 · 닫아 두면',
      data: withOrigin(closed, 'ppm'),
      borderColor: C.closed,
      backgroundColor: '#fff',
      borderWidth: 2.2,
      borderDash: [5, 5],
      pointRadius: (ctx) => (ctx.dataIndex === 0 ? 0 : 3.5),
      pointBorderWidth: 2,
      pointHoverRadius: 5,
      tension: 0.25,
    },
    {
      id: 'open',
      label: 'AI 예측 · 지금 열면',
      data: open.length ? withOrigin(open, 'ppm') : [],
      borderColor: C.open,
      backgroundColor: '#fff',
      borderWidth: 2.2,
      borderDash: [2, 4],
      pointRadius: (ctx) => (ctx.dataIndex === 0 ? 0 : 3),
      pointBorderWidth: 2,
      pointHoverRadius: 5,
      tension: 0.25,
    },
    {
      id: 'threshold',
      label: '환기 기준',
      data: [
        { x: xMin, y: threshold },
        { x: xMax, y: threshold },
      ],
      borderColor: C.threshold,
      borderWidth: 1.2,
      borderDash: [5, 5],
      pointRadius: 0,
      pointHoverRadius: 0,
    },
    {
      id: 'target',
      label: '목표',
      data: open.length
        ? [
            { x: xMin, y: target },
            { x: xMax, y: target },
          ]
        : [],
      borderColor: C.target,
      borderWidth: 1.2,
      borderDash: [2, 4],
      pointRadius: 0,
      pointHoverRadius: 0,
    },
  ]

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    layout: { padding: { top: 4, right: 4 } },
    scales: {
      x: {
        type: 'linear',
        min: xMin,
        max: xMax,
        grid: { display: false },
        border: { display: false },
        ticks: { color: C.tick, font: { size: 12 }, maxTicksLimit: 7, callback: (v) => fmtHM(v) },
      },
      y: {
        min: yMin,
        max: yMax,
        grid: { color: C.grid },
        border: { display: false },
        ticks: { color: C.tick, font: { size: 12 }, stepSize: Math.max(200, Math.ceil((yMax - yMin) / 5 / 200) * 200) },
      },
    },
    plugins: {
      legend: { display: false }, // 범례는 위쪽 HTML 로 표시
      forecastShade: { from: origin ? origin.x : null },
      tooltip: {
        backgroundColor: '#fff',
        titleColor: '#26344b',
        bodyColor: '#5d6f8a',
        borderColor: '#e2e9f2',
        borderWidth: 1,
        padding: 12,
        titleFont: { size: 13, weight: '600' },
        bodyFont: { size: 13 },
        boxPadding: 4,
        cornerRadius: 8,
        filter: (item) => !HIDDEN.has(item.dataset.id) && !(item.dataset.id !== 'measured' && item.dataIndex === 0),
        callbacks: {
          title: (items) => (items.length ? fmtTime(items[0].parsed.x) : ''),
          label: (item) => {
            let text = ` ${item.dataset.label} ${fmtNum(item.parsed.y)} ppm`
            if (item.dataset.id === 'closed' && hasBand) {
              const p = closed[item.dataIndex - 1]
              if (p && Number.isFinite(p.lo)) text += ` (범위 ${fmtNum(p.lo)}~${fmtNum(p.hi)})`
            }
            return text
          },
        },
      },
    },
  }

  const label = `CO2 그래프: 최근 측정 ${pts.length}개, 마지막 ${pts.length ? fmtNum(pts[pts.length - 1].y) : '-'} ppm${
    closed.length ? `, AI 예측 15분 뒤 ${fmtNum(closed[closed.length - 1].ppm)} ppm` : ''
  }, 환기 기준 ${fmtNum(threshold)} ppm`
  return (
    <div className="chart-wrap" style={{ height }} role="img" aria-label={label}>
      <Line data={{ datasets }} options={options} plugins={[forecastShade]} />
    </div>
  )
}

export function ChartLegend({ note = '단위: ppm', prediction = false, band = false, open = false }) {
  return (
    <div className="chart-legend">
      <span>
        <i className="line measured" />
        측정
      </span>
      {prediction && (
        <span>
          <i className="line predicted" />
          AI · 닫아 두면
        </span>
      )}
      {band && (
        <span>
          <i className="swatch band" />
          예측 범위
        </span>
      )}
      {open && (
        <span>
          <i className="line open" />
          AI · 지금 열면
        </span>
      )}
      <span>
        <i className="line threshold" />
        환기 기준
      </span>
      {open && (
        <span>
          <i className="line target" />
          목표
        </span>
      )}
      <small>{note}</small>
    </div>
  )
}
