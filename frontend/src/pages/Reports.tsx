// Reports & budget. MSIL and dealer roles get the report pack of their role (RoleReports: executive summary, network
// compliance, region or dealer scorecard). The outlet's own users get the machine-level reports below: one filter bar
// (history period) that the previews and the Excel / PDF downloads honour, the machine register, one machine's history, and
// the maintenance spend by quarter for the financial year (April to March). Everything is filtered by scope on the server.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { usePoll, type Any } from '../api'
import { useFileUrl, useSession } from '../auth'
import { dateYIST, inr } from '../format'
import { CatIcon, ICalendar, IReport, IX } from '../icons'
import { DESK_WORDS, machineStatus, StatusChip } from '../status'
import RoleReports from './RoleReports'

const IDownload = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></svg>)
const ISearch = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>)
const IChevron = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>)

const IST = 'Asia/Kolkata'
const iso = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: IST })

/** Machine status chip from a report row (status + late + due days), the same words as the register. */
function rowStatus(r: Any) {
  if (r.retired) return <StatusChip kind="stopped" text="Deactivated" />
  const [k, t] = machineStatus(r.status, (r.late ?? 0) > 0, r.due_days ?? null, DESK_WORDS)
  return <StatusChip kind={k} text={t} />
}

// ------------------------------------------------------------------ searchable machine picker
function MachinePicker({ items, value, onChange }: { items: Any[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const list = items.filter((i) => !q || `${i.name} ${i.id} ${i.category} ${i.location} ${i.make}`.toLowerCase().includes(q.toLowerCase()))
  const cur = items.find((i) => i.id === value)
  const choose = (id: string) => { onChange(id); setOpen(false); setQ('') }
  return (
    <div className="adm-pick" ref={box}>
      <button type="button" className={`adm-pick-btn ${open ? 'open' : ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen(!open); setHi(0) }}>
        {cur ? <><span className="eq-ico"><CatIcon id={cur.cat_id ?? (cur.kind === 'lift' ? 'lift-2p' : null)} size={14} /></span>
          <span className="adm-pick-main"><b>{cur.name}</b><span className="adm-hint">{cur.location || cur.category}{cur.retired ? ' · deactivated' : ''}</span></span></>
          : <span className="adm-pick-main"><span className="adm-hint">Choose a machine…</span></span>}
        <IChevron />
      </button>
      {open && (
        <div className="adm-pick-pop">
          <div className="adm-pick-search"><ISearch size={14} />
            <input autoFocus value={q} placeholder="Search by name, type or bay" onChange={(e) => { setQ(e.target.value); setHi(0) }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setHi(Math.min(hi + 1, list.length - 1)) }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(Math.max(hi - 1, 0)) }
                else if (e.key === 'Enter' && list[hi]) choose(list[hi].id)
                else if (e.key === 'Escape') setOpen(false)
              }} /></div>
          <div className="adm-pick-list" role="listbox">
            {list.map((i, n) => (
              <button key={i.id} type="button" role="option" aria-selected={i.id === value} className={`adm-pick-item ${n === hi ? 'hi' : ''} ${i.id === value ? 'on' : ''}`}
                onMouseEnter={() => setHi(n)} onClick={() => choose(i.id)}>
                <span className="eq-ico"><CatIcon id={i.cat_id ?? (i.kind === 'lift' ? 'lift-2p' : null)} size={14} /></span>
                <span className="adm-pick-main"><b>{i.name}</b><span className="adm-hint">{i.location || i.category}</span></span>
                {i.retired ? <StatusChip kind="stopped" text="Deactivated" /> : null}
              </button>))}
            {!list.length && <div className="adm-hint" style={{ padding: 10 }}>No machine matches.</div>}
          </div>
        </div>)}
    </div>
  )
}

// ------------------------------------------------------------------ page
const PACK_ROLES = ['ho_viewer', 'network_admin', 'regional_viewer', 'dealer_admin']

export default function Reports() {
  const me = useSession()
  const [open, setOpen] = useState(false)
  if (me && PACK_ROLES.includes(me.role)) {
    // the dealer and the HO admin can also open the pilot outlet's machine-level reports; executives and RO users do not need them
    const machineLevel = me.role === 'dealer_admin' || me.role === 'network_admin'
    return (
      <RoleReports>
        {machineLevel && (
          <div className="card rr-more">
            <button className="rr-more-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span><b>Machine-level reports · {me.site_name}</b><span className="card-sub">Machine register and one machine's maintenance history (the outlet with machine-level records)</span></span>
              <span className="btn btn-sm">{open ? 'Hide' : 'Show'}</span></button>
            {open && <OutletReports embedded />}
          </div>)}
      </RoleReports>
    )
  }
  return <OutletReports />
}

/** Machine-level reports of the outlet: machine register, machine history and the maintenance spend. */
function OutletReports({ embedded }: { embedded?: boolean }) {
  const file = useFileUrl()
  const [outlet, setOutlet] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [mid, setMid] = useState('')
  const qs = useMemo(() => {
    const p = new URLSearchParams()
    if (outlet) p.set('outlet', outlet)
    if (from) p.set('from', from)
    if (to) p.set('to', to)
    const s = p.toString()
    return s ? `?${s}` : ''
  }, [outlet, from, to])
  const period = useMemo(() => {
    const p = new URLSearchParams()
    if (from) p.set('from', from)
    if (to) p.set('to', to)
    const s = p.toString()
    return s ? `?${s}` : ''
  }, [from, to])
  const badRange = !!from && !!to && from > to
  const ov = usePoll<Any>(badRange ? null : `/api/v1/reports/overview.json${qs}`, 120000)
  const machines = usePoll<Any>('/api/v1/equipment?include_retired=true', 300000)
  const mrep = usePoll<Any>(mid && !badRange ? `/api/v1/reports/machine/${mid}.json${period}` : null, 120000)
  const budget = usePoll<Any>('/api/v1/budget', 300000).data
  const [options, setOptions] = useState<Any[]>([])      // kept while a new filter loads, so the outlet buttons do not jump
  useEffect(() => { if (ov.data?.outlet_options) setOptions(ov.data.outlet_options) }, [ov.data])
  const pilotOnly = outlet !== '' && options.some((o) => o.code === outlet)
  const items: Any[] = machines.data?.items ?? []
  const B = budget
  const today = iso(Date.now() / 1000)
  const fyStart = (() => { const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-04-01` })()
  const presets: [string, string, string][] = [['This financial year', fyStart, today], ['Last 90 days', iso(Date.now() / 1000 - 90 * 86400), today],
    ['Last 12 months', iso(Date.now() / 1000 - 365 * 86400), today], ['All history', '', '']]
  const preset = presets.find(([, a, b]) => a === from && b === to)?.[0]
  const rows: Any[] = ov.data?.rows ?? []
  const bq: Any[] = B?.quarters ?? []
  const annual = B?.annual
  return (
    <div className={embedded ? 'adm adm-embedded' : 'adm'}>
      {!embedded && (
        <div className="adm-head">
          <div><h2>Reports &amp; budget</h2>
            <div className="sub">Your outlet's machine register, each machine's maintenance history, and the maintenance spend recorded so far.</div></div>
          <div className="adm-actions">
            <a className={`btn btn-ico ${badRange ? 'disabled' : ''}`} href={file(`/api/v1/reports/overview.pdf${qs}`)}><IReport size={15} /> Machine register (PDF)</a>
            <a className={`btn btn-primary btn-ico ${badRange ? 'disabled' : ''}`} href={file(`/api/v1/reports/overview.xlsx${qs}`)}><IDownload /> Machine register (Excel)</a>
          </div>
        </div>)}

      <div className="card">
        <div className="adm-filter">
          {!embedded && options.length > 1 && (
            <div className="field"><label>Outlet</label>
              <div className="tabs adm-seg" role="tablist">
                <button role="tab" aria-selected={outlet === ''} className={`tab ${outlet === '' ? 'active' : ''}`} onClick={() => setOutlet('')}>All outlets</button>
                {options.map((o) => <button key={o.code} role="tab" aria-selected={outlet === o.code} className={`tab ${outlet === o.code ? 'active' : ''}`} onClick={() => setOutlet(o.code)}>{o.name}</button>)}
              </div></div>)}
          <div className="field"><label><ICalendar size={13} /> History from</label><input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field"><label>to</label><input type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="field adm-grow"><label>Quick period</label>
            <div className="adm-btns">{presets.map(([l, a, b]) => <button key={l} className={`btn btn-sm ${preset === l ? 'adm-on' : ''}`} onClick={() => { setFrom(a); setTo(b) }}>{l}</button>)}</div></div>
        </div>
        <div className="foot-note">
          {badRange ? <span className="tone-bad">The 'from' date must be on or before the 'to' date.</span>
            : <span>Previews and downloads use this period: history {ov.data?.period?.label ?? 'all recorded'}.{embedded ? '' : ' The budget always covers the whole financial year.'}</span>}
          {(outlet || from || to) && <button className="btn btn-sm btn-ico" style={{ marginLeft: 'auto' }} onClick={() => { setOutlet(''); setFrom(''); setTo('') }}><IX size={12} /> Clear filters</button>}
        </div>
      </div>

      <div className="adm-cols">
        <div className="card adm-report">
          <div className="card-head"><div><div className="card-title">Machine register</div>
            <div className="card-sub">Every machine with status, schedule, next due date and remarks{from || to ? ', plus jobs done and spend in the period' : ''}.</div></div>
            <div className="adm-btns nowrap">
              <a className={`btn btn-sm btn-ico ${badRange ? 'disabled' : ''}`} href={file(`/api/v1/reports/overview.xlsx${qs}`)}><IDownload size={13} /> Excel</a>
              <a className={`btn btn-sm btn-ico ${badRange ? 'disabled' : ''}`} href={file(`/api/v1/reports/overview.pdf${qs}`)}><IReport size={13} /> PDF</a></div></div>
          {!ov.data ? <div className="loading">{badRange ? 'Fix the dates to see the preview.' : 'Loading the preview…'}</div> : (
            <>
              <div className="adm-report-meta"><b>{ov.data.count}</b> machine{ov.data.count === 1 ? '' : 's'}{embedded ? '' : <> · <b>{ov.data.outlets.count.toLocaleString('en-IN')}</b> outlet{ov.data.outlets.count === 1 ? '' : 's'} in the summary</>}</div>
              {rows.length ? (
                <div className="table-wrap"><table className="t adm-t">
                  <thead><tr><th>Machine</th><th>Status</th><th>Next job</th>{ov.data.period ? <><th className="num">Jobs in period</th><th className="num">Spend</th></> : <th>Next due</th>}</tr></thead>
                  <tbody>{rows.slice(0, 8).map((r) => (
                    <tr key={r.id}><td><b>{r.name}</b><br /><span className="adm-hint">{r.bay}</span></td><td>{rowStatus(r)}</td>
                      <td>{r.next_task ?? <span className="adm-hint">No plan</span>}</td>
                      {ov.data.period ? <><td className="num">{r.jobs_in_period}</td><td className="num">{r.spend_in_period ? inr(r.spend_in_period) : '—'}</td></>
                        : <td>{r.next_due ? dateYIST(r.next_due) : '—'}</td>}</tr>))}</tbody>
                </table>{rows.length > 8 && <div className="foot-note">+{rows.length - 8} more machines in the download</div>}</div>
              ) : <div className="adm-pad adm-hint">{pilotOnly || !options.length ? 'No machine-level records for this choice.' : 'Machine-level records exist for the pilot workshop only; other outlets are summarised.'}</div>}
              {!embedded && !pilotOnly && ov.data.outlets.count > 1 && (
                <div className="table-wrap adm-sub-table"><table className="t adm-t">
                  <thead><tr><th>Outlet (first {Math.min(ov.data.outlets.rows.length, 8)})</th><th>Format</th><th className="num">Machines</th><th className="num">On time</th></tr></thead>
                  <tbody>{ov.data.outlets.rows.map((o: Any) => <tr key={o.code}><td>{o.name}<br /><span className="adm-hint">{o.dealer_name}</span></td><td>{o.format_name}</td>
                    <td className="num">{o.machines ?? '—'}</td><td className="num">{o.on_time_pct != null ? `${o.on_time_pct}%` : '—'}</td></tr>)}</tbody>
                </table></div>)}
            </>)}
        </div>

        <div className="card adm-report">
          <div className="card-head"><div><div className="card-title">Machine history</div>
            <div className="card-sub">One machine: maintenance history{from || to ? ' in the period' : ''}, purchase cost, total spend to date and current value after depreciation.</div></div>
            <div className="adm-btns nowrap">
              <a className={`btn btn-sm btn-ico ${mid && !badRange ? '' : 'disabled'}`} aria-disabled={!mid} href={mid ? file(`/api/v1/reports/machine/${mid}.xlsx${period}`) : undefined}><IDownload size={13} /> Excel</a>
              <a className={`btn btn-sm btn-ico ${mid && !badRange ? '' : 'disabled'}`} aria-disabled={!mid} href={mid ? file(`/api/v1/reports/machine/${mid}.pdf${period}`) : undefined}><IReport size={13} /> PDF</a></div></div>
          <div className="adm-pad">
            {machines.error && !items.length ? <div className="adm-hint">Machine-level records exist for the pilot workshop only, which is outside your scope.</div>
              : <div className="field"><label>Machine</label><MachinePicker items={items} value={mid} onChange={setMid} /></div>}
          </div>
          {mid && (!mrep.data ? <div className="loading">Loading the preview…</div> : (
            <>
              <div className="adm-kv adm-pad-x">{mrep.data.info.filter((x: [string, string]) => !['Machine', 'Outlet', 'Depreciation'].includes(x[0])).map(([k, v]: [string, string]) => (
                <Fragment key={k}><span>{k}</span><span>{k === 'Status' ? rowStatus({ status: mrep.data.status, retired: mrep.data.retired }) : String(v ?? '—')}</span></Fragment>))}</div>
              {mrep.data.history.length ? (
                <div className="table-wrap"><table className="t adm-t">
                  <thead><tr><th>Date</th><th>Work done</th><th>Done by</th><th className="num">Cost</th></tr></thead>
                  <tbody>{mrep.data.history.map((h: Any, i: number) => <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{dateYIST(h.ts)}</td>
                    <td>{h.summary}<br /><span className="adm-hint">{h.kind}{h.documents ? ` · ${h.documents} document${h.documents > 1 ? 's' : ''}` : ''}</span></td>
                    <td>{h.by}</td><td className="num">{h.cost ? inr(h.cost) : '—'}</td></tr>)}</tbody>
                </table>{mrep.data.history_count > mrep.data.history.length && <div className="foot-note">+{mrep.data.history_count - mrep.data.history.length} more entries in the download</div>}</div>
              ) : <div className="adm-pad adm-hint">No maintenance recorded{from || to ? ' in this period' : ''}.</div>}
            </>))}
          {!mid && <div className="adm-pad adm-hint">Choose a machine to see its key facts and latest maintenance before downloading.</div>}
        </div>
      </div>

      {!embedded && <div className="card">
        <div className="card-head"><div><div className="card-title">Maintenance budget{B?.fy ? ` · ${B.fy}` : ''}</div>
          <div className="card-sub">No budget has been set for this workshop, so there is nothing to compare against yet.</div></div></div>
        {!B ? <div className="loading">Loading…</div> : (
          <>
            <div className="adm-stats adm-pad">
              <div className="adm-stat"><span>Budget set</span><b>{inr(0)}</b><em>not set yet</em></div>
              <div className="adm-stat"><span>Recorded spend so far</span><b>{inr(annual?.actual)}</b><em>{annual?.jobs ?? 0} costed jobs, approved work only</em></div>
            </div>
            <div className="table-wrap"><table className="t adm-t">
              <thead><tr><th>Quarter</th><th className="num">Budget</th><th className="num">Recorded spend</th><th>Note</th></tr></thead>
              <tbody>{bq.map((q) => <tr key={q.label}><td>{q.label}{q.current && <span className="adm-chip must" style={{ marginLeft: 6 }}>Now</span>}</td>
                <td className="num">{inr(0)}</td>
                <td className="num">{q.actual == null ? <span className="adm-hint">Not started</span> : inr(q.actual)}</td>
                <td className="adm-hint">{q.actual == null ? '—' : q.enough_data ? `${q.jobs} costed jobs` : 'Not enough data'}</td></tr>)}
              </tbody>
            </table></div>
            <ul className="assumptions adm-pad-x">{(B.assumptions ?? []).map((a: string) => <li key={a}>{a}</li>)}</ul>
            <div style={{ height: 14 }} />
          </>)}
      </div>}
    </div>
  )
}
