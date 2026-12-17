import { useEffect, useState } from 'react'
import { postJSON, usePoll, type Any } from './api'
import { can, clearSession, useSession } from './auth'
import { DataBadge } from './components'
import { FlowCtx } from './flow'
import { SHOW_IOT } from './config'
import { initLang } from './i18n'
import { IBell, ICalendar, ICheckCircle, IDatabase, IFile, IGrid, ILift, ILogout, IReport, ISettings, ITicket, IUsers, IPlus, IWrench } from './icons'
import { FLOOR_ROLES, homeFor, isPhone, isViewer, ROLE_LABEL } from './roles'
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
import FloorApp from './pages/floor/FloorApp'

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

function usePhone() {
  const [phone, setPhone] = useState(isPhone())
  useEffect(() => {
    const on = () => setPhone(isPhone())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return phone
}

function IMap({ size = 16 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15M15 6v15" /></svg>)
}

const OUTLET_ROUTES = ['equipment', 'assets', 'asset', 'planning', 'alerts', 'approvals', 'service', 'monitoring', 'tickets', 'ticket', 'vendors',
  'machine', 'settings', 'lift']

export default function App() {
  const hash = useHash()
  const me = useSession()
  const phone = usePhone()
  useEffect(() => { initLang(me?.id, me?.lang) }, [me?.id, me?.lang])
  const parts = hash.replace(/^#\/?/, '').split('?')[0].split('/')
  const route = parts[0] || ''
  const outletUser = !!me && can(me, 'workshop.read')
  const flow = usePoll<Any>(me && can(me, 'workshop.read') ? '/api/v1/flow/summary' : null, 10000)
  const tsum = usePoll<Any>(me && can(me, 'workshop.read') ? '/api/v1/tickets/summary' : null, 15000)
  const reloadFlow = flow.reload
  const reloadTickets = tsum.reload
  useEffect(() => {
    const refresh = () => { reloadFlow(); reloadTickets() }
    window.addEventListener('iems:changed', refresh)
    return () => window.removeEventListener('iems:changed', refresh)
  }, [reloadFlow, reloadTickets])

  // where this user may be: technicians only get the shop floor; everyone else lands on their home
  const target = (() => {
    if (!me) return route === 'login' ? null : '#/login'
    if (route === 'login') return null            // the sign-in page is always reachable, also to switch accounts
    if (route === '' || route === 'tablet') return homeFor(me, phone)
    if (route === 'report' && parts[1]) return FLOOR_ROLES.includes(me.role) || me.role === 'workshop_manager' ? `#/floor/broken?machine=${parts[1]}` : `#/machine/${parts[1]}`
    if (me.role === 'technician' && route !== 'floor') return '#/floor/home'
    if (route === 'floor' && !can(me, 'floor')) return homeFor(me, phone)
    if (OUTLET_ROUTES.includes(route) && !outletUser) return homeFor(me, phone)
    if (['landing', 'dealer', 'network'].includes(route) && !can(me, 'network')) return homeFor(me, phone)
    if (['masters', 'audit', 'onboarding'].includes(route) && !can(me, 'master.edit')) return homeFor(me, phone)
    if (route === 'reports' && !can(me, 'reports')) return homeFor(me, phone)
    if (route === 'users' && !can(me, 'users.invite')) return homeFor(me, phone)
    if (route === 'alerts' && !can(me, 'alerts')) return homeFor(me, phone)
    if (route === 'approvals' && !can(me, 'work.approve')) return homeFor(me, phone)
    if (route === 'settings' && !can(me, 'settings.write')) return homeFor(me, phone)
    if (route === 'vendors' && !can(me, 'vendors.read')) return homeFor(me, phone)
    if (route === 'network') return '#/landing'
    return null
  })()
  useEffect(() => { if (target) window.location.replace(target) }, [target])

  if (route === 'login') return <Login />
  if (!me) return null
  if (target) return null
  if (route === 'floor') return <FloorApp parts={parts} />

  const signOut = async () => {
    try { await postJSON('/api/v1/auth/logout') } catch { /* already gone */ }
    clearSession()
    window.location.hash = '#/login'
  }
  const ro = !can(me, 'machine.edit')        // HO, RO, dealer and admin look at an outlet read-only
  let title = 'Workshop · Machines'
  let page: React.ReactNode = <Equipment readOnly={ro} />
  if (route === 'landing') {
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
    title = 'Outside companies & SLA'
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
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="./astrikos-logo.png" alt="Astrikos" className="brand-img" />
          <div className="brand-title">Intelligent Equipment<br />Management System</div>
        </div>
        <nav className="nav">
          {can(me, 'network') && <>
            <div className="nav-section">NETWORK</div>
            {item('#/landing', route === 'landing', <IMap />, me.role === 'dealer_admin' ? 'My outlets' : me.role === 'regional_viewer' ? 'My region' : 'Machine health')}
            {me.role === 'dealer_admin' && item(`#/dealer/${me.scope_ref}`, route === 'dealer', <IUsers />, 'Dealer view')}
          </>}
          {outletUser && <>
            <div className="nav-section">{viewer ? `PILOT OUTLET · ${me.site_name.toUpperCase()}` : 'WORKSHOP'}</div>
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
            {can(me, 'vendors.read') && item('#/vendors', route === 'vendors', <IUsers />, 'Outside companies & SLA')}
          </>}
          {(can(me, 'reports') || can(me, 'settings.write') || can(me, 'users.invite') || can(me, 'master.edit') || can(me, 'floor')) && <div className="nav-section">MANAGE</div>}
          {can(me, 'reports') && item('#/reports', route === 'reports', <IReport />, 'Reports & budget')}
          {can(me, 'settings.write') && item('#/settings', route === 'settings', <ISettings />, 'Settings')}
          {can(me, 'master.edit') && item('#/masters', route === 'masters', <IDatabase />, 'Master lists')}
          {can(me, 'audit.read') && item('#/audit', route === 'audit', <IFile />, 'Audit log')}
          {can(me, 'users.invite') && item('#/users', route === 'users', <IUsers />, 'Users')}
          {can(me, 'master.edit') && item('#/onboarding/1', route === 'onboarding', <IPlus />, 'Dealer onboarding', <span className="badge b-slate" title="Proposed workflow">PROPOSED</span>)}
          {can(me, 'floor') && item('#/floor/home', false, <IWrench />, 'Shop-floor view (phone)')}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <h1>{title}</h1>
          <DataBadge />
          <div className="spacer" />
          <div className="user-chip">
            <div><b>{me.person || me.name}</b><div className="card-sub">{ROLE_LABEL[me.role]}{me.role === 'workshop_manager' || me.role === 'supervisor' ? ` · ${me.site_name}` : ''}</div></div>
            <button className="btn btn-sm" onClick={signOut} title="Sign out and pick another demo account">Demo role switcher</button>
            <button className="btn btn-sm" onClick={signOut} aria-label="Sign out"><ILogout size={14} /></button>
          </div>
        </header>
        <FlowCtx.Provider value={F}><main className="content">{page}</main></FlowCtx.Provider>
      </div>
    </div>
  )
}
