import { useEffect, useState } from 'react'
import { usePoll, type Any } from './api'
import { IBell, ICpu, IGrid, ILift, ITicket, IWrench, IUsers } from './icons'
import CommandCenter from './pages/CommandCenter'
import LiftDetail from './pages/LiftDetail'
import Alerts from './pages/Alerts'
import Devices from './pages/Devices'
import Tickets from './pages/Tickets'
import TicketDetail from './pages/TicketDetail'
import Assets from './pages/Assets'
import AssetDetail from './pages/AssetDetail'
import Vendors from './pages/Vendors'
import QrReport from './pages/QrReport'

function useHash() {
  const [hash, setHash] = useState(window.location.hash || '#/')
  useEffect(() => {
    const on = () => {
      setHash(window.location.hash || '#/')
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

export default function App() {
  const hash = useHash()
  const overview = usePoll<Any>('/api/v1/overview', 2000)
  const tsum = usePoll<Any>('/api/v1/tickets/summary', 10000)
  const amc = usePoll<Any>('/api/v1/amc', 30000)
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000)
    return () => clearInterval(id)
  }, [])

  const parts = hash.replace(/^#\/?/, '').split('/')
  const route = parts[0] || ''
  const k = overview.data?.kpis

  // QR landing page is a standalone mobile screen
  if (route === 'report' && parts[1]) return <QrReport assetId={parts[1]} />

  let title = 'Command Center'
  let page = <CommandCenter overview={overview.data} />
  if (route === 'lift' && parts[1]) {
    title = 'Lift Detail'
    page = <LiftDetail liftId={parts[1]} />
  } else if (route === 'alerts') {
    title = 'Lift Alerts'
    page = <Alerts />
  } else if (route === 'tickets') {
    title = 'Breakdown Tickets'
    page = <Tickets />
  } else if (route === 'ticket' && parts[1]) {
    title = 'Breakdown Ticket'
    page = <TicketDetail ticketId={parts[1]} />
  } else if (route === 'assets') {
    title = 'Assets & AMC'
    page = <Assets />
  } else if (route === 'asset' && parts[1]) {
    title = 'Asset Detail'
    page = <AssetDetail assetId={parts[1]} />
  } else if (route === 'vendors') {
    title = 'Vendors & SLA'
    page = <Vendors />
  } else if (route === 'devices') {
    title = 'Sensors, Gateways & APIs'
    page = <Devices />
  }
  const firstLift = overview.data?.lifts?.find((l: Any) => l.status === 'down')?.id ?? 'GF-L01'
  const amcDue = amc.data ? amc.data.kpis.due_90d + amc.data.kpis.overdue : 0

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="./astrikos-logo.png" alt="Astrikos" className="brand-img" />
          <div className="brand-title">Intelligent Equipment<br />Management System</div>
        </div>
        <nav className="nav">
          <div className="nav-section">OVERVIEW</div>
          <a className={`nav-item ${route === '' ? 'active' : ''}`} href="#/"><IGrid /> Command Center</a>
          <div className="nav-section">TWO-POST LIFTS</div>
          <a className={`nav-item ${route === 'lift' ? 'active' : ''}`} href={`#/lift/${route === 'lift' ? parts[1] : firstLift}`}><ILift /> Lift Detail</a>
          <a className={`nav-item ${route === 'alerts' ? 'active' : ''}`} href="#/alerts">
            <IBell /> Lift Alerts
            {k && k.alerts_critical > 0 && <span className="badge b-red">{k.alerts_critical}</span>}
          </a>
          <div className="nav-section">MAINTENANCE</div>
          <a className={`nav-item ${route === 'tickets' || route === 'ticket' ? 'active' : ''}`} href="#/tickets">
            <ITicket /> Breakdown Tickets
            {tsum.data?.open > 0 && <span className="badge b-red">{tsum.data.open}</span>}
          </a>
          <a className={`nav-item ${route === 'assets' || route === 'asset' ? 'active' : ''}`} href="#/assets">
            <IWrench /> Assets &amp; AMC
            {amcDue > 0 && <span className="badge b-amber">{amcDue}</span>}
          </a>
          <a className={`nav-item ${route === 'vendors' ? 'active' : ''}`} href="#/vendors"><IUsers /> Vendors &amp; SLA</a>
          <div className="nav-section">PLATFORM</div>
          <a className={`nav-item ${route === 'devices' ? 'active' : ''}`} href="#/devices"><ICpu /> Sensors &amp; APIs</a>
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <h1>{title}</h1>
        </header>
        <main className="content">{page}</main>
      </div>
    </div>
  )
}
