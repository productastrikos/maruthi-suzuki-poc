import { useEffect, useState } from 'react'
import { postJSON, usePoll, type Any } from './api'
import { can, setSession, useSession, type Me } from './auth'
import { FlowCtx } from './flow'
import { SHOW_IOT } from './config'
import { initLang } from './i18n'
import { IBell, ICalendar, ICheckCircle, IDatabase, IFile, IGrid, IHome, ILift, IReport, ISettings, ITicket, IUndo, IUsers, IPlus, IWrench } from './icons'
import { APP_PATH, FLOOR_ROLES, homeFor, isViewer } from './roles'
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
  useEffect(() => { initLang(me?.id, me?.lang) }, [me?.id, me?.lang])
  const parts = hash.replace(/^#\/?/, '').split('?')[0].split('/')
  const route = parts[0] || ''
  const outletUser = !!me && can(me, 'workshop.read')
  const [resetting, setResetting] = useState(false)
  const flow = usePoll<Any>(me && can(me, 'workshop.read') ? '/api/v1/flow/summary' : null, 10000)
  const tsum = usePoll<Any>(me && can(me, 'workshop.read') ? '/api/v1/tickets/summary' : null, 15000)
  const reloadFlow = flow.reload
  const reloadTickets = tsum.reload
  useEffect(() => {
    const refresh = () => { reloadFlow(); reloadTickets() }
    window.addEventListener('iems:changed', refresh)
    return () => window.removeEventListener('iems:changed', refresh)
  }, [reloadFlow, reloadTickets])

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
  let title = 'Workshop · Machines'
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
    title = me.role === 'dealer_admin' ? 'My outlets · Machine health' : 'Machine health across the network'
    page = <Landing />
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
    title = 'Machine'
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
    title = 'Master lists'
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
  const resetDemo = async () => {
    if (!window.confirm('Restore the frozen pitch dataset? Everything added while testing is removed and everyone else is signed out.')) return
    setResetting(true)
    try {
      const r = await postJSON<{ token: string; user: Me }>('/api/v1/admin/reset-demo')
      setSession(r.token, r.user)
      window.location.hash = '#/landing'
      window.location.reload()
    } catch (e) { window.alert((e as Error).message); setResetting(false) }
  }
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="./astrikos-logo.png" alt="Astrikos" className="brand-img" />
          <div className="brand-title">Intelligent Equipment<br />Management System</div>
        </div>
        <nav className="nav">
          {viewer && <>
            <div className="nav-section">{me.role === 'dealer_admin' ? 'MY DEALERSHIP' : 'NETWORK'}</div>
            {item('#/landing', route === 'landing' || route === 'outlet', <IMap />, me.role === 'dealer_admin' ? 'My outlets' : me.role === 'regional_viewer' ? 'My region' : 'Machine health')}
            {me.role === 'dealer_admin' && item(`#/dealer/${me.scope_ref}`, route === 'dealer', <IUsers />, 'Dealer view')}
            {me.role === 'dealer_admin' && item('#/escalations', route === 'escalations', <IBell />, 'Escalated items')}
            {can(me, 'reports') && item('#/reports', route === 'reports', <IReport />, 'Reports & budget')}
            {inOutlet && <>
              <div className="nav-section">OUTLET · {me.site_name.toUpperCase()}</div>
              {item(`#/outlet/${OUTLET}`, route === 'outlet', <IGrid />, 'Outlet overview')}
            </>}
          </>}
          {!viewer && <>
            <div className="nav-section">WORKSHOP · {me.site_name.toUpperCase()}</div>
            {['workshop_manager', 'supervisor'].includes(me.role) && item('#/today', route === 'today', <IHome />, 'Today',
              F?.approvals > 0 ? <span className="badge b-amber">{F.approvals}</span> : null)}
            {item('#/equipment', ['equipment', 'assets', 'asset', 'machine'].includes(route), <IGrid />, 'Machines')}
            {item('#/planning', route === 'planning', <ICalendar />, 'Maintenance due & planning',
              F?.planning.overdue > 0 ? <span className="badge b-red">{F.planning.overdue}</span> : F?.planning.due_soon > 0 ? <span className="badge b-amber">{F.planning.due_soon}</span> : null)}
            {can(me, 'alerts') && item('#/alerts', route === 'alerts', <IBell />, 'Alerts & reminders',
              (F?.alerts.critical ?? 0) > 0 ? <span className="badge b-red">{F.alerts.critical}</span> : null)}
            {can(me, 'work.approve') && item('#/approvals', route === 'approvals', <ICheckCircle />, 'Approvals',
              F?.approvals > 0 ? <span className="badge b-amber">{F.approvals}</span> : null)}
            {item('#/service', route === 'service', <IWrench />, 'Maintenance completion',
              F && F.completion.breakdowns + F.completion.planned > 0 ? <span className="badge b-slate">{F.completion.breakdowns + F.completion.planned}</span> : null)}
            {item('#/monitoring', route === 'monitoring', <ILift />, 'Lift monitoring', F?.register.lifts_down > 0 ? <span className="badge b-red">{F.register.lifts_down} not working</span> : null)}
            {item('#/tickets', route === 'tickets' || route === 'ticket', <ITicket />, 'Breakdown tickets', tsum.data?.open > 0 ? <span className="badge b-red">{tsum.data.open}</span> : null)}
            {can(me, 'vendors.read') && item('#/vendors', route === 'vendors', <IUsers />, 'Vendors & SLA')}
          </>}
          {(can(me, 'settings.write') || can(me, 'users.invite') || can(me, 'master.edit') || can(me, 'floor') || (!viewer && can(me, 'reports'))) && <div className="nav-section">MANAGE</div>}
          {!viewer && can(me, 'reports') && item('#/reports', route === 'reports', <IReport />, 'Reports & budget')}
          {can(me, 'settings.write') && item('#/settings', route === 'settings', <ISettings />, 'Settings')}
          {can(me, 'master.edit') && item('#/masters', route === 'masters', <IDatabase />, 'Master lists')}
          {can(me, 'audit.read') && item('#/audit', route === 'audit', <IFile />, 'Audit log')}
          {can(me, 'users.invite') && item('#/users', route === 'users', <IUsers />, 'Users')}
          {can(me, 'master.edit') && item('#/onboarding/1', route === 'onboarding', <IPlus />, 'Dealer onboarding', <span className="badge b-slate" title="Proposed workflow">PROPOSED</span>)}
          {can(me, 'floor') && item(APP_PATH, false, <IWrench />, 'Phone app (/app)')}
          {can(me, 'master.edit') && <button className="nav-item nav-reset" onClick={resetDemo} disabled={resetting}><IUndo /> {resetting ? 'Resetting…' : 'Reset demo'}</button>}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <h1>{inOutlet && route !== 'outlet' ? <><a href={`#/outlet/${OUTLET}`} className="crumb-link">{me.site_name}</a> · </> : null}{title}</h1>
          <span className="demo-pill" title="Demo environment: seeded and simulated data for the pitch, not from a real workshop">Demo environment</span>
          <div className="spacer" />
          <RoleSwitch />
        </header>
        <FlowCtx.Provider value={F}><main className="content">{page}</main></FlowCtx.Provider>
      </div>
    </div>
  )
}
