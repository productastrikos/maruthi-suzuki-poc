// Dealer Admin's home: one page for the dealer's outlets (was "My outlets" + "Dealer view"). What needs the dealer first
// (escalated items with them, outlets behind, machines down, mandatory machines missing), the headline numbers, the map of
// their outlets, and one scorecard row per outlet. Scope-filtered on the server.
import { useMemo, useState } from 'react'
import { usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { inr, num } from '../format'
import IndiaMap, { onTimeColor } from '../geo/IndiaMap'
import { IAlert, IBell, IGrid, IXCircle } from '../icons'
import { EscalationsPanel } from './Escalations'
import { BigKpi } from './Landing'

const TARGET = 90
type Filter = 'all' | 'behind' | 'down' | 'missing'

function Delta({ now, prev }: { now: number; prev?: number }) {
  if (prev == null) return null
  const d = Math.round(now - prev)
  if (!d) return <span className="dh-delta flat">±0</span>
  return <span className={`dh-delta ${d > 0 ? 'up' : 'down'}`}>{d > 0 ? '▲' : '▼'}{Math.abs(d)}</span>
}

export default function DealerHome() {
  const me = useSession()
  const s = usePoll<Any>(`/api/v1/network/summary${me?.scope_ref ? `?dealer=${encodeURIComponent(me.scope_ref)}` : ''}`, 60000).data
  const esc = usePoll<Any>('/api/v1/escalations', 30000).data
  const [picked, setPicked] = useState<Any>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const missing = useMemo(() => Object.fromEntries((s?.missing_mandatory ?? []).map((m: Any) => [m.outlet, m.missing])), [s])
  if (!s) return <div className="loading">Loading your outlets…</div>
  if (!s.outlets.length) return <div className="card"><div className="empty">No outlets are linked to your dealership yet.</div></div>
  const k = s.kpis
  const outlets: Any[] = s.outlets
  const name = outlets[0].dealer_name
  const machines = outlets.reduce((a, o) => a + (o.machines ?? 0), 0)
  const behind = outlets.filter((o) => o.on_time_pct < TARGET)
  const down = outlets.filter((o) => o.not_working > 0)
  const withYou = esc?.with_you ?? 0
  const rows = [...outlets]
    .filter((o) => filter === 'all' || (filter === 'behind' && o.on_time_pct < TARGET) || (filter === 'down' && o.not_working > 0) || (filter === 'missing' && missing[o.code]))
    .sort((a, b) => a.on_time_pct - b.on_time_pct)
  const short = (n: string) => n.replace(`${name} – `, '')
  const b = s.benefits?.per_outlet_month
  const pick = (f: Filter) => { setFilter(f); document.getElementById('dh-outlets')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  return (
    <>
      <div className="page-head">
        <div><h2>{name}</h2>
          <div className="sub">Parent dealer · RO {outlets[0].ro_name} · {outlets.length} outlets · {num(machines, 0)} machines</div></div>
      </div>

      <div className="dh-actions">
        <a className={`dh-act ${withYou ? 'bad' : 'ok'}`} href="#/escalations">
          <IBell size={20} /><div><b>{withYou}</b><span>escalated item{withYou === 1 ? '' : 's'} waiting for you</span>
            <em>{esc ? `${esc.items.length} escalated in all` : '…'} · open to approve or remind</em></div></a>
        <button className={`dh-act ${behind.length ? 'warn' : 'ok'}`} onClick={() => pick('behind')}>
          <IGrid size={20} /><div><b>{behind.length}</b><span>outlet{behind.length === 1 ? '' : 's'} below {TARGET}% on time</span><em>see which ones</em></div></button>
        <button className={`dh-act ${down.length ? 'bad' : 'ok'}`} onClick={() => pick('down')}>
          <IXCircle size={20} /><div><b>{k.not_working.value}</b><span>machine{k.not_working.value === 1 ? '' : 's'} not working</span><em>in {down.length} outlet{down.length === 1 ? '' : 's'}</em></div></button>
        <button className={`dh-act ${s.missing_mandatory.length ? 'warn' : 'ok'}`} onClick={() => pick('missing')}>
          <IAlert size={20} /><div><b>{s.missing_mandatory.length}</b><span>outlet{s.missing_mandatory.length === 1 ? '' : 's'} missing a mandatory machine</span><em>per MSIL's master list</em></div></button>
      </div>

      <div className="big-kpis">
        <BigKpi value={num(k.availability.value, 1)} unit="%" label="Machines working" k={k.availability}
          extra={`${num(Math.max(machines - k.not_working.value, 0), 0)} of ${num(machines, 0)} machines`} tone={k.availability.value >= 97 ? 'good' : 'warn'} />
        <BigKpi value={k.on_time.value} unit="%" label="Maintenance on time (90 days)" k={k.on_time} tone={k.on_time.value >= TARGET ? 'good' : 'warn'} />
        <BigKpi value={k.late.value} label="Late maintenance jobs" k={k.late} tone={k.late.value ? 'warn' : 'good'} />
        <BigKpi value={k.coverage.value} unit="%" label="Covered by AMC / calibration" k={k.coverage} />
      </div>

      <div className="grid row-main">
        <div className="card">
          <div className="card-head" style={{ paddingBottom: 10 }}>
            <div><div className="card-title">Your outlets on the map</div><div className="card-sub">Dot colour = on-time maintenance · blue ring = pilot outlet · click a dot</div></div>
            <div className="map-legend"><span><i style={{ background: '#17a05d' }} />≥ 90%</span><span><i style={{ background: '#e08a00' }} />75–89%</span><span><i style={{ background: '#e0453a' }} />&lt; 75%</span></div>
          </div>
          <IndiaMap outlets={outlets} onPick={setPicked} picked={picked} height={440} focus={`dealer:${outlets.length}`} />
          {picked && (
            <div className="outlet-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{picked.name}</b><button className="btn btn-sm" onClick={() => setPicked(null)}>✕</button></div>
              <div className="card-sub">{picked.format_name} · {picked.city}</div>
              <div className="kv" style={{ padding: '8px 0', gridTemplateColumns: '150px 1fr' }}>
                <span className="k">On-time maintenance</span><span style={{ color: onTimeColor(picked.on_time_pct), fontWeight: 700 }}>{picked.on_time_pct}%</span>
                <span className="k">Machines working</span><span>{num(picked.availability_pct, 1)}%</span>
                <span className="k">Late · not working</span><span>{picked.late} · {picked.not_working}</span>
              </div>
              <a className="btn btn-primary btn-sm" href={`#/outlet/${picked.code}`}>Open outlet →</a>
            </div>)}
        </div>
        <div style={{ alignContent: 'start', display: 'grid', gap: 14 }}>
          <EscalationsPanel compact />
        </div>
      </div>

      <div className="card" id="dh-outlets" style={{ marginTop: 14 }}>
        <div className="card-head">
          <div><div className="card-title">Outlet scorecard</div><div className="card-sub">Lowest on-time maintenance first · ▲▼ = change in points vs the previous 90 days</div></div>
          <div className="tabs" role="tablist">
            {([['all', `All (${outlets.length})`], ['behind', `Below ${TARGET}% (${behind.length})`], ['down', `Machine down (${down.length})`],
              ['missing', `Missing machines (${s.missing_mandatory.length})`]] as [Filter, string][]).map(([f, l]) => (
              <button key={f} role="tab" aria-selected={filter === f} className={`tab ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>{l}</button>))}
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="t dh-table">
            <thead><tr><th>Outlet</th><th>Format</th><th style={{ width: 210 }}>On-time maintenance</th><th className="num">Working</th><th className="num">Late</th>
              <th className="num">Not working</th><th className="num">AMC cover</th><th className="num">Due 7 days</th><th>Mandatory machines</th><th></th></tr></thead>
            <tbody>{rows.map((o) => (
              <tr key={o.code} className={o.pilot ? 'dh-pilot' : ''}>
                <td><b>{short(o.name)}</b>{o.pilot && <span className="badge b-blue" style={{ marginLeft: 6 }}>PILOT</span>}<div className="card-sub">{o.city}</div></td>
                <td>{o.format_name}</td>
                <td><div className="dh-bar"><i style={{ width: `${o.on_time_pct}%`, background: onTimeColor(o.on_time_pct) }} /><span className="dh-target" style={{ left: `${TARGET}%` }} /></div>
                  <b style={{ color: onTimeColor(o.on_time_pct) }}>{o.on_time_pct}%</b> <Delta now={o.on_time_pct} prev={o.prev?.on_time_pct} /></td>
                <td className="num">{num(o.availability_pct, 1)}%</td>
                <td className="num">{o.late || <span className="card-sub">0</span>}</td>
                <td className="num">{o.not_working ? <b className="tone-bad">{o.not_working}</b> : <span className="card-sub">0</span>}</td>
                <td className="num">{o.amc_coverage_pct}%</td>
                <td className="num">{o.due_7d ?? '—'}</td>
                <td>{missing[o.code] ? missing[o.code].map((x: Any) => <span key={x.type_code} className="chip chip-red">{x.name} {x.have}/{x.need}</span>) : <span className="card-sub">All present</span>}</td>
                <td><a className="btn btn-sm" href={`#/outlet/${o.code}`}>Open</a></td>
              </tr>))}</tbody>
          </table>
          {!rows.length && <div className="empty">No outlet matches this filter.</div>}
        </div>
      </div>

      {b && (
        <div className="card benefits" style={{ marginTop: 14 }}>
          <div className="card-head"><div><div className="card-title">Benefits across your {outlets.length} outlets</div></div>
            <span className="badge b-amber" title={`Assumptions: ${(s.benefits.basis ?? []).filter((x: string) => !/paper|sheet/i.test(x)).join('; ')}`} style={{ cursor: 'help' }}>ESTIMATE · hover for assumptions</span></div>
          <div className="benefit-row">
            <div><span className="benefit-v">{inr(b.cost_saved_inr * outlets.length)}</span><span className="benefit-l">cost saved per month</span></div>
            <div><span className="benefit-v">{num(b.man_days_saved * outlets.length, 0)}</span><span className="benefit-l">man-days saved per month</span></div>
          </div>
        </div>)}
    </>
  )
}
