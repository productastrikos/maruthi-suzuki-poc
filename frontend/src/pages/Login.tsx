// Sign in: phone number + OTP for outlet staff, email + password for MSIL users (all calls go through auth.ts).
// A "Demo accounts" panel signs in with one tap; it is labelled Demo only.
import { useEffect, useState } from 'react'
import { getJSON, postJSON, type Any } from '../api'
import { getToken, setSession, useSession, type Me } from '../auth'
import { apiUrl } from '../config'
import { LANGS, initLang, setLang, t, useLang } from '../i18n'
import { homeFor, isPhone, ROLE_LABEL } from '../roles'

// what each demo account opens first
const OPENS: Record<string, [string, string]> = {
  network_admin: ['Opens: network dashboard + master lists', 'desk'], ho_viewer: ['Opens: network dashboard (all India)', 'desk'],
  regional_viewer: ['Opens: network dashboard (own region)', 'desk'], dealer_admin: ['Opens: dealer dashboard (own outlets)', 'desk'],
  workshop_manager: ['Opens: workshop dashboard (desktop) · phone view on a phone', 'desk'],
  supervisor: ['Opens: shop-floor phone app (dashboard link inside)', 'phone'], technician: ['Opens: shop-floor phone app only', 'phone'],
}

export default function Login() {
  const lang = useLang()
  const current = useSession()
  const [tab, setTab] = useState<'outlet' | 'msil'>('outlet')
  const [phone, setPhone] = useState('')
  const [sent, setSent] = useState(false)
  const [otp, setOtp] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState<Any>(null)
  useEffect(() => { initLang(); getJSON('/api/v1/auth/demo-accounts').then(setDemo).catch(() => setDemo(null)) }, [])
  const done = (r: { token: string; user: Me }) => {
    const old = getToken()
    if (old && old !== r.token) fetch(apiUrl('/api/v1/auth/logout'), { method: 'POST', headers: { Authorization: `Bearer ${old}` } }).catch(() => undefined)
    setSession(r.token, r.user)
    initLang(r.user.id, r.user.lang)
    window.location.hash = homeFor(r.user, isPhone())
  }
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('')
    try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="login">
      <div className="login-card">
        <div className="login-brand">
          <img src="./astrikos-logo.png" alt="Astrikos" />
          <div className="login-lang">{LANGS.map(([l, label]) => <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>{label}</button>)}</div>
        </div>
        {current && (
          <div className="login-current">
            Signed in as <b>{current.person || current.name}</b> ({ROLE_LABEL[current.role]}).
            <a href={homeFor(current, isPhone())}>Continue</a> or pick another account below.
          </div>)}
        <h1>{t('login.title')}</h1>
        <div className="login-sub">{t('login.sub')}</div>
        <div className="login-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'outlet'} className={tab === 'outlet' ? 'on' : ''} onClick={() => setTab('outlet')}>{t('login.outlet')}</button>
          <button role="tab" aria-selected={tab === 'msil'} className={tab === 'msil' ? 'on' : ''} onClick={() => setTab('msil')}>{t('login.msil')}</button>
        </div>
        {tab === 'outlet' ? (
          !sent ? (
            <form onSubmit={(e) => { e.preventDefault(); run(async () => { await postJSON('/api/v1/auth/otp/request', { phone }); setSent(true) }) }}>
              <label>{t('login.phone')}<input inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98xxxxxxxx" /></label>
              <button className="fl-btn primary full" disabled={busy || phone.replace(/\D/g, '').length < 10}>{t('login.sendOtp')}</button>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); run(async () => done(await postJSON('/api/v1/auth/otp/verify', { phone, otp }))) }}>
              <label>{t('login.otp')}<input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value)} maxLength={6} /></label>
              <button className="fl-btn primary full" disabled={busy || otp.length !== 6}>{t('login.verify')}</button>
              <button type="button" className="fl-link" onClick={() => { setSent(false); setOtp('') }}>{t('login.change')}</button>
            </form>
          )
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => done(await postJSON('/api/v1/auth/login', { email, password: pw }))) }}>
            <label>{t('login.email')}<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label>{t('login.password')}<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
            <button className="fl-btn primary full" disabled={busy || !email || !pw}>{t('login.signIn')}</button>
          </form>
        )}
        {err && <div className="fl-error">{err}</div>}
      </div>

      {demo && (
        <div className="login-demo">
          <div className="login-demo-head"><b>{t('login.demo')}</b><span className="badge b-amber">{t('login.demoOnly').toUpperCase()}</span></div>
          <div className="card-sub">{t('login.demoHelp', { otp: demo.otp, pw: demo.password })}</div>
          <div className="login-demo-list">
            {demo.accounts.map((a: Any) => (
              <button key={a.id} disabled={busy} onClick={() => run(async () => done(await postJSON('/api/v1/auth/demo-login', { user_id: a.id })))}>
                <span className="login-demo-name">{a.name}</span>
                <span className="card-sub">{ROLE_LABEL[a.role as keyof typeof ROLE_LABEL]} · {a.login}</span>
                <span className={`login-opens ${OPENS[a.role]?.[1] ?? ''}`}>{OPENS[a.role]?.[0]}</span>
              </button>))}
          </div>
        </div>
      )}
    </div>
  )
}
