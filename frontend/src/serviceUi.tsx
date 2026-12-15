import { useEffect, useRef, useState } from 'react'
import { getJSON, postJSON, usePoll, type Any } from './api'
import { apiUrl } from './config'
import { dateYIST, inr } from './format'
import { notifyChanged } from './flow'
import { Modal } from './maint'

// ------------------------------------------------------------------ due / state badges
export function DueBadge({ state, days }: { state: string; days: number }) {
  if (state === 'overdue') return <span className="badge b-red">{-days} d overdue</span>
  if (state === 'due_soon') return <span className="badge b-amber">{days === 0 ? 'Due today' : `Due in ${days} d`}</span>
  if (state === 'upcoming') return <span className="badge b-blue">In {days} d</span>
  return <span className="badge b-slate">In {days} d</span>
}

export const todayISO = () => new Date(Date.now() + 19800_000).toISOString().slice(0, 10)
export const isoToTs = (iso: string) => Date.parse(`${iso}T12:00:00+05:30`) / 1000
export const tsToIso = (ts: number) => new Date(ts * 1000 + 19800_000).toISOString().slice(0, 10)

// ------------------------------------------------------------------ proof documents
export interface ProofFile { kind: string; filename: string; mime: string; data: string; size: number }

export const PROOF_KINDS: [string, string][] = [['invoice', 'Invoice'], ['service_report', 'Service report'], ['photo', 'Photo'],
  ['certificate', 'Certificate'], ['other', 'Other']]
export const KIND_LABEL = Object.fromEntries(PROOF_KINDS) as Record<string, string>
const KIND_ICON: Record<string, string> = { invoice: '🧾', service_report: '📄', photo: '📷', certificate: '🏅', other: '📎' }
const MAX_FILE = 6 * 1024 * 1024
const MAX_FILES = 5
const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp'

const readB64 = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(String(r.result).split(',')[1] || '')
  r.onerror = () => rej(r.error)
  r.readAsDataURL(f)
})

/** Why the documents are not enough yet (null = fine). Mirrors the platform's rule so the user sees it before saving. */
export function proofProblem(files: ProofFile[], cost: number, existingKinds: string[] = []): string | null {
  if (!files.length && !existingKinds.length) return 'Attach proof of the service: an invoice, service report or photo.'
  if (cost > 0 && ![...existingKinds, ...files.map((f) => f.kind)].includes('invoice'))
    return `Attach the invoice for the ${inr(cost)} spent (set the document type to Invoice).`
  return null
}

