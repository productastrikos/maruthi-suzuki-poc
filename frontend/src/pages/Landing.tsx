// HO / RO / dealer landing page: machine health across the network (scope-filtered on the server).
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { EscalationsPanel } from './Escalations'
import { inr, num } from '../format'
import IndiaMap, { onTimeColor } from '../geo/IndiaMap'
import { ILift } from '../icons'

const TARGET = 90

/** One big number, one line under it. */
function BigKpi({ value, unit, label, k, tone, extra }: { value: React.ReactNode; unit?: string; label: string; k?: Any; tone?: 'good' | 'warn' | 'bad'; extra?: React.ReactNode }) {
  return (
    <div className={`big-kpi ${tone ? `bk-${tone}` : ''}`}>
      <div className="bk-v">{value}{unit && <small>{unit}</small>}</div>
      {extra && <div className="bk-x">{extra}</div>}
      <div className="bk-l">{label}</div>
      {k && <Trend k={k} />}
    </div>
  )
}

function Trend({ k }: { k: Any }) {
  const d = Math.round((k.value - k.prev) * 10) / 10
  if (!d) return <span className="trend flat">→ no change</span>
  const good = (d > 0) === (k.good === 'up')
  return <span className={`trend ${good ? 'up' : 'down'}`}>{d > 0 ? '▲' : '▼'} {Math.abs(d)}{k.unit} vs the previous 90 days</span>
}

