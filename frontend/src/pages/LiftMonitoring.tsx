import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { usePoll, type Any } from '../api'
import { HealthRing, KpiCard, MoreBtn } from '../components'
import { dateIST, dateTimeIST, inr, num } from '../format'
import { IActivity, IAlert, ICheckCircle, IClock, IGauge, IInfo, ILift, IShield, IWifi, IWrench, IXCircle, IZap } from '../icons'

// Two-post lift monitoring, as the SME specified it: six components (load & safety nuts, drive motors, lead screws &
// bearings, carriage synchronisation, usage & duty cycle, safety latches), each with its sensor, metric, a 0-100 score and
// the reasons behind it; the maintenance workflows the data drives (greasing by cycles or friction, belt / chain checks,
// latch verification); edge rules and predictive alerts, as the SME specified.

const SERIES: Record<string, string> = { 'GF-L01': '#257de0', 'GF-L02': '#f47230' }   // categorical slots 1 and 2
const TONE_COLOR: Record<string, string> = { bad: 'var(--red)', warn: 'var(--amber)', good: 'var(--green)', muted: 'var(--faint)' }
const COMP_ICON: Record<string, (p: { size?: number }) => React.ReactNode> = {
  nuts: IShield, motors: IZap, power: IWifi, screws: IActivity, sync: ILift, usage: IGauge, latches: ICheckCircle,
}
type Tab = 'health' | 'trends' | 'sensors'

/** Colour, icon and word together (never colour alone). */
function Verdict({ tone, text, big }: { tone: string; text: string; big?: boolean }) {
  const Icon = tone === 'good' ? ICheckCircle : tone === 'warn' ? IAlert : IXCircle
  const cls = tone === 'good' ? 'sc-ok' : tone === 'warn' ? 'sc-due' : 'sc-down'
  return <span className={`status-chip ${cls} ${big ? 'sc-big' : ''}`}><Icon size={big ? 16 : 13} />{text}</span>
}

function EvidenceIcon({ tone }: { tone: string }) {
  const c = TONE_COLOR[tone] || 'var(--faint)'
  return tone === 'good' ? <ICheckCircle size={16} color={c} /> : tone === 'muted' ? <IInfo size={16} color={c} /> : <IAlert size={16} color={c} />
}

function Metric({ m }: { m: Any }) {
  const v = m.value == null || m.value === '' ? '–' : typeof m.value === 'number' ? num(m.value, m.value < 1 ? 3 : 1) : m.value
  return (
    <div className="iot-metric">
      <span>{m.label}</span>
      <b>{v}{m.unit && v !== '–' ? <small> {m.unit}</small> : null}</b>
      {m.limit && <em>{m.limit}</em>}
    </div>
  )
}

