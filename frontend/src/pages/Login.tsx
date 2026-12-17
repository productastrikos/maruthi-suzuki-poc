// Sign in. Three ways in, all through auth.ts (swappable for MSIL's production sign-in later):
//   Single sign-on (demo): one tile per role, one click
//   Username & password: every demo account uses the password Astrikos2026
//   Mobile OTP: for workshop staff (the code is always 123456 in the demo)
import { useEffect, useState } from 'react'
import { getJSON, postJSON, type Any } from '../api'
import { getToken, setSession, useSession, type Me, type RoleKey } from '../auth'
import { apiUrl } from '../config'
import { LANGS, initLang, setLang, t, useLang } from '../i18n'
import { IActivity, ICheckCircle, IDatabase, IGauge, IGrid, IShield, IUsers, IWrench } from '../icons'
import { homeFor, isPhone, ROLE_LABEL } from '../roles'

type Mode = 'sso' | 'password' | 'otp'
const ROLE_LOOK: Record<RoleKey, { icon: (p: { size?: number }) => React.ReactNode; color: string; opens: string; group: string }> = {
  network_admin: { icon: IDatabase, color: '#7c3aed', opens: 'Network dashboard · master lists', group: 'MSIL' },
  ho_viewer: { icon: IGauge, color: '#2563eb', opens: 'Network dashboard · all India', group: 'MSIL' },
  regional_viewer: { icon: IActivity, color: '#0891b2', opens: 'Network dashboard · own region', group: 'MSIL' },
  dealer_admin: { icon: IUsers, color: '#0d9488', opens: 'Dealer dashboard · own outlets', group: 'Dealer' },
  workshop_manager: { icon: IGrid, color: '#ea580c', opens: 'Workshop dashboard', group: 'Workshop' },
  supervisor: { icon: ICheckCircle, color: '#16a34a', opens: 'Phone app · approvals', group: 'Workshop' },
  technician: { icon: IWrench, color: '#475569', opens: 'Phone app', group: 'Workshop' },
}

function Hero() {
  return (
    <aside className="lg-hero">
      <img src="./astrikos-logo.png" alt="Astrikos" className="lg-logo" />
      <div className="lg-hero-main">
        <div className="lg-kicker">Intelligent Equipment Management</div>
        <h1>Every workshop machine,<br />maintained on time.</h1>
        <p>One place for MSIL dealer workshops to register machines, plan maintenance, approve work with evidence and see
          machine health across the network.</p>
        <ul className="lg-points">
          <li><span><IGrid size={18} /></span>Machine register and maintenance plans from one central master list</li>
          <li><span><ICheckCircle size={18} /></span>Work is closed only after a second person approves it, with the bill or photo</li>
          <li><span><IActivity size={18} /></span>Network health on India's official map, filtered by your role</li>
        </ul>
      </div>
      <div className="lg-hero-foot"><IShield size={15} /> Demo environment · all data is illustrative</div>
    </aside>
  )
}