function BarCard({ title, sub, rows: raw }: { title: string; sub: string; rows: Any[] }) {
  const [table, setTable] = useState(false)
  const rows = [...raw].sort((a, b) => a.on_time_pct - b.on_time_pct)          // the ones behind first
  return (
    <div className="card">
      <div className="card-head"><div><div className="card-title">{title}</div><div className="card-sub">{sub}</div></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><button className="btn btn-sm" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button></div></div>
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
              <ReferenceLine x={TARGET} stroke="#3c4452" strokeDasharray="4 4" label={{ value: `target ${TARGET}%`, position: 'top', fontSize: 11, fill: '#3c4452' }} />
              <Bar dataKey="on_time_pct" radius={[0, 4, 4, 0]} barSize={16}>
                {rows.map((r) => <Cell key={r.id} fill={onTimeColor(r.on_time_pct)} />)}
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
  const [allMissing, setAllMissing] = useState(false)
  const [shop, setShop] = useState('')                 // one workshop picked from the filter: the map zooms right into it
  const set = (k: keyof typeof f, v: string) => { setF((p) => ({ ...p, [k]: v })); setShop('') }
  const b = s?.benefits
  const n = s?.count ?? 0
  const benefit = useMemo(() => b ? {
    cost: b.per_outlet_month.cost_saved_inr * n, days: b.per_outlet_month.man_days_saved * n,
  } : null, [b, n])
  if (!s) return <div className="loading">Loading the network…</div>
  const k = s.kpis
  const openOutlet = (o: Any) => `#/outlet/${o.code}`
  const fmtName: Record<string, string> = Object.fromEntries(s.filters.formats.map((x: Any) => [x.code, x.name]))
  const pilot = s.pilot
  const total = s.outlets.reduce((a: number, o: Any) => a + (o.machines ?? 0), 0)
  // regional / dealer logins see only their outlets: zoom the map to them even with no filter set
  const scoped = !!me && me.role !== 'network_admin' && me.role !== 'ho_viewer'
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Machine health across the network</h2>
        </div>
      </div>

      {me?.role === 'dealer_admin' && <div style={{ marginBottom: 14 }}><EscalationsPanel compact /></div>}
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
          <div className="field"><label>Workshop</label><select value={shop} onChange={(e) => {
            setShop(e.target.value); const o = s.outlets.find((x: Any) => x.code === e.target.value); setPicked(o ?? null) }}>
            <option value="">All workshops ({s.outlets.length})</option>
            {[...s.outlets].sort((a: Any, b: Any) => a.name.localeCompare(b.name)).map((o: Any) => <option key={o.code} value={o.code}>{o.name}</option>)}</select></div>
          <div className="field"><label>On-time band</label><select value={f.band} onChange={(e) => set('band', e.target.value)}>
            <option value="">All</option><option value="good">90% and above</option><option value="watch">75–89%</option><option value="bad">Below 75%</option></select></div>
          <button className="btn" style={{ alignSelf: 'end' }} onClick={() => { setF({ format: '', region: '', ro: '', dealer: '', band: '' }); setShop(''); setPicked(null) }}>Reset filters</button>
        </div>
      </div>
      <div className="big-kpis">
        <BigKpi value={num(k.availability.value, 1)} unit="%" label="Machines working" k={k.availability}
          extra={`${num(Math.max(total - k.not_working.value, 0), 0)} of ${num(total, 0)} machines`} tone={k.availability.value >= 97 ? 'good' : 'warn'} />
        <BigKpi value={k.on_time.value} unit="%" label="Maintenance on time (90 days)" k={k.on_time} tone={k.on_time.value >= TARGET ? 'good' : 'warn'} />
        <BigKpi value={k.late.value} label="Late maintenance jobs" k={k.late} tone={k.late.value ? 'warn' : 'good'} />
        <BigKpi value={k.not_working.value} label="Machines not working" k={k.not_working} tone={k.not_working.value ? 'bad' : 'good'} />
        <BigKpi value={k.coverage.value} unit="%" label="Covered by AMC / calibration" k={k.coverage} />
      </div>


      <div className="grid row-main">
        <div className="card">
          <div className="card-head" style={{ paddingBottom: 10 }}>
            <div><div className="card-title">Outlets on the map</div><div className="card-sub">Dot colour = on-time maintenance · size = machine count · blue ring = pilot outlet</div></div>
            <div className="map-legend"><span><i style={{ background: '#17a05d' }} />≥ 90%</span><span><i style={{ background: '#e08a00' }} />75–89%</span>
              <span><i style={{ background: '#e0453a' }} />&lt; 75%</span></div>
          </div>
          <IndiaMap outlets={s.outlets} onPick={setPicked} picked={picked} region={f.region} onRegion={(r) => set('region', r)}
            focus={qs || (scoped ? `scope:${s.outlets.length}` : '')} focusOutlet={s.outlets.find((x: Any) => x.code === shop) ?? null} />
          {picked && (
            <div className="outlet-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{picked.name}</b><button className="btn btn-sm" onClick={() => setPicked(null)}>✕</button></div>
              <div className="card-sub">{picked.format_name} · {picked.dealer_name} · {picked.ro_name}</div>
              <div className="kv" style={{ padding: '8px 0', gridTemplateColumns: '170px 1fr' }}>
                <span className="k">On-time maintenance</span><span style={{ color: onTimeColor(picked.on_time_pct), fontWeight: 700 }}>{picked.on_time_pct}%</span>
                <span className="k">Machines / lifts</span><span>{picked.machines} / {picked.lifts}</span>
                <span className="k">Late · not working</span><span>{picked.late} · {picked.not_working}</span>
                {picked.trend && <><span className="k">Since go-live</span><span>{picked.trend[0].pct}% → <b>{picked.on_time_pct}%</b> on time</span></>}
              </div>
              <a className="btn btn-primary btn-sm" href={openOutlet(picked)}>Open outlet →</a>
            </div>
          )}
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card">
            <div className="card-head"><div><div className="card-title">Needs attention</div><div className="card-sub">Lowest on-time maintenance in the selection</div></div></div>
            <div className="list" style={{ marginTop: 6 }}>
              {s.needs_attention.map((o: Any) => (
                <a className="list-item" key={o.code} href={openOutlet(o)} style={{ color: 'inherit', textDecoration: 'none' }}>
                  <div className="li-main"><div className="li-title">{o.name}</div><div className="li-detail">{o.region} · {o.format_name} · {o.late} late · {o.not_working} not working</div></div>
                  <b style={{ color: onTimeColor(o.on_time_pct) }}>{o.on_time_pct}%</b>
                </a>))}
            </div>
          </div>
          {pilot && (
            <a className="card pilot-card" href={openOutlet(pilot)}>
              <div className="card-head"><div><div className="card-title">Pilot outlet · {pilot.name}</div>
                <div className="card-sub">Since go-live: {pilot.trend?.[0]?.pct ?? pilot.prev.on_time_pct}% → {pilot.on_time_pct}% maintenance on time</div></div><ILift /></div>
              <div className="pilot-trend">{(pilot.trend ?? []).map((m: Any) => <span key={m.month}><i style={{ height: `${m.pct * 0.5}px`, background: onTimeColor(m.pct) }} />{m.month}<b>{m.pct}%</b></span>)}</div>
            </a>)}
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 14 }}>
        <BarCard title="On-time maintenance by region" sub={`Weighted by machine count · last 90 days · target ${TARGET}%`} rows={s.by_region} />
        <BarCard title="On-time maintenance by outlet format" sub={`Weighted by machine count · last 90 days · target ${TARGET}%`} rows={s.by_format} />
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head"><div><div className="card-title">Outlets missing mandatory machines · {s.missing_mandatory.length}</div>
          <div className="card-sub">Machine types the outlet's format must have (master lists) compared with what is registered</div></div>
          {s.missing_mandatory.length > 5 && <button className="btn btn-sm" onClick={() => setAllMissing(!allMissing)}>{allMissing ? 'Show top 5' : `See all ${s.missing_mandatory.length}`}</button>}</div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Outlet</th><th>Format</th><th>Missing</th></tr></thead>
            <tbody>{s.missing_mandatory.slice(0, allMissing ? 200 : 5).map((m: Any) => (
              <tr key={m.outlet}><td><a href={openOutlet({ code: m.outlet })}><b>{m.name}</b></a></td><td>{fmtName[m.format] ?? m.format}</td>
                <td>{m.missing.map((x: Any) => <span key={x.type_code} className="chip chip-red">{x.name} · has {x.have} of {x.need}</span>)}</td></tr>))}</tbody>
          </table>
          {!s.missing_mandatory.length && <div className="empty">Every outlet in the selection has its mandatory machines.</div>}
        </div>
      </div>

      {benefit && (
        <div className="card benefits" style={{ marginTop: 14 }}>
          <div className="card-head"><div><div className="card-title">Benefits · for MSIL's DE scorecard</div></div>
            <span className="badge b-amber" title={`Assumptions: ${b.basis.filter((x: string) => !/paper|sheet/i.test(x)).join('; ')}`} style={{ cursor: 'help' }}>ESTIMATE · hover for assumptions</span></div>
          <div className="benefit-row">
            <div><span className="benefit-v">{inr(benefit.cost)}</span><span className="benefit-l">cost saved per month</span></div>
            <div><span className="benefit-v">{num(benefit.days, 0)}</span><span className="benefit-l">man-days saved per month</span></div>
          </div>
        </div>)}
    </>
  )
}
