import { useMemo } from 'react'
import Icon from '../Icon.jsx'
import { Badge, Warning } from '../ui.jsx'
import { fmtAgo, fmtNum, normalizePrediction, normalizeRec, pmGrade, PM_VENT_OK } from '../format.js'
import PredictionPanel from '../components/Prediction.jsx'
import { ActivityPanel, InsightPanel, Metric, OutdoorPanel } from '../components/Panels.jsx'
import { RecommendationCard, WindowPanel } from '../components/Hero.jsx'

const STALE_SEC = 30 // telemetry 10초(환기 중 5초) 주기 -> 30초 넘으면 지연

const comfort = (v, lo, hi) => {
  const n = Number(v)
  if (v === null || v === undefined || !Number.isFinite(n)) return { label: '확인 불가', tone: 'gray' }
  return n >= lo && n <= hi ? { label: '적정', tone: 'green' } : { label: '확인', tone: 'amber' }
}

export default function Dashboard({ latest, settings, events, spark, now, online, lastSeen, canControl, notify, refreshAll, go }) {
  const t = latest?.telemetry
  const thr = Number(settings?.effective?.co2_threshold_ppm ?? 1000)
  // 예측: prediction 토픽 값. 없으면 recommendation 안에 함께 온 예측(모델 결과를 통째로 보낸 경우)
  const prediction = useMemo(
    () => normalizePrediction(latest?.prediction ?? (latest?.recommendation?.prediction ? latest.recommendation : null)),
    [latest],
  )
  const rec = useMemo(() => normalizeRec(latest?.recommendation), [latest])
  const series = (key) => spark.map((r) => Number(r[key]))
  const age = t?.ts ? (now - Date.parse(t.ts)) / 1000 : null
  const co2 = Number(t?.co2_ppm)
  const co2Ok = t && Number.isFinite(co2)
  const pmIn = pmGrade(t?.pm25_ugm3)
  const temp = comfort(t?.temp_c, 18, 26)
  const hum = comfort(t?.humidity_pct, 40, 60)
  const loading = !latest

  return (
    <>
      {latest && !online && (
        <Warning>장치 연결이 끊겼어요. 마지막으로 받은 값을 보여 주며, 원격 제어를 막아 두었어요.</Warning>
      )}
      {online && age !== null && age > STALE_SEC && (
        <Warning>측정값이 {fmtAgo(t.ts, now).replace(' 전', '')} 동안 갱신되지 않았어요. 파이가 telemetry 를 보내는지 확인해 주세요.</Warning>
      )}
      {t?.quality && t.quality !== 'OK' && <Warning>센서 품질 상태가 {t.quality} 예요. 측정값을 확인해 주세요.</Warning>}

      <div className="section-label">
        <h2>
          현재 실내 공기질
          <Badge tone={latest ? (online ? 'green' : 'gray') : 'gray'} dot>
            {latest ? (online ? '온라인' : '오프라인') : '확인 중'}
          </Badge>
        </h2>
        <span>
          <Icon name="users" size={12} />
          인원 {fmtNum(t?.occupancy)}명
          <Icon name="rotate-ccw" size={12} />
          {t?.ts ? `측정 ${fmtAgo(t.ts, now)}` : '측정값 없음'}
        </span>
      </div>

      <section className="metrics-grid" aria-label="현재 실내 측정값">
        <Metric loading={loading}
          icon="wind"
          title="이산화탄소"
          value={co2Ok ? fmtNum(co2) : '—'}
          unit="ppm"
          status={!co2Ok ? '확인 불가' : co2 >= thr ? '환기 필요' : '기준 이내'}
          tone={!co2Ok ? 'gray' : co2 >= thr ? 'amber' : 'blue'}
          note={`환기 기준 ${fmtNum(thr)} ppm`}
          series={series('co2_ppm')}
        />
        <Metric
          loading={loading}
          icon="leaf"
          title="미세먼지"
          value={fmtNum(t?.pm25_ugm3, 1)}
          unit="µg/m³"
          status={pmIn.label}
          tone={pmIn.tone}
          note={`환기 기준 바깥 ${PM_VENT_OK} µg/m³ 이하`}
          series={series('pm25_ugm3')}
        />
        <Metric loading={loading} icon="thermometer" title="온도" value={fmtNum(t?.temp_c, 1)} unit="°C" status={temp.label} tone={temp.tone} note="적정 18~26°C" series={series('temp_c')} />
        <Metric loading={loading} icon="droplets" title="습도" value={fmtNum(t?.humidity_pct)} unit="%" status={hum.label} tone={hum.tone} note="적정 40~60%" series={series('humidity_pct')} />
      </section>

      <div className="dashboard-grid">
        <RecommendationCard
          rec={rec}
          online={online}
          now={now}
          prediction={prediction}
          telemetry={t}
          threshold={thr}
          target={Number(settings?.effective?.target_ppm ?? 800)}
        />
        <WindowPanel
          actuator={latest?.actuator}
          online={online}
          settings={settings}
          canControl={canControl}
          recDuration={rec?.durationSec}
          outdoorPm={t?.outdoor_pm25_ugm3}
          now={now}
          notify={notify}
          onChanged={refreshAll}
        />

        <PredictionPanel
          prediction={prediction}
          readings={spark}
          telemetry={t}
          threshold={thr}
          target={Number(settings?.effective?.target_ppm ?? 800)}
          now={now}
        />

        <OutdoorPanel telemetry={t} />
        <ActivityPanel events={events} now={now} onMore={() => go('history')} />
        <InsightPanel status={latest?.status} lastSeen={lastSeen} now={now} />
      </div>
    </>
  )
}
