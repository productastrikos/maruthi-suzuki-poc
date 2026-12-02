import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { AlertList } from '../components'

export default function Alerts() {
  const [scope, setScope] = useState('active')
  const alerts = usePoll<Any[]>(`/api/v1/alerts?status=${scope}&limit=150`, 3000)
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Lift Alerts</h2>
          <div className="sub">From the lift sensors: IoT rules, baseline deviations, safety rules and device health</div>
        </div>
        <div className="tabs">
          {[['active', 'Active'], ['resolved', 'Resolved'], ['all', 'All']].map(([v, l]) => (
            <button key={v} className={`tab ${scope === v ? 'active' : ''}`} onClick={() => setScope(v)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="card">
        <div style={{ paddingTop: 6 }}>
          {alerts.data ? <AlertList alerts={alerts.data} onChange={alerts.reload} /> : <div className="loading">Loading…</div>}
        </div>
      </div>
    </>
  )
}
