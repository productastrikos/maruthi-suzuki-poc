import { shortName, shortTask } from '../workshopText'
import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { KpiCard } from '../components'
import { dateTimeIST, duration, inr, num } from '../format'
import { IClock, IPlus, ITicket, IWrench, IAlert } from '../icons'
import { Impact, Priority, RaiseTicket, SlaText, TicketStatus } from '../maint'

export default function Tickets() {
  const [scope, setScope] = useState('open')
  const [kind, setKind] = useState('')
  const [raise, setRaise] = useState(false)
  const [view, setView] = useState<'cards' | 'table'>('cards')
  const q = new URLSearchParams()
  if (scope) q.set('status', scope)
  if (kind) q.set('asset_kind', kind)
  const list = usePoll<Any[]>(`/api/v1/tickets?${q.toString()}`, 5000)
  const s = usePoll<Any>('/api/v1/tickets/summary', 5000)
  const k = s.data
  // most urgent first: machine down, then priority, then oldest
  const rank = (t: Any) => (t.status === 'closed' ? 9 : 0) + (t.impact === 'down' ? 0 : t.impact === 'limited' ? 1 : 2) * 3 + (({ P1: 0, P2: 1 } as Record<string, number>)[t.priority] ?? 2)
  const sorted = [...(list.data || [])].sort((a, b) => rank(a) - rank(b) || b.age_s - a.age_s)

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Breakdown tickets</h2>
        </div>
        <button className="btn btn-primary" onClick={() => setRaise(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPlus size={14} /> New ticket</button>
      </div>

      {k && (
        <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <KpiCard icon={<ITicket />} title="Open tickets" value={k.open}
            subs={[{ lbl: 'Out of service', val: k.down }, { lbl: 'Awaiting parts', val: k.waiting_parts }]}
            status={k.down ? { text: `${k.down} OUT OF SERVICE`, tone: 'bad' } : { text: 'NORMAL', tone: 'good' }} />
          <KpiCard icon={<IAlert />} title="Overdue SLA" value={k.sla_breached_open}
            subs={[{ lbl: 'Open & overdue', val: k.sla_breached_open }, { lbl: 'Unassigned', val: k.unassigned }]}
            status={k.sla_breached_open ? { text: 'ESCALATED', tone: 'bad' } : { text: 'WITHIN SLA', tone: 'good' }} />
          <KpiCard icon={<IClock />} title="Avg. response · 90d" value={num(k.avg_response_h_90d, 1)} unit="hrs"
            subs={[{ lbl: 'Response SLA met', val: `${k.response_sla_pct_90d ?? '–'}%` }, { lbl: 'Tickets', val: k.tickets_90d }]}
            status={{ text: (k.response_sla_pct_90d ?? 100) >= 90 ? 'ON TARGET' : 'BELOW 90% TARGET', tone: (k.response_sla_pct_90d ?? 100) >= 90 ? 'good' : 'warn' }} />
          <KpiCard icon={<IWrench />} title="Avg. repair time · 90d" value={num(k.avg_resolution_h_90d, 1)} unit="hrs"
            subs={[{ lbl: 'Report → fix time', val: 'clock hours' }]} status={{ text: 'ALL ASSETS', tone: 'muted' }} />
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <div><div className="card-title">Tickets ({list.data?.length ?? 0})</div></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <div className="tabs">
              {([['cards', 'Cards'], ['table', 'Table']] as const).map(([v, l]) => (
                <button key={v} className={`tab ${view === v ? 'active' : ''}`} onClick={() => setView(v)}>{l}</button>))}
            </div>
            <select className="role-select" value={kind} aria-label="Equipment category" onChange={e => setKind(e.target.value)}>
              <option value="">All categories</option><option value="lift">Lifts</option><option value="equipment">Other equipment</option>
            </select>
            <select className="role-select" value={scope} aria-label="Ticket status" onChange={e => setScope(e.target.value)}>
              <option value="open">Not closed</option><option value="waiting_approval">Pending approval</option>
              <option value="closed">Closed</option><option value="">All tickets</option>
            </select>
          </div>
        </div>
        {view === 'cards' && (
          <div className="tk-list">
            {sorted.map((t: Any) => (
              <a key={t.id} className={`tk-card tk-${t.priority} ${t.impact === 'down' && t.status !== 'closed' ? 'tk-down' : ''} ${t.status === 'closed' ? 'tk-closed' : ''}`} href={`#/ticket/${t.id}`}>
                <div className="tk-body">
                  <div className="tk-issue">{shortName(t.asset.name)}</div>
                  <div className="tk-asset">{shortTask(t.title)}</div>
                </div>
                <div className="ticket-summary">
                  <div><small>Assigned to</small>{t.sla.assignee?.name || 'Unassigned'}</div>
                  <div><small>Resolution</small><SlaText c={t.sla.resolution} /></div>
                  <div className="ticket-flags">
                    {['down','limited'].includes(t.impact) && t.status !== 'closed' && t.status !== 'waiting_approval' && <Impact i={t.impact} />}
                    <TicketStatus s={t.status} />
                  </div>
                  <strong>View ticket →</strong>
                </div>
              </a>))}
            {list.data && !list.data.length && <div className="empty">No tickets</div>}
          </div>)}
        {view === 'table' && <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Ticket</th><th>Asset</th><th>Issue</th><th>Priority</th><th>Status</th><th>Assigned to</th><th>Response SLA</th><th>Fix SLA</th><th className="num">Age</th><th className="num">Downtime</th></tr></thead>
            <tbody>
              {(list.data || []).map((t: Any) => (
                <tr key={t.id} className="click" onClick={() => { window.location.hash = `#/ticket/${t.id}` }}>
                  <td className="mono">{t.id}<div className="card-sub">{dateTimeIST(t.opened_at)}</div></td>
                  <td><b>{t.asset.name}</b><div className="card-sub">{t.asset.location}</div></td>
                  <td><b>{t.title}</b><div className="card-sub">{t.category} · {t.source}</div></td>
                  <td><Priority p={t.priority} /> <Impact i={t.impact} /></td>
                  <td><TicketStatus s={t.status} />{t.escalated_at && t.status !== 'closed' && <div><span className="badge b-purple" style={{ marginTop: 4 }}>ESCALATED</span></div>}</td>
                  <td>{t.sla.assignee ? <><b>{t.sla.assignee.type === 'vendor' ? String(t.sla.assignee.name).split(' ').slice(0, 2).join(' ') : t.sla.assignee.name}</b>
                    <div className="card-sub">{t.sla.assignee.type === 'vendor' ? `Outside company · ${t.sla.assignee.detail}` : t.sla.assignee.detail}</div></> : <span className="badge b-red">UNASSIGNED</span>}</td>
                  <td><SlaText c={t.sla.response} /></td>
                  <td><SlaText c={t.sla.resolution} /></td>
                  <td className="num">{duration(t.age_s)}</td>
                  <td className="num">{t.downtime_h ? `${num(t.downtime_h, 1)} h` : '—'}{t.downtime_cost ? <div className="card-sub">{inr(t.downtime_cost)}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data && !list.data.length && <div className="empty">No tickets</div>}
        </div>}
      </div>
      {raise && <RaiseTicket onClose={() => setRaise(false)} onCreated={(t) => { setRaise(false); window.location.hash = `#/ticket/${t.id}` }} />}
    </>
  )
}
