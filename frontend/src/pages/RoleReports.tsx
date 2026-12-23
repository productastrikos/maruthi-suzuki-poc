// Reports for each MSIL / dealer role: the report their job needs, as an on-screen summary plus a PDF and an Excel file.
//   Executive View      -> Executive summary: headline numbers vs target, regions, outlets to watch / best, risks, value delivered
//   HO - Network Admin  -> Network compliance: mandatory machines missing, formats, AMC cover, data gaps
//   Regional Viewer     -> Region scorecard: dealers ranked, outlets to follow up with and why
//   Dealer Admin        -> Dealer scorecard: every outlet, escalated items, maintenance spend, machine-level reports
// Everything comes from /api/v1/reports/scorecard.(json|pdf|xlsx), filtered by the user's scope on the server.
import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { useFileUrl } from '../auth'
import { dateTimeIST, inr, num } from '../format'
import { onTimeColor } from '../geo/IndiaMap'
import { IReport } from '../icons'

const IDownload = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></svg>)

/** What each view is called and what its two files are. */
export const PACK_TEXT: Record<string, { title: string; sub: string; pdf: string; xlsx: string; pdfNote: string; xlsxNote: string }> = {
  executive: {
    title: 'Executive summary', sub: 'The network at a glance: where maintenance stands against target, which regions and outlets need a push, and the value delivered.',
    pdf: 'Executive summary', xlsx: 'Executive data pack',
    pdfNote: 'Headline numbers, regions, outlets to watch, risks and benefits on two pages', xlsxNote: 'The same figures by region and outlet, ready to slice',
  },
  network: {
    title: 'Network compliance', sub: 'How the outlets match MSIL\'s master lists: mandatory machines missing, AMC / calibration cover and gaps in the master data.',
    pdf: 'Compliance report', xlsx: 'Compliance workbook',
    pdfNote: 'Compliance summary, every missing mandatory machine and the format view', xlsxNote: 'Missing machines, formats, low AMC cover and all outlets',
  },
  regional: {
    title: 'Region scorecard', sub: 'Your region\'s dealers ranked on maintenance, and the outlets to follow up with this week and why.',
    pdf: 'Region scorecard', xlsx: 'Follow-up list',
    pdfNote: 'Headline numbers, dealer ranking and the follow-up list', xlsxNote: 'Dealers, follow-up list and all outlets of the region',
  },
  dealer: {
    title: 'Dealer scorecard', sub: 'Every outlet of your dealership, what to follow up, escalated items and the maintenance money spent.',
    pdf: 'Dealer scorecard', xlsx: 'Outlet scorecard',
    pdfNote: 'Outlets, escalated items and spend by quarter', xlsxNote: 'Outlets, follow-up list, escalated items and spend',
  },
}

function Change({ now, prev, unit = '', good = 'up' }: { now: number; prev: number; unit?: string; good?: string }) {
  const d = Math.round((now - prev) * 10) / 10
  if (!d) return <span className="rr-chg flat">no change</span>
  const better = (d > 0) === (good === 'up')
  return <span className={`rr-chg ${better ? 'up' : 'down'}`}>{d > 0 ? '▲' : '▼'} {Math.abs(d)}{unit}</span>
}

function Headline({ items }: { items: Any[] }) {
  return (
    <div className="rr-kpis">
      {items.map((h) => (
        <div key={h.key} className={`rr-kpi ${h.on_target === true ? 'ok' : h.on_target === false ? 'off' : ''}`}>
          <span className="rr-kpi-l">{h.label}</span>
          <b>{h.unit === '%' ? num(h.value, h.key === 'working' ? 1 : 0) : h.value}<small>{h.unit}</small></b>
          <div className="rr-kpi-f"><Change now={h.value} prev={h.prev} unit={h.unit === '%' ? ' pts' : ''} good={h.good} />
            {h.target != null && <span className={h.on_target ? 'tone-good' : 'tone-bad'}>{h.on_target ? 'On target' : `Target ${h.target}${h.unit}`}</span>}</div>
        </div>))}
    </div>
  )
}

function Bar({ v, target = 90 }: { v: number; target?: number }) {
  return <span className="rr-bar"><i style={{ width: `${Math.max(2, v)}%`, background: onTimeColor(v) }} /><em style={{ left: `${target}%` }} /></span>
}

