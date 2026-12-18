// Entry of the shop-floor phone app, served at /app (app/index.html). The dashboard is the other page (index.html, /).
// Both share the sign-in session (same site), so a technician signed in on the dashboard opens /app directly.
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import './styles.css'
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

function MobileApp() {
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MobileApp />
  </StrictMode>,
)

// installable as a phone app (PWA) with its own scope (/app/); needs HTTPS (or localhost)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => undefined) })
}
