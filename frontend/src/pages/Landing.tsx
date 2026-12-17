// HO / RO / dealer landing page: machine health across the network (scope-filtered on the server).
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { DataBadge, KpiCard } from '../components'
import { dateTimeIST, inr, num } from '../format'
import IndiaMap, { onTimeColor } from '../geo/IndiaMap'
import { IActivity, IAlert, IClock, IGauge, ILift, IShield } from '../icons'

const BLUE = '#257de0'

function Trend({ k }: { k: Any }) {
  const d = Math.round((k.value - k.prev) * 10) / 10
  if (!d) return <span className="trend flat">→ no change</span>
  const good = (d > 0) === (k.good === 'up')
  return <span className={`trend ${good ? 'up' : 'down'}`}>{d > 0 ? '▲' : '▼'} {Math.abs(d)}{k.unit} vs previous 90 days</span>
}

function BarCard({ title, sub, rows }: { title: string; sub: string; rows: Any[] }) {
  const [table, setTable] = useState(false)
  return (
    <div className="card">
      <div className="card-head"><div><div className="card-title">{title}</div><div className="card-sub">{sub}</div></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><DataBadge label="Demo data" /><button className="btn btn-sm" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button></div></div>
      {table ? (
        <table className="t" style={{ marginTop: 8 }}><thead><tr><th>Group</th><th className="num">Outlets</th><th className="num">On time</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{r.label}</td><td className="num">{r.outlets}</td><td className="num">{r.on_time_pct}%</td></tr>)}</tbody></table>
      ) : (
        <div style={{ height: Math.max(180, rows.length * 34 + 30), padding: '6px 12px 8px 4px' }}>
          <ResponsiveContainer>
            <BarChart data={rows} layout="vertical" margin={{ left: 10, right: 40 }}>
              <CartesianGrid stroke="#eef1f5" horizontal={false} />
              <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#8a93a3' }} unit="%" />
              <YAxis type="category" dataKey="label" width={150} tick={{ fontSize: 12, fill: '#3c4452' }} />
              <Tooltip formatter={(v) => [`${v}%`, 'On-time maintenance']} contentStyle={{ fontSize: 12, borderRadius: 8 }} cursor={{ fill: '#f3f5f8' }} />
              <Bar dataKey="on_time_pct" fill={BLUE} radius={[0, 4, 4, 0]} barSize={16}>
                <LabelList dataKey="on_time_pct" position="right" formatter={(v: number) => `${v}%`} style={{ fontSize: 12, fill: '#3c4452', fontWeight: 600 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

export default function Landing() {
  const me = useSession()
  const [f, setF] = useState({ format: '', region: '', ro: '', dealer: '', band: '' })
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  const s = usePoll<Any>(`/api/v1/network/summary${qs ? `?${qs}` : ''}`, 60000).data
  const [picked, setPicked] = useState<Any>(null)
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))
  const b = s?.benefits
  const n = s?.count ?? 0
  const benefit = useMemo(() => b ? {
    cost: b.per_outlet_month.cost_saved_inr * n, days: b.per_outlet_month.man_days_saved * n, paper: b.per_outlet_month.a3_sheets_saved * n,
  } : null, [b, n])
  if (!s) return <div className="loading">Loading the network…</div>
  const k = s.kpis
  const openOutlet = (o: Any) => (o.pilot ? '#/equipment' : `#/dealer/${o.dealer}`)
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Machine health across the network</h2>
          <div className="sub">As of {dateTimeIST(s.as_of)} · {s.count} outlets · {s.dealers} dealers in your scope ({me?.name})</div>
        </div>
        <span className="badge b-amber" style={{ fontSize: 12, padding: '5px 10px' }}>DEMO NETWORK: ILLUSTRATIVE DATA</span>
      </div>

      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
        <KpiCard icon={<IGauge />} title="Machine availability" value={num(k.availability.value, 1)} unit="%" subs={[{ lbl: 'Trend', val: <Trend k={k.availability} /> }]}
          status={{ text: 'MACHINES WORKING', tone: k.availability.value >= 97 ? 'good' : 'warn' }} />
        <KpiCard icon={<IActivity />} title="On-time maintenance · 90 days" value={k.on_time.value} unit="%" subs={[{ lbl: 'Trend', val: <Trend k={k.on_time} /> }]}
          status={{ text: k.on_time.value >= 90 ? 'ON TRACK' : 'NEEDS ATTENTION', tone: k.on_time.value >= 90 ? 'good' : 'warn' }} />
        <KpiCard icon={<IClock />} title="Late maintenance" value={k.late.value} unit="jobs" subs={[{ lbl: 'Trend', val: <Trend k={k.late} /> }]}
          status={{ text: k.late.value ? 'FOLLOW UP' : 'NONE LATE', tone: k.late.value ? 'warn' : 'good' }} />
        <KpiCard icon={<IAlert />} title="Machines not working" value={k.not_working.value} unit="machines"
          subs={[{ lbl: 'Hours not working', val: `${num(k.not_working.hours, 1)} h` }, { lbl: 'Trend', val: <Trend k={k.not_working} /> }]}
          status={{ text: k.not_working.value ? 'UNDER REPAIR' : 'ALL WORKING', tone: k.not_working.value ? 'bad' : 'good' }} />
        <KpiCard icon={<IShield />} title="AMC / calibration coverage" value={k.coverage.value} unit="%" subs={[{ lbl: 'Trend', val: <Trend k={k.coverage} /> }]}
          status={{ text: 'CONTRACTS', tone: 'muted' }} />
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="filters">
          <div className="field"><label>Outlet format</label><select value={f.format} onChange={(e) => set('format', e.target.value)}>
            <option value="">All formats</option>{s.filters.formats.map((x: Any) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></div>
          <div className="field"><label>Region</label><select value={f.region} onChange={(e) => set('region', e.target.value)}>
            <option value="">All regions</option>{s.filters.regions.map((r: string) => <option key={r}>{r}</option>)}</select></div>
          <div className="field"><label>Regional office</label><select value={f.ro} onChange={(e) => set('ro', e.target.value)}>
            <option value="">All ROs</option>{s.filters.ros.map(([c, nme]: string[]) => <option key={c} value={c}>{nme}</option>)}</select></div>
          <div className="field"><label>Dealer</label><select value={f.dealer} onChange={(e) => set('dealer', e.target.value)}>
            <option value="">All dealers</option>{s.filters.dealers.map(([c, nme]: string[]) => <option key={c} value={c}>{nme}</option>)}</select></div>
          <div className="field"><label>On-time band</label><select value={f.band} onChange={(e) => set('band', e.target.value)}>
            <option value="">All</option><option value="good">90% and above</option><option value="watch">75–89%</option><option value="bad">Below 75%</option></select></div>
          <button className="btn" style={{ alignSelf: 'end' }} onClick={() => setF({ format: '', region: '', ro: '', dealer: '', band: '' })}>Reset filters</button>
        </div>
      </div>

      <div className="grid row-main">
        <div className="card">
          <div className="card-head" style={{ paddingBottom: 10 }}>
            <div><div className="card-title">Outlets on the map</div><div className="card-sub">Dot colour = on-time maintenance · size = machine count · blue ring = pilot outlet</div></div>
            <div className="map-legend"><span><i style={{ background: '#17a05d' }} />≥ 90%</span><span><i style={{ background: '#e08a00' }} />75–89%</span>
              <span><i style={{ background: '#e0453a' }} />&lt; 75%</span></div>
          </div>
          <IndiaMap outlets={s.outlets} onPick={setPicked} picked={picked} region={f.region} onRegion={(r) => set('region', r)} />
          {picked && (
            <div className="outlet-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{picked.name}</b><button className="btn btn-sm" onClick={() => setPicked(null)}>✕</button></div>
              <div className="card-sub">{picked.code} · {picked.format_name} · {picked.dealer_name} · RO {picked.ro_name}</div>
              <div className="kv" style={{ padding: '8px 0', gridTemplateColumns: '170px 1fr' }}>
                <span className="k">On-time maintenance</span><span style={{ color: onTimeColor(picked.on_time_pct), fontWeight: 700 }}>{picked.on_time_pct}%</span>
                <span className="k">Machines / lifts</span><span>{picked.machines} / {picked.lifts}</span>
                <span className="k">Late · not working</span><span>{picked.late} · {picked.not_working}</span>
              </div>
              <a className="btn btn-primary btn-sm" href={openOutlet(picked)}>Open outlet</a>
            </div>
          )}
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card">
            <div className="card-head"><div><div className="card-title">Needs attention</div><div className="card-sub">Lowest on-time maintenance in the selection</div></div><DataBadge /></div>
            <div className="list" style={{ marginTop: 6 }}>
              {s.needs_attention.map((o: Any) => (
                <a className="list-item" key={o.code} href={openOutlet(o)} style={{ color: 'inherit', textDecoration: 'none' }}>
                  <div className="li-main"><div className="li-title">{o.name}</div><div className="li-detail">{o.format_name} · {o.late} late · {o.not_working} not working</div></div>
                  <b style={{ color: onTimeColor(o.on_time_pct) }}>{o.on_time_pct}%</b>
                </a>))}
            </div>
          </div>
          {s.pilot && (
            <div className="card pilot-card">
              <div className="card-head"><div><div className="card-title">Pilot spotlight · {s.pilot.name}</div><div className="card-sub">IoT pilot outlet: two-post lift monitoring (on hold while the expert reworks it)</div></div><ILift /></div>
              <div style={{ padding: '6px 16px 14px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <a className="btn btn-sm btn-primary" href="#/equipment">Open outlet</a><a className="btn btn-sm" href="#/monitoring">Lift monitoring</a>
              </div>
            </div>)}
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head"><div><div className="card-title">Outlets missing mandatory machines</div>
          <div className="card-sub">Machine types the outlet's format must have (master lists) compared with what is registered</div></div><DataBadge /></div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Outlet</th><th>Format</th><th>Missing</th></tr></thead>
            <tbody>{s.missing_mandatory.slice(0, 15).map((m: Any) => (
              <tr key={m.outlet}><td><b>{m.name}</b><div className="card-sub">{m.outlet}</div></td><td>{m.format}</td>
                <td>{m.missing.map((x: Any) => <div key={x.type_code}>{x.name}: has {x.have}, needs {x.need}</div>)}</td></tr>))}</tbody>
          </table>
          {!s.missing_mandatory.length && <div className="empty">Every outlet in the selection has its mandatory machines.</div>}
          {s.missing_mandatory.length > 15 && <div className="foot-note"><span>Showing 15 of {s.missing_mandatory.length}. The full list is in the overview report.</span></div>}
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 14 }}>
        <BarCard title="On-time maintenance by region" sub="Weighted by machine count · last 90 days" rows={s.by_region} />
        <BarCard title="On-time maintenance by outlet format" sub="Weighted by machine count · last 90 days" rows={s.by_format} />
      </div>

      {benefit && (
        <div className="card benefits" style={{ marginTop: 14 }}>
          <div className="card-head"><div><div className="card-title">Benefits (estimate) · for MSIL's DE scorecard</div><div className="card-sub">{b.note}</div></div>
            <span className="badge b-amber">ESTIMATE</span></div>
          <div className="benefit-row">
            <div><span className="benefit-v">{inr(benefit.cost)}</span><span className="benefit-l">cost saved per month</span></div>
            <div><span className="benefit-v">{num(benefit.days, 0)}</span><span className="benefit-l">man-days saved per month</span></div>
            <div><span className="benefit-v">{num(benefit.paper, 0)}</span><span className="benefit-l">A3 paper sheets saved per month</span></div>
          </div>
          <div className="foot-note"><span>{b.basis.join(' · ')} · for {n} outlets in the selection.</span></div>
        </div>)}
    </>
  )
}
