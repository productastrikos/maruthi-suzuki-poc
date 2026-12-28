import { useEffect, useState } from 'react'
import { usePoll, type Any } from './api'
import { can, useSession } from './auth'
import { FlowCtx } from './flow'
import { SHOW_IOT } from './config'
import { initLang, showDashboardEnglish } from './i18n'
import { IBell, ICalendar, ICheckCircle, IDatabase, IFile, IGrid, IHome, IPhone, ILift, IReport, ISettings, ITicket, IUsers, IPlus, IWrench } from './icons'
import { APP_PATH, FLOOR_ROLES, homeFor, isViewer } from './roles'
import Brand from './Brand'
import RoleSwitch from './RoleSwitch'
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
import DealerView from './pages/DealerView'
import DealerHome from './pages/DealerHome'
import Onboarding from './pages/Onboarding'
import Login from './pages/Login'
import Landing from './pages/Landing'
import Approvals from './pages/Approvals'
import MachineDetail from './pages/MachineDetail'
import Masters from './pages/Masters'
import Audit from './pages/Audit'
import Settings from './pages/Settings'
import Reports from './pages/Reports'
import Users from './pages/Users'
import Today from './pages/Today'
import OutletView from './pages/OutletView'
import Escalations from './pages/Escalations'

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

const OUTLET = 'S01-01'
const OUTLET_ROUTES = ['equipment', 'assets', 'asset', 'planning', 'alerts', 'approvals', 'service', 'monitoring', 'tickets', 'ticket', 'vendors',
  'machine', 'settings', 'lift']

