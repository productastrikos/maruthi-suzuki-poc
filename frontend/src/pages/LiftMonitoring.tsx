import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { usePoll, type Any } from '../api'
import { DataBadge, KpiCard } from '../components'
import { dateTimeIST, inr, num } from '../format'
import { IAlert, ICheckCircle, IClock, IInfo, ILift, IRupee, IZap } from '../icons'

// Two-post lift monitoring: status of each lift, energy use and supply quality, and – for a lift that is down –
// the data the platform used to show it as down.

const SERIES: Record<string, string> = { 'GF-L01': '#257de0', 'GF-L02': '#f47230' }   // categorical slots 1 and 2
const TONE_COLOR: Record<string, string> = { bad: 'var(--red)', warn: 'var(--amber)', good: 'var(--green)', muted: 'var(--faint)' }

const wh = (kwh: number | null | undefined) => (kwh == null ? '–' : `${Math.round(kwh * 1000)} Wh`)
const volts = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v)}`)

function EvidenceIcon({ tone }: { tone: string }) {
  const c = TONE_COLOR[tone] || 'var(--faint)'
  return tone === 'good' ? <ICheckCircle size={16} color={c} /> : tone === 'muted' ? <IInfo size={16} color={c} /> : <IAlert size={16} color={c} />
}

function Reading({ label, value, note, bad }: { label: string; value: React.ReactNode; note?: React.ReactNode; bad?: boolean }) {
  return (
    <div className="mon-reading">
      <div className="lbl">{label}</div>
      <div className={`val ${bad ? 'tone-bad' : ''}`}>{value}</div>
      {note && <div className="card-sub">{note}</div>}
    </div>
  )
}

function LiftCard({ l }: { l: Any }) {
  const r = l.readings
  const noData = l.status === 'offline' || l.last_reading == null
  const lowV = [r.v_r, r.v_y, r.v_b].some((v: number | null) => v != null && v < 207)
  const dev = l.kwh_per_cycle_dev_pct
  return (
    <div className="card mon-lift">
      <div className="card-head">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="mon-swatch" style={{ background: SERIES[l.id] || 'var(--faint)' }} />
          <div className="card-title">{l.name}</div>
        </div>
        <DataBadge />
      </div>

      <div className="mon-group-lbl">Readings</div>
      {noData ? <div className="empty" style={{ padding: '10px 16px' }}>No readings received from this lift's energy meter yet.</div> : (
        <div className="mon-readings">
          <Reading label="Supply voltage R / Y / B" value={<>{volts(r.v_r)} / {volts(r.v_y)} / {volts(r.v_b)} <small>V</small></>}
            note={lowV ? 'Below the 207 V limit' : 'Within limits'} bad={lowV} />
          <Reading label="Motor current" value={<>{num(r.current_a, 1)} <small>A</small></>} note={r.motor_on ? 'Motor running' : 'Motor off'} />
          <Reading label="Power" value={<>{num(r.kw, 2)} <small>kW</small></>} note="Lift motor" />
          <Reading label="Power factor" value={r.motor_on && r.pf ? num(r.pf, 2) : '–'} note={r.motor_on ? 'Motor running' : 'Measured while the motor runs'} />
          <Reading label="Arm locks" value={r.locks_engaged ? 'Engaged' : 'Released'} note="Lock switches" />
          <Reading label="Phase monitor" value={r.phase_relay === 'HEALTHY' ? 'Healthy' : 'Tripped'}
            note={r.phase_fault ? String(r.phase_fault).replace('_', ' ').toLowerCase() : 'Supply normal'} bad={r.phase_relay !== 'HEALTHY'} />
        </div>
      )}

      <div className="mon-group-lbl">Today</div>
      <div className="mon-readings">
        <Reading label="Lift cycles" value={l.today.cycles} note={`Peak current ${num(l.today.peak_current_a, 1)} A`} />
        <Reading label="Hours on lift" value={<>{num(l.today.on_lift_h, 1)} <small>h</small></>} note={`${l.today.utilisation_pct}% of working hours`} />
        <Reading label="Motor energy" value={<>{num(l.today.energy_kwh, 2)} <small>kWh</small></>} note={inr(l.today.energy_cost)} />
      </div>

      <div className="mon-group-lbl">Energy efficiency · this month</div>
      <div className="mon-readings">
        <Reading label="Energy per lift cycle" value={wh(l.kwh_per_cycle)}
          note={l.kwh_per_cycle_normal ? <>normal {wh(l.kwh_per_cycle_normal)}{dev != null && <> · {dev > 0 ? '+' : ''}{num(dev, 1)}%</>}</> : '–'}
          bad={dev != null && dev > 10} />
        <Reading label="Cycles this month" value={l.month.cycles} note="Completed lift cycles" />
        <Reading label="Energy this month" value={<>{num(l.month.energy_kwh, 1)} <small>kWh</small></>} note={inr(l.month.energy_cost)} />
      </div>
    </div>
  )
}

function DownExplained({ l }: { l: Any }) {
  const d = l.down
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head">
        <div>
          <div className="card-title">Why {l.id} is shown as down</div>
          <div className="card-sub">{d.rule}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><DataBadge /><a className="btn btn-sm" style={{ whiteSpace: 'nowrap' }} href={`#/ticket/${d.ticket.id}`}>Open ticket</a></div>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th style={{ width: 28 }}></th><th>What we checked</th><th>Data</th><th>Source</th><th>When</th></tr></thead>
          <tbody>
            {d.evidence.map((e: Any, i: number) => (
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
      </div>
    </div>
  )
}

function EnergyChart({ days, ids }: { days: Any[]; ids: string[] }) {
  const [table, setTable] = useState(false)
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Daily motor energy · last 14 days</div><div className="card-sub">kWh per lift per day, from each lift's energy meter · today so far</div></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><DataBadge /><button className="btn btn-sm" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button></div>
      </div>
      {table ? (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Day</th>{ids.map((id) => <th key={id} className="num">{id} (kWh)</th>)}</tr></thead>
            <tbody>{days.map((d) => <tr key={d.day}><td>{d.day}{d.today ? ' (today)' : ''}</td>{ids.map((id) => <td key={id} className="num">{num(d[id], 2)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ height: 280, padding: '8px 12px 8px 0' }}>
          <ResponsiveContainer>
            <BarChart data={days} barGap={2} barCategoryGap="22%">
              <CartesianGrid stroke="#eef1f5" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#8a93a3' }} tickLine={false} axisLine={{ stroke: '#dfe3ea' }} />
              <YAxis tick={{ fontSize: 11, fill: '#8a93a3' }} tickLine={false} axisLine={false} width={40} />
              <Tooltip cursor={{ fill: 'rgba(59,111,224,0.06)' }} contentStyle={{ fontSize: 12, borderRadius: 8 }}
                formatter={(v: number, n: string) => [`${num(v, 2)} kWh`, n]} labelFormatter={(lbl: string, p: Any[]) => (p?.[0]?.payload?.today ? `${lbl} (today so far)` : lbl)} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              {ids.map((id) => <Bar key={id} dataKey={id} name={id} fill={SERIES[id] || '#8a93a3'} radius={[4, 4, 0, 0]} maxBarSize={18} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

export default function LiftMonitoring() {
  const m = usePoll<Any>('/api/v1/monitoring/lifts', 10000)
  if (!m.data) return <div className="loading">Loading lift monitoring…</div>
  const k = m.data.kpis
  const lifts: Any[] = m.data.lifts
  const down = lifts.filter((l) => l.down)
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Lift Monitoring</h2>
          <div className="sub">Two-post lifts {lifts.map((l) => l.id).join(' and ')} · status, motor energy and supply quality from each lift's energy meter, arm-lock switches and phase monitor</div>
        </div>
      </div>

      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <KpiCard icon={<ILift />} title="Lifts Available" value={<>{k.lifts_available}<small>/ {k.lifts_total}</small></>}
          subs={[{ lbl: 'In use now', val: k.lifts_in_use }, { lbl: 'Down', val: k.lifts_down }]}
          status={k.lifts_down ? { text: `${k.lifts_down} DOWN`, tone: 'bad' } : { text: 'ALL AVAILABLE', tone: 'good' }} />
        <KpiCard icon={<IZap />} title="Motor Energy · Today" value={num(k.energy_kwh_today, 2)} unit="kWh"
          subs={[{ lbl: 'Cost', val: inr(k.energy_cost_today) }, { lbl: 'Lift cycles', val: k.cycles_today }]} status={{ text: 'BOTH LIFTS', tone: 'muted' }} />
        <KpiCard icon={<IRupee />} title="Motor Energy · This Month" value={num(k.energy_kwh_month, 1)} unit="kWh"
          subs={[{ lbl: 'Cost', val: inr(k.energy_cost_month) }, { lbl: 'Tariff', val: `₹${m.data.tariff_per_kwh}/kWh` }]} status={{ text: 'MONTH TO DATE', tone: 'muted' }} />
        <KpiCard icon={<IClock />} title="Downtime · Open" value={num(k.downtime_h, 1)} unit="working h"
          subs={[{ lbl: 'Bay time lost', val: inr(k.downtime_cost) }, { lbl: 'Lifts down', val: k.lifts_down }]}
          status={k.lifts_down ? { text: 'REPAIR IN PROGRESS', tone: 'warn' } : { text: 'NONE', tone: 'good' }} />
      </div>

      <div className="grid mon-lifts">
        {lifts.map((l) => <LiftCard key={l.id} l={l} />)}
      </div>

      {down.map((l) => <DownExplained key={l.id} l={l} />)}

      <EnergyChart days={m.data.daily_energy} ids={lifts.map((l) => l.id)} />
    </>
  )
}