function GroupTable({ rows, label, extra }: { rows: Any[]; label: string; extra?: [string, (r: Any) => React.ReactNode][] }) {
  return (
    <div className="table-wrap"><table className="t rr-t">
      <thead><tr><th>{label}</th><th className="num">Outlets</th><th className="num">Machines</th><th style={{ width: 220 }}>On-time maintenance</th>
        <th className="num">Change</th><th className="num">Below target</th><th className="num">Late jobs</th><th className="num">Not working</th>
        {extra?.map(([h]) => <th key={h} className="num">{h}</th>)}</tr></thead>
      <tbody>{rows.map((g) => (
        <tr key={g.id}><td><b>{g.label}</b></td><td className="num">{g.outlets}</td><td className="num">{num(g.machines, 0)}</td>
          <td><Bar v={g.on_time_pct} /> <b style={{ color: onTimeColor(g.on_time_pct) }}>{g.on_time_pct}%</b></td>
          <td className="num"><Change now={g.on_time_pct} prev={g.prev_on_time_pct} unit=" pts" /></td>
          <td className="num">{g.below_target ? <b className="tone-warn">{g.below_target}</b> : 0}</td><td className="num">{g.late}</td>
          <td className="num">{g.not_working ? <b className="tone-bad">{g.not_working}</b> : 0}</td>
          {extra?.map(([h, f]) => <td key={h} className="num">{f(g)}</td>)}</tr>))}</tbody>
    </table></div>
  )
}

function OutletTable({ rows, limit, showDealer = true, showWhy = true }: { rows: Any[]; limit?: number; showDealer?: boolean; showWhy?: boolean }) {
  const [all, setAll] = useState(false)
  const shown = limit && !all ? rows.slice(0, limit) : rows
  return (
    <>
      <div className="table-wrap"><table className="t rr-t">
        <thead><tr><th>Outlet</th>{showDealer && <th>Dealer · RO</th>}<th style={{ width: 190 }}>On-time maintenance</th><th className="num">Working</th>
          <th className="num">Late</th><th className="num">Not working</th>{showWhy && <th>Follow up because</th>}</tr></thead>
        <tbody>{shown.map((o) => (
          <tr key={o.code}><td><a href={`#/outlet/${o.code}`}><b>{o.name}</b></a><div className="card-sub">{o.format_name} · {o.city}</div></td>
            {showDealer && <td>{o.dealer_name}<div className="card-sub">RO {o.ro_name}</div></td>}
            <td><Bar v={o.on_time_pct} /> <b style={{ color: onTimeColor(o.on_time_pct) }}>{o.on_time_pct}%</b> {o.prev_on_time_pct != null && <Change now={o.on_time_pct} prev={o.prev_on_time_pct} />}</td>
            <td className="num">{num(o.availability_pct, 1)}%</td><td className="num">{o.late}</td>
            <td className="num">{o.not_working ? <b className="tone-bad">{o.not_working}</b> : 0}</td>
            {showWhy && <td className="card-sub">{o.why || 'On track'}{o.missing?.length ? ` · missing ${o.missing.map((m: Any) => m.name).join(', ')}` : ''}</td>}</tr>))}</tbody>
      </table></div>
      {limit && rows.length > limit && <div className="foot-note"><button className="btn btn-sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>
        <span>Everything is in the downloads too.</span></div>}
    </>
  )
}

function Tile({ v, l, tone, sub }: { v: React.ReactNode; l: string; tone?: 'good' | 'warn' | 'bad'; sub?: string }) {
  return <div className={`rr-tile ${tone ?? ''}`}><b>{v}</b><span>{l}</span>{sub && <em>{sub}</em>}</div>
}

function Spend({ sp }: { sp: Any }) {
  return (
    <div className="card">
      <div className="card-head"><div><div className="card-title">Maintenance spend · {sp.fy}</div>
        <div className="card-sub">Recorded on approved work at {sp.outlet} (the outlet with machine-level records) · no budget has been set yet, so there is nothing to compare against</div></div>
        <div className="rr-big"><b>{inr(sp.actual)}</b><span>{sp.jobs} costed jobs so far</span></div></div>
      <div className="rr-quarters">{sp.quarters.map((q: Any) => (
        <div key={q.label} className={`rr-q ${q.current ? 'now' : ''}`}><span>{q.label}{q.current ? ' · now' : ''}</span>
          <b>{q.actual == null ? '—' : inr(q.actual)}</b><em>{q.actual == null ? 'not started' : `${q.jobs} jobs`}</em></div>))}</div>
    </div>
  )
}

