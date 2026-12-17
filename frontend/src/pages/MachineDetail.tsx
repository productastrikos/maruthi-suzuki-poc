// Machine page: details and bay, purchase and current value (with the depreciation assumption), warranty, AMC suggested,
// maintenance plan, history, documents (the manager can add one), work waiting for approval and the activity history.
import { useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { can, useFileUrl, useSession } from '../auth'
import { DataBadge } from '../components'
import { dateTimeIST, dateYIST, inr } from '../format'
import { notifyChanged } from '../flow'
import { CatIcon, IFile, IReport } from '../icons'
import { DocIcon, readB64 } from '../serviceUi'
import { StatusChip, machineStatus, DESK_WORDS } from '../status'

const DOC_KINDS: [string, string][] = [['invoice', 'Bill'], ['challan', 'Delivery challan'], ['po', 'Purchase order'], ['service_report', 'Maintenance report'],
  ['certificate', 'Certificate'], ['photo', 'Photo'], ['other', 'Other']]

function AddDocument({ id, onDone }: { id: string; onDone: () => void }) {
  const [kind, setKind] = useState('challan')
  const [refNo, setRefNo] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!file) return
    setBusy(true); setErr('')
    try {
      await postJSON(`/api/v1/equipment/${id}/documents`, { kind, ref_no: refNo, files: [{ filename: file.name, mime: file.type, data: await readB64(file) }] })
      setFile(null); setRefNo(''); notifyChanged(); onDone()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="add-doc">
      <select value={kind} onChange={(e) => setKind(e.target.value)}>{DOC_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <input placeholder="Reference no. (optional)" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
      <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <button className="btn btn-primary btn-sm" disabled={!file || busy} onClick={save}>Add document</button>
      {err && <span className="tone-bad">{err}</span>}
    </div>
  )
}

export default function MachineDetail({ id }: { id: string }) {
  const me = useSession()
  const file = useFileUrl()
  const m = usePoll<Any>(`/api/v1/machines/${id}`, 30000)
  const [tab, setTab] = useState<'overview' | 'history' | 'docs' | 'activity'>('overview')
  const d = m.data
  if (m.error && !d) return <div className="card"><div className="empty">{m.error.replace(/^Error: /, '')}</div></div>
  if (!d) return <div className="loading">Loading machine…</div>
  const [kind, text] = machineStatus(d.status, d.plan.overdue > 0, d.plan.next?.days_left ?? null, DESK_WORDS)
  const v = d.value
  return (
    <>
      <div className="page-head">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div className="li-ico" style={{ width: 44, height: 44 }}><CatIcon id={d.cat_id ?? (d.kind === 'lift' ? 'lift-2p' : '')} size={24} /></div>
          <div><h2>{d.name}{d.retired && <span className="badge b-slate" style={{ marginLeft: 8 }}>DEACTIVATED</span>}</h2>
            <div className="sub">{d.id} · {d.make} {d.model} · serial {d.serial || '—'} · QR sticker {d.asset_tag}</div></div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <StatusChip kind={kind} text={text} big />
          {d.amc_suggested && <span className="badge b-purple" title={`12-month repair spend ${inr(d.amc_suggested.repair_spend_12m)} > typical AMC ${inr(d.amc_suggested.typical_amc_price)}`}>AMC SUGGESTED</span>}
          {can(me, 'reports') && <><a className="btn btn-sm" href={file(`/api/v1/reports/machine/${d.id}.pdf`)}><IReport size={14} /> PDF report</a>
            <a className="btn btn-sm" href={file(`/api/v1/reports/machine/${d.id}.xlsx`)}><IReport size={14} /> Excel</a></>}
        </div>
      </div>
      <div className="card">
        <div className="card-head"><div className="tabs" role="tablist">
          {([['overview', 'Overview'], ['history', `Maintenance history (${d.history.length})`], ['docs', `Documents (${d.documents.length})`], ['activity', 'Activity history']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>))}
        </div><DataBadge /></div>
        {tab === 'overview' && (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', padding: 16 }}>
            <div className="kv" style={{ padding: 0, gridTemplateColumns: '170px 1fr' }}>
              <span className="k">Type</span><span>{d.category}{d.type_code ? ` (${d.type_code})` : ''}</span>
              <span className="k">Bay</span><span>{d.bay?.label ?? d.location}</span>
              <span className="k">How important?</span><span>{d.criticality}</span>
              <span className="k">Quantity</span><span>{d.qty}</span>
              <span className="k">Installed</span><span>{d.installed || '—'}</span>
              <span className="k">Warranty</span><span>{d.warranty ? <>{d.warranty.ends} · {d.warranty.days_left} days left{d.warranty.late_maintenance_warning && <div className="tone-bad" style={{ fontWeight: 700 }}>⚠ Late maintenance may void the warranty</div>}</> : (d.warranty_end ? `Ended ${d.warranty_end}` : '—')}</span>
              <span className="k">AMC / calibration</span><span>{d.contract ? `${d.contract.kind} with ${d.contract.vendor} until ${dateYIST(d.contract.end_ts)}` : 'No contract'}</span>
            </div>
            <div className="kv" style={{ padding: 0, gridTemplateColumns: '190px 1fr' }}>
              <span className="k">Purchase date</span><span>{d.purchase_date || 'Not recorded'}</span>
              <span className="k">Purchase cost</span><span>{d.purchase_cost ? inr(d.purchase_cost) : 'Not recorded'}</span>
              <span className="k">Maintenance spend to date</span><span>{inr(d.spend_total)}</span>
              <span className="k">Current value</span><span>{v ? <><b>{inr(v.current_value)}</b> · {v.age_years} years old<div className="card-sub">{v.assumption}</div></> : 'Needs purchase date and cost'}</span>
              {d.amc_suggested && <><span className="k">AMC suggested</span><span className="tone-warn">Repairs in the last 12 months {inr(d.amc_suggested.repair_spend_12m)} are more than a typical AMC ({inr(d.amc_suggested.typical_amc_price)})</span></>}
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <div className="card-title" style={{ marginBottom: 6 }}>Maintenance plan</div>
              <table className="t"><thead><tr><th>Job</th><th>How often</th><th>Next due</th><th>Last done</th></tr></thead>
                <tbody>{d.plans.map((p: Any) => <tr key={p.id}><td>{p.task}{p.vendor && <div className="card-sub">Outside company: {p.vendor}</div>}</td><td>{p.every_label}</td>
                  <td>{dateYIST(p.due)} <StatusChip kind={p.days_left < 0 ? 'late' : p.days_left <= 7 ? 'due' : 'ok'} text={p.days_left < 0 ? `Late by ${-p.days_left} days` : p.days_left <= 7 ? DESK_WORDS.due(p.days_left) : 'On time'} /></td>
                  <td>{p.last_done?.ts ? dateYIST(p.last_done.ts) : '—'}</td></tr>)}</tbody></table>
              {d.pending.length > 0 && <div className="hint" style={{ marginTop: 8 }}>{d.pending.length} job(s) waiting for approval: <a href="#/approvals">open Approvals</a></div>}
            </div>
          </div>
        )}
        {tab === 'history' && (
          <div className="table-wrap" style={{ marginTop: 10 }}><table className="t">
            <thead><tr><th>Date</th><th>Type</th><th>Work done</th><th>Done by</th><th className="num">Cost</th><th>Documents</th></tr></thead>
            <tbody>{d.history.map((r: Any) => <tr key={r.id}><td>{dateYIST(r.ts)}</td><td>{r.kind}</td><td>{r.summary}</td><td>{r.by}</td><td className="num">{r.cost ? inr(r.cost) : '—'}</td>
              <td>{r.proofs.map((p: Any) => <a key={p.id} href={file(p.url)} target="_blank" rel="noreferrer" className="doc-link"><span className="doc-ico"><DocIcon mime={p.mime} /></span>{p.label}</a>)}</td></tr>)}</tbody>
          </table>{!d.history.length && <div className="empty">No maintenance recorded yet.</div>}</div>
        )}
        {tab === 'docs' && (
          <div style={{ padding: '10px 16px 16px' }}>
            {can(me, 'machine.deactivate') && <AddDocument id={d.id} onDone={m.reload} />}
            <table className="t"><thead><tr><th>Uploaded</th><th>Document</th><th>Type</th><th>Reference</th><th>By</th></tr></thead>
              <tbody>{d.documents.map((x: Any) => <tr key={x.id}><td>{dateTimeIST(x.uploaded_at)}</td>
                <td><a href={file(x.url)} target="_blank" rel="noreferrer" className="doc-link"><span className="doc-ico"><IFile size={14} /></span>{x.filename}</a></td>
                <td>{x.label}</td><td className="mono">{x.ref_no || '—'}</td><td>{x.uploaded_by}</td></tr>)}</tbody></table>
            {!d.documents.length && <div className="empty">No documents yet.</div>}
          </div>
        )}
        {tab === 'activity' && (
          <div className="table-wrap" style={{ marginTop: 10 }}><table className="t">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Field</th><th>Old value</th><th>New value</th></tr></thead>
            <tbody>{d.activity.map((a: Any) => <tr key={a.id}><td style={{ whiteSpace: 'nowrap' }}>{dateTimeIST(a.ts)}</td><td>{a.user_name}</td><td>{a.action}</td>
              <td>{a.field ?? '—'}</td><td className="audit-v">{a.old_value ?? '—'}</td><td className="audit-v">{a.new_value ?? '—'}</td></tr>)}</tbody>
          </table>{!d.activity.length && <div className="empty">No changes recorded since the audit log started.</div>}</div>
        )}
      </div>
    </>
  )
}
