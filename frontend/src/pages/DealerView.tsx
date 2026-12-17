// Dealer view: one parent dealer's outlets (scope-filtered on the server), on the map and by on-time maintenance.
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { DataBadge, KpiCard } from '../components'
import IndiaMap, { onTimeColor } from '../geo/IndiaMap'
import { IActivity, IAlert, IGauge, IGrid } from '../icons'
import { num } from '../format'

export default function DealerView({ dealerId }: { dealerId: string }) {
  const s = usePoll<Any>(`/api/v1/network/summary?dealer=${encodeURIComponent(dealerId)}`, 60000).data
  const [picked, setPicked] = useState<Any>(null)
  if (!s) return <div className="loading">Loading dealer…</div>
  if (!s.outlets.length) return <div className="card"><div className="empty">This dealer is outside your scope.</div></div>
  const k = s.kpis
  const name = s.outlets[0].dealer_name
  const chart = [...s.outlets].sort((a: Any, b: Any) => a.on_time_pct - b.on_time_pct).map((o: Any) => ({ name: o.name.replace(`${name} – `, ''), on_time_pct: o.on_time_pct }))
  return (
    <>
      <div className="page-head">
        <div><h2>{name}</h2><div className="sub">Parent dealer · RO {s.outlets[0].ro_name} · {s.count} outlets · machine maintenance across all outlets</div></div>
        <span className="badge b-amber" style={{ fontSize: 12, padding: '5px 10px' }}>DEMO NETWORK: ILLUSTRATIVE DATA</span>
      </div>
      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <KpiCard icon={<IGrid />} title="Outlets" value={s.count} subs={[{ lbl: 'Machines', val: s.outlets.reduce((a: number, o: Any) => a + o.machines, 0) }]} status={{ text: 'IN YOUR SCOPE', tone: 'muted' }} />
        <KpiCard icon={<IActivity />} title="On-time maintenance" value={k.on_time.value} unit="%" subs={[{ lbl: 'Previous 90 days', val: `${k.on_time.prev}%` }]} status={{ text: k.on_time.value >= 90 ? 'ON TRACK' : 'NEEDS ATTENTION', tone: k.on_time.value >= 90 ? 'good' : 'warn' }} />
        <KpiCard icon={<IGauge />} title="Machine availability" value={num(k.availability.value, 1)} unit="%" subs={[{ lbl: 'Not working', val: k.not_working.value }]} status={{ text: 'MACHINES WORKING', tone: 'good' }} />
        <KpiCard icon={<IAlert />} title="Late maintenance" value={k.late.value} unit="jobs" subs={[{ lbl: 'Missing mandatory', val: s.missing_mandatory.length }]} status={{ text: k.late.value ? 'FOLLOW UP' : 'NONE LATE', tone: k.late.value ? 'warn' : 'good' }} />
      </div>
      <div className="grid row-charts" style={{ marginTop: 0, marginBottom: 14 }}>
        <div className="card">
          <div className="card-head" style={{ paddingBottom: 10 }}><div><div className="card-title">Outlets on the map</div><div className="card-sub">Dot colour = on-time maintenance · blue ring = pilot outlet</div></div></div>
          <IndiaMap outlets={s.outlets} onPick={setPicked} picked={picked} height={430} />
          {picked && <div className="outlet-card"><b>{picked.name}</b><div className="card-sub">{picked.format_name} · {picked.on_time_pct}% on time · {picked.machines} machines</div>
            {picked.pilot && <a className="btn btn-sm btn-primary" href="#/equipment" style={{ marginTop: 6 }}>Open outlet</a>}</div>}
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">On-time maintenance by outlet</div><div className="card-sub">Jobs done on or before the due date · last 90 days</div></div><DataBadge /></div>
          <div style={{ height: 430, padding: '8px 12px 8px 4px' }}>
            <ResponsiveContainer>
              <BarChart data={chart} layout="vertical" margin={{ left: 20, right: 36 }}>
                <CartesianGrid stroke="#eef1f5" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#8a93a3' }} unit="%" />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: '#5d6573' }} />
                <Tooltip formatter={(v) => [`${v}%`, 'On time']} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="on_time_pct" fill="#257de0" radius={[0, 4, 4, 0]} barSize={13}>
                  <LabelList dataKey="on_time_pct" position="right" formatter={(v: number) => `${v}%`} style={{ fontSize: 11, fill: '#3c4452' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><div><div className="card-title">Outlets</div><div className="card-sub">Open the pilot outlet's machine register</div></div><DataBadge /></div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Outlet</th><th>Format</th><th className="num">Machines</th><th>On-time</th><th className="num">Availability</th><th className="num">Late</th><th className="num">Not working</th><th></th></tr></thead>
            <tbody>{s.outlets.map((o: Any) => (
              <tr key={o.code}><td><b>{o.name}</b><div className="card-sub">{o.code} · {o.city}</div></td><td>{o.format_name}</td><td className="num">{o.machines}</td>
                <td><b style={{ color: onTimeColor(o.on_time_pct) }}>{o.on_time_pct}%</b></td><td className="num">{o.availability_pct}%</td><td className="num">{o.late}</td>
                <td className="num">{o.not_working}</td><td>{o.pilot ? <a className="btn btn-sm btn-primary" href="#/equipment">Open outlet</a> : <span className="card-sub">demo outlet</span>}</td></tr>))}</tbody>
          </table>
        </div>
      </div>
    </>
  )
}
