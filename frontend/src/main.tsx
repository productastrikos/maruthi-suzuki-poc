import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import './styles.css'
import './dashboard.css'
import './workshop.css'
import './focus.css'
import App from './App.tsx'

// One page for both: /app… is the shop-floor phone app, everything else the dashboard. Assets are absolute (/assets/…), so
// a host that answers /app/ with this index.html (serve -s, nginx try_files) works without any extra configuration.
// Keep public/ free of an app/ folder: `serve -s` lists a real dist/app/ folder instead of answering /app/ with index.html.
// The phone app's manifest and worker therefore live at /machine-care.webmanifest and /app-sw.js.
const IS_APP = /^\/app(\/|$)/.test(window.location.pathname)
const MobileApp = lazy(() => import('./MobileApp'))

if (IS_APP) {
  document.title = 'Intelligent Equipment Monitoring System · Astrikos'
  const link = document.createElement('link')                 // the installable phone app (PWA) and its icon
  link.rel = 'manifest'
  link.href = '/machine-care.webmanifest'
  document.head.appendChild(link)
  const icon = document.createElement('link')
  icon.rel = 'apple-touch-icon'
  icon.href = '/icons/machine-care-192.png'
  document.head.appendChild(icon)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#1e4fb8')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {IS_APP ? <Suspense fallback={null}><MobileApp /></Suspense> : <App />}
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  if (IS_APP) {
    // phone app worker, scoped to /app/ (needs HTTPS or localhost); registering it replaces the older /app/sw.js registration
    window.addEventListener('load', () => { navigator.serviceWorker.register('/app-sw.js', { scope: '/app/' }).catch(() => undefined) })
  } else {
    // browsers that installed the old dashboard-wide worker get it removed
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => {
      if (!new URL(r.scope).pathname.startsWith('/app/')) r.unregister()
    })).catch(() => undefined)
  }
}
