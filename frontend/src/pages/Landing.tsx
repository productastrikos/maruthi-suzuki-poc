// HO / RO / dealer landing page: machine health across the network (scope-filtered on the server).
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { inr, num } from '../format'
import IndiaMap, { onTimeColor } from '../geo/IndiaMap'
import { IActivity, ICalendar, ICheckCircle, ILift, IXCircle } from '../icons'

const TARGET = 90

/** One big number, one line under it. */
export function BigKpi({ value, unit, label, k, tone, extra, icon }: { value: React.ReactNode; unit?: string; label: string; k?: Any; tone?: 'good' | 'warn' | 'bad'; extra?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className={`big-kpi ${tone ? `bk-${tone}` : ''}`}>
      <div className="bk-l">{label}{icon && <span className="metric-icon">{icon}</span>}</div>
      <div className="bk-v">{value}{unit && <small>{unit}</small>}</div>
      <div className="bk-foot">{k && <Trend k={k} />}{extra && <span>{extra}</span>}</div>
    </div>
  )
}

function Trend({ k }: { k: Any }) {
  const d = Math.round((k.value - k.prev) * 10) / 10
  if (!d) return <span className="trend flat">No change</span>
  const good = (d > 0) === (k.good === 'up')
  return <span className={`trend ${good ? 'up' : 'down'}`} title="Change vs previous 90 days">{d > 0 ? '↗' : '↘'} {Math.abs(d)}{k.unit === '%' ? ' pts' : k.unit}</span>
}

