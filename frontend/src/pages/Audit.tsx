// Audit log (Network Admin): who, when, entity, field, old value, new value.
import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { dateTimeIST } from '../format'

const ENTITIES = ['', 'machine', 'work_order', 'plan', 'plan_request', 'master', 'master_upload', 'type_request', 'alert', 'settings', 'user', 'session', 'bay']

export default function Audit() {
  const [entity, setEntity] = useState('')
  const rows = usePoll<Any[]>(`/api/v1/audit?limit=1000${entity ? `&entity=${entity}` : ''}`, 20000)
  const [q, setQ] = useState('')
  const shown = (rows.data ?? []).filter((r) => !q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <div className="page-head"><div><h2>Audit log</h2>
        <div className="sub">Every change to master lists, machine records, plans, evidence and approvals, with who did it and when · kept across demo resets</div></div></div>
      <div className="card">
        <div className="filters">
          <div className="field"><label>What</label><select value={entity} onChange={(e) => setEntity(e.target.value)}>
            {ENTITIES.map((e) => <option key={e} value={e}>{e ? e.replace('_', ' ') : 'Everything'}</option>)}</select></div>
          <div className="field" style={{ flex: 1 }}><label>Search</label><input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, machine, value…" /></div>
        </div>
        <div className="table-wrap"><table className="t">
          <thead><tr><th>When</th><th>Who</th><th>Role</th><th>What</th><th>Item</th><th>Action</th><th>Field</th><th>Old value</th><th>New value</th></tr></thead>
          <tbody>{shown.map((r) => <tr key={r.id}><td style={{ whiteSpace: 'nowrap' }}>{dateTimeIST(r.ts)}</td><td>{r.user_name}</td><td>{r.role ?? '—'}</td><td>{r.entity}</td>
            <td className="mono">{r.entity_id}</td><td>{r.action}</td><td>{r.field ?? '—'}</td><td className="audit-v">{r.old_value ?? '—'}</td><td className="audit-v">{r.new_value ?? '—'}</td></tr>)}</tbody>
        </table>{rows.data && !shown.length && <div className="empty">Nothing recorded yet.</div>}</div>
      </div>
    </>
  )
}