export function ProofPicker({ files, setFiles, cost }: { files: ProofFile[]; setFiles: (f: ProofFile[]) => void; cost: number }) {
  const input = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState('')
  const [over, setOver] = useState(false)
  const add = async (list: FileList | File[]) => {
    setErr('')
    const next = [...files]
    for (const f of Array.from(list)) {
      if (next.length >= MAX_FILES) { setErr(`At most ${MAX_FILES} documents.`); break }
      if (!ACCEPT.split(',').includes(f.type)) { setErr(`${f.name}: only PDF, PNG, JPG or WebP files.`); continue }
      if (f.size > MAX_FILE) { setErr(`${f.name} is larger than 6 MB.`); continue }
      const kind = cost > 0 && !next.some((x) => x.kind === 'invoice') ? 'invoice' : f.type.startsWith('image/') ? 'photo' : 'service_report'
      next.push({ kind, filename: f.name, mime: f.type, data: await readB64(f), size: f.size })
    }
    setFiles(next)
  }
  const problem = proofProblem(files, cost)
  return (
    <div className="field">
      <label>Proof of service · invoice, service report or photo</label>
      <div className={`dropzone ${over ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}>
        <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}>＋ Add documents</button>
        <span className="hint">or drop files here · PDF, PNG, JPG, WebP · up to 6 MB each</span>
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
      </div>
      {files.map((f, i) => (
        <div className="proof-row" key={i}>
          <span style={{ fontSize: 17 }}>{KIND_ICON[f.kind]}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.filename}</div>
            <div className="card-sub">{(f.size / 1024).toFixed(0)} KB</div>
          </div>
          <select value={f.kind} onChange={(e) => setFiles(files.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}>
            {PROOF_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button type="button" className="btn btn-sm" aria-label={`Remove ${f.filename}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      {(err || problem) && <div className={`hint ${err ? 'tone-bad' : 'tone-warn'}`} style={{ marginTop: 6, fontWeight: 600 }}>{err || problem}</div>}
    </div>
  )
}

export function ProofChips({ proofs }: { proofs: Any[] }) {
  if (!proofs?.length) return <span className="tone-muted">—</span>
  return (
    <span className="proof-chips">
      {proofs.map((p) => (
        <a key={p.id} className="proof-chip" href={apiUrl(p.url)} target="_blank" rel="noreferrer" title={`${p.filename} · uploaded by ${p.uploaded_by || '–'}`}>
          {p.mime.startsWith('image/') ? <img src={apiUrl(p.url)} alt="" /> : <span>{KIND_ICON[p.kind]}</span>}
          {KIND_LABEL[p.kind] || 'Document'}
        </a>
      ))}
    </span>
  )
}

// ------------------------------------------------------------------ complete a planned / unplanned service (flow step 4)
export function CompleteServiceModal({ asset, plan, plans, onClose, onDone }: {
  asset: { id: string; name: string }; plan?: Any | null; plans?: Any[]; onClose: () => void; onDone: (r: Any) => void
}) {
  const options = plans ?? (plan ? [plan] : [])
  const [planId, setPlanId] = useState<string>(plan?.id ?? '')
  const cur = options.find((p) => p.id === planId)
  const [summary, setSummary] = useState(plan?.task ?? '')
  const [doneOn, setDoneOn] = useState(todayISO())
  const [by, setBy] = useState<string>(plan?.vendor_id ?? 'T-01')
  const [otherName, setOtherName] = useState('')
  const [cost, setCost] = useState('')
  const [notes, setNotes] = useState('')
  const [files, setFiles] = useState<ProofFile[]>([])
  const [who, setWho] = useState<Any[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState<Any>(null)
  useEffect(() => { getJSON('/api/v1/assignees').then(setWho).catch(() => setWho([])) }, [])
  const amount = Number(cost) || 0
  const problem = proofProblem(files, amount)
  const missing = !summary.trim() || (by === 'other' && !otherName.trim()) || !!problem

  const submit = async () => {
    setBusy(true); setErr('')
    try {
      const r = await postJSON('/api/v1/service/complete', {
        asset_id: asset.id, plan_id: planId || undefined, summary: summary.trim(), done_on: isoToTs(doneOn), cost: amount, notes,
        done_by_id: by === 'other' ? undefined : by, done_by_name: by === 'other' ? otherName.trim() : undefined,
        proofs: files.map(({ kind, filename, mime, data }) => ({ kind, filename, mime, data })),
      })
      setResult(r)
      onDone(r)
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }

  if (result) {
    return (
      <Modal title="Service recorded" sub={asset.name} onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div style={{ textAlign: 'center', padding: '10px 0' }}>
          <div style={{ fontSize: 40 }}>✅</div>
          <div style={{ fontWeight: 700, fontSize: 15, marginTop: 4 }}>Dashboard updated</div>
          {result.plan && <div className="card-sub" style={{ marginTop: 6, fontSize: 12.5 }}>Next “{result.plan.task}” is due <b>{dateYIST(result.plan.due)}</b> ({result.plan.every_label.toLowerCase()}).</div>}
          <div style={{ marginTop: 10 }}><ProofChips proofs={result.record?.proofs ?? []} /></div>
          <a href="#/service" className="btn btn-sm" style={{ display: 'inline-block', marginTop: 12 }} onClick={onClose}>View in service records</a>
        </div>
      </Modal>
    )
  }
  return (
    <Modal title="Mark service done" sub={`${asset.name}${cur ? ` · ${cur.task}` : ''}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || missing} onClick={submit}>{busy ? 'Saving…' : 'Save with proof'}</button></>}>
      {plans && (
        <div className="field"><label>Which planned task?</label>
          <select value={planId} onChange={(e) => { setPlanId(e.target.value); const p = options.find((x) => x.id === e.target.value); setSummary(p?.task ?? ''); if (p?.vendor_id) setBy(p.vendor_id) }}>
            <option value="">Unplanned service / other work</option>
            {options.map((p) => <option key={p.id} value={p.id}>{p.task} · {p.state === 'overdue' ? `${-p.days_left} d overdue` : `due ${dateYIST(p.due)}`}</option>)}
          </select></div>
      )}
      <div className="field"><label>What was done</label>
        <textarea value={summary} placeholder="Work carried out, parts changed, readings and test result" onChange={(e) => setSummary(e.target.value)} /></div>
      <div className="field-row">
        <div className="field"><label>Date done</label><input type="date" value={doneOn} max={todayISO()} onChange={(e) => setDoneOn(e.target.value)} /></div>
        <div className="field"><label>Cost (₹) · 0 if covered</label><input type="number" min="0" value={cost} placeholder="0" onChange={(e) => setCost(e.target.value)} /></div>
      </div>
      <div className="field-row">
        <div className="field"><label>Done by</label>
          <select value={by} onChange={(e) => setBy(e.target.value)}>
            <optgroup label="In-house">{who.filter((o) => o.type === 'in_house').map((o) => <option key={o.id} value={o.id}>{o.name} · {o.detail}</option>)}</optgroup>
            <optgroup label="Vendors">{who.filter((o) => o.type === 'vendor').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</optgroup>
            <option value="other">Someone else…</option>
          </select></div>
        {by === 'other' ? <div className="field"><label>Name / company</label><input value={otherName} onChange={(e) => setOtherName(e.target.value)} /></div>
          : <div className="field"><label>Notes (optional)</label><input value={notes} onChange={(e) => setNotes(e.target.value)} /></div>}
      </div>
      <ProofPicker files={files} setFiles={setFiles} cost={amount} />
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ resolve a breakdown ticket with proof (flow step 4)
export function ResolveTicketModal({ ticket, onClose, onDone }: { ticket: Any; onClose: () => void; onDone: () => void }) {
  const [rc, setRc] = useState({ root_cause: '', action_taken: '', cost: '' })
  const [files, setFiles] = useState<ProofFile[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const amount = Number(rc.cost) || 0
  const existing = (ticket.proofs || []).map((p: Any) => p.kind)
  const problem = proofProblem(files, amount, existing)
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      await postJSON(`/api/v1/tickets/${ticket.id}/status`, {
        status: 'resolved', root_cause: rc.root_cause || undefined, action_taken: rc.action_taken.trim(), cost: amount,
        proofs: files.map(({ kind, filename, mime, data }) => ({ kind, filename, mime, data })),
      })
      onDone()
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  return (
    <Modal title="Repair done: mark resolved" sub={`${ticket.id} · ${ticket.title}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !rc.action_taken.trim() || !!problem} onClick={submit}>{busy ? 'Saving…' : 'Resolve with proof'}</button></>}>
      <div className="field"><label>Root cause</label><textarea value={rc.root_cause} placeholder={ticket.root_cause || 'What failed and why'} onChange={(e) => setRc({ ...rc, root_cause: e.target.value })} /></div>
      <div className="field"><label>Action taken</label><textarea value={rc.action_taken} placeholder="Repair done, parts replaced, test result" onChange={(e) => setRc({ ...rc, action_taken: e.target.value })} /></div>
      <div className="field"><label>Repair cost (₹) · 0 if covered by AMC</label><input type="number" min="0" value={rc.cost} placeholder="0" onChange={(e) => setRc({ ...rc, cost: e.target.value })} /></div>
      <ProofPicker files={files} setFiles={setFiles} cost={amount} />
      <div className="hint">The asset goes back to “running” and its alerts clear only once the repair is saved with proof.</div>
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ service plan + history for one equipment (used in the lift drill-down)
export function ServicePanel({ assetId, assetName }: { assetId: string; assetName: string }) {
  const plans = usePoll<Any[]>(`/api/v1/equipment/${assetId}/plans`, 15000)
  const recs = usePoll<Any[]>(`/api/v1/service/records?asset_id=${assetId}&limit=6`, 15000)
  const [done, setDone] = useState<Any>(null)
  const refresh = () => { plans.reload(); recs.reload() }
  const list = [...(plans.data || [])].sort((a, b) => a.due - b.due)
  return (
    <div className="grid row-charts" style={{ marginTop: 0, marginBottom: 14 }}>
      <div className="card">
        <div className="card-head">
          <div><div className="card-title">Service dues</div><div className="card-sub">Planned maintenance for this lift · reminders go out before each due date</div></div>
          <a className="btn btn-sm" href="#/planning">All dues</a>
        </div>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="t">
            <thead><tr><th>Task</th><th>Next due</th><th></th></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.task}</b><div className="card-sub">{p.every_label} · last {p.last_done.legacy ? '~' : ''}{dateYIST(p.last_done.ts)}</div></td>
                  <td>{dateYIST(p.due)} <DueBadge state={p.state} days={p.days_left} /></td>
                  <td><button className="btn btn-sm" onClick={() => setDone(p)}>Mark done</button></td>
                </tr>
              ))}
              {plans.data && !list.length && <tr><td colSpan={3} className="empty">No planned tasks</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><div><div className="card-title">Service history &amp; proof</div><div className="card-sub">Latest completed services with their invoices and reports</div></div></div>
        <div className="list" style={{ marginTop: 6 }}>
          {(recs.data || []).map((r) => (
            <div className="list-item" key={r.id}>
              <div className="li-main">
                <div className="li-title">{r.kind} · {dateYIST(r.ts)}</div>
                <div className="li-detail">{r.summary}</div>
                <div className="li-meta"><span className="card-sub">{r.by}{r.cost ? ` · ${inr(r.cost)}` : ''}</span>{r.proofs.length ? <ProofChips proofs={r.proofs} /> : <span className="badge b-slate">NO DOCUMENT · LEGACY</span>}</div>
              </div>
            </div>
          ))}
          {recs.data && !recs.data.length && <div className="empty">No service recorded yet</div>}
        </div>
      </div>
      {done && <CompleteServiceModal asset={{ id: assetId, name: assetName }} plan={done} onClose={() => setDone(null)} onDone={refresh} />}
    </div>
  )
}
