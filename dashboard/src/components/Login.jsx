import Icon from '../Icon.jsx'
import { login } from '../auth.js'

// 로그인 전 화면 (팀 시안 톤)
export default function LoginScreen({ status, error }) {
  const checking = status === 'checking'
  return (
    <div className="login-shell">
      <section className="login-card" aria-labelledby="login-title">
        <span className="brand-icon login-logo">
          <Icon name="wind" size={30} />
        </span>
        <div className="page-kicker">BREATHE BETTER, LIVE BETTER</div>
        <h1 id="login-title">
          열어조<span className="brand-dot">.</span> 환기 대시보드
        </h1>
        <p>AI 기반 실내 환기 시점 추천 시스템이에요. 팀 계정으로 로그인해 주세요.</p>
        {error && (
          <div className="state-warning" role="alert">
            <Icon name="triangle-alert" />
            {error}
          </div>
        )}
        <button className="button primary login-button" onClick={login} disabled={checking}>
          <Icon name="shield-check" size={17} />
          {checking ? '로그인 상태 확인 중…' : '로그인'}
        </button>
        <ul className="login-notes">
          <li>
            <Icon name="check" size={14} />
            계정은 관리자가 만들어 드려요 (회원가입 없음)
          </li>
          <li>
            <Icon name="check" size={14} />
            처음 로그인하면 메일로 받은 임시 비밀번호를 새 비밀번호로 바꿔요
          </li>
          <li>
            <Icon name="check" size={14} />
            ADMIN 은 버튼·설정까지, VIEW 는 조회만 할 수 있어요
          </li>
        </ul>
      </section>
    </div>
  )
}
