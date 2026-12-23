// One outlet, reached from the network map. HO / RO / admin / dealer users look at it read-only; the pilot outlet has
// machine-level records, the other outlets show their summary.
import { usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { num } from '../format'
import { ICalendar, IGrid, ILift, ITicket } from '../icons'
import Equipment from './Equipment'
import LiftMonitoring from './LiftMonitoring'
import Planning from './Planning'
import Tickets from './Tickets'

const TABS: [string, string, (p: { size?: number }) => React.ReactNode][] = [
  ['overview', 'Overview', IGrid], ['machines', 'Machines', IGrid], ['maintenance', 'Maintenance due', ICalendar], ['lifts', 'Lifts', ILift],
  ['breakdowns', 'Breakdowns', ITicket]]

function Trend({ months }: { months: Any[] }) {
  const max = 100
  return (
    <div className="ov-trend">
      {months.map((m, i) => (
        <div key={m.month} className="ov-bar">
          <span className="ov-v">{m.pct}%</span>
          <i style={{ height: `${(m.pct / max) * 100}%`, background: i === months.length - 1 ? 'var(--green)' : m.pct < 75 ? 'var(--amber)' : '#7aa7e8' }} />
          <span className="ov-m">{m.month}{i === 0 ? ' (go-live)' : ''}</span>
        </div>))}
    </div>
  )
}

export default function OutletView({ code, tab }: { code: string; tab: string }) {
  const me = useSession()
  const s = usePoll<Any>('/api/v1/network/summary', 60000)
  const lifts = usePoll<Any>(code === 'S01-01' ? '/api/v1/monitoring/lifts' : null, 30000)
  const o: Any = s.data?.outlets?.find((x: Any) => x.code === code)
  if (!s.data) return <div className="loading">Loading outlet…</div>
  if (!o) return <div className="card"><div className="empty">This outlet is outside your scope.</div></div>
  const pilot = !!o.pilot
  return (
    <>
      <div className="page-head">
        <div>
          <div className="crumb"><a href="#/landing">{me?.role === 'dealer_admin' ? 'Dealer home' : 'Network'}</a> › {o.name}</div>
          <h2>{o.name}</h2>
          <div className="sub">{o.format_name} · {o.dealer_name} · {o.ro_name} · {o.city}</div>
        </div>
        {pilot && (
          <div className="tabs" role="tablist">
            {TABS.map(([k, label]) => <a key={k} role="tab" className={`tab ${tab === k ? 'active' : ''}`} href={`#/outlet/${code}/${k}`}>{label}</a>)}
          </div>)}
      </div>
      {(!pilot || tab === 'overview') && (
        <>
          <div className="ov-kpis">
            <div className="ov-kpi"><b>{o.on_time_pct}%</b><span>On-time maintenance (90 days)</span></div>
            <div className="ov-kpi"><b>{num(o.availability_pct, 1)}%</b><span>Machine availability</span></div>
            <div className="ov-kpi"><b>{o.late}</b><span>Late jobs</span></div>
            <div className="ov-kpi"><b>{o.not_working}</b><span>Machines not working</span></div>
            <div className="ov-kpi"><b>{o.machines}</b><span>Machines</span></div>
          </div>
          {pilot ? (
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 14 }}>
              <div className="card">
                <div className="card-head"><div><div className="card-title">On-time maintenance since go-live</div>
                  <div className="card-sub">From {o.trend?.[0]?.pct}% in the first month to {o.on_time_pct}% now</div></div></div>
                {o.trend && <Trend months={o.trend} />}
              </div>
              <div className="card">
                <div className="card-head"><div><div className="card-title">Lifts</div><div className="card-sub">One line per lift</div></div>
                  <a className="btn btn-sm" href={`#/outlet/${code}/lifts`}>Details</a></div>
                <div className="today-list">
                  {(lifts.data?.lifts ?? []).map((l: Any) => (
                    <div key={l.id} className="today-row"><span className="today-main"><b>{l.summary?.text}</b></span></div>))}
                </div>
              </div>
            </div>
          ) : (
            <div className="card" style={{ marginTop: 14 }}><div className="empty">Machine-level records are kept for the pilot outlet only. This outlet shows its summary.</div></div>
          )}
        </>
      )}
      {pilot && tab === 'machines' && <Equipment readOnly />}
      {pilot && tab === 'maintenance' && <Planning />}
      {pilot && tab === 'lifts' && <LiftMonitoring />}
      {pilot && tab === 'breakdowns' && <Tickets />}
    </>
  )
}
