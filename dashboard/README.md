# vent-dashboard (C2 정훈) · UI v1.1

팀 UI 시안(열어조 · AI 환기 대시보드) 디자인 + 실제 API 데이터.

## 실행
```
cd dashboard
copy .env.example .env      (VITE_API_URL 채우기, 처음 한 번)
npm install                 (처음 한 번)
npm run dev                 -> http://localhost:5173
```

## 화면 (주소 뒤 #으로 이동)
- #dashboard  : 측정 카드 4개 + 추세선, AI 환기 추천, 환기 창문(열기/닫기·자동 환기),
                CO2 그래프(측정·예측·기준선) + 5/10/15분 예측, 창밖의 공기, 최근 기록, 장치 상태
- #history    : 센서 측정 그래프·표 / 환기·추천 기록, 1·6·24시간, CSV 내보내기

- #settings   : 환기 기준(Shadow desired) 저장, 파이 보고값, 장치 정보, 보호 규칙

## 데이터
- 5초마다 /latest, 15초마다 최근 1시간 readings, 30초마다 설정·기록
- 온라인/마지막 연결: status.online, last_seen_ts (서버 수신 시각 기준 15분)
- 수동 명령: 확인 중 -> 결과 / 30초 뒤 응답 없음 (SAD 4.2)
- 시간은 화면에서만 KST

## 주의
- 로그인(Cognito) 전까지 API 주소와 화면 주소를 공개하지 않는다.
- 빌드하면 VITE_API_URL 이 JS 안에 들어간다 -> 배포(S3+CloudFront)는 Cognito 이후.

## AI 예측 표시 (v1.2~)
- `vent/{id}/prediction` 에 팀 모델(ventilation_model.py) 의 `prediction` 을 공통 필드와 함께 보내면 표시된다.
  { schema_version, ts, msg_id, seq, run_id, status, base_ts, curves:{closed, open}, threshold_eta_sec, target_eta_sec, target_status, model_version, training_source, ... }
  파이 팀 변환 형식 { horizons: [{min, co2_ppm}], curve_status, training_source } 도 읽는다.
  update() 결과를 통째로 { ..., prediction, recommendation } 로 보내도 읽는다.
- 닫아 두면(1~15분)·지금 열면(10초~10분) 예측선, 검증 오차 90% 범위, 기준 도달 시각, 목표 도달 시간, 모델 버전·학습 데이터 출처
- 추천: SAD 형식(need_vent, start_ts, reason_code)과 모델 형식(action, start_at, reason_codes, duration_method) 모두 표시
- 측정값 이름: pm25_ugm3/occupancy 와 indoor_pm25_ugm3/occupancy_count 모두 표시

## D. 로그인 (v1.8~)
- .env 에 VITE_COGNITO_DOMAIN, VITE_COGNITO_CLIENT_ID (sam deploy Outputs 의 CognitoDomain, DashboardClientId)
- 로그인: Cognito 기본 로그인 화면 (Authorization Code + PKCE). 토큰은 탭별 sessionStorage.
- ADMIN: 버튼·설정 가능 / VIEW: 조회만 (버튼 비활성) / 그룹 없음: 안내 표시
- dev 서버는 반드시 http://localhost:5173 (Cognito 콜백 주소와 같아야 함)