export default function RoleReports({ children }: { children?: React.ReactNode }) {
  const file = useFileUrl()
  const r = usePoll<Any>('/api/v1/reports/scorecard.json', 120000)
  const d = r.data
  if (r.error && !d) return <div className="card"><div className="empty">{r.error}</div></div>
  if (!d) return <div className="loading">Preparing your report…</div>
  const T = PACK_TEXT[d.view]
  return (
    <div className="adm rr">
      <div className="adm-head">
        <div><h2>{T.title}</h2><div className="sub">{T.sub}</div>
          <div className="rr-scope"><span className="chip">{d.scope}</span><span>{d.outlets} outlets · {num(d.machines, 0)} machines{d.view !== 'dealer' && d.dealers ? ` · ${d.dealers} dealers` : ''}</span>
            <span className="adm-hint">as of {dateTimeIST(d.generated)} · maintenance on time over the last 90 days</span></div></div>
        <div className="adm-actions">
          <a className="btn btn-ico" href={file('/api/v1/reports/scorecard.pdf')} title={T.pdfNote}><IReport size={15} /> {T.pdf} (PDF)</a>
          <a className="btn btn-primary btn-ico" href={file('/api/v1/reports/scorecard.xlsx')} title={T.xlsxNote}><IDownload /> {T.xlsx} (Excel)</a>
        </div>
      </div>

      <Headline items={d.headline} />

      {d.view === 'executive' && <>
        <div className="rr-tiles">
          <Tile v={d.risks.below_target} l={`outlets below the ${d.target_on_time}% target`} tone={d.risks.below_target ? 'warn' : 'good'} sub={`${d.risks.below_75} of them below 75%`} />
          <Tile v={d.risks.with_breakdown} l="outlets with a machine not working now" tone={d.risks.with_breakdown ? 'bad' : 'good'} />
          <Tile v={d.risks.missing_mandatory} l="outlets missing a mandatory machine" tone={d.risks.missing_mandatory ? 'warn' : 'good'} />
          <Tile v={inr(d.benefits.cost_saved_month)} l="cost saved per month (estimate)" tone="good" sub={`${num(d.benefits.man_days_month, 0)} man-days saved per month`} />
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Regions at a glance</div><div className="card-sub">Lowest on-time maintenance first · weighted by machine count · dashed line = {d.target_on_time}% target</div></div></div>
          <GroupTable rows={d.regions} label="Region" />
        </div>
        <div className="rr-stack">
          <div className="card"><div className="card-head"><div><div className="card-title">Outlets to watch</div><div className="card-sub">Lowest on-time maintenance in the network</div></div></div>
            <OutletTable rows={d.watch} showWhy /></div>
          <div className="card"><div className="card-head"><div><div className="card-title">Best performing outlets</div><div className="card-sub">Examples to share across the network</div></div></div>
            <OutletTable rows={d.best} showWhy={false} /></div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Value delivered</div><div className="card-sub">Benefits are an estimate for MSIL's DE scorecard; spend is what was recorded on approved work</div></div>
            <span className="badge b-amber" title={d.benefits.basis.join('; ')} style={{ cursor: 'help' }}>ESTIMATE · hover for assumptions</span></div>
          <div className="rr-tiles flat">
            <Tile v={inr(d.benefits.cost_saved_month)} l="cost saved per month" />
            <Tile v={num(d.benefits.man_days_month, 0)} l="man-days saved per month" />
            {d.spend && <Tile v={inr(d.spend.actual)} l={`maintenance spend recorded ${d.spend.fy}`} sub={`${d.spend.outlet} · ${d.spend.jobs} costed jobs`} />}
          </div>
        </div>
      </>}

      {d.view === 'network' && <>
        <div className="rr-tiles">
          <Tile v={`${d.compliance.outlets_compliant_pct}%`} l="outlets with every mandatory machine" tone={d.compliance.outlets_compliant_pct >= 95 ? 'good' : 'warn'} />
          <Tile v={d.compliance.machines_missing} l="mandatory machines missing" tone={d.compliance.machines_missing ? 'bad' : 'good'} sub={`in ${d.compliance.outlets_missing} outlets`} />
          <Tile v={d.compliance.low_coverage} l="outlets with AMC / calibration cover below 60%" tone={d.compliance.low_coverage ? 'warn' : 'good'} />
          <Tile v={d.compliance.unlocated} l="outlets without a map location" tone={d.compliance.unlocated ? 'warn' : 'good'} sub={`master lists version ${d.master_version}`} />
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Mandatory machines missing</div><div className="card-sub">Machine types each outlet's format must have (master lists) compared with what is registered</div></div>
            <a className="btn btn-sm" href="#/masters">Open master lists</a></div>
          <MissingTable rows={d.missing} />
        </div>
        <div className="rr-stack">
          <div className="card"><div className="card-head"><div><div className="card-title">By outlet format</div><div className="card-sub">Lowest on-time maintenance first</div></div></div>
            <GroupTable rows={d.by_format} label="Format" extra={[['Missing', (g) => g.missing_outlets || 0]]} /></div>
          <div className="card"><div className="card-head"><div><div className="card-title">Lowest AMC / calibration cover</div><div className="card-sub">Outlets below 60% of machines under a contract</div></div></div>
            {d.low_coverage.length ? <div className="table-wrap"><table className="t rr-t"><thead><tr><th>Outlet</th><th>Dealer</th><th className="num">Cover</th></tr></thead>
              <tbody>{d.low_coverage.map((o: Any) => <tr key={o.code}><td><b>{o.name}</b><div className="card-sub">{o.format_name}</div></td><td>{o.dealer_name}</td>
                <td className="num"><b className="tone-warn">{o.amc_coverage_pct}%</b></td></tr>)}</tbody></table></div> : <div className="empty">Every outlet is above 60%.</div>}</div>
        </div>
      </>}

      {d.view === 'regional' && <>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Dealers in your region</div><div className="card-sub">Lowest on-time maintenance first · change vs the previous 90 days</div></div></div>
          <GroupTable rows={d.dealers_table} label="Dealer" />
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Outlets to follow up with · {d.follow_up.length}</div><div className="card-sub">A machine not working, late jobs or on-time maintenance below {d.target_on_time}%; worst first</div></div></div>
          {d.follow_up.length ? <OutletTable rows={d.follow_up} limit={12} /> : <div className="empty">Every outlet in your region is on track.</div>}
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">By outlet format</div></div></div>
          <GroupTable rows={d.by_format} label="Format" />
        </div>
      </>}

      {d.view === 'dealer' && <>
        <div className="rr-tiles">
          <a className={`rr-tile ${d.escalated.with_you ? 'bad' : 'good'}`} href="#/escalations"><b>{d.escalated.with_you}</b><span>escalated items waiting for you</span><em>{d.escalated.total} escalated in all · open to act</em></a>
          <Tile v={d.follow_up.length} l="outlets to follow up" tone={d.follow_up.length ? 'warn' : 'good'} />
          <Tile v={d.outlet_rows.filter((o: Any) => o.missing?.length).length} l="outlets missing a mandatory machine" />
          {d.spend && <Tile v={inr(d.spend.actual)} l={`maintenance spend ${d.spend.fy}`} sub={`${d.spend.jobs} costed jobs`} />}
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Your outlets</div><div className="card-sub">Lowest on-time maintenance first · ▲▼ vs the previous 90 days</div></div></div>
          <OutletTable rows={d.outlet_rows} showDealer={false} />
        </div>
        {d.spend && <Spend sp={d.spend} />}
      </>}

      {children}
    </div>
  )
}

