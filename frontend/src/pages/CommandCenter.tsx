import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart, Cell, LabelList } from 'recharts'
import { usePoll, type Any } from '../api'
import { AlertList, DownCard, KpiCard } from '../components'
import { duration, healthTone, inrShort, num, STATUS_LABEL, timeIST } from '../format'
import { FlowBar } from '../flow'
import { IActivity, IBell, IClock, IGauge, ILift, IRupee, IWrench } from '../icons'

function Bay({ l }: { l: Any }) {
  const now = Date.now() / 1000
  let line: string
  if (l.status === 'down') line = l.down?.title ?? 'Breakdown'
  else if (l.status === 'offline') line = `No data since ${l.last_packet ? timeIST(l.last_packet) : '–'} · gateway not reporting`
  else if (l.status === 'raising') line = `Raising · ${num(l.height_mm)} mm`
  else if (l.status === 'lowering') line = `Lowering · ${num(l.height_mm)} mm`
  else if (l.status === 'in_use')
    line = `${num(l.height_mm)} mm · ${l.locked ? 'on locks' : 'NOT on locks'} · ${l.on_lift_since ? duration(now - l.on_lift_since) : ''}`
  else line = 'No vehicle'
  const sub = l.status !== 'down' && l.condition !== 'ok' && l.top_alert ? l.top_alert : null
  return (
    <div className={`bay s-${l.status} c-${l.condition}`} onClick={() => { window.location.hash = `#/lift/${l.id}` }}>
      <div className="bay-top">
        <span className="bay-id">{l.id}</span>
        <span className="bay-no">BAY {String(l.bay).padStart(2, '0')}</span>
      </div>
      <div className="bay-status">
        <span className={`dot dot-${l.status}`} />
        <span className={l.status === 'down' ? 'tone-bad' : ''}>{l.status === 'offline' ? 'No data' : STATUS_LABEL[l.status]}</span>
        {l.data_state === 'delayed' && <span className="badge b-amber" style={{ fontSize: 9.5 }}>DELAYED</span>}
        {l.est_load_kg && l.status !== 'idle' && l.status !== 'down' ? <span className="bay-no">· {num(l.est_load_kg / 1000, 2)} t</span> : null}
      </div>
      <div className="bay-line" style={l.status === 'in_use' && !l.locked ? { color: 'var(--red)', fontWeight: 600 } : undefined}>{line}</div>
      {sub && <div className="bay-line" style={{ color: l.condition === 'critical' ? 'var(--red)' : l.condition === 'warning' ? 'var(--amber)' : 'var(--muted)', fontWeight: 500 }}>⚠ {sub}</div>}
      <div className="bay-foot">
        <span>Health</span>
        {l.status === 'offline' ? <b className="tone-muted">–</b> : <b className={`tone-${healthTone(l.health)}`}>{l.health}</b>}
      </div>
    </div>
  )
}

