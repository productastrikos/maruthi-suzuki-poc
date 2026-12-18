// Sign in: MSIL SSO (button shown, to be connected) and two demo switches, all through auth.ts.
//   Demo accounts ........... click it and a drill-down of all the roles opens; click a role to sign in with that role's view
//   Username & password ..... the username is the role name shown under demo accounts (e.g. "Workshop Manager");
//                             every demo account uses the password Astrikos2026
// The dashboard (/) and the phone app (/app) share this page; the phone app lists only the outlet staff.
import { useEffect, useState } from 'react'
import { getJSON, postJSON, type Any } from '../api'
import { getToken, setSession, useSession, type Me, type RoleKey } from '../auth'
import { apiUrl } from '../config'
import { LANGS, initLang, setLang, useLang } from '../i18n'
import { IActivity, ICheckCircle, IDatabase, IGauge, IGrid, IShield, IUsers, IWrench } from '../icons'
import { DASHBOARD_PATH, FLOOR_ROLES, homeFor, ROLE_LABEL, ROLE_ORDER, startFor } from '../roles'

type Mode = 'sso' | 'password' | null
export const ROLE_LOOK: Record<RoleKey, { icon: (p: { size?: number }) => React.ReactNode; color: string; opens: string; scope: string }> = {
  network_admin: { icon: IDatabase, color: '#7c3aed', opens: 'Network dashboard, master lists, users', scope: 'All India' },
  ho_viewer: { icon: IGauge, color: '#2563eb', opens: 'Network dashboard (read only)', scope: 'All India' },
  regional_viewer: { icon: IActivity, color: '#0891b2', opens: 'Network dashboard for the region', scope: 'RO Bengaluru' },
  dealer_admin: { icon: IUsers, color: '#0d9488', opens: 'Dealer dashboard, own outlets', scope: 'Kalyani Motors' },
  workshop_manager: { icon: IGrid, color: '#ea580c', opens: 'Workshop dashboard, approvals, settings', scope: 'Kalyani Bannerghatta Road' },
  supervisor: { icon: ICheckCircle, color: '#16a34a', opens: 'Workshop dashboard, approvals', scope: 'Kalyani Bannerghatta Road' },
  technician: { icon: IWrench, color: '#475569', opens: 'Phone app (/app), own jobs', scope: 'Kalyani Bannerghatta Road' },
}

/** What each outlet role opens in the phone app (/app). */
const APP_OPENS: Partial<Record<RoleKey, string>> = {
  workshop_manager: 'Phone app: approvals, jobs, machines', supervisor: 'Phone app: approvals, jobs', technician: 'Phone app: my jobs, report a breakdown',
}

