// Escalated items: what went past its owner inside the outlet (technician -> supervisor -> workshop manager), and what went past
// the workshop manager too. The Dealer Admin sees this panel instead of outlet alerts.
import { usePoll, type Any } from '../api'
import { IAlert, IClock } from '../icons'
import { ROLE_LABEL } from '../roles'
import type { RoleKey } from '../auth'

export function EscalationsPanel({ compact }: { compact?: boolean }) {
  const e = usePoll<Any>('/api/v1/escalations', 30000)
  const items: Any[] = e.data?.items ?? []
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Escalated items · {e.data?.outlet ?? 'pilot outlet'}</div>
          <div className="card-sub">Escalation stays inside the outlet first (supervisor, then workshop manager); items still open after that show here</div></div>
        {compact && <a className="btn btn-sm" href="#/escalations">See all</a>}
      </div>
      {!e.data ? <div className="loading">Loading…</div> : !items.length ? <div className="empty">Nothing escalated.</div> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th></th><th>Item</th><th>Now with</th><th>Escalated from</th><th>Why</th></tr></thead>
            <tbody>{(compact ? items.slice(0, 4) : items).map((a) => (
              <tr key={a.id}>
                <td style={{ width: 28 }}>{a.owner?.role === 'dealer_admin' ? <IAlert size={16} color="var(--red)" /> : <IClock size={16} color="var(--amber)" />}</td>
                <td><b>{a.title}</b><div className="card-sub">{a.asset_name}{a.detail ? ` · ${a.detail}` : ''}</div></td>
                <td>{ROLE_LABEL[a.owner?.role as RoleKey] ?? a.owner?.role_label} · {a.owner?.name}</td>
                <td className="card-sub">{a.escalated_from ? `${ROLE_LABEL[a.escalated_from.role as RoleKey] ?? a.escalated_from.role_label} · ${a.escalated_from.name}` : '–'}</td>
                <td className="card-sub">{a.trigger}</td>
              </tr>))}</tbody>
          </table>
        </div>)}
    </div>
  )
}

export default function Escalations() {
  return (
    <>
      <div className="page-head"><div><h2>Escalated items</h2><div className="sub">Work that waited too long with its owner in your outlets</div></div></div>
      <EscalationsPanel />
    </>
  )
}
