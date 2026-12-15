import { useState } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { usePoll, type Any } from '../api'
import { AlertList, HealthRing, SevBadge, StatusPill } from '../components'
import { ago, clock, dateIST, dateTimeIST, duration, inr, num, timeIST } from '../format'
import { IBack, ISpark } from '../icons'
import { ResolveTicketModal, ServicePanel } from '../serviceUi'

const axis = { tick: { fontSize: 11, fill: '#8a93a3' }, tickLine: false }

function Tile({ lbl, val, unit, sub, tone }: { lbl: string; val: React.ReactNode; unit?: string; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="card tile">
      <div className="lbl">{lbl}</div>
      <div className={`val ${tone ? `tone-${tone}` : ''}`}>{val}{unit && <small>{unit}</small>}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  )
}

function RootCause({ t, onClosed }: { t: Any; onClosed: () => void }) {
  const [resolving, setResolving] = useState(false)
  const since = Date.now() / 1000 - t.opened_at
  const warnedDays = t.first_warning_at ? Math.round((t.opened_at - t.first_warning_at) / 86400) : null
  return (
    <div className="card rc" style={{ marginBottom: 14 }}>
      <div className="card-head">
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="badge b-red">● LIFT DOWN</span>
            <span className="badge b-slate">{t.id}</span>
            <span className="badge b-blue">{t.source.toUpperCase()}</span>
            <span className="badge b-amber">{t.status.replace('_', ' ').toUpperCase()}</span>
            <span className="badge b-red">{t.priority}</span>
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 8 }}>{t.title}</div>
          <div className="card-sub">Opened {dateTimeIST(t.opened_at)} · Category: {t.category} · Assigned: {t.assignee?.name ?? '–'} ({t.status.replace('_', ' ')})</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <a className="btn" href={`#/ticket/${t.id}`}>Open ticket</a>
          <button className="btn btn-primary" onClick={() => setResolving(true)}>Resolve with proof</button>
        </div>
      </div>
      <div className="rc-grid">
        <div>
          <div className="stat-lbl">Root cause</div>
          <div style={{ marginTop: 4, lineHeight: 1.5 }}>{t.root_cause}</div>
          <div className="stat-lbl" style={{ marginTop: 12 }}>Sensor evidence</div>
          <ul>{t.evidence.map((e: string, i: number) => <li key={i}>{e}</li>)}</ul>
          {warnedDays != null && warnedDays >= 1 && (
            <div className="warned">
              <ISpark color="var(--purple)" />
              <span><b style={{ color: 'var(--purple)' }}>Early warning raised {warnedDays} days before failure</b> on {dateIST(t.first_warning_at)}.
                Acting on it would have allowed a planned repair outside peak hours.</span>
            </div>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, alignContent: 'start' }}>
          <div><div className="stat-lbl">Downtime clock</div><div className="stat tone-bad">{clock(since)}</div></div>
          <div><div className="stat-lbl">Lost bay time</div><div className="stat tone-bad">{inr(t.downtime_cost)}</div></div>
          <div><div className="stat-lbl">Working hours lost</div><div className="stat">{num(t.downtime_h, 1)} h</div></div>
          <div><div className="stat-lbl">Assigned to</div>
            <div className="stat" style={{ fontSize: 15, marginTop: 6 }}>{t.assignee?.name ?? '–'}</div>
            <div className="card-sub">{t.assignee?.type === 'vendor' ? 'Vendor' : t.assignee?.detail}</div></div>
        </div>
      </div>
      {resolving && <ResolveTicketModal ticket={t} onClose={() => setResolving(false)} onDone={() => { setResolving(false); onClosed() }} />}
    </div>
  )
}

