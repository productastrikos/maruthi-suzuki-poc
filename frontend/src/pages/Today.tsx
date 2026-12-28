import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { IAlert, ICalendar, ICheckCircle, IClock, ILift, ITicket, IWrench } from '../icons'
import { shortName, shortTask, dueLabel, elapsed } from '../workshopText'

export default function Today() {
  const me = useSession()
  const [upcoming, setUpcoming] = useState(false)
  const [all, setAll] = useState(false)
  const ap = usePoll<Any>('/api/v1/approvals', 15000)
  const pl = usePoll<Any>('/api/v1/planning', 30000)
  const eq = usePoll<Any>('/api/v1/equipment', 30000)
  const lifts = usePoll<Any>('/api/v1/monitoring/lifts', 20000)
  const esc = usePoll<Any>('/api/v1/escalations', 30000)
  if (!me) return null
  const pending: Any[] = ap.data?.items ?? []
  const approvals = pending.filter(w => w.can_decide)
  const sent = new Set(pending.map(w => w.plan_id).filter(Boolean))
  const jobs: Any[] = (pl.data?.items ?? []).filter((p: Any) => p.days_left <= 7 && !sent.has(p.id))
    .sort((a: Any, b: Any) => a.days_left - b.days_left)
  const issues: Any[] = (eq.data?.items ?? []).filter((i: Any) => ['down', 'stopped', 'limited'].includes(i.status))
  const k = eq.data?.kpis
  const percent = k?.units ? Math.round(100 * k.units_running / k.units) : 0
  const ready = ap.data && pl.data && eq.data
  const failed = ap.error || pl.error || eq.error
  const tiles = [
    { label: 'Pending approvals', n: ap.data && approvals.length, href: '#/approvals', Icon: ICheckCircle, color: 'blue' },
    { label: 'Overdue jobs', n: ap.data && pl.data && jobs.filter(p => p.days_left < 0).length, href: '#/planning', Icon: IClock, color: 'red' },
    { label: 'Next 7 days', n: ap.data && pl.data && jobs.filter(p => p.days_left >= 0).length, href: '#/planning', Icon: ICalendar, color: 'sky' },
    { label: 'Equipment issues', n: eq.data && issues.length, href: '#/tickets', Icon: IAlert, color: 'amber' },
  ]
  const rows = [
    ...issues.map(i => {
      const t = i.open_tickets?.find((ticket: Any) => ticket.status !== 'waiting_approval') ?? i.open_tickets?.[0]
      return { name: i.name, text: t?.title || i.location, Icon: ITicket, color: 'red',
        status: i.status === 'limited' ? 'Limited use' : 'Out of service',
        href: t ? `#/ticket/${t.id}` : `#/machine/${i.id}`, action: t ? 'View ticket' : 'View details' }
    }),
    ...approvals.map(w => ({ name: w.asset.name, text: w.task || w.problem, Icon: ICheckCircle, color: 'sky',
      status: `Pending ${elapsed(w.waiting_h ?? 0)}`, href: `#/approvals?id=${w.id}`, action: 'Review' })),
  ]
  const work = jobs.filter(p => upcoming ? p.days_left >= 0 : p.days_left <= 0).map(p => ({
    name: p.asset.name, text: p.task, Icon: IWrench, color: p.days_left < 0 ? 'amber' : 'sky',
    status: dueLabel(p.days_left), href: `#/planning?job=${p.id}`, action: 'View job',
  }))
  const shown = upcoming ? work : [...rows, ...work]
  return <>
    <div className="page-head">
      <h2>Today</h2>
      <span className="focus-date"><ICalendar size={17} />{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })}</span>
    </div>
    <div className="focus-tiles">
      {tiles.map(({ label, n, href, Icon, color }) =>
        <a key={label} className={`card focus-tile ft-${color}`} href={href}>
          <span>{label}<strong>{n ?? '–'}</strong></span><i><Icon size={22} /></i>
        </a>)}
    </div>
    <div className="focus-grid">
      <section className="card">
        <div className="focus-head"><h3>{upcoming ? 'Upcoming jobs' : 'Needs attention'}</h3>
          <select aria-label="Show jobs" value={upcoming ? 'next' : 'now'} onChange={e => { setUpcoming(e.target.value === 'next'); setAll(false) }}>
            <option value="now">Priority</option><option value="next">Next 7 days</option>
          </select>
        </div>
        {!ready ? <div className="empty">{failed ? 'Workshop data unavailable. Retrying…' : 'Loading workshop…'}</div> : !shown.length ? <div className="empty">{upcoming ? 'No upcoming jobs' : 'Nothing needs attention'}</div> :
          shown.slice(0, all ? undefined : 5).map(({ name, text, Icon, color, status, href, action }) =>
            <a className={`focus-row ft-${color}`} key={href} href={href}>
              <i><Icon size={18} /></i><span className="focus-item"><b>{shortName(name)}</b><small>{shortTask(text)}</small></span>
              <span className="focus-status">{status}</span><strong>{action} →</strong>
            </a>)}
        {(shown.length > 5 || (!upcoming && !!esc.data?.items?.length)) && <div className="focus-foot">
          {shown.length > 5 && <button type="button" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${shown.length}`}</button>}
          {!upcoming && !!esc.data?.items?.length && <a href="#/escalations">Escalations ({esc.data.items.length}) →</a>}
        </div>}
      </section>
      <aside className="focus-side">
        <section className="card">
          <div className="focus-head"><h3>Equipment availability</h3><a href="#/equipment">View all →</a></div>
          {k && <div className="focus-availability">
            <div className="focus-donut" style={{ background: `conic-gradient(var(--blue) ${percent}%, #e5edfa 0)` }}><b>{k.units ? `${percent}%` : '–'}</b></div>
            <div className="focus-legend">
              <span>Running <b>{k.units_running}</b></span>
              <span>Limited use <b>{k.units_limited ?? 0}</b></span>
              <span>Out of service <b>{k.units_down}</b></span>
            </div>
          </div>}
        </section>
        <section className="card">
          <div className="focus-head"><h3>Lift status</h3><a href="#/monitoring">Monitor →</a></div>
          {lifts.data?.lifts.map((l: Any) => <a key={l.id} className="focus-lift" href={l.summary?.href || '#/monitoring'}>
            <ILift size={20} /><b>{l.id}</b><span className={`focus-status ft-${l.health.tone === 'good' ? 'green' : l.health.tone === 'warn' ? 'amber' : 'red'}`}>{l.health.status}</span>
          </a>)}
          {!lifts.data?.lifts.length && <div className="empty">{lifts.data ? 'No lifts connected' : 'Loading…'}</div>}
        </section>
      </aside>
    </div>
  </>
}