function RegionChart({ rows, outlets }: { rows: Any[]; outlets: Any[] }) {
  const [table, setTable] = useState(false)
  const data = rows.map(row => {
    const members = outlets.filter(o => o.region === row.id)
    const machines = members.reduce((sum, o) => sum + o.machines, 0)
    const previous = members.reduce((sum, o) => sum + o.prev.on_time_pct * o.machines, 0)
    return { ...row, previous: Math.round(previous / Math.max(1, machines)) }
  })
  return (
    <section className="card region-chart">
      <div className="card-head">
        <div className="card-title">On-time maintenance by region</div>
        <button className="btn btn-sm" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button>
      </div>
      {!data.length ? <div className="empty">No matching outlets</div> : table ? (
        <div className="table-wrap"><table className="t"><thead><tr><th>Region</th><th>Outlets</th><th>Previous</th><th>Current</th></tr></thead>
          <tbody>{data.map(r => <tr key={r.id}><td>{r.label}</td><td>{r.outlets}</td><td>{r.previous}%</td><td>{r.on_time_pct}%</td></tr>)}</tbody>
        </table></div>
      ) : <>
        <div className="chart-key"><span>Previous 90 days</span><span>Last 90 days</span><span>90% target</span></div>
        <div className="region-bars">
          <ResponsiveContainer>
            <BarChart data={data} margin={{ top: 10, right: 16, left: -5, bottom: 0 }} barGap={4}>
              <CartesianGrid vertical={false} stroke="#edf1f7" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={8} tick={{ fill: '#536984', fontSize: 12 }} />
              <YAxis domain={[0,100]} ticks={[0,25,50,75,100]} unit="%" axisLine={false} tickLine={false} tick={{ fill: '#718198', fontSize: 11 }} />
              <Tooltip cursor={{ fill: '#f6f9ff' }} formatter={v => v + '%'} />
              <Bar name="Previous 90 days" dataKey="previous" fill="#bfd7ff" maxBarSize={26} radius={[5,5,0,0]} />
              <Bar name="Last 90 days" dataKey="on_time_pct" fill="#2065e9" maxBarSize={26} radius={[5,5,0,0]} />
              <ReferenceLine y={TARGET} stroke="#587396" strokeDasharray="4 4" isFront />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </>}
    </section>
  )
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
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [allMissing, setAllMissing] = useState(false)
  const [shop, setShop] = useState('')                 // one workshop picked from the filter: the map zooms right into it
  const set = (k: keyof typeof f, v: string) => { setF((p) => ({ ...p, [k]: v })); setShop(''); setPicked(null) }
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
          <h2>{scoped ? 'Regional overview' : 'Network overview'}</h2>
          <div className="sub">{num(n, 0)} {n === 1 ? 'outlet' : 'outlets'} · {num(total, 0)} equipment units · Last 90 days</div>
        </div>
        <button className="btn btn-primary filter-toggle" aria-expanded={filtersOpen} aria-controls="network-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M3 7h4m5 0h9M3 17h9m5 0h4"/><circle cx="9.5" cy="7" r="2.5"/><circle cx="14.5" cy="17" r="2.5"/>
          </svg>
          Filters{(qs || shop) && ' (' + [...Object.values(f), shop].filter(Boolean).length + ')'}
        </button>
      </div>
      <div className="card network-filters" id="network-filters" hidden={!filtersOpen}>
        <div className="filters">
          <div className="field"><label htmlFor="filter-Outlet">Outlet format</label><select id="filter-Outlet" value={f.format} onChange={(e) => set('format', e.target.value)}>
            <option value="">All formats</option>{s.filters.formats.map((x: Any) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></div>
          <div className="field"><label htmlFor="filter-Region">Region</label><select id="filter-Region" value={f.region} onChange={(e) => set('region', e.target.value)}>
            <option value="">All regions</option>{s.filters.regions.map((r: string) => <option key={r}>{r}</option>)}</select></div>
          <div className="field"><label htmlFor="filter-Regional">Regional office</label><select id="filter-Regional" value={f.ro} onChange={(e) => set('ro', e.target.value)}>
            <option value="">All ROs</option>{s.filters.ros.map(([c, nme]: string[]) => <option key={c} value={c}>{nme}</option>)}</select></div>
          <div className="field"><label htmlFor="filter-Dealer">Dealer</label><select id="filter-Dealer" value={f.dealer} onChange={(e) => set('dealer', e.target.value)}>
            <option value="">All dealers</option>{s.filters.dealers.map(([c, nme]: string[]) => <option key={c} value={c}>{nme}</option>)}</select></div>
          <div className="field"><label htmlFor="filter-Locate">Locate workshop</label><select id="filter-Locate" value={shop} onChange={(e) => {
            setShop(e.target.value); const o = s.outlets.find((x: Any) => x.code === e.target.value); setPicked(o ?? null) }}>
            <option value="">All workshops ({s.outlets.length})</option>
            {[...s.outlets].sort((a: Any, b: Any) => a.name.localeCompare(b.name)).map((o: Any) => <option key={o.code} value={o.code}>{o.name}</option>)}</select></div>
          <div className="field"><label htmlFor="filter-On-time">On-time band</label><select id="filter-On-time" value={f.band} onChange={(e) => set('band', e.target.value)}>
            <option value="">All</option><option value="good">90% and above</option><option value="watch">75–89%</option><option value="bad">Below 75%</option></select></div>
          <button className="btn" style={{ alignSelf: 'end' }} onClick={() => { setF({ format: '', region: '', ro: '', dealer: '', band: '' }); setShop(''); setPicked(null) }}>Reset filters</button>
        </div>
      </div>

      <div className="network-pair">
        <div className="big-kpis">
          <BigKpi icon={<IActivity size={19} />} value={num(k.availability.value, 1)} unit="%" label="Equipment availability" k={k.availability}
            extra={num(Math.max(total - k.not_working.value, 0), 0) + ' of ' + num(total, 0)} />
          <BigKpi icon={<ICheckCircle size={19} />} value={k.on_time.value} unit="%" label="On-time maintenance" k={k.on_time} tone={k.on_time.value >= TARGET ? 'good' : undefined} />
          <BigKpi icon={<ICalendar size={19} />} value={k.late.value} label="Late jobs" k={k.late} tone={k.late.value ? 'warn' : 'good'} />
          <BigKpi icon={<IXCircle size={19} />} value={k.not_working.value} label="Out of service" k={k.not_working} tone={k.not_working.value ? 'bad' : 'good'} />
        </div>
        <RegionChart rows={s.by_region} outlets={s.outlets} />
      </div>

      <div className="network-pair">
        <div className="card">
          <div className="card-head" style={{ paddingBottom: 10 }}>
            <div><div className="card-title">Outlet map</div><div className="card-sub">On-time maintenance</div></div>
            <div className="map-legend">{pilot && <a href={openOutlet(pilot)}>Pilot outlet ↗</a>}<span><i style={{ background: '#17a05d' }} />≥ 90%</span><span><i style={{ background: '#e08a00' }} />75–89%</span>
              <span><i style={{ background: '#e0453a' }} />&lt; 75%</span></div>
          </div>
          <IndiaMap height={400} outlets={s.outlets} onPick={setPicked} picked={picked} region={f.region} onRegion={(r) => set('region', r)}
            focus={qs || (scoped ? `scope:${s.outlets.length}` : '')} focusOutlet={s.outlets.find((x: Any) => x.code === shop) ?? null} />
          {picked && (
            <div className="outlet-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{picked.name}</b><button className="btn btn-sm" aria-label="Close outlet" onClick={() => { setPicked(null); setShop('') }}>✕</button></div>
              <div className="card-sub">{picked.format_name} · {picked.dealer_name} · {picked.ro_name}</div>
              <div className="kv" style={{ padding: '8px 0', gridTemplateColumns: '170px 1fr' }}>
                <span className="k">On-time maintenance</span><span style={{ color: onTimeColor(picked.on_time_pct), fontWeight: 700 }}>{picked.on_time_pct}%</span>
                <span className="k">Equipment / lifts</span><span>{picked.machines} / {picked.lifts}</span>
                <span className="k">Late · not working</span><span>{picked.late} · {picked.not_working}</span>
                {picked.trend && <><span className="k">Since go-live</span><span>{picked.trend[0].pct}% → <b>{picked.on_time_pct}%</b> on time</span></>}
              </div>
              <a className="btn btn-primary btn-sm" href={openOutlet(picked)}>Open outlet →</a>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head"><div><div className="card-title">Outlets needing attention</div></div></div>
          <div className="attention-list">
            <div className="attention-head"><span>Outlet</span><span>Late jobs</span><span>Down</span><span>On time</span></div>
            {!s.needs_attention.length && <div className="empty">No matching outlets</div>}
            {s.needs_attention.map((o: Any) => (
              <a className="attention-row" key={o.code} href={openOutlet(o)} style={{ color: 'inherit', textDecoration: 'none' }}>
                <div className="li-main"><div className="li-title">{o.name}</div><div className="li-detail">{o.region} · {o.format_name}</div></div>
                <span>{o.late}</span><span>{o.not_working}</span>
                <b className={`badge ${o.on_time_pct < 75 ? 'b-red' : o.on_time_pct < TARGET ? 'b-amber' : 'b-green'}`}>{o.on_time_pct}%</b>
              </a>))}
          </div>
        </div>
      </div>

      <div className="network-pair">
        <BarCard title="On-time maintenance by format" sub="Last 90 days · Weighted by equipment count" rows={s.by_format} />
        <div className="coverage-stack">
          {pilot && (
            <a className="card pilot-card" href={openOutlet(pilot)}>
              <div className="card-head"><div><div className="card-title">{pilot.name}</div>
                <div className="card-sub">Pilot outlet · On-time maintenance</div></div><ILift /></div>
              <div className="pilot-trend">{(pilot.trend ?? []).map((m: Any) => <span key={m.month}><i style={{ height: `${m.pct * 0.95}px`, background: 'var(--blue)' }} />{m.month}<b>{m.pct}%</b></span>)}</div>
            </a>)}

          <div className="card coverage">
            <div className="coverage-ring" style={{ background: 'conic-gradient(var(--blue) ' + k.coverage.value + '%, #e8effb 0)' }}>
              <b>{k.coverage.value}%</b>
            </div>
            <div><div className="card-title">AMC &amp; calibration coverage</div><Trend k={k.coverage} /></div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head"><div><div className="card-title">Outlets missing mandatory equipment · {s.missing_mandatory.length}</div>
          <div className="card-sub">Required equipment by outlet format</div></div>
          {s.missing_mandatory.length > 5 && <button className="btn btn-sm" onClick={() => setAllMissing(!allMissing)}>{allMissing ? 'Show top 5' : `See all ${s.missing_mandatory.length}`}</button>}</div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Outlet</th><th>Format</th><th>Missing</th></tr></thead>
            <tbody>{s.missing_mandatory.slice(0, allMissing ? undefined : 5).map((m: Any) => (
              <tr key={m.outlet}><td><a href={openOutlet({ code: m.outlet })}><b>{m.name}</b></a></td><td>{fmtName[m.format] ?? m.format}</td>
                <td>{m.missing.map((x: Any) => <span key={x.type_code} className="chip chip-red">{x.name} · has {x.have} of {x.need}</span>)}</td></tr>))}</tbody>
          </table>
          {!s.missing_mandatory.length && <div className="empty">Every outlet in the selection has its mandatory equipment.</div>}
        </div>
      </div>

      {benefit && (
        <div className="card benefits" style={{ marginTop: 14 }}>
          <div className="card-head"><div><div className="card-title">Estimated monthly savings</div></div>
            <span className="badge b-amber" title={`Assumptions: ${b.basis.filter((x: string) => !/paper|sheet/i.test(x)).join('; ')}`} style={{ cursor: 'help' }}>Assumptions</span></div>
          <div className="benefit-row">
            <div><span className="benefit-v">{inr(benefit.cost)}</span><span className="benefit-l">cost saved per month</span></div>
            <div><span className="benefit-v">{num(benefit.days, 0)}</span><span className="benefit-l">man-days saved per month</span></div>
          </div>
        </div>)}
    </>
  )
}