function Component({ c }: { c: Any }) {
  const [open, setOpen] = useState(false)
  const Icon = COMP_ICON[c.key] || IWrench
  return (
    <div className={`iot-comp iot-t-${c.tone} ${open ? 'open' : ''}`}>
      <button className="iot-comp-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="iot-comp-ico"><Icon size={16} /></span>
        <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
          <span className="iot-comp-name">{c.name}</span>
          <span className="card-sub iot-comp-line">{c.headline}</span>
        </span>
        <span className="iot-score iot-points" style={{ color: TONE_COLOR[c.tone] }} title="Points this part takes off the lift's 100">{c.points ? `−${c.points}` : '0'}</span>
      </button>
      <div className="iot-comp-verdict"><Verdict tone={c.tone} text={c.status} /><span className="iot-more">{open ? 'Hide' : 'Why?'}</span></div>
      {open && <>
        {c.rule && <div className="iot-rule">{c.rule}</div>}
        <ul className="iot-reasons">{c.reasons.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>
        <div className="iot-metrics">{c.metrics.map((m: Any) => <Metric key={m.label} m={m} />)}</div>
        <div className="card-sub">{c.sensor} · watches for: {c.failure.toLowerCase()}</div>
      </>}
    </div>
  )
}

/** Two columns with the carriages at their measured heights: the differential is what the edge rules watch. */
function SyncGauge({ l, edge }: { l: Any; edge: Any }) {
  const hl = l.live.height_l ?? 0
  const hr = l.live.height_r ?? 0
  const d = l.live.diff ?? 0
  const tone = Math.abs(d) >= edge.sync_stop_mm ? 'bad' : Math.abs(d) >= edge.sync_buzzer_mm ? 'warn' : 'good'
  const y = (h: number) => 118 - Math.min(1800, Math.max(0, h)) / 1800 * 100
  return (
    <div className="iot-sync">
      <svg viewBox="0 0 120 130" width="120" height="130" role="img" aria-label={`Left ${Math.round(hl)} mm, right ${Math.round(hr)} mm`}>
        <rect x="18" y="10" width="10" height="112" rx="2" fill="#e6eaf2" />
        <rect x="92" y="10" width="10" height="112" rx="2" fill="#e6eaf2" />
        <rect x="10" y={y(hl) - 5} width="26" height="10" rx="2" fill={SERIES[l.id] || '#64748b'} />
        <rect x="84" y={y(hr) - 5} width="26" height="10" rx="2" fill={SERIES[l.id] || '#64748b'} />
        <line x1="36" y1={y(hl)} x2="84" y2={y(hr)} stroke={TONE_COLOR[tone]} strokeWidth="2" strokeDasharray="3 3" />
        <line x1="6" y1="122" x2="114" y2="122" stroke="#cbd5e1" />
      </svg>
      <div>
        <div className="card-sub">Carriage height L / R</div>
        <div className="iot-big">{Math.round(hl)} / {Math.round(hr)} <small>mm</small></div>
        <div style={{ marginTop: 6 }}><Verdict tone={tone} text={`${num(Math.abs(d), 1)} mm apart`} /></div>
        <div className="card-sub" style={{ marginTop: 6 }}>Buzzer / relay cut-off at {edge.sync_buzzer_mm}–{edge.sync_stop_mm} mm</div>
      </div>
    </div>
  )
}

function Lube({ l, rules }: { l: Any; rules: Any }) {
  const u = l.lube
  const due = u.days_left != null && u.days_left <= 0
  const tone = due || u.trigger ? 'warn' : u.pct >= 85 ? 'warn' : 'good'
  return (
    <div className="iot-flow">
      <div className="iot-flow-head"><IWrench size={16} /><b>Greasing: lead screws &amp; nuts</b>
        <Verdict tone={tone} text={u.trigger || due ? 'Due' : 'OK'} /></div>
      <div className="iot-bar big"><i style={{ width: `${u.pct}%`, background: TONE_COLOR[tone] }} /><span className="iot-bar-mark" style={{ left: '100%' }} /></div>
      <div className="card-sub">{num(u.cycles_since, 0)} of {u.every_cycles} cycles since the last greasing
        {u.greased_at ? ` (${dateIST(u.greased_at)})` : ''} · about {num(u.days_to_500, 0)} days to the {u.every_cycles}-cycle mark</div>
      <div className="iot-flow-row">
        <span>Friction check</span>
        <b className={u.friction ? 'tone-bad' : ''}>current {u.current_creep_pct != null ? `${u.current_creep_pct > 0 ? '+' : ''}${num(u.current_creep_pct, 0)}%` : '–'} ·
          vibration {u.hf_x != null ? `${num(u.hf_x, 1)}x` : '–'}</b>
        <em>limits +{rules.current_creep_warn_pct}% and {rules.lube_friction_hf_x}x together</em>
      </div>
      {u.trigger && <div className="iot-note warn"><IAlert size={14} /> Due: {u.trigger.reason}.</div>}
      {u.plan_id && <a className="btn btn-sm" href="#/planning" style={{ justifySelf: 'start' }}>
        {due ? 'Open the job in Maintenance due' : `Next: ${u.days_left != null ? (u.days_left <= 0 ? 'due today' : `calendar fallback in ${u.days_left} days`) : '–'}`}</a>}
    </div>
  )
}

function Workflows({ l, rules }: { l: Any; rules: Any }) {
  const b = l.belt
  const lt = l.latch
  const latchPct = lt.checks ? Math.round(lt.ok / lt.checks * 100) : null
  return (
    <div className="iot-flows">
      <Lube l={l} rules={rules} />
      <div className="iot-flow">
        <div className="iot-flow-head"><ILift size={16} /><b>Chain / belt tension</b>
          <Verdict tone={b.alert ? 'warn' : 'good'} text={b.alert ? 'Inspect' : 'OK'} /></div>
        <div className="iot-flow-row"><span>Full-stroke travel</span>
          <b>{b.full_rise_s ? `${num(b.full_rise_s, 1)} s` : '–'}</b>
          <em>baseline {b.baseline_s ? `${num(b.baseline_s, 1)} s` : '–'} · {b.travel_lag_pct != null ? `${b.travel_lag_pct > 0 ? '+' : ''}${num(b.travel_lag_pct, 1)}%` : '–'}</em></div>
        <div className="card-sub">Motor start-up torque curves and carriage travel time are compared; increased lag triggers an inspection alert
          for drive belts or synchronising chains.</div>
      </div>
      <div className="iot-flow">
        <div className="iot-flow-head"><ICheckCircle size={16} /><b>Safety-latch verification</b>
          <Verdict tone={lt.alert ? 'bad' : latchPct != null && latchPct < 100 ? 'warn' : 'good'} text={lt.alert ? 'Not confirmed' : 'Verified'} /></div>
        <div className="iot-flow-row"><span>Latch L / R now</span><b>{l.live.latch_l ? 'On' : 'Off'} / {l.live.latch_r ? 'On' : 'Off'}</b>
          <em>{l.live.motion === 'holding' ? 'vehicle at rest' : l.live.motion}</em></div>
        <div className="card-sub">Both limit switches confirmed at {num(lt.ok, 0)} of {num(lt.checks, 0)} resting heights in the last 30 days
          {latchPct != null ? ` (${latchPct}%)` : ''}.</div>
      </div>
    </div>
  )
}

function LiftHealth({ l, data }: { l: Any; data: Any }) {
  const h = l.health
  const [more, setMore] = useState(false)
  return (
    <div className={`card iot-lift ${l.status === 'down' ? 'is-down' : ''}`}>
      <div className="iot-lift-head">
        <span className="mon-swatch" style={{ background: SERIES[l.id] || 'var(--faint)' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="card-title">{l.name}</div>
          <div className="card-sub">{l.make} · {l.model} · {l.location} · {l.status_label}{l.since ? ` since ${dateTimeIST(l.since)}` : ''}</div>
        </div>
        <HealthRing value={h.score} tone={h.tone} />
        <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
          <span className="card-sub">Health score</span>
          <Verdict tone={h.tone} text={h.status} big />
          {h.formula && <span className="iot-formula" title="Every part starts Good. A part on Watch takes 10 points off, a part on Act now 30. The lift's status is its worst part.">{h.formula}</span>}
        </div>
      </div>
      {l.summary && (
        <div className={`iot-lead iot-lead-${l.summary.tone}`}>
          <b>{l.summary.issue[0].toUpperCase() + l.summary.issue.slice(1)}</b>
          {l.summary.action && (l.summary.href ? <a href={l.summary.href}>{l.summary.action} →</a> : <span>{l.summary.action}</span>)}
        </div>)}
      <div className="iot-comps">{l.components.map((c: Any) => <Component key={c.key} c={c} />)}</div>
      <div className="lift-more-bar"><MoreBtn open={more} onClick={() => setMore(!more)} label="Workflows, edge rules and alerts" /></div>
      {more && <>
      <div className="mon-group-lbl">Actionable maintenance workflows</div>
      <Workflows l={l} rules={data.cloud_rules} />
      <div className="iot-foot">
        <div>
          <div className="mon-group-lbl" style={{ padding: '0 0 6px' }}>Edge rules (buzzer / relay cut-off)</div>
          {l.edge_events.length ? (
            <ul className="iot-events">{l.edge_events.slice(0, 4).map((e: Any, i: number) => (
              <li key={i}>{e.kind === 'ALARM_STOP' ? <IXCircle size={14} color="var(--red)" /> : <IAlert size={14} color="var(--amber)" />}
                <b>{e.kind === 'ALARM_STOP' ? 'Relay cut-off' : 'Buzzer'}</b> {e.rule === 'JAM_STOP' ? `current ${num(e.value, 1)} A` : `${num(e.value, 1)} mm apart`}
                <span className="card-sub"> · {dateTimeIST(e.ts)}</span></li>))}</ul>
          ) : <div className="card-sub">None recorded</div>}
        </div>
        <div>
          <div className="mon-group-lbl" style={{ padding: '0 0 6px' }}>Active alerts</div>
          {l.alerts.length ? (
            <ul className="iot-events">{l.alerts.slice(0, 5).map((a: Any) => (
              <li key={a.id}>{a.severity === 'critical' ? <IXCircle size={14} color="var(--red)" /> : a.severity === 'warning' ? <IAlert size={14} color="var(--amber)" /> : <IInfo size={14} color="var(--muted)" />}
                <b>{a.title}</b><span className="card-sub"> · {a.source}{a.ticket_id ? ` · ${a.ticket_id}` : ''}</span></li>))}</ul>
          ) : <div className="card-sub">No active alerts</div>}
        </div>
      </div>
      </>}
    </div>
  )
}

function DownExplained({ l }: { l: Any }) {
  const d = l.down
  const [more, setMore] = useState(false)
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head">
        <div>
          <div className="card-title">Why {l.id} is shown as down</div>
          <div className="card-sub">Newest first · {d.ticket.id} with {d.ticket.assignee ?? 'the workshop'}</div>
        </div>
        <div className="row-actions" style={{ flexWrap: 'nowrap' }}>
          <MoreBtn open={more} onClick={() => setMore(!more)} label={`What we checked (${Math.min(d.evidence.length, 5)})`} />
          <a className="btn btn-sm" style={{ whiteSpace: 'nowrap' }} href={`#/ticket/${d.ticket.id}`}>Open ticket</a>
        </div>
      </div>
      {more && <div className="table-wrap">
        <table className="t">
          <thead><tr><th style={{ width: 28 }}></th><th>What we checked</th><th>Data</th><th>Source</th><th>When</th></tr></thead>
          <tbody>
            {[...d.evidence].sort((a: Any, b: Any) => (b.ts ?? 9e12) - (a.ts ?? 9e12)).slice(0, 5).map((e: Any, i: number) => (
              <tr key={i}>
                <td><EvidenceIcon tone={e.tone} /></td>
                <td><b>{e.label}</b>{e.detail && <div className="card-sub">{e.detail}</div>}</td>
                <td>{e.value}</td>
                <td className="card-sub">{e.source}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{e.ts && !/now$/i.test(e.label) ? dateTimeIST(e.ts) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </div>
  )
}

// ------------------------------------------------------------------ trends
function TrendChart({ title, sub, data, lines, refs, unit, domain }: {
  title: string; sub: string; data: Any[]; lines: [string, string, string][]; refs?: [number, string, string][]; unit: string; domain?: [number | string, number | string]
}) {
  return (
    <div className="card">
      <div className="card-head"><div><div className="card-title">{title}</div><div className="card-sub">{sub}</div></div></div>
      <div style={{ height: 210, padding: '6px 14px 8px 0' }}>
        <ResponsiveContainer>
          <LineChart data={data}>
            <CartesianGrid stroke="#eef1f5" vertical={false} />
            <XAxis dataKey="day" tick={{ fontSize: 10.5, fill: '#8a93a3' }} tickLine={false} axisLine={{ stroke: '#dfe3ea' }} minTickGap={24} />
            <YAxis tick={{ fontSize: 10.5, fill: '#8a93a3' }} tickLine={false} axisLine={false} width={40} domain={domain ?? ['auto', 'auto']} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v: number, n: string) => [`${num(v, 2)} ${unit}`, n]} />
            {(refs ?? []).map(([y, label, color]) => (
              <ReferenceLine key={label} y={y} stroke={color} strokeDasharray="4 4" label={{ value: label, position: 'insideTopRight', fontSize: 10.5, fill: color }} />))}
            {lines.length > 1 && <Legend iconType="circle" wrapperStyle={{ fontSize: 11.5 }} />}
            {lines.map(([key, name, color]) => <Line key={key} dataKey={key} name={name} stroke={color} strokeWidth={2} dot={false} connectNulls />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function Trends({ ids, data }: { ids: string[]; data: Any }) {
  const [lid, setLid] = useState(ids[0])
  const [days, setDays] = useState(60)
  const t = usePoll<Any>(`/api/v1/monitoring/lifts/${lid}/trends?days=${days}`, 60000)
  const R = data.cloud_rules
  const E = data.edge_rules
  const c = SERIES[lid] || '#257de0'
  return (
    <>
      <div className="iot-trend-bar">
        <div className="tabs">{ids.map((id) => <button key={id} className={`tab ${lid === id ? 'active' : ''}`} onClick={() => setLid(id)}>{id}</button>)}</div>
        <div className="tabs">{[30, 60, 180].map((d) => <button key={d} className={`tab ${days === d ? 'active' : ''}`} onClick={() => setDays(d)}>{d} days</button>)}</div>
        {t.data?.greased_at && <span className="card-sub">Last greasing {dateIST(t.data.greased_at)}</span>}
      </div>
      {!t.data ? <div className="loading">Loading trends…</div> : (
        <div className="grid iot-trends">
          <TrendChart title="Motor current on a standard lift" sub="Daily median raise current against the lift's well-greased baseline (%)" unit="%"
            data={t.data.days} lines={[['current_pct', 'Current vs baseline', c]]}
            refs={[[R.current_creep_warn_pct, `warn +${R.current_creep_warn_pct}%`, '#d97706'], [R.current_creep_alert_pct, `serious +${R.current_creep_alert_pct}%`, '#dc2626']]} />
          <TrendChart title="Lead-screw friction vibration" sub="High-frequency band 2-10 kHz, times the baseline" unit="x"
            data={t.data.days} lines={[['hf_x', 'HF vibration', c]]} refs={[[R.lube_friction_hf_x, `friction ${R.lube_friction_hf_x}x`, '#d97706']]} domain={[0.5, 'auto']} />
          <TrendChart title="Load-nut / safety-nut gap" sub="Daily median gap per column (mm)" unit="mm"
            data={t.data.days} lines={[['gap_l', 'Left', c], ['gap_r', 'Right', '#7c3aed']]}
            refs={[[R.nut_gap_replace_mm, `replace ${R.nut_gap_replace_mm} mm`, '#d97706'], [R.nut_gap_stop_mm, `stop ${R.nut_gap_stop_mm} mm`, '#dc2626']]} domain={[0, 4.5]} />
          <TrendChart title="Carriage synchronisation" sub="Largest left / right differential while lifting (95th percentile per day, mm)" unit="mm"
            data={t.data.days} lines={[['sync_mm', 'L-R differential', c]]}
            refs={[[E.sync_buzzer_mm, `buzzer ${E.sync_buzzer_mm} mm`, '#d97706'], [E.sync_stop_mm, `stop using ${E.sync_stop_mm} mm`, '#dc2626']]} domain={[0, 'auto']} />
          <TrendChart title="Motor casing temperature" sub="Hottest reading per day (°C)" unit="°C"
            data={t.data.days} lines={[['temp_c', 'Max casing temp', c]]}
            refs={[[R.motor_temp_warn_c, `warn ${R.motor_temp_warn_c} °C`, '#d97706']]} domain={[25, 'auto']} />
          <div className="card">
            <div className="card-head"><div><div className="card-title">Usage &amp; duty cycle</div><div className="card-sub">Motor runtime per day: loaded (lifting a vehicle) and unloaded (lowering) · hours</div></div></div>
            <div style={{ height: 210, padding: '6px 14px 8px 0' }}>
              <ResponsiveContainer>
                <BarChart data={t.data.days}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 10.5, fill: '#8a93a3' }} tickLine={false} axisLine={{ stroke: '#dfe3ea' }} minTickGap={24} />
                  <YAxis tick={{ fontSize: 10.5, fill: '#8a93a3' }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v: number, n: string) => [`${num(v, 2)} h`, n]} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 11.5 }} />
                  <Bar dataKey="loaded_h" name="Loaded" stackId="u" fill={c} />
                  <Bar dataKey="unloaded_h" name="Unloaded" stackId="u" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ------------------------------------------------------------------ sensors & architecture
function LiveReadings({ l, edge }: { l: Any; edge: Any }) {
  return (
    <div className="card iot-livecard">
      <div className="card-head"><div><div className="card-title">{l.name} · readings</div><div className="card-sub">Per the sensor plan above</div></div></div>
      <div className="iot-top">
        <SyncGauge l={l} edge={edge} />
        <div className="iot-live">
          <div><span>Nut gap L / R</span><b>{num(l.live.gap_l, 2)} / {num(l.live.gap_r, 2)} <small>mm</small></b></div>
          <div><span>Motor temp L / R</span><b>{num(l.live.temp_l, 0)} / {num(l.live.temp_r, 0)} <small>°C</small></b></div>
          <div><span>Motor current</span><b>{num(l.readings.current_a, 1)} <small>A</small></b></div>
          <div><span>HF vibration, last lift</span><b>{num(Math.max(l.live.hf_l ?? 0, l.live.hf_r ?? 0), 3)} <small>g{l.live.hf_x ? ` · ${num(l.live.hf_x, 1)}x` : ''}</small></b></div>
          <div><span>Cycles (reed switch)</span><b>{l.live.cycles_total ? l.live.cycles_total.toLocaleString('en-IN') : '–'}</b></div>
          <div><span>Carriage</span><b>{l.live.at_home ? 'At home' : 'Raised'}</b></div>
        </div>
      </div>
    </div>
  )
}

function Sensors({ data }: { data: Any }) {
  const A = data.architecture
  const lifts: Any[] = data.lifts
  return (
    <>
      <div className="grid mon-lifts">{lifts.map((l) => <LiveReadings key={l.id} l={l} edge={data.edge_rules} />)}</div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head"><div><div className="card-title">Sensor plan per lift</div><div className="card-sub">Component, common failure mode, recommended sensor and the metric monitored</div></div></div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Component</th><th>Common failure mode</th><th>Recommended IoT sensor</th><th>Metric monitored</th>{lifts.map((l) => <th key={l.id}>{l.id}</th>)}</tr></thead>
            <tbody>{data.components.map((c: Any) => (
              <tr key={c.key}><td><b>{c.name}</b></td><td>{c.failure}</td><td>{c.sensor}</td><td>{c.metric}</td>
                {lifts.map((l) => { const k = l.components.find((x: Any) => x.key === c.key); return <td key={l.id}>{k && <Verdict tone={k.tone} text={k.status} />}</td> })}</tr>))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="grid iot-arch">
        <div className="card iot-arch-col">
          <div className="iot-arch-n">1</div><div className="card-title">Edge layer · sensors &amp; data acquisition</div>
          <ul>{A.edge.map((x: string) => <li key={x}>{x}</li>)}</ul>
                  </div>
        <div className="card iot-arch-col">
          <div className="iot-arch-n">2</div><div className="card-title">Gateway &amp; connectivity</div>
          <p className="card-sub" style={{ margin: '6px 0' }}>{A.gateway.model}</p>
          <div className="mon-group-lbl" style={{ padding: '6px 0 4px' }}>Gateway options</div>
          <ul>{A.gateway.options.map((x: string) => <li key={x}>{x}</li>)}</ul>
          <div className="mon-group-lbl" style={{ padding: '6px 0 4px' }}>Protocols</div>
          <ul>{A.gateway.protocols.map((x: string) => <li key={x}>{x}</li>)}</ul>
        </div>
        <div className="card iot-arch-col">
          <div className="iot-arch-n">3</div><div className="card-title">Cloud &amp; analytics</div>
          <ul>{[...A.edge_rules, ...A.cloud_rules].map((x: string) => <li key={x}>{x}</li>)}</ul>
        </div>
      </div>
      <div className="card iot-arch-col" style={{ marginTop: 14 }}>
        <div className="card-title">Actionable maintenance workflows</div>
        <ul>{A.workflows.map((x: string) => <li key={x}>{x}</li>)}</ul>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head"><div><div className="card-title">Sensors</div><div className="card-sub">Wired to the gateway over RS-485 (Modbus RTU)</div></div></div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Sensor</th><th>Measures</th><th>Mounting</th><th>Per lift</th></tr></thead>
            <tbody>{data.sensor_types.map((s: Any) => (
              <tr key={s.key}><td><b>{s.name}</b></td><td>{s.measures}</td><td className="card-sub">{s.mounting}</td><td>{s.count}</td></tr>))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

export default function LiftMonitoring() {
  const m = usePoll<Any>('/api/v1/monitoring/lifts', 5000)
  const [tab, setTab] = useState<Tab>('health')
  if (!m.data) return <div className="loading">Loading lift monitoring…</div>
  const d = m.data
  const k = d.kpis
  const lifts: Any[] = d.lifts
  const down = lifts.filter((l) => l.down)
  const lowest = lifts.reduce((a, l) => (!a || l.health.score < a.health.score ? l : a), null as Any)
  const orders = lifts.filter((l) => l.lube.trigger).length
  const alerts = lifts.reduce((n, l) => n + l.alerts.length, 0)
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Two-post lift monitoring</h2>
          <div className="sub">{lifts.map((l) => l.id).join(' and ')} · each part is Good, Watch or Act now. Health score = 100, minus 10 for each part on Watch and 30 for each part on Act now. Click a part for its rule.</div>
        </div>
        <div className="tabs" role="tablist">
          {([['health', 'Lift health'], ['trends', 'Trends'], ['sensors', 'Sensors & architecture']] as [Tab, string][]).map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{label}</button>))}
        </div>
      </div>

      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <KpiCard icon={<ILift />} title="Lifts available" value={<>{k.lifts_available}<small>/ {k.lifts_total}</small></>}
          subs={[{ lbl: 'In use now', val: k.lifts_in_use }, { lbl: 'Down', val: k.lifts_down }]}
          status={k.lifts_down ? { text: `${k.lifts_down} DOWN`, tone: 'bad' } : { text: 'ALL AVAILABLE', tone: 'good' }} />
        <KpiCard icon={<IGauge />} title="Lowest health score" value={lowest ? lowest.health.score : '–'} unit="/ 100"
          subs={[{ lbl: 'Lift', val: lowest?.id ?? '–' }, { lbl: 'Active alerts', val: alerts }]}
          status={{ text: lowest ? lowest.health.status.toUpperCase() : '–', tone: lowest ? (lowest.health.tone === 'good' ? 'good' : lowest.health.tone === 'warn' ? 'warn' : 'bad') : 'muted' }} />
        <KpiCard icon={<IWrench />} title="Greasing due" value={orders}
          subs={[{ lbl: 'Rule', val: `${d.cloud_rules.lube_every_cycles} cycles or friction` }]}
          status={orders ? { text: 'DUE', tone: 'warn' } : { text: 'NONE DUE', tone: 'good' }} link="#/planning" />
        <KpiCard icon={<IClock />} title="Downtime · open" value={num(k.downtime_h, 1)} unit="working h"
          subs={[{ lbl: 'Bay time lost', val: inr(k.downtime_cost) }, { lbl: 'Lifts down', val: k.lifts_down }]}
          status={k.lifts_down ? { text: 'REPAIR IN PROGRESS', tone: 'warn' } : { text: 'NONE', tone: 'good' }} />
      </div>

      {tab === 'health' && <>
        {down.map((l) => <DownExplained key={l.id} l={l} />)}
        <div className="iot-lifts">{lifts.map((l) => <LiftHealth key={l.id} l={l} data={d} />)}</div>
      </>}
      {tab === 'trends' && <Trends ids={lifts.map((l) => l.id)} data={d} />}
      {tab === 'sensors' && <Sensors data={d} />}
    </>
  )
}