export default function CommandCenter({ overview }: { overview: Any }) {
  const charts = usePoll<Any>('/api/v1/charts/fleet', 30000)
  const tickets = usePoll<Any[]>('/api/v1/tickets?status=open', 5000)
  const breakdowns = (tickets.data || []).filter((t: Any) => t.impact !== 'running')
  if (!overview) return <div className="loading">Connecting to workshop gateways…</div>
  const k = overview.kpis
  const gf = overview.lifts.filter((l: Any) => l.floor === 'GF')
  const ff = overview.lifts.filter((l: Any) => l.floor === 'FF')
  const dtDelta = k.downtime_change_pct
  const idle = overview.lifts.filter((l: Any) => l.status === 'idle').length

  return (
    <>
      <FlowBar step={5} />
      <div className="page-head">
        <div>
          <h2>Two-Post Lifts · Command Center</h2>
          <div className="sub">The one equipment with a live drill-down so far: 18 lifts · availability, downtime, utilisation &amp; condition · <a href="#/equipment">back to the equipment register</a></div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <span className="pill-count">{k.gateways_online}/{k.gateways_total} GATEWAYS ONLINE</span>
          <span className="pill-count" style={k.sensors_online < k.sensors_commissioned ? { color: 'var(--amber)', background: 'var(--amber-soft)', borderColor: '#f3d49b' } : undefined}>
            {k.sensors_online}/{k.sensors_total} SENSORS REPORTING</span>
        </div>
      </div>

      <div className="grid kpis">
        <KpiCard icon={<ILift />} title="Lifts Available" value={<>{k.lifts_available}<small>/ {k.lifts_total}</small></>}
          delta={k.lifts_down ? <span className="badge b-red">{k.lifts_down} down</span> : <span className="badge b-green">all up</span>}
          subs={[{ lbl: 'In use now', val: k.lifts_in_use }, { lbl: 'Idle', val: idle }, { lbl: 'No data', val: k.lifts_no_data }]}
          status={k.lifts_down ? { text: 'BREAKDOWN', tone: 'bad' } : { text: 'NORMAL', tone: 'good' }} link="#/alerts" />
        <KpiCard icon={<IRupee />} title="Downtime Cost · 30 days" value={inrShort(k.downtime_cost_30d)}
          delta={dtDelta != null && <span className={`badge ${dtDelta > 0 ? 'b-red' : 'b-green'}`}>{dtDelta > 0 ? '▲' : '▼'} {Math.abs(dtDelta)}%</span>}
          subs={[{ lbl: 'Downtime', val: `${num(k.downtime_h_30d, 1)} h` }, { lbl: 'Per bay-hour', val: `₹${num(k.revenue_per_bay_hour)}` }]}
          status={{ text: dtDelta > 0 ? 'ABOVE LAST MONTH' : 'BELOW LAST MONTH', tone: dtDelta > 0 ? 'warn' : 'good' }} link="#/alerts" />
        <KpiCard icon={<IGauge />} title="Utilisation Today" value={num(k.utilisation_pct)} unit="%"
          subs={[{ lbl: 'On-lift hrs', val: num(k.on_lift_h_today, 1) }, { lbl: 'Idle hrs', val: num(k.idle_h_today, 1) }]}
          status={{ text: k.utilisation_pct >= 55 ? 'NORMAL' : 'LOW', tone: k.utilisation_pct >= 55 ? 'good' : 'warn' }} />
        <KpiCard icon={<IActivity />} title="Lift Cycles Today" value={num(k.cycles_today)}
          subs={[{ lbl: 'Per lift', val: num(k.cycles_per_lift, 1) }, { lbl: 'Energy', val: `${num(k.energy_kwh_today, 1)} kWh` }]}
          status={{ text: `${num(k.kwh_per_cycle * 1000, 1)} WH / CYCLE`, tone: 'muted' }} />
        <KpiCard icon={<IWrench />} title="Mean Time to Repair" value={num(k.mttr_h, 1)} unit="hrs"
          subs={[{ lbl: 'MTBF', val: `${num(k.mtbf_h)} h` }, { lbl: 'Failures 180 d', val: k.failures_180d }]}
          status={{ text: 'WORKING HOURS', tone: 'muted' }} />
        <KpiCard icon={<IBell />} title="Open Alerts" value={k.alerts_open}
          delta={k.alerts_critical ? <span className="badge b-red">{k.alerts_critical} critical</span> : null}
          subs={[{ lbl: 'Critical', val: k.alerts_critical }, { lbl: 'Warning', val: k.alerts_warning }]}
          status={k.alerts_critical ? { text: 'ACTION NEEDED', tone: 'bad' } : { text: 'NORMAL', tone: 'good' }} link="#/alerts" />
      </div>

      <div className="grid row-main">
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Workshop Floor Plan · Two-Post Lifts</div>
              <div className="card-sub">Live status from energy meter, height, pressure and lock sensors on every lift</div>
            </div>
            <div className="legend">
              <span><i style={{ background: 'var(--green)' }} />In use</span>
              <span><i style={{ background: 'var(--blue)' }} />Moving</span>
              <span><i style={{ background: '#a3abb8' }} />Idle</span>
              <span><i style={{ background: 'var(--amber)' }} />Warning</span>
              <span><i style={{ background: 'var(--red)' }} />Down</span>
              <span><i style={{ background: '#d3d8e0' }} />Offline</span>
            </div>
          </div>
          <div className="floor" style={{ marginTop: 6 }}>
            <div className="floor-head">
              <div className="floor-name">Ground Floor<span>8 lifts · Bays 01–08</span></div>
              <span className="card-sub">{gf.filter((l: Any) => ['in_use', 'raising', 'lowering'].includes(l.status)).length} in use · {gf.filter((l: Any) => l.status === 'down').length} down</span>
            </div>
            <div className="bays gf">{gf.map((l: Any) => <Bay key={l.id} l={l} />)}</div>
          </div>
          <div className="floor">
            <div className="floor-head">
              <div className="floor-name">First Floor<span>10 lifts · Bays 09–18</span></div>
              <span className="card-sub">{ff.filter((l: Any) => ['in_use', 'raising', 'lowering'].includes(l.status)).length} in use · {ff.filter((l: Any) => l.status === 'down').length} down</span>
            </div>
            <div className="bays ff">{ff.map((l: Any) => <Bay key={l.id} l={l} />)}</div>
          </div>
        </div>

        <div className="grid">
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">Open Breakdowns</div>
                <div className="card-sub">Lifts and equipment · downtime clock running</div>
              </div>
              <a href="#/tickets" className="badge b-red">{breakdowns.length} OPEN</a>
            </div>
            <div style={{ paddingBottom: 4, maxHeight: 420, overflowY: 'auto' }}>
              {breakdowns.length ? breakdowns.map((t: Any) => <DownCard key={t.id} t={t} />)
                : <div className="empty">No open breakdowns</div>}
            </div>
          </div>
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">Live Alerts</div>
                <div className="card-sub">IoT, predictive &amp; safety events</div>
              </div>
              {k.alerts_critical > 0 && <span className="badge b-red">{k.alerts_critical} CRITICAL</span>}
            </div>
            <div style={{ marginTop: 8, maxHeight: 460, overflowY: 'auto' }}>
              <AlertList alerts={overview.alerts} />
            </div>
          </div>
        </div>
      </div>

      <div className="grid row-charts">
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Lift Cycles by Hour</div>
              <div className="card-sub">Vehicles lifted across all bays · today vs 7-day average</div>
            </div>
            <IClock color="var(--faint)" />
          </div>
          <div style={{ height: 230, padding: '8px 8px 4px' }}>
            {charts.data && (
              <ResponsiveContainer>
                <ComposedChart data={charts.data.hourly_cycles}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#8a93a3' }} tickLine={false} axisLine={{ stroke: '#e4e8ef' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#8a93a3' }} tickLine={false} axisLine={false} width={30} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                  <Bar dataKey="today" name="Today" fill="#3b6fe0" radius={[4, 4, 0, 0]} barSize={18} />
                  <Line dataKey="avg7" name="7-day avg" stroke="#e08a00" strokeDasharray="5 4" dot={false} strokeWidth={2} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Lift Downtime by Month</div>
              <div className="card-sub">Working hours lost to breakdowns · cost at ₹{num(k.revenue_per_bay_hour)} per bay-hour</div>
            </div>
            <IRupee color="var(--faint)" />
          </div>
          <div style={{ height: 230, padding: '8px 8px 4px' }}>
            {charts.data && (
              <ResponsiveContainer>
                <BarChart data={charts.data.monthly_downtime} margin={{ top: 18 }}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#8a93a3' }} tickLine={false} axisLine={{ stroke: '#e4e8ef' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#8a93a3' }} tickLine={false} axisLine={false} width={30} unit="h" />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }}
                    formatter={(v: number, _n: string, p: Any) => [`${v} h · ${inrShort(p.payload.cost)}`, 'Downtime']} />
                  <Bar dataKey="hours" radius={[4, 4, 0, 0]} barSize={34}>
                    {charts.data.monthly_downtime.map((m: Any, i: number) => <Cell key={i} fill={m.partial ? '#3b6fe0' : '#9db5ef'} />)}
                    <LabelList dataKey="cost" position="top" formatter={(v: number) => inrShort(v).replace(' ', '')} style={{ fontSize: 10.5, fill: '#5d6573' }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
