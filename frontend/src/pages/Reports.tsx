// Reports (Excel and PDF, filtered by the user's scope on the server) and the maintenance budget for the financial year.
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { usePoll, type Any } from '../api'
import { useFileUrl, useSession } from '../auth'
import { DataBadge } from '../components'
import { inr } from '../format'
import { IReport } from '../icons'

export default function Reports() {
  const me = useSession()
  const file = useFileUrl()
  const [tab, setTab] = useState<'reports' | 'budget'>('reports')
  const machines = usePoll<Any>('/api/v1/equipment?include_retired=true', 120000).data
  const budget = usePoll<Any>(tab === 'budget' ? '/api/v1/budget' : null, 120000).data
  const [mid, setMid] = useState('')
  const [table, setTable] = useState(false)
  return (
    <>
      <div className="page-head"><div><h2>Reports &amp; budget</h2>
        <div className="sub">Downloads cover only what your role can see ({me?.name}) · all figures are demo data</div></div></div>
      <div className="card">
        <div className="card-head"><div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'reports'} className={`tab ${tab === 'reports' ? 'active' : ''}`} onClick={() => setTab('reports')}>Reports</button>
          <button role="tab" aria-selected={tab === 'budget'} className={`tab ${tab === 'budget' ? 'active' : ''}`} onClick={() => setTab('budget')}>Budget</button>
        </div><DataBadge /></div>
        {tab === 'reports' ? (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', padding: 16 }}>
            <div className="report-card">
              <div className="card-title">Overview report</div>
              <div className="card-sub">All machines in your scope: status, schedule, next due date and remarks, plus a summary of the outlets you can see.</div>
              <div className="report-actions">
                <a className="btn btn-primary" href={file('/api/v1/reports/overview.xlsx')}><IReport size={14} /> Excel</a>
                <a className="btn" href={file('/api/v1/reports/overview.pdf')}><IReport size={14} /> PDF</a>
              </div>
            </div>
            <div className="report-card">
              <div className="card-title">Machine report</div>
              <div className="card-sub">Maintenance history, purchase cost, total maintenance spend to date and current value after depreciation.</div>
              {machines ? (
                <div className="report-actions">
                  <select value={mid} onChange={(e) => setMid(e.target.value)}><option value="">Choose a machine…</option>
                    {machines.items.map((i: Any) => <option key={i.id} value={i.id}>{i.name} ({i.id}){i.retired ? ' · deactivated' : ''}</option>)}</select>
                  <a className={`btn btn-primary ${mid ? '' : 'disabled'}`} aria-disabled={!mid} href={mid ? file(`/api/v1/reports/machine/${mid}.xlsx`) : undefined}><IReport size={14} /> Excel</a>
                  <a className={`btn ${mid ? '' : 'disabled'}`} aria-disabled={!mid} href={mid ? file(`/api/v1/reports/machine/${mid}.pdf`) : undefined}><IReport size={14} /> PDF</a>
                </div>
              ) : <div className="card-sub">Machine-level records exist for the pilot outlet only.</div>}
            </div>
          </div>
        ) : !budget ? <div className="loading">Loading budget…</div> : (
          <div style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div><div className="card-title">Planned vs actual maintenance cost · {budget.fy}</div><div className="card-sub">April to March, by quarter</div></div>
              <button className="btn btn-sm" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button>
            </div>
            {table ? (
              <table className="t"><thead><tr><th>Quarter</th><th className="num">Planned</th><th className="num">Actual</th><th className="num">Difference</th></tr></thead>
                <tbody>{budget.quarters.map((q: Any) => <tr key={q.label}><td>{q.label}{q.current && ' · current'}</td><td className="num">{inr(q.planned)}</td>
                  <td className="num">{q.actual == null ? '—' : inr(q.actual)}</td><td className="num">{q.actual == null ? '—' : inr(q.actual - q.planned)}</td></tr>)}</tbody></table>
            ) : (
              <div style={{ height: 300 }}>
                <ResponsiveContainer>
                  <BarChart data={budget.quarters} margin={{ left: 10 }}>
                    <CartesianGrid stroke="#eef1f5" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#5d6573' }} />
                    <YAxis tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} tick={{ fontSize: 11, fill: '#8a93a3' }} />
                    <Tooltip formatter={(v: number) => inr(v)} contentStyle={{ fontSize: 12, borderRadius: 8 }} cursor={{ fill: '#f3f5f8' }} />
                    <Legend />
                    <Bar dataKey="planned" name="Planned" fill="#257de0" radius={[4, 4, 0, 0]} barSize={26} />
                    <Bar dataKey="actual" name="Actual" fill="#f47230" radius={[4, 4, 0, 0]} barSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <ul className="assumptions">{budget.assumptions.map((a: string) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
      </div>
    </>
  )
}
