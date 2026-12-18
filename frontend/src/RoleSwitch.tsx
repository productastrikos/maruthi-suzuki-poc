// Top-right role switch on the dashboard: one click signs in as another role (single sign-on demo accounts) and opens
// that role's own view. The server still checks every request against the new role's permissions and scope.
import { useEffect, useRef, useState } from 'react'
import { getJSON, postJSON, type Any } from './api'
import { clearSession, getToken, setSession, useSession, type Me, type RoleKey } from './auth'
import { apiUrl } from './config'
import { initLang } from './i18n'
import { ILogout } from './icons'
import { ROLE_LOOK } from './pages/Login'
import { go, ROLE_LABEL, ROLE_ORDER, startFor } from './roles'

export default function RoleSwitch() {
  const me = useSession()
  const [open, setOpen] = useState(false)
  const [accounts, setAccounts] = useState<Any[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    if (!accounts.length) getJSON('/api/v1/auth/demo-accounts').then((d) => setAccounts(d.accounts ?? [])).catch(() => setAccounts([]))
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open, accounts.length])
  if (!me) return null
  const look = ROLE_LOOK[me.role]
  const Icon = look.icon
  const switchTo = async (a: Any) => {
    if (a.id === me.id) { setOpen(false); return }
    setBusy(a.id); setErr('')
    try {
      const r = await postJSON<{ token: string; user: Me }>('/api/v1/auth/demo-login', { user_id: a.id })
      const old = getToken()
      if (old && old !== r.token) fetch(apiUrl('/api/v1/auth/logout'), { method: 'POST', headers: { Authorization: `Bearer ${old}` } }).catch(() => undefined)
      setSession(r.token, r.user)
      initLang(r.user.id, r.user.lang)
      setOpen(false)
      go(startFor(r.user))
    } catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }
  const signOut = async () => {
    try { await postJSON('/api/v1/auth/logout') } catch { /* already gone */ }
    clearSession()
    window.location.hash = '#/login'
  }
  const list = [...accounts].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
  return (
    <div className="role-switch" ref={box}>
      <button className="role-switch-btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title="Switch role">
        <span className="lg-avatar" style={{ background: look.color }}><Icon size={17} /></span>
        <span><b>{ROLE_LABEL[me.role]}</b><small>{me.person || me.name} · {look.scope}</small></span>
        <span className="chev" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="role-menu" role="menu">
          <div className="role-menu-head">Switch role</div>
          {!list.length && <div className="card-sub" style={{ padding: 8 }}>Loading roles…</div>}
          {list.map((a) => {
            const l = ROLE_LOOK[a.role as RoleKey]
            const I = l.icon
            return (
              <button key={a.id} role="menuitem" className={`lg-role ${a.id === me.id ? 'on' : ''}`} disabled={!!busy} onClick={() => switchTo(a)}>
                <span className="lg-avatar" style={{ background: l.color }}><I size={16} /></span>
                <span className="lg-role-text"><b>{ROLE_LABEL[a.role as RoleKey]}</b><span>{a.person} · {l.scope}</span></span>
                <span className="lg-go">{busy === a.id ? '…' : a.id === me.id ? '✓' : '→'}</span>
              </button>)
          })}
          {err && <div className="lg-error" style={{ margin: 4 }}>{err}</div>}
          <div className="role-menu-foot">
            <a className="btn btn-sm" href="./app/" title="The shop-floor phone app">Phone app (/app)</a>
            <button className="btn btn-sm" onClick={signOut}><ILogout size={14} /> Sign out</button>
          </div>
        </div>
      )}
    </div>
  )
}