function Hero({ app }: { app?: boolean }) {
  return (
    <aside className="lg-hero">
      <img src={app ? '../astrikos-logo.png' : './astrikos-logo.png'} alt="Astrikos" className="lg-logo" />
      <div className="lg-hero-main">
        <div className="lg-kicker">{app ? 'Machine Care · phone app' : 'Intelligent Equipment Management'}</div>
        <h1>Every workshop machine,<br />maintained on time.</h1>
        <p>One place for MSIL dealer workshops to register machines, plan maintenance, approve work with evidence and see
          machine health across the network.</p>
        <ul className="lg-points">
          <li><span><IGrid size={18} /></span>Machine register and maintenance plans from one central master list</li>
          <li><span><ICheckCircle size={18} /></span>Work is closed only after a second person approves it, with the bill or photo</li>
          <li><span><IActivity size={18} /></span>Network health on India's official map, filtered by your role</li>
        </ul>
      </div>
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
  const [mode, setMode] = useState<Mode>('sso')
  const [role, setRole] = useState('')
  const [username, setUsername] = useState('')
  const [pw, setPw] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [demo, setDemo] = useState<Any>(null)
  useEffect(() => { initLang(); getJSON('/api/v1/auth/demo-accounts').then(setDemo).catch(() => setDemo(null)) }, [])
  const done = (r: { token: string; user: Me }) => {
    const old = getToken()
    if (old && old !== r.token) fetch(apiUrl('/api/v1/auth/logout'), { method: 'POST', headers: { Authorization: `Bearer ${old}` } }).catch(() => undefined)
    setSession(r.token, r.user)
    initLang(r.user.id, r.user.lang)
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
    <div className="lg">
      <Hero app={app} />
      <main className="lg-panel">
        <div className="lg-top2">
          <div className="lg-lang">{LANGS.map(([l, label]) => <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>{label}</button>)}</div>
        </div>
        <div className="lg-card lg-card2">
          <h2>Sign in</h2>
          <div className="lg-sub">{app ? 'Workshop staff: sign in to the Machine Care phone app.' : 'Access the MSIL Intelligent Equipment Management platform.'}</div>
          {current && (
            <div className="lg-current">
              <span>Signed in as <b>{current.person || current.name}</b> · {ROLE_LABEL[current.role]}</span>
              <a href={landing(current, app)}>Continue →</a>
            </div>)}

          <div className="lg-seg2" role="tablist">
            <button role="tab" aria-selected={mode === 'sso'} className={mode === 'sso' ? 'on' : ''} onClick={() => { setMode('sso'); setErr('') }}>SSO</button>
            <button role="tab" aria-selected={mode === 'password'} className={mode === 'password' ? 'on' : ''} onClick={() => { setMode('password'); setErr('') }}>Username &amp; Password</button>
          </div>

          {mode === 'sso' && (
            <form className="lg-form2" onSubmit={(e) => { e.preventDefault(); if (role) run('sso', async () => done(await postJSON('/api/v1/auth/demo-login', { user_id: role }))) }}>
              <label className="lg-lbl" htmlFor="lg-role">Role</label>
              <select id="lg-role" className="lg-select" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Select your role</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{ROLE_LABEL[a.role as RoleKey]}</option>)}
              </select>
              <div className="lg-hint">{picked
                ? <>{picked.person} · {ROLE_LOOK[picked.role as RoleKey].scope} · opens {(app && APP_OPENS[picked.role as RoleKey]) || ROLE_LOOK[picked.role as RoleKey].opens.toLowerCase()}
                  {app && !FLOOR_ROLES.includes(picked.role) ? ' (on the desktop dashboard)' : ''}</>
                : 'Choose your role, then continue with MSIL single sign-on. No password needed.'}</div>
              <button className="lg-primary lg-go2" disabled={!!busy || !role}><IShield size={18} /> {busy === 'sso' ? 'Signing in…' : 'Continue with MSIL SSO'}</button>
            </form>
          )}

          {mode === 'password' && (
            <form className="lg-form2" onSubmit={(e) => { e.preventDefault(); run('pw', async () => done(await postJSON('/api/v1/auth/login', { username, password: pw }))) }}>
              <label className="lg-lbl" htmlFor="lg-user">Username</label>
              <input id="lg-user" className="lg-select" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Role name, e.g. Workshop Manager" autoFocus />
              <label className="lg-lbl" htmlFor="lg-pw">Password</label>
              <span className="lg-pw"><input id="lg-pw" className="lg-select" type={showPw ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
                <button type="button" onClick={() => setShowPw(!showPw)}>{showPw ? 'Hide' : 'Show'}</button></span>
              <button className="lg-primary lg-go2" disabled={!!busy || !username || !pw}>{busy === 'pw' ? 'Signing in…' : 'Sign in'}</button>
            </form>
          )}
          {err && <div className="lg-error">{err}</div>}
          <div className="lg-demo2">Demo accounts: pick a role, or sign in with the role name as username and the password <b>{password}</b>
            {' '}(e.g. Workshop Manager / {password})</div>
          {app && <div className="lg-note" style={{ marginTop: 14, justifyContent: 'center' }}>Head office, regional and dealer users: <a href={DASHBOARD_PATH}>open the dashboard</a></div>}
        </div>
        <div className="lg-foot">Astrikos IEMS · Maruti Suzuki India Ltd dealer workshops</div>
      </main>
    </div>
  )
}
