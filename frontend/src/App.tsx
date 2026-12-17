import { useEffect, useState } from 'react'
import { usePoll, type Any } from './api'
import { DataBadge } from './components'
import { FlowCtx } from './flow'
import { SHOW_IOT } from './config'
import { IBell, ICalendar, ICpu, IGrid, ILift, ITicket, IUsers, IPlus, IWrench } from './icons'
import { can, loadRole, ROLE_BY_ID, ROLES, saveRole, type RoleId } from './roles'
import CommandCenter from './pages/CommandCenter'
import LiftDetail from './pages/LiftDetail'
import Alerts from './pages/Alerts'
import Devices from './pages/Devices'
import Tickets from './pages/Tickets'
import TicketDetail from './pages/TicketDetail'
import Equipment from './pages/Equipment'
import Planning from './pages/Planning'
import ServiceRecords from './pages/ServiceRecords'
import LiftMonitoring from './pages/LiftMonitoring'
import Vendors from './pages/Vendors'
import QrReport from './pages/QrReport'
import Network from './pages/Network'
import DealerView from './pages/DealerView'
import Onboarding from './pages/Onboarding'
import Login from './pages/Login'
import Tablet from './pages/tablet/Tablet'
import { PILOT_DEALER_ID } from './data/network'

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

function IMap({ size = 16 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15M15 6v15" /></svg>)
}

export default function App() {
  const hash = useHash()
  const [role, setRoleState] = useState<RoleId>(loadRole())
  const setRole = (r: RoleId) => { saveRole(r); setRoleState(r); window.location.hash = ROLE_BY_ID[r].home }
  // first visit without a link: start at the role's home (the workshop starts at its equipment register)
  useEffect(() => { if (!window.location.hash) window.location.replace(ROLE_BY_ID[loadRole()].home) }, [])
  const overview = usePoll<Any>(SHOW_IOT ? '/api/v1/overview' : null, 5000)
  const tsum = usePoll<Any>('/api/v1/tickets/summary', 10000)
  const flow = usePoll<Any>('/api/v1/flow/summary', 10000)
  const reloadFlow = flow.reload
  const reloadTickets = tsum.reload
  useEffect(() => {
    const refresh = () => { reloadFlow(); reloadTickets() }
    window.addEventListener('iems:changed', refresh)
    return () => window.removeEventListener('iems:changed', refresh)
  }, [reloadFlow, reloadTickets])

  const parts = hash.replace(/^#\/?/, '').split('?')[0].split('/')
  const route = parts[0] || ''
  const k = overview.data?.kpis
  // technicians only get the shop-floor screens: no vendor contracts, SLA scorecards or contract renewals
  // (screen-level hide for now; the server-side scope check comes with personal logins)
  const floorOnly = role === 'tech' && !['floor', 'tablet', 'report', 'login'].includes(route)
  useEffect(() => {
    if (floorOnly) window.location.replace(ROLE_BY_ID.tech.home)
    else if (route === 'tablet') window.location.replace(window.location.hash.replace('#/tablet', '#/floor'))   // old links
  }, [floorOnly, route])

  // standalone screens
  if (floorOnly) return null
  if (route === 'report' && parts[1]) return <QrReport assetId={parts[1]} />
  if (route === 'floor' || route === 'tablet') return <Tablet screen={parts[1] || 'home'} step={Number(parts[2] || 1)} />
  if (route === 'login') return <Login onPick={setRole} />

  // default page: the lift drill-down when IoT screens are on, otherwise the equipment register
  let title = SHOW_IOT ? 'Two-Post Lifts · Drill-down' : 'Workshop · Equipment Register'
  let page = SHOW_IOT ? <CommandCenter overview={overview.data} /> : <Equipment overview={null} />
  const drill = SHOW_IOT && (route === '' || (route === 'lift' && parts[1]))
  if (!drill && (route === '' || route === 'lift')) {
    title = 'Workshop · Equipment Register'          // lift drill-down is hidden while IoT monitoring is a proposal
    page = <Equipment overview={null} />
  } else if (route === 'network') {
    title = role === 'ro' ? 'Regional View' : 'National View'
    page = <Network key={hash} initialRegion={role === 'ro' ? 'South' : parts[1] || ''} initialDealer={parts[2] || ''} roleLabel={role} />
  } else if (route === 'dealer' && parts[1]) {
    title = 'Dealer View'
    page = <DealerView dealerId={parts[1]} showBack={role === 'ho' || role === 'ro'} />
  } else if (route === 'onboarding') {
    title = 'Dealer Onboarding · Proposed'
    page = <Onboarding step={Number(parts[1] || 1)} />
  } else if (route === 'lift' && parts[1]) {
    title = 'Two-Post Lift · Drill-down'
    page = <LiftDetail liftId={parts[1]} />
  } else if (route === 'equipment' || route === 'assets' || route === 'asset') {
    title = 'Workshop · Equipment Register'
    page = <Equipment overview={SHOW_IOT ? overview.data : null} />
  } else if (route === 'planning') {
    title = 'Workshop · Maintenance Due & Planning'
    page = <Planning />
  } else if (route === 'alerts') {
    title = 'Workshop · Alerts & Reminders'
    page = <Alerts />
  } else if (route === 'service') {
    title = 'Workshop · Maintenance Completion'
    page = <ServiceRecords />
  } else if (route === 'monitoring') {
    title = 'Workshop · Lift Monitoring'
    page = <LiftMonitoring />
  } else if (route === 'tickets') {
    title = 'Breakdown Tickets'
    page = <Tickets />
  } else if (route === 'ticket' && parts[1]) {
    title = 'Breakdown Ticket'
    page = <TicketDetail ticketId={parts[1]} />
  } else if (route === 'vendors') {
    title = 'Vendors & SLA'
    page = <Vendors />
  } else if (SHOW_IOT && route === 'devices') {
    title = 'Sensors, Gateways & APIs · Proposed'
    page = <Devices />
  }
  const firstLift = overview.data?.lifts?.find((l: Any) => l.status === 'down')?.id ?? 'GF-L01'
  const F = flow.data
  const iotCritical = SHOW_IOT ? k?.alerts_critical ?? 0 : 0
  const alertBadge = (F?.alerts.critical ?? 0) + iotCritical
  const item = (href: string, active: boolean, icon: React.ReactNode, label: string, badge?: React.ReactNode) => (
    <a className={`nav-item ${active ? 'active' : ''}`} href={href} aria-current={active ? 'page' : undefined}>{icon} {label}{badge}</a>
  )

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="./astrikos-logo.png" alt="Astrikos" className="brand-img" />
          <div className="brand-title">Intelligent Equipment<br />Management System</div>
        </div>
        <nav className="nav">
          {(can(role, 'network') || role === 'dealer') && <div className="nav-section">OVERVIEW</div>}
          {can(role, 'network') && item(role === 'ro' ? '#/network/South' : '#/network', route === 'network', <IMap />, role === 'ro' ? 'Region Map' : 'India Network Map')}
          {can(role, 'dealer') && item(`#/dealer/${PILOT_DEALER_ID}`, route === 'dealer', <IUsers />, role === 'dealer' ? 'My Workshops' : 'Dealer View')}
          <div className="nav-section">EQUIPMENT &amp; MAINTENANCE</div>
          {item('#/equipment', ['equipment', 'assets', 'asset'].includes(route) || (!SHOW_IOT && (route === '' || route === 'lift')), <IGrid />, 'Equipment register')}
          {item('#/planning', route === 'planning', <ICalendar />, 'Maintenance due & planning',
            F?.planning.overdue > 0 ? <span className="badge b-red">{F.planning.overdue}</span> : F?.planning.due_soon > 0 ? <span className="badge b-amber">{F.planning.due_soon}</span> : null)}
          {item('#/alerts', route === 'alerts', <IBell />, 'Alerts & reminders', alertBadge > 0 ? <span className="badge b-red">{alertBadge}</span> : null)}
          {item('#/service', route === 'service', <IWrench />, 'Maintenance completion',
            F && F.completion.breakdowns + F.completion.planned > 0 ? <span className="badge b-amber">{F.completion.breakdowns + F.completion.planned}</span> : null)}
          {item('#/monitoring', route === 'monitoring', <ILift />, 'Lift monitoring', F?.register.lifts_down > 0 ? <span className="badge b-red">{F.register.lifts_down} down</span> : null)}
          {SHOW_IOT && item('#/', route === '' || route === 'lift', <ILift />, 'Two-post lifts · drill-down')}
          {SHOW_IOT && (route === '' || route === 'lift') && (
            <div className="nav-sub">
              {item('#/', route === '', <IGrid size={14} />, 'Two-post lifts · Command Center')}
              {item(`#/lift/${route === 'lift' ? parts[1] : firstLift}`, route === 'lift', <ILift size={14} />, 'Lift detail')}
            </div>
          )}
          <div className="nav-section">TICKETS &amp; VENDORS</div>
          {item('#/tickets', route === 'tickets' || route === 'ticket', <ITicket />, 'Breakdown Tickets', tsum.data?.open > 0 ? <span className="badge b-red">{tsum.data.open}</span> : null)}
          {item('#/vendors', route === 'vendors', <IUsers />, 'Vendors & SLA')}
          {(can(role, 'onboarding') || (SHOW_IOT && can(role, 'devices'))) && <div className="nav-section">ADMIN</div>}
          {can(role, 'onboarding') && item('#/onboarding/1', route === 'onboarding', <IPlus />, role === 'dealer' ? 'Add Workshops & Users' : 'Dealer Onboarding', <span className="badge b-slate" title="Proposed workflow">PROPOSED</span>)}
          {SHOW_IOT && can(role, 'devices') && item('#/devices', route === 'devices', <ICpu />, 'Sensors & APIs')}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <h1>{title}</h1>
          <DataBadge />
          <div className="spacer" />
          <div className="role-chip">
            <span>Demo role switcher</span>
            <select className="role-select" value={role} onChange={(e) => setRole(e.target.value as RoleId)} aria-label="Demo role switcher">
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label} · {r.who}</option>)}
            </select>
          </div>
        </header>
        <FlowCtx.Provider value={F}><main className="content">{page}</main></FlowCtx.Provider>
      </div>
    </div>
  )
}
