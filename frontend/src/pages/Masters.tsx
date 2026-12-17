// Master lists (Network Admin): machine types, maintenance tasks, outlet formats, bay types, outlets, versions, requests.
// Upload flow: choose file -> validate -> row-level errors -> preview of changes -> publish as a new dated version.
import { useMemo, useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { useFileUrl } from '../auth'
import { DataBadge } from '../components'
import { dateTimeIST } from '../format'
import { CatIcon, IUpload } from '../icons'
import { readB64 } from '../serviceUi'

const TABS: [string, string][] = [['types', 'Machine types'], ['tasks', 'Maintenance tasks'], ['formats', 'Outlet formats'], ['bays', 'Bay types'],
  ['outlets', 'Outlets'], ['versions', 'Versions'], ['upload', 'Upload'], ['requests', 'Requests']]

function Upload({ onPublished }: { onPublished: () => void }) {
  const file = useFileUrl()
  const [f, setF] = useState<File | null>(null)
  const [res, setRes] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [notes, setNotes] = useState('')
  const [pub, setPub] = useState<Any>(null)
  const check = async () => {
    if (!f) return
    setBusy(true); setErr(''); setRes(null); setPub(null)
    try { setRes(await postJSON('/api/v1/master/upload', { filename: f.name, data: await readB64(f) })) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const publish = async () => {
    setBusy(true); setErr('')
    try { setPub(await postJSON(`/api/v1/master/uploads/${res.id}/publish`, { notes })); onPublished() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const d = res?.diff
  return (
    <div style={{ padding: 16, display: 'grid', gap: 14 }}>
      <div className="steps-row">
        <span className="step-pill">1 Download the template</span><span className="step-pill">2 Fill it offline</span><span className="step-pill">3 Upload and check</span>
        <span className="step-pill">4 Read the preview</span><span className="step-pill">5 Publish a new version</span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <a className="btn btn-primary" href={file('/api/v1/master/template.xlsx')}>Download template (current lists)</a>
        <a className="btn" href={file('/api/v1/master/template.xlsx?blank=true')}>Download blank template</a>
      </div>
      <div className="hint">MSIL NDNC's "List of Equipment.xlsx" can be mapped here once its columns are shared (column-mapping step: to be added).</div>
      <div className="upload-row">
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { setF(e.target.files?.[0] ?? null); setRes(null); setPub(null) }} />
        <button className="btn btn-primary" disabled={!f || busy} onClick={check}><IUpload size={14} /> {busy ? 'Checking…' : 'Upload and check'}</button>
      </div>
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
      {res && res.errors.length > 0 && (
        <div className="card" style={{ borderColor: '#f5c4bf' }}>
          <div className="card-head"><div><div className="card-title tone-bad">{res.errors.length} problem(s) found: nothing was published</div>
            <div className="card-sub">Fix these rows in the file and upload it again</div></div></div>
          <table className="t"><thead><tr><th>Sheet</th><th className="num">Row</th><th>Problem</th></tr></thead>
            <tbody>{res.errors.map((e: Any, i: number) => <tr key={i}><td>{e.sheet}</td><td className="num">{e.row ?? '—'}</td><td>{e.message}</td></tr>)}</tbody></table>
        </div>
      )}
      {res && !res.errors.length && d && !pub && (
        <div className="card">
          <div className="card-head"><div><div className="card-title">Preview: changes against the live master</div>
            <div className="card-sub">{Object.entries(res.counts).map(([k, v]) => `${v} ${k}`).join(' · ')}</div></div></div>
          <div className="kv" style={{ gridTemplateColumns: '220px 1fr' }}>
            <span className="k">Machine types added</span><span>{d.types.added.join(', ') || 'none'}</span>
            <span className="k">Machine types changed</span><span>{d.types.changed.map((c: Any) => `${c.type_code} (${c.fields.join(', ')})`).join('; ') || 'none'}</span>
            <span className="k">Machine types retired</span><span>{d.types.retired.join(', ') || 'none'}{d.types.retired.length > 0 && <div className="card-sub">Retired types cannot be added any more; existing machines keep their history.</div>}</span>
            <span className="k">Tasks added / changed / removed</span><span>{d.tasks.added.length} / {d.tasks.changed.length} / {d.tasks.removed.length}</span>
            <span className="k">Applicability changes</span><span>{d.applicability.length ? d.applicability.slice(0, 12).join('; ') + (d.applicability.length > 12 ? ` … +${d.applicability.length - 12}` : '') : 'none'}</span>
            {d.outlets && <><span className="k">Outlets added / changed / removed</span><span>{d.outlets.added.length} / {d.outlets.changed.length} / {d.outlets.removed.length}</span></>}
          </div>
          <div style={{ display: 'flex', gap: 8, padding: '0 16px 16px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input placeholder="Note for this version (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ flex: 1, minWidth: 240 }} />
            <button className="btn btn-primary" disabled={busy} onClick={publish}>Publish as a new version</button>
          </div>
        </div>
      )}
      {pub && <div className="card" style={{ padding: 16 }}><b className="tone-good">Published version {pub.id}</b> on {dateTimeIST(pub.published_at)} by {pub.published_by}.</div>}
    </div>
  )
}

export default function Masters({ tab }: { tab: string }) {
  const m = usePoll<Any>('/api/v1/master', 120000)
  const d = m.data
  const [q, setQ] = useState('')
  const [fmt, setFmt] = useState({ code: '', name: '', note: '' })
  const [msg, setMsg] = useState('')
  const typeName = useMemo(() => Object.fromEntries((d?.types ?? []).map((t: Any) => [t.type_code, t.name])), [d])
  const fmts: Any[] = d?.formats ?? []
  const saveFormat = async () => {
    setMsg('')
    try { const v = await postJSON('/api/v1/master/formats', fmt); setMsg(`Saved in version ${v.id}`); setFmt({ code: '', name: '', note: '' }); m.reload() } catch (e) { setMsg((e as Error).message) }
  }
  const decide = async (id: string, ok: boolean) => { await postJSON(`/api/v1/master/requests/${id}/${ok ? 'approve' : 'reject'}`, {}); m.reload() }
  if (!d) return <div className="loading">Loading master lists…</div>
  const app = (tc: string, f: string) => d.applicability.find((a: Any) => a.type_code === tc && a.format_code === f)
  return (
    <>
      <div className="page-head"><div><h2>Master lists</h2>
        <div className="sub">Owned by the Network Admin (ND / NDNC) · live version {d.version} · every upload is checked, previewed and published as a new version · rows are illustrative demo data</div></div></div>
      <div className="card">
        <div className="card-head"><div className="tabs" role="tablist">
          {TABS.map(([k, l]) => <a key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} href={`#/masters/${k}`}>
            {l}{k === 'requests' && d.requests.filter((r: Any) => r.state === 'pending').length ? ` (${d.requests.filter((r: Any) => r.state === 'pending').length})` : ''}</a>)}
        </div><DataBadge /></div>
        {tab === 'types' && (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Type</th><th>Category</th><th>Variants</th><th>How important?</th><th>Calibration</th><th>IoT kit</th>
              {fmts.map((f) => <th key={f.code} title={f.name} className="num">{f.code}</th>)}</tr></thead>
            <tbody>{d.types.map((t: Any) => (
              <tr key={t.type_code} className={t.retired ? 'row-muted' : ''}><td><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><CatIcon id={t.icon} size={15} /><b>{t.name}</b></span>
                <div className="card-sub mono">{t.type_code}{t.retired ? ' · retired' : ''}</div></td>
                <td>{t.category}</td><td>{t.variants || '—'}</td><td>{t.default_importance}</td><td>{t.calibration_required ? 'Yes' : 'No'}</td><td>{t.iot_kit_available ? 'Yes' : 'No'}</td>
                {fmts.map((f) => { const a = app(t.type_code, f.code); return <td key={f.code} className="num app-cell">{!a || a.rule === 'N/A' ? '—' : a.rule === 'Optional' ? 'opt' : `M:${a.min_qty}`}</td> })}</tr>))}</tbody>
          </table><div className="foot-note"><span>M:n = mandatory with at least n machines · opt = optional · — = not applicable</span></div></div>
        )}
        {tab === 'tasks' && (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Machine type</th><th>Task</th><th>Task type</th><th>How often</th><th className="num">Reminder (days)</th><th>Done by</th><th>Mandatory evidence</th></tr></thead>
            <tbody>{d.tasks.map((t: Any) => <tr key={t.id}><td>{typeName[t.type_code] ?? t.type_code}</td><td>{t.task_name}</td><td>{t.task_type}</td><td>{t.frequency}</td>
              <td className="num">{t.reminder_days}</td><td>{t.default_done_by}</td><td>{t.mandatory_evidence}</td></tr>)}</tbody></table></div>
        )}
        {tab === 'formats' && (
          <div style={{ padding: 16 }}>
            <table className="t"><thead><tr><th>Code</th><th>Outlet format</th><th>Note</th></tr></thead>
              <tbody>{fmts.map((f) => <tr key={f.code}><td className="mono">{f.code}</td><td>{f.name}</td><td>{f.note ? <span className="badge b-amber">{f.note.toUpperCase()}</span> : '—'}</td></tr>)}</tbody></table>
            <div className="card-title" style={{ marginTop: 16 }}>Add or rename a format</div>
            <div className="upload-row"><input placeholder="CODE" value={fmt.code} onChange={(e) => setFmt({ ...fmt, code: e.target.value.toUpperCase() })} style={{ width: 120 }} />
              <input placeholder="Name" value={fmt.name} onChange={(e) => setFmt({ ...fmt, name: e.target.value })} />
              <input placeholder="Note (optional)" value={fmt.note} onChange={(e) => setFmt({ ...fmt, note: e.target.value })} />
              <button className="btn btn-primary" disabled={!fmt.code || !fmt.name} onClick={saveFormat}>Save (new version)</button></div>
            {msg && <div className="hint">{msg}</div>}
          </div>
        )}
        {tab === 'bays' && (
          <table className="t" style={{ margin: 16 }}><thead><tr><th>Code</th><th>Bay type</th></tr></thead>
            <tbody>{d.bay_types.map((b: Any) => <tr key={b.code}><td className="mono">{b.code}</td><td>{b.name}</td></tr>)}</tbody></table>
        )}
        {tab === 'outlets' && (
          <div style={{ padding: 16 }}>
            <input className="search" placeholder="Search outlet, dealer, city…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="table-wrap" style={{ marginTop: 10 }}><table className="t">
              <thead><tr><th>Code</th><th>Outlet</th><th>Format</th><th>Parent dealer</th><th>RO</th><th>City / state</th><th>Lat, long</th></tr></thead>
              <tbody>{d.outlets.filter((o: Any) => !q || `${o.code} ${o.name} ${o.dealer_name} ${o.city}`.toLowerCase().includes(q.toLowerCase())).slice(0, 300).map((o: Any) => (
                <tr key={o.code}><td className="mono">{o.code}</td><td>{o.name}</td><td>{fmts.find((f) => f.code === o.format_code)?.name ?? o.format_code}</td>
                  <td>{o.dealer_name} <span className="card-sub">({o.dealer})</span></td><td>{o.ro_name}</td><td>{o.city}, {o.state}</td><td className="mono">{o.lat}, {o.lng}</td></tr>))}</tbody>
            </table></div>
          </div>
        )}
        {tab === 'versions' && (
          <table className="t" style={{ margin: 16 }}><thead><tr><th className="num">Version</th><th>Published</th><th>By</th><th>Note</th></tr></thead>
            <tbody>{d.versions.map((v: Any) => <tr key={v.id}><td className="num"><b>{v.id}</b>{v.id === d.version && <span className="badge b-green" style={{ marginLeft: 6 }}>LIVE</span>}</td>
              <td>{dateTimeIST(v.published_at)}</td><td>{v.published_by}</td><td>{v.notes}</td></tr>)}</tbody></table>
        )}
        {tab === 'upload' && <Upload onPublished={m.reload} />}
        {tab === 'requests' && (
          <div style={{ padding: 16 }}>
            <div className="card-sub" style={{ marginBottom: 8 }}>Workshops ask for a machine type that is not in the master; approving adds it as Optional for every format (new version).</div>
            <table className="t"><thead><tr><th>Asked</th><th>Outlet</th><th>Machine</th><th>Why</th><th>By</th><th>State</th><th></th></tr></thead>
              <tbody>{d.requests.map((r: Any) => <tr key={r.id}><td>{dateTimeIST(r.requested_at)}</td><td>{r.outlet}</td><td><b>{r.name}</b><div className="card-sub">{r.category}</div></td>
                <td>{r.reason || '—'}</td><td>{r.requested_by_name}</td><td>{r.state}{r.decided_by ? ` · ${r.decided_by}` : ''}</td>
                <td>{r.state === 'pending' && <><button className="btn btn-sm btn-primary" onClick={() => decide(r.id, true)}>Approve</button> <button className="btn btn-sm" onClick={() => decide(r.id, false)}>Reject</button></>}</td></tr>)}</tbody></table>
            {!d.requests.length && <div className="empty">No requests yet.</div>}
          </div>
        )}
      </div>
    </>
  )
}