export default function LiftDetail({ liftId }: { liftId: string }) {
  const d = usePoll<Any>(`/api/v1/lifts/${liftId}`, 2000)
  const live = usePoll<Any[]>(`/api/v1/lifts/${liftId}/live?minutes=10`, 2000)
  const trends = usePoll<Any>(`/api/v1/lifts/${liftId}/trends?days=30`, 60000)
  const x = d.data
  if (!x) return <div className="loading">Loading {liftId}…</div>
  const L = x.live
  const b = x.baseline || {}
  const v = L.voltage || {}
  const samples = (live.data || []).map((s: Any) => ({ ...s, t: timeIST(s.ts, true) }))
  const motion = L.motion === 'raising' ? 'Raising' : L.motion === 'lowering' ? 'Lowering' : L.height_mm > 60 ? 'Holding' : 'At floor'
  const locked = L.lock_left && L.lock_right
  const lockByPressure = !locked && !!L.lock_suspect && L.pressure_bar != null && L.pressure_bar < 15 && L.height_mm > 300
  const lowV = ['r', 'y', 'b'].some((p) => v[p] != null && v[p] < 207)

  return (
    <>
      <div style={{ marginBottom: 10, display: 'flex', gap: 14 }}>
        <a href="#/equipment" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><IBack size={14} /> Equipment register</a>
        <a href="#/" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><IBack size={14} /> All two-post lifts</a>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="lift-head">
          <HealthRing value={x.health.score} />
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2>2-Post Lift {x.lift.id}</h2>
              <StatusPill status={x.status} />
              {x.alerts.slice(0, 2).map((a: Any) => <SevBadge key={a.id} sev={a.severity} />)}
            </div>
            <div className="card-sub" style={{ fontSize: 12.5 }}>{x.lift.floor_name} · Bay {String(x.lift.bay).padStart(2, '0')} · Electro-hydraulic, twin cylinder · 4.0 t capacity · 2.2 kW pump motor</div>
          </div>
          <div style={{ textAlign: 'right', fontSize: 12 }}>
            <div className="card-sub">Health score</div>
            <div>Rise time <b className={x.health.rise_dev_pct > 10 ? 'tone-bad' : ''}>{x.health.rise_dev_pct > 0 ? '+' : ''}{x.health.rise_dev_pct}%</b> · Energy <b className={x.health.energy_dev_pct > 10 ? 'tone-warn' : ''}>{x.health.energy_dev_pct > 0 ? '+' : ''}{x.health.energy_dev_pct}%</b> · Gap <b>{x.health.column_gap_p90_mm} mm</b></div>
            <div className="card-sub">vs this lift's own 6-month baseline</div>
          </div>
        </div>
        <div className="facts">
          <span>Asset tag <b>{x.lift.asset_tag}</b></span>
          <span>Serial <b>{x.lift.serial}</b></span>
          <span>Installed <b>{x.lift.installed}</b></span>
          <span>AMC <b className="tone-warn">{x.lift.amc}</b></span>
          <span>Gateway <b>{x.gateway.id}</b> ({x.gateway.network ?? '4G'}, {x.gateway.rssi_dbm ?? '–'} dBm, last packet {x.gateway.last_packet_s == null ? '–' : x.gateway.last_packet_s > 3600 ? `${Math.floor(x.gateway.last_packet_s / 3600)} h ago` : `${x.gateway.last_packet_s} s ago`})</span>
        </div>
      </div>

      {L.data_state === 'offline' && (
        <div className="card" style={{ marginBottom: 14, borderColor: '#d3d9e3', background: '#f7f8fa', padding: '12px 16px' }}>
          <b>No data from this lift since {x.gateway.last_packet_ts ? dateTimeIST(x.gateway.last_packet_ts) : '–'}.</b>{' '}
          <span className="tone-muted">Gateway {x.gateway.id} is not reporting – live readings are unavailable and lift cycles during the outage are not recorded.</span>
        </div>
      )}
      {L.data_state === 'delayed' && (
        <div className="card" style={{ marginBottom: 14, borderColor: '#f3d49b', background: '#fffaf0', padding: '10px 16px' }}>
          <b className="tone-warn">Data delayed {x.gateway.last_packet_s} s</b> <span className="tone-muted">– weak link; the gateway is buffering readings and will upload them when the signal recovers.</span>
        </div>
      )}
      {x.other_tickets?.map((o: Any) => (
        <div key={o.id} className="card" style={{ marginBottom: 14, padding: '10px 16px', display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="badge b-amber">OPEN TICKET</span><a href={`#/ticket/${o.id}`} className="mono">{o.id}</a><span>{o.title}</span>
        </div>
      ))}
      {x.ticket && <RootCause t={x.ticket} onClosed={d.reload} />}

      <div className="grid tiles" style={{ marginBottom: 14 }}>
        <Tile lbl="Carriage height" val={num(L.height_mm)} unit="mm"
          sub={L.height_fault ? <span className="tone-warn">{motion} · {L.height_fault} sensor fault – using {L.height_fault === 'right' ? 'left' : 'right'} only</span> : `${motion} · L ${num(L.left_mm)} / R ${num(L.right_mm)} mm`} />
        <Tile lbl="Arm locks" val={L.height_mm < 60 ? '—' : locked ? 'Engaged' : lockByPressure ? 'Engaged*' : 'NOT engaged'}
          tone={L.height_mm >= 60 ? (locked || lockByPressure ? 'good' : 'bad') : undefined}
          sub={L.lock_suspect ? <span className="tone-warn">{L.lock_suspect} switch misaligned · *confirmed by pressure</span> : `Left ${L.lock_left ? 'ON' : 'OFF'} · Right ${L.lock_right ? 'ON' : 'OFF'}`} />
        <Tile lbl="Hydraulic pressure" val={L.pressure_fitted ? num(L.pressure_bar, 1) : '—'} unit={L.pressure_fitted ? 'bar' : undefined}
          sub={!L.pressure_fitted ? 'Transmitter not commissioned' : L.est_load_kg ? `Vehicle est. ${num(L.est_load_kg)} kg` : 'No vehicle on lift'} />
        <Tile lbl="Motor" val={num(L.current_a, 2)} unit="A" sub={`${num(L.kw, 2)} kW · PF ${L.pf ?? '–'} · ${L.motor_on ? 'running' : 'stopped'}`} />
        <Tile lbl="Supply R / Y / B" val={<span style={{ fontSize: 17 }}>{num(v.r)} / {num(v.y)} / {num(v.b)}</span>} unit="V" tone={lowV ? 'bad' : undefined}
          sub={<>Phase monitor: <b className={L.phase_relay === 'TRIPPED' ? 'tone-bad' : 'tone-good'}>{L.phase_relay}</b>{L.phase_fault ? ` (${L.phase_fault.replace('_', ' ').toLowerCase()})` : ''}</>} />
        <Tile lbl="Oil" val={L.oil_level_ok ? 'Level OK' : 'LOW'} tone={L.oil_level_ok ? 'good' : 'bad'}
          sub={L.oil_probe_fault ? 'Temp probe: open circuit' : `Temperature ${num(L.oil_temp_c, 1)} °C`} />
      </div>

      <ServicePanel assetId={x.lift.id} assetName={`2-Post Lift ${x.lift.id}`} />

      <div className="grid row-charts" style={{ marginTop: 0, marginBottom: 14 }}>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Live · Height &amp; Motor Current</div><div className="card-sub">Last 10 minutes · column height sensors + energy meter CTs</div></div></div>
          <div style={{ height: 220, padding: '8px 8px 4px' }}>
            <ResponsiveContainer>
              <ComposedChart data={samples}>
                <CartesianGrid stroke="#eef1f5" vertical={false} />
                <XAxis dataKey="t" {...axis} minTickGap={50} />
                <YAxis yAxisId="h" {...axis} width={40} domain={[0, 1900]} />
                <YAxis yAxisId="i" orientation="right" {...axis} width={34} domain={[0, 'auto']} unit="A" />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Area yAxisId="h" dataKey="h" name="Height (mm)" stroke="#3b6fe0" fill="#3b6fe0" fillOpacity={0.12} isAnimationActive={false} type="stepAfter" />
                <Line yAxisId="i" dataKey="i" name="Current (A)" stroke="#e08a00" dot={false} isAnimationActive={false} strokeWidth={1.8} type="stepAfter" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Live · Hydraulic Pressure</div><div className="card-sub">Last 10 minutes · drops to ~5 bar once the load sits on the locks</div></div></div>
          <div style={{ height: 220, padding: '8px 8px 4px' }}>
            <ResponsiveContainer>
              <LineChart data={samples}>
                <CartesianGrid stroke="#eef1f5" vertical={false} />
                <XAxis dataKey="t" {...axis} minTickGap={50} />
                <YAxis {...axis} width={40} unit=" bar" domain={[0, 'auto']} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <ReferenceLine y={20} stroke="#e0453a" strokeDasharray="4 4" label={{ value: 'held on hydraulics', fontSize: 10, fill: '#e0453a', position: 'insideTopRight' }} />
                <Line dataKey="p" name="Pressure (bar)" stroke="#6b4fd8" dot={false} isAnimationActive={false} strokeWidth={1.8} type="stepAfter" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 14 }}>
        {[
          { key: 'rise_s', title: 'Full-stroke rise time', unit: 's', base: b.full_rise_s, color: '#3b6fe0', note: 'Rising = pump wear or seal bypass' },
          { key: 'kwh_per_cycle', title: 'Energy per lift cycle', unit: 'Wh', base: b.energy_kwh, color: '#17a05d', scale: 1000, note: 'Rising = pump / motor strain' },
          { key: 'gap_mm', title: 'Left/right column gap (p90)', unit: 'mm', base: 25, color: '#e08a00', note: 'Alert above 25 mm', fixed: true },
        ].map((c) => {
          const data = (trends.data?.days || []).map((dd: Any) => ({ day: dd.day, v: dd[c.key] == null ? null : +(dd[c.key] * (c.scale || 1)).toFixed(1) }))
          const base = c.base != null ? +(c.base * (c.fixed ? 1 : c.scale || 1)).toFixed(1) : null
          return (
            <div className="card" key={c.key}>
              <div className="card-head"><div><div className="card-title">{c.title}</div><div className="card-sub">30 days · {c.note}</div></div></div>
              <div style={{ height: 170, padding: '8px 8px 4px' }}>
                <ResponsiveContainer>
                  <LineChart data={data}>
                    <CartesianGrid stroke="#eef1f5" vertical={false} />
                    <XAxis dataKey="day" {...axis} minTickGap={40} />
                    <YAxis {...axis} width={36} domain={['auto', 'auto']} tickFormatter={(t: number) => String(Math.round(t * 10) / 10)} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(val: number) => [`${val} ${c.unit}`, c.title]} />
                    {base != null && <ReferenceLine y={base} stroke="#8a93a3" strokeDasharray="4 4" label={{ value: c.fixed ? 'limit' : 'baseline', fontSize: 10, fill: '#8a93a3', position: 'insideBottomRight' }} />}
                    <Line dataKey="v" stroke={c.color} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )
        })}
      </div>

      <div className="grid row-main" style={{ marginBottom: 14 }}>
        <div className="card">
          <div className="card-head">
            <div><div className="card-title">Recent Lift Cycles</div><div className="card-sub">Derived from sensor data · today {x.today.cycles} cycles · {num(x.today.on_lift_h, 1)} h on lift · {num(x.today.energy_kwh * 1000)} Wh</div></div>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Time</th><th className="num">On lift</th><th className="num">Max height</th><th className="num">Rise (full)</th><th className="num">Energy</th><th className="num">Est. load</th><th className="num">Col. gap</th><th>Locks</th></tr></thead>
              <tbody>
                {x.sessions.map((s: Any) => (
                  <tr key={s.id}>
                    <td>{dateIST(s.start_ts)} {timeIST(s.start_ts)}</td>
                    <td className="num">{duration(s.end_ts - s.start_ts)}</td>
                    <td className="num">{num(s.max_height_mm)} mm</td>
                    <td className={`num ${b.full_rise_s && s.full_rise_s > b.full_rise_s * 1.2 ? 'tone-bad' : ''}`}>{num(s.full_rise_s, 1)} s</td>
                    <td className="num">{num((s.energy_kwh || 0) * 1000, 1)} Wh</td>
                    <td className="num">{num(s.est_load_kg)} kg</td>
                    <td className={`num ${s.column_gap_mm > 25 ? 'tone-warn' : ''}`}>{num(s.column_gap_mm, 0)} mm</td>
                    <td>{s.lock_engaged ? <span className="badge b-green">OK</span> : <span className="badge b-red">NOT SET</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!x.sessions.length && <div className="empty">No cycles recorded</div>}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Active Alerts</div><div className="card-sub">This lift</div></div></div>
          <div style={{ marginTop: 8 }}><AlertList alerts={x.alerts} showLift={false} onChange={d.reload} /></div>
        </div>
      </div>

      <div className="grid row-charts" style={{ marginTop: 0 }}>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Fitted Sensors &amp; Endpoints</div><div className="card-sub">Gateway {x.gateway.id} · {x.gateway.model} · firmware {x.gateway.fw ?? '–'}{x.gateway.clock_skew_s > 20 ? ` · clock +${x.gateway.clock_skew_s} s (NTP)` : ''}{x.gateway.modbus_errors > 100 ? ` · ${x.gateway.modbus_errors} Modbus timeouts` : ''}</div></div></div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Sensor</th><th>Device</th><th>API</th><th className="num">Last packet</th></tr></thead>
              <tbody>
                {x.sensors.map((s: Any) => (
                  <tr key={s.key}>
                    <td><b>{s.name}</b><div className="card-sub">{s.model}</div></td>
                    <td className="mono">{s.device_id}</td>
                    <td><span className="endpoint"><span className="method">POST</span><code>{s.endpoint}</code></span></td>
                    <td className="num">
                      {s.status === 'ok' && `${s.last_seen_s}s ago`}
                      {(s.status === 'fault' || s.status === 'suspect') && <span className="badge b-amber">{s.note}</span>}
                      {s.status === 'offline' && <span className="badge b-slate">NO DATA</span>}
                      {s.status === 'not_commissioned' && <span className="badge b-slate" title={s.note}>NOT COMMISSIONED</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Ticket History</div><div className="card-sub">Closed tickets · last 180 days</div></div></div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Ticket</th><th>Opened</th><th>Issue</th><th className="num">Downtime</th></tr></thead>
              <tbody>
                {x.ticket_history.map((t: Any) => (
                  <tr key={t.id} className="click" onClick={() => { window.location.hash = `#/ticket/${t.id}` }}>
                    <td className="mono">{t.id}</td>
                    <td>{dateIST(t.opened_at)}<div className="card-sub">{ago(t.opened_at)}</div></td>
                    <td><b>{t.title}</b><div className="card-sub">{t.action_taken}</div></td>
                    <td className="num">{num(t.downtime_h, 1)} h</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!x.ticket_history.length && <div className="empty">No breakdowns in the last 180 days</div>}
          </div>
        </div>
      </div>
    </>
  )
}
