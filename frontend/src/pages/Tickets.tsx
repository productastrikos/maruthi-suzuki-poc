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
  const q = new URLSearchParams()
  if (scope) q.set('status', scope)
  if (kind) q.set('asset_kind', kind)
  const list = usePoll<Any[]>(`/api/v1/tickets?${q.toString()}`, 5000)
  const s = usePoll<Any>('/api/v1/tickets/summary', 5000)
  const k = s.data

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Breakdown Tickets</h2>
          <div className="sub">Lifts and workshop equipment · raised from QR tags or the service desk · downtime and vendor SLA on every ticket</div>
        </div>
        <button className="btn btn-primary" onClick={() => setRaise(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPlus size={14} /> Raise ticket</button>
      </div>

      {k && (
        <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <KpiCard icon={<ITicket />} title="Open Tickets" value={k.open}
            subs={[{ lbl: 'Asset down', val: k.down }, { lbl: 'Waiting parts', val: k.waiting_parts }]}
            status={k.down ? { text: `${k.down} ASSETS DOWN`, tone: 'bad' } : { text: 'NORMAL', tone: 'good' }} />
          <KpiCard icon={<IAlert />} title="SLA At Risk" value={k.sla_breached_open}
            subs={[{ lbl: 'Open & overdue', val: k.sla_breached_open }, { lbl: 'Unassigned', val: k.unassigned }]}
            status={k.sla_breached_open ? { text: 'ESCALATED', tone: 'bad' } : { text: 'WITHIN SLA', tone: 'good' }} />
          <KpiCard icon={<IClock />} title="Avg Response · 90 d" value={num(k.avg_response_h_90d, 1)} unit="hrs"
            subs={[{ lbl: 'Response SLA met', val: `${k.response_sla_pct_90d ?? '–'}%` }, { lbl: 'Tickets', val: k.tickets_90d }]}
            status={{ text: (k.response_sla_pct_90d ?? 100) >= 90 ? 'ON TARGET' : 'BELOW 90% TARGET', tone: (k.response_sla_pct_90d ?? 100) >= 90 ? 'good' : 'warn' }} />
          <KpiCard icon={<IWrench />} title="Avg Time to Fix · 90 d" value={num(k.avg_resolution_h_90d, 1)} unit="hrs"
            subs={[{ lbl: 'Report → fix time', val: 'clock hours' }]} status={{ text: 'ALL ASSETS', tone: 'muted' }} />
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <div><div className="card-title">Tickets</div><div className="card-sub">{list.data?.length ?? 0} shown · click a row to open</div></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="tabs">
              {[['', 'All assets'], ['lift', 'Lifts'], ['equipment', 'Equipment']].map(([v, l]) => (
                <button key={v} className={`tab ${kind === v ? 'active' : ''}`} onClick={() => setKind(v)}>{l}</button>))}
            </div>
            <div className="tabs">
              {[['open', 'Open'], ['waiting_approval', 'Waiting for approval'], ['closed', 'Closed'], ['', 'All']].map(([v, l]) => (
                <button key={v} className={`tab ${scope === v ? 'active' : ''}`} onClick={() => setScope(v)}>{l}</button>))}
            </div>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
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
        </div>
      </div>
      {raise && <RaiseTicket onClose={() => setRaise(false)} onCreated={(t) => { setRaise(false); window.location.hash = `#/ticket/${t.id}` }} />}
    </>
  )
}