function MissingTable({ rows }: { rows: Any[] }) {
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const list = rows.filter((m) => !q || `${m.name} ${m.type} ${m.format_name} ${m.dealer_name} ${m.ro_name}`.toLowerCase().includes(q.toLowerCase()))
  const shown = all ? list : list.slice(0, 12)
  return (
    <>
      <div className="adm-pad" style={{ paddingBottom: 0 }}><input className="rr-search" placeholder="Search outlet, machine, format, dealer or RO" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="table-wrap"><table className="t rr-t">
        <thead><tr><th>Outlet</th><th>Format</th><th>Dealer · RO</th><th>Missing machine</th><th className="num">Has</th><th className="num">Needs</th></tr></thead>
        <tbody>{shown.map((m, i) => (
          <tr key={`${m.outlet}-${m.type}-${i}`}><td><b>{m.name}</b></td><td>{m.format_name}</td><td>{m.dealer_name}<div className="card-sub">RO {m.ro_name}</div></td>
            <td><span className="chip chip-red">{m.type}</span></td><td className="num">{m.have}</td><td className="num">{m.need}</td></tr>))}</tbody>
      </table></div>
      {!list.length && <div className="empty">{rows.length ? 'No line matches the search.' : 'Every outlet has its mandatory machines.'}</div>}
      {list.length > 12 && <div className="foot-note"><button className="btn btn-sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button><span>Every line is in the Excel workbook.</span></div>}
    </>
  )
}