export default function App() {
  const hash = useHash()
  const me = useSession()
  const [navOpen, setNavOpen] = useState(false)
  useEffect(() => { setNavOpen(false) }, [hash, me?.id])
  useEffect(() => {
    if (!navOpen) return
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setNavOpen(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [navOpen])
  const parts = hash.replace(/^#\/?/, '').split('?')[0].split('/')
  const route = parts[0] || ''
  useEffect(() => {
    if (route === 'login') initLang(me?.id, me?.lang)
    else showDashboardEnglish()
  }, [route, me?.id, me?.lang])
  const outletUser = !!me && can(me, 'workshop.read')
  const flow = usePoll<Any>(me && can(me, 'workshop.read') ? '/api/v1/flow/summary' : null, 10000)
  const tsum = usePoll<Any>(me && can(me, 'workshop.read') ? '/api/v1/tickets/summary' : null, 15000)
  const esc = usePoll<Any>(me?.role === 'dealer_admin' ? '/api/v1/escalations' : null, 30000)       // the dealer's "with you" badge
  const reloadFlow = flow.reload
  const reloadTickets = tsum.reload
  const reloadEsc = esc.reload
  useEffect(() => {
    const refresh = () => { reloadFlow(); reloadTickets(); reloadEsc() }
    window.addEventListener('iems:changed', refresh)
    return () => window.removeEventListener('iems:changed', refresh)
  }, [reloadFlow, reloadTickets, reloadEsc])

  // the phone (shop-floor) view lives only at /app: old #/floor and #/tablet links open it there
  const appLink = route === 'floor' || route === 'tablet'
    ? `${APP_PATH}#/${parts.slice(1).join('/') || 'home'}${hash.includes('?') ? `?${hash.split('?')[1]}` : ''}` : null
  useEffect(() => { if (appLink) window.location.replace(appLink) }, [appLink])

  // where this user may be on the dashboard; every role gets the usual dashboard
  const home = me ? homeFor(me) : '#/login'
  const target = (() => {
    if (appLink) return null
    if (!me) return route === 'login' ? null : '#/login'
    if (route === 'login') return null            // the sign-in page is always reachable, also to switch accounts
    if (route === '') return home
    if (route === 'report' && parts[1]) return FLOOR_ROLES.includes(me.role) ? null : `#/machine/${parts[1]}`
    if (OUTLET_ROUTES.includes(route) && !outletUser) return home
    if (['landing', 'dealer', 'network', 'outlet'].includes(route) && !can(me, 'network')) return home
    if (route === 'today' && !['workshop_manager', 'supervisor'].includes(me.role)) return home
    if (route === 'escalations' && !['dealer_admin', 'workshop_manager', 'supervisor', 'network_admin'].includes(me.role)) return home
    if (['masters', 'audit', 'onboarding'].includes(route) && !can(me, 'master.edit')) return home
    if (route === 'reports' && !can(me, 'reports')) return home
    if (route === 'users' && !can(me, 'users.invite')) return home
    if (route === 'alerts' && !can(me, 'alerts')) return home
    if (route === 'approvals' && !can(me, 'work.approve')) return home
    if (route === 'settings' && !can(me, 'settings.write')) return home
    if (route === 'vendors' && !can(me, 'vendors.read')) return home
    if (route === 'network') return '#/landing'
    if (route === 'dealer' && me.role === 'dealer_admin') return '#/landing'      // the dealer's own view is now its home page
    return null
  })()
  useEffect(() => { if (target) window.location.replace(target) }, [target])
  // a QR sticker scanned by outlet staff opens the breakdown screen of the phone app
  const qr = !target && me && route === 'report' && parts[1] ? `${APP_PATH}#/report/${parts[1]}` : null
  useEffect(() => { if (qr) window.location.replace(qr) }, [qr])

  if (appLink || qr) return null
  if (route === 'login') return <Login />
  if (!me) return null
  if (target) return null
  const ro = !can(me, 'machine.edit')        // HO, RO, dealer and admin look at an outlet read-only
  let title = 'Workshop · Equipment'
  let page: React.ReactNode = <Equipment readOnly={ro} />
  if (route === 'today') {
    title = 'Today'
    page = <Today />
  } else if (route === 'outlet' && parts[1]) {
    title = 'Outlet'
    page = <OutletView code={parts[1]} tab={parts[2] || 'overview'} />
  } else if (route === 'escalations') {
    title = 'Escalated items'
    page = <Escalations />
  } else if (route === 'landing') {
    title = me.role === 'dealer_admin' ? 'Dealer home' : 'Equipment health across the network'
    page = me.role === 'dealer_admin' ? <DealerHome /> : <Landing />
  } else if (route === 'dealer' && parts[1]) {
    title = 'Dealer View'
    page = <DealerView dealerId={parts[1]} />
  } else if (route === 'onboarding') {
    title = 'Dealer Onboarding · Proposed'
    page = <Onboarding step={Number(parts[1] || 1)} />
  } else if (SHOW_IOT && route === 'lift' && parts[1]) {
    title = 'Two-Post Lift · Drill-down'
    page = <LiftDetail liftId={parts[1]} />
  } else if (SHOW_IOT && route === 'lift') {
    title = 'Two-Post Lifts · Drill-down'
    page = <CommandCenter overview={null} />
  } else if (route === 'machine' && parts[1]) {
    title = 'Equipment'
    page = <MachineDetail id={parts[1]} />
  } else if (route === 'planning') {
    title = 'Workshop · Maintenance Due & Planning'
    page = <Planning />
  } else if (route === 'alerts') {
    title = 'Workshop · Alerts & Reminders'
    page = <Alerts />
  } else if (route === 'approvals') {
    title = 'Workshop · Approvals'
    page = <Approvals />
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
  } else if (route === 'reports') {
    title = 'Reports & Budget'
    page = <Reports />
  } else if (route === 'settings') {
    title = 'Settings'
    page = <Settings />
  } else if (route === 'masters') {
    title = 'Equipment lists'
    page = <Masters tab={parts[1] || 'types'} />
  } else if (route === 'audit') {
    title = 'Audit log'
    page = <Audit />
  } else if (route === 'users') {
    title = 'Users'
    page = <Users />
  } else if (SHOW_IOT && route === 'devices') {
    title = 'Sensors, Gateways & APIs · Proposed'
    page = <Devices />
  }
  const F = flow.data
  const item = (href: string, active: boolean, icon: React.ReactNode, label: string, badge?: React.ReactNode) => (
    <a className={`nav-item ${active ? 'active' : ''}`} href={href} aria-current={active ? 'page' : undefined}>{icon} {label}{badge}</a>
  )
  const viewer = isViewer(me)
  // HO / RO / admin reach the pilot outlet by drilling down from the map; its pages then show under "Outlet"
  const inOutlet = viewer && ['outlet', 'equipment', 'machine', 'planning', 'monitoring', 'tickets', 'ticket', 'service'].includes(route)
  return (
    <div className="shell">
      {navOpen && <button className="nav-scrim" aria-label="Close menu" onClick={() => setNavOpen(false)} />}
      <aside id="sidebar" className={navOpen ? 'sidebar mobile-open' : 'sidebar'}>
        <a className="brand" href={home}><Brand /></a>
        <nav className="nav" onClick={() => setNavOpen(false)}>
          {viewer && <>
            <div className="nav-section">{me.role === 'dealer_admin' ? 'MY DEALERSHIP' : 'NETWORK'}</div>
            {item('#/landing', route === 'landing' || route === 'dealer', me.role === 'dealer_admin' ? <IHome /> : <IGrid />, me.role === 'dealer_admin' ? 'Dealer home' : me.role === 'regional_viewer' ? 'My region' : 'Overview')}
            {me.role === 'dealer_admin' && item('#/escalations', route === 'escalations', <IBell />, 'Escalated items',
              esc.data?.with_you > 0 ? <span className="badge b-red">{esc.data.with_you}</span> : esc.data?.items?.length > 0 ? <span className="badge b-slate">{esc.data.items.length}</span> : null)}
            {can(me, 'reports') && item('#/reports', route === 'reports', <IReport />, 'Reports & budget')}
            {inOutlet && <>
              <div className="nav-section">OUTLET</div>
              {item(`#/outlet/${route === 'outlet' ? parts[1] : OUTLET}`, route === 'outlet', <IGrid />, 'Outlet overview')}
            </>}
          </>}
          {!viewer && <>
            <div className="nav-section">WORKSHOP</div>
            {['workshop_manager', 'supervisor'].includes(me.role) && item('#/today', route === 'today', <IHome />, 'Today')}
            {item('#/equipment', ['equipment', 'assets', 'asset', 'machine'].includes(route), <IGrid />, 'Equipment')}
            {item('#/planning', route === 'planning', <ICalendar />, 'Maintenance plan')}
            {can(me, 'alerts') && item('#/alerts', route === 'alerts', <IBell />, 'Alerts',
              (F?.alerts.critical ?? 0) > 0 ? <span className="badge b-red">{F.alerts.critical}</span> : null)}
            {can(me, 'work.approve') && item('#/approvals', route === 'approvals', <ICheckCircle />, 'Approvals',
              F?.approvals > 0 ? <span className="badge b-amber">{F.approvals}</span> : null)}
            {item('#/service', route === 'service', <IWrench />, 'Service records')}
            {item('#/monitoring', route === 'monitoring', <ILift />, 'Lift monitoring', F?.register.lifts_down > 0 ? <span className="badge b-red">{F.register.lifts_down}</span> : null)}
            {item('#/tickets', route === 'tickets' || route === 'ticket', <ITicket />, 'Breakdowns', tsum.data?.open > 0 ? <span className="badge b-red">{tsum.data.open}</span> : null)}
            {can(me, 'vendors.read') && item('#/vendors', route === 'vendors', <IUsers />, 'Vendors & SLA')}
          </>}
          {(can(me, 'settings.write') || can(me, 'users.invite') || can(me, 'master.edit') || can(me, 'floor') || (!viewer && can(me, 'reports'))) && <div className="nav-section">MANAGE</div>}
          {!viewer && can(me, 'reports') && item('#/reports', route === 'reports', <IReport />, 'Reports & budget')}
          {can(me, 'settings.write') && item('#/settings', route === 'settings', <ISettings />, 'Settings')}
          {can(me, 'master.edit') && item('#/masters', route === 'masters', <IDatabase />, 'Equipment lists')}
          {can(me, 'audit.read') && item('#/audit', route === 'audit', <IFile />, 'Audit log')}
          {can(me, 'users.invite') && item('#/users', route === 'users', <IUsers />, 'Users')}
          {can(me, 'master.edit') && item('#/onboarding/1', route === 'onboarding', <IPlus />, 'Onboarding', <span className="badge b-slate" title="Proposed workflow">Draft</span>)}
          {can(me, 'floor') && item(APP_PATH, false, <IPhone />, 'Phone app')}
        </nav>
        <div className="side-foot">Powered by <img src="/astrikos-logo.png" alt="Astrikos" /></div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="nav-toggle" onClick={() => setNavOpen(!navOpen)} aria-controls="sidebar" aria-expanded={navOpen} aria-label="Open menu">
            <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path d="M3 5h18M3 12h18M3 19h18" /></svg>
          </button>
          <h1 className="workspace-name"><IMap size={18} />
            {inOutlet && route !== 'outlet' ? <a href={`#/outlet/${OUTLET}`} className="crumb-link">Outlet overview</a>
              : viewer ? (me.role === 'dealer_admin' ? 'Dealer network' : me.role === 'regional_viewer' ? 'Regional office' : 'All India') : 'Workshop'}
          </h1>
          <div className="spacer" />
          <span className="demo-pill" title="Simulated workshop data">Demo</span>
          <RoleSwitch />
        </header>
        <FlowCtx.Provider value={F}><main className="content" data-route={route} aria-label={title} key={me.id}>{page}</main></FlowCtx.Provider>
      </div>
    </div>
  )
}
