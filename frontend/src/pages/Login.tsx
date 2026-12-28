import Brand from '../Brand'
import { useEffect, useState } from 'react'
import { getJSON, patchJSON, postJSON, type Any } from '../api'
import { getToken, setSession, updateUser, useSession, type Me, type RoleKey } from '../auth'
import { apiUrl } from '../config'
import { LANGS, t, tk, setLang, useLang } from '../i18n'
import { IActivity, ICheckCircle, IDatabase, IGauge, IGrid, IUsers, IWrench } from '../icons'
import { DASHBOARD_PATH, FLOOR_ROLES, homeFor, ROLE_LABEL, ROLE_ORDER, startFor } from '../roles'

type Mode = 'sso' | 'password' | null
export const ROLE_LOOK: Record<RoleKey, { icon: (p: { size?: number }) => React.ReactNode; color: string; scope: string }> = {
  network_admin: { icon: IDatabase, color: '#7c3aed', scope: 'All India' },
  ho_viewer: { icon: IGauge, color: '#2563eb', scope: 'All India' },
  regional_viewer: { icon: IActivity, color: '#0891b2', scope: 'RO Bengaluru' },
  dealer_admin: { icon: IUsers, color: '#0d9488', scope: 'Kalyani Motors' },
  workshop_manager: { icon: IGrid, color: '#ea580c', scope: 'Workshop' },
  supervisor: { icon: ICheckCircle, color: '#16a34a', scope: 'Workshop' },
  technician: { icon: IWrench, color: '#475569', scope: 'Workshop' },
}

function Hero() {
  return (
    <aside className="lg-hero">
      <div className="partner-brand"><Brand /><img src="/astrikos-logo.png" alt="Astrikos" /></div>
      <h1>{t('login.title')}</h1>
      <img className="workshop-art" src="/workshop.png" alt="" />
    </aside>
  )
}

/** After signing in: the dashboard home, or the phone app home (a viewer who signs in on the phone app goes to the dashboard). */
function landing(u: Me, app?: boolean) {
  if (!app) return startFor(u)
  return FLOOR_ROLES.includes(u.role) ? '#/home' : `${DASHBOARD_PATH}${homeFor(u)}`
}

export default function Login({ app }: { app?: boolean }) {
  const lang = useLang()
  const current = useSession()
  const [choseLanguage, setChoseLanguage] = useState(false)
  const [mode, setMode] = useState<Mode>('sso')
  const [role, setRole] = useState('')
  const [username, setUsername] = useState('')
  const [pw, setPw] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [demo, setDemo] = useState<Any>(null)
  useEffect(() => { getJSON('/api/v1/auth/demo-accounts').then(setDemo).catch(() => setDemo(null)) }, [])
  const done = async (r: { token: string; user: Me }) => {
    const old = getToken()
    if (old && old !== r.token) fetch(apiUrl('/api/v1/auth/logout'), { method: 'POST', headers: { Authorization: `Bearer ${old}` } }).catch(() => undefined)
    if (choseLanguage) setLang(lang, r.user.id)
    setSession(r.token, r.user)
    if (choseLanguage && lang !== r.user.lang) {
      try {
        const user = await patchJSON<Me>('/api/v1/auth/me', { lang })
        if (getToken() === r.token) updateUser(user)
      } catch { /* The language is still saved on this device. */ }
    }
    const to = landing(r.user, app)
    if (to.startsWith('#')) window.location.hash = to
    else window.location.href = to
  }
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setErr('')
    try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }
  // every role is listed on both sign-in pages; outlet staff on /app open the phone app, everyone else the dashboard
  const accounts: Any[] = [...(demo?.accounts ?? [])]
    .sort((a: Any, b: Any) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
  const password = demo?.password ?? 'Astrikos2026'
  const picked = accounts.find((a) => a.id === role)
  return (
    <div className="lg" lang={lang}>
      <Hero />
      <main className="lg-panel">
        <div className="lg-top2">
          <div className="lg-lang">{LANGS.map(([l, label]) => <button key={l} className={lang === l ? 'on' : ''} aria-pressed={lang === l} disabled={!!busy} onClick={() => { setChoseLanguage(true); setLang(l) }}>{label}</button>)}</div>
        </div>
        <div className="lg-card lg-card2">
          <h2>{t('login.signIn')}</h2>
          <div className="lg-sub">{t(app ? 'login.sub' : 'login.dash')}</div>
          {current && (
            <div className="lg-current">
              <span>{t('signedInAs', { name: current.person || current.name })} · {tk('role.' + current.role)}</span>
              <a href={landing(current, app)} onClick={() => { if (choseLanguage) setLang(lang, current.id) }}>{t('login.continue')} →</a>
            </div>)}

          <div className="lg-seg2" role="tablist">
            <button role="tab" aria-selected={mode === 'sso'} className={mode === 'sso' ? 'on' : ''} onClick={() => { setMode('sso'); setErr('') }}>MSIL SSO</button>
            <button role="tab" aria-selected={mode === 'password'} className={mode === 'password' ? 'on' : ''} onClick={() => { setMode('password'); setErr('') }}>{t('login.password')}</button>
          </div>

          {mode === 'sso' && (
            <form className="lg-form2" onSubmit={(e) => { e.preventDefault(); if (role) run('sso', async () => done(await postJSON('/api/v1/auth/demo-login', { user_id: role }))) }}>
              <label className="lg-lbl" htmlFor="lg-role">{t('login.role')}</label>
              <div className="role-field">
                <IUsers size={19} />
                <select id="lg-role" className="lg-select" value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="">{t('login.choose')}</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{tk('role.' + a.role, ROLE_LABEL[a.role as RoleKey])}</option>)}
                </select>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
              </div>
              {picked && <div className="lg-hint">{picked.person}</div>}
              <button className="lg-primary lg-go2" disabled={!!busy || !role}>{busy === 'sso' ? t('login.busy') : t('login.submit')}
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
              </button>
            </form>
          )}

          {mode === 'password' && (
            <form className="lg-form2" onSubmit={(e) => { e.preventDefault(); run('pw', async () => done(await postJSON('/api/v1/auth/login', { username, password: pw }))) }}>
              <label className="lg-lbl" htmlFor="lg-user">{t('login.user')}</label>
              <input id="lg-user" className="lg-select" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder={t('login.placeholder')} autoFocus />
              <label className="lg-lbl" htmlFor="lg-pw">{t('login.password')}</label>
              <span className="lg-pw"><input id="lg-pw" className="lg-select" type={showPw ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
                <button type="button" onClick={() => setShowPw(!showPw)}>{showPw ? t('login.hide') : t('login.show')}</button></span>
              <button className="lg-primary lg-go2" disabled={!!busy || !username || !pw}>{busy === 'pw' ? t('login.busy') : t('login.signIn')}</button>
            </form>
          )}
          {err && <div className="lg-error">{lang === 'hi' ? t('login.invalid') : err}</div>}
          <div className="lg-demo2">{mode === 'sso' ? t('login.demoAccess') : t('login.demoPw', { pw: password })}</div>
          {app && <div className="lg-note" style={{ marginTop: 14, justifyContent: 'center' }}><a href={DASHBOARD_PATH}>{t('login.open')}</a></div>}
        </div>
      </main>
    </div>
  )
}
