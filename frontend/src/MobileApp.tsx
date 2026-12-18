// The shop-floor phone app, shown when the address starts with /app (main.tsx picks it). One page serves both the dashboard
// and the phone app, so any static host with a single-page fallback (serve -s, nginx try_files) serves /app correctly.
// Both share the sign-in session (same site), so a technician signed in on the dashboard opens /app directly.
import { useEffect, useState } from 'react'
import { can, clearSession, useSession } from './auth'
import { initLang } from './i18n'
import { IGrid, ILogout } from './icons'
import Login from './pages/Login'
import FloorApp from './pages/floor/FloorApp'
import { DASHBOARD_PATH, homeFor, ROLE_LABEL } from './roles'

function useHash() {
  const [hash, setHash] = useState(window.location.hash || '#/')
  useEffect(() => {
    const on = () => { setHash(window.location.hash || '#/'); window.scrollTo({ top: 0 }) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

export default function MobileApp() {
  const hash = useHash()
  const me = useSession()
  useEffect(() => { initLang(me?.id, me?.lang) }, [me?.id, me?.lang])
  const parts = hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean)
  const route = parts[0] || 'home'
  // a scanned QR sticker (…/app/#/report/EQ-06) opens "Machine not working" for that machine
  const qr = me && route === 'report' && parts[1] ? `#/broken?machine=${parts[1]}` : null
  useEffect(() => { if (qr) window.location.replace(qr) }, [qr])
  if (route === 'login' || !me) return <Login app />
  if (qr) return null
  if (!can(me, 'floor')) {
    return (
      <div className="fl-app"><div className="fl-stage"><div className="fl-col" style={{ padding: 24, justifyContent: 'center', gap: 14 }}>
        <h2 style={{ margin: 0 }}>The phone app is for workshop staff</h2>
        <p className="card-sub" style={{ fontSize: 15 }}>You are signed in as {ROLE_LABEL[me.role]} ({me.person || me.name}). Your view is the dashboard.</p>
        <a className="fl-btn primary full" href={`${DASHBOARD_PATH}${homeFor(me)}`}><IGrid size={20} /> Open the dashboard</a>
        <button className="fl-btn full" onClick={() => { clearSession(); window.location.hash = '#/login' }}><ILogout size={20} /> Switch account</button>
      </div></div></div>
    )
  }
  return <FloorApp parts={['app', ...parts]} />
}