export default function Login() {
  const lang = useLang()
  const current = useSession()
  const [mode, setMode] = useState<Mode>('sso')
  const [username, setUsername] = useState('')
  const [pw, setPw] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [phone, setPhone] = useState('')
  const [sent, setSent] = useState(false)
  const [otp, setOtp] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [demo, setDemo] = useState<Any>(null)
  useEffect(() => { initLang(); getJSON('/api/v1/auth/demo-accounts').then(setDemo).catch(() => setDemo(null)) }, [])
  const done = (r: { token: string; user: Me }) => {
    const old = getToken()
    if (old && old !== r.token) fetch(apiUrl('/api/v1/auth/logout'), { method: 'POST', headers: { Authorization: `Bearer ${old}` } }).catch(() => undefined)
    setSession(r.token, r.user)
    initLang(r.user.id, r.user.lang)
    window.location.hash = homeFor(r.user, isPhone())
  }
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setErr('')
    try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }
  const accounts: Any[] = demo?.accounts ?? []
  const groups = ['MSIL', 'Dealer', 'Workshop']
  return (
    <div className="lg">
      <Hero />
      <main className="lg-panel">
        <div className="lg-top">
          <div className="lg-lang">{LANGS.map(([l, label]) => <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>{label}</button>)}</div>
        </div>
        <div className="lg-card">
          <h2>Sign in</h2>
          <div className="lg-sub">Choose how you sign in</div>
          {current && (
            <div className="lg-current">
              <span>Signed in as <b>{current.person || current.name}</b> · {ROLE_LABEL[current.role]}</span>
              <a href={homeFor(current, isPhone())}>Continue →</a>
            </div>)}
          <div className="lg-seg" role="tablist">
            {([['sso', 'Single sign-on'], ['password', 'Username & password'], ['otp', 'Mobile OTP']] as [Mode, string][]).map(([m, l]) => (
              <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => { setMode(m); setErr('') }}>{l}</button>))}
          </div>

          {mode === 'sso' && (
            <div className="lg-sso">
              <div className="lg-note"><IShield size={14} /> Demo single sign-on: one click per role. In production this is MSIL's own sign-in.</div>
              {groups.map((g) => (
                <div key={g}>
                  <div className="lg-group">{g === 'MSIL' ? 'MSIL head office & regions' : g === 'Dealer' ? 'Parent dealer' : 'Workshop (pilot outlet)'}</div>
                  <div className="lg-tiles">
                    {accounts.filter((a) => ROLE_LOOK[a.role as RoleKey]?.group === g).map((a) => {
                      const look = ROLE_LOOK[a.role as RoleKey]
                      const Icon = look.icon
                      return (
                        <button key={a.id} className="lg-tile" disabled={!!busy} onClick={() => run(a.id, async () => done(await postJSON('/api/v1/auth/demo-login', { user_id: a.id })))}>
                          <span className="lg-avatar" style={{ background: look.color }}><Icon size={20} /></span>
                          <span className="lg-tile-text">
                            <b>{ROLE_LABEL[a.role as RoleKey]}</b>
                            <span>{a.person}{a.role === 'regional_viewer' ? ' · RO Bengaluru' : a.role === 'dealer_admin' ? ' · Dealer Group S-01' : ''}</span>
                            <em>{look.opens}</em>
                          </span>
                          <span className="lg-go">{busy === a.id ? '…' : '→'}</span>
                        </button>)
                    })}
                  </div>
                </div>))}
            </div>
          )}

          {mode === 'password' && (
            <form className="lg-form" onSubmit={(e) => { e.preventDefault(); run('pw', async () => done(await postJSON('/api/v1/auth/login', { username, password: pw }))) }}>
              <label>Username<input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. regional.head" /></label>
              <label>Password
                <span className="lg-pw"><input type={showPw ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
                  <button type="button" onClick={() => setShowPw(!showPw)}>{showPw ? 'Hide' : 'Show'}</button></span></label>
              <button className="lg-primary" disabled={!!busy || !username || !pw}>{busy === 'pw' ? 'Signing in…' : 'Sign in'}</button>
              <div className="lg-demo-users">
                <div className="lg-note"><IShield size={14} /> Demo only · every account uses the password <b>{demo?.password ?? 'Astrikos2026'}</b>. Tap a username to fill it.</div>
                <div className="lg-chips">
                  {accounts.map((a) => (
                    <button type="button" key={a.id} onClick={() => { setUsername(a.username); setPw(demo?.password ?? '') }} title={a.name}>
                      <b>{a.username}</b><span>{ROLE_LABEL[a.role as RoleKey]}</span></button>))}
                </div>
              </div>
            </form>
          )}

          {mode === 'otp' && (!sent ? (
            <form className="lg-form" onSubmit={(e) => { e.preventDefault(); run('otp', async () => { await postJSON('/api/v1/auth/otp/request', { phone }); setSent(true) }) }}>
              <label>{t('login.phone')}<input inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98xxxxxxxx" /></label>
              <button className="lg-primary" disabled={!!busy || phone.replace(/\D/g, '').length < 10}>{t('login.sendOtp')}</button>
              <div className="lg-note">Workshop staff: {accounts.filter((a) => a.phone).map((a) => `${ROLE_LABEL[a.role as RoleKey]} ${a.phone.slice(3)}`).join(' · ')}</div>
            </form>
          ) : (
            <form className="lg-form" onSubmit={(e) => { e.preventDefault(); run('otp', async () => done(await postJSON('/api/v1/auth/otp/verify', { phone, otp }))) }}>
              <label>{t('login.otp')}<input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value)} maxLength={6} placeholder="6-digit code" /></label>
              <button className="lg-primary" disabled={!!busy || otp.length !== 6}>{t('login.verify')}</button>
              <div className="lg-note">Demo: the code is always <b>{demo?.otp ?? '123456'}</b> · <button type="button" className="lg-link" onClick={() => { setSent(false); setOtp('') }}>{t('login.change')}</button></div>
            </form>
          ))}
          {err && <div className="lg-error">{err}</div>}
        </div>
        <div className="lg-foot">Astrikos IEMS · proof of concept for Maruti Suzuki India Ltd dealer workshops</div>
      </main>
    </div>
  )
}
