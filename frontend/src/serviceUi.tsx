import { useEffect, useRef, useState } from 'react'
import { getJSON, postJSON, usePoll, type Any } from './api'
import { dateYIST, inr } from './format'
import { notifyChanged } from './flow'
import { ICheckCircle, IFile, IImage, IX } from './icons'
import { Modal } from './maint'
import { useFileUrl } from './auth'
import { StatusChip } from './status'

// ------------------------------------------------------------------ due / state badges
export function DueBadge({ state, days }: { state: string; days: number }) {
  if (state === 'overdue') return <StatusChip kind="late" text={days === -1 ? 'Late by 1 day' : `Late by ${-days} days`} />
  if (state === 'due_soon') return <StatusChip kind="due" text={days === 0 ? 'Due today' : days === 1 ? 'Due in 1 day' : `Due in ${days} days`} />
  return <span className="badge b-slate">In {days} days</span>
}

export const todayISO = () => new Date(Date.now() + 19800_000).toISOString().slice(0, 10)
export const isoToTs = (iso: string) => Date.parse(`${iso}T12:00:00+05:30`) / 1000
export const tsToIso = (ts: number) => new Date(ts * 1000 + 19800_000).toISOString().slice(0, 10)

// ------------------------------------------------------------------ documents (optional: invoices, challans, POs, reports, photos)
export interface ProofFile { kind: string; filename: string; mime: string; data: string; size: number }

export const PROOF_KINDS: [string, string][] = [['invoice', 'Bill (invoice)'], ['challan', 'Delivery challan'], ['po', 'Purchase order'],
  ['service_report', 'Maintenance report'], ['photo', 'Photo'], ['certificate', 'Certificate'], ['voice_note', 'Voice note'], ['other', 'Other']]
export const KIND_LABEL = Object.fromEntries(PROOF_KINDS) as Record<string, string>
export const MAX_FILE = 6 * 1024 * 1024
export const MAX_FILES = 5
export const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp'

/** File-type icon for a document (line icon, no emoji). */
export function DocIcon({ mime, size = 15 }: { mime?: string; size?: number }) {
  return mime?.startsWith('image/') ? <IImage size={size} /> : <IFile size={size} />
}

export const readB64 = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(String(r.result).split(',')[1] || '')
  r.onerror = () => rej(r.error)
  r.readAsDataURL(f)
})

export function ProofPicker({ files, setFiles, cost, required }: { files: ProofFile[]; setFiles: (f: ProofFile[]) => void; cost: number; required?: string }) {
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
      const kind = required && !next.some((x) => x.kind === required) ? required
        : cost > 0 && !next.some((x) => x.kind === 'invoice') ? 'invoice' : f.type.startsWith('image/') ? 'other' : 'service_report'
      next.push({ kind, filename: f.name, mime: f.type, data: await readB64(f), size: f.size })
    }
    setFiles(next)
  }
  return (
    <div className="field">
      <label>{required === 'invoice' ? 'Bill (required) and any other documents' : required === 'certificate' ? 'Certificate (required) and any other documents' : 'Documents · bill, challan, PO, maintenance report'}</label>
      <div className={`dropzone ${over ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}>
        <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}>Add documents</button>
        <span className="hint">or drop files here · PDF, PNG, JPG, WebP · up to 6 MB each</span>
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
      </div>
      {files.map((f, i) => (
        <div className="proof-row" key={i}>
          <span className="doc-ico"><DocIcon mime={f.mime} size={16} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.filename}</div>
            <div className="card-sub">{(f.size / 1024).toFixed(0)} KB</div>
          </div>
          <select value={f.kind} onChange={(e) => setFiles(files.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}>
            {PROOF_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button type="button" className="btn btn-sm" aria-label={`Remove ${f.filename}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><IX size={13} /></button>
        </div>
      ))}
      {err && <div className="hint tone-bad" style={{ marginTop: 6, fontWeight: 600 }}>{err}</div>}
    </div>
  )
}

export function ProofChips({ proofs }: { proofs: Any[] }) {
  const file = useFileUrl()
  if (!proofs?.length) return <span className="tone-muted">—</span>
  return (
    <span className="proof-chips">
      {proofs.map((p) => (
        <a key={p.id} className="proof-chip" href={file(p.url)} target="_blank" rel="noreferrer" title={`${p.filename} · uploaded by ${p.uploaded_by || '–'}`}>
          {p.mime.startsWith('image/') ? <img src={file(p.url)} alt="" /> : <span><DocIcon mime={p.mime} size={14} /></span>}
          {KIND_LABEL[p.kind] || 'Document'}{p.ref_no ? ` · ${p.ref_no}` : ''}
        </a>
      ))}
    </span>
  )
}

// ------------------------------------------------------------------ work done on the desktop -> send for approval
// The evidence a job needs: a bill for paid or outside-company work, a certificate (with valid-until date) for
// calibration and inspection certificates, otherwise a photo taken in the app plus the checklist (on the phone).
export function evidenceRule(evidence: string | undefined, taskType: string | undefined, outside: boolean, cost: number) {
  if (evidence === 'Certificate' || (taskType === 'Calibration' && outside)) return 'Certificate'
  if (outside || cost > 0) return 'Bill'
  return 'Photo+Checklist'
}
const RULE_TEXT: Record<string, string> = {
  Bill: 'Bill needed (paid or outside-company work)', Certificate: 'Certificate with its valid-until date needed',
  'Photo+Checklist': 'Photo taken in the app + checklist needed: send this job from the shop-floor view on a phone',
}

export function CompleteServiceModal({ asset, plan, plans, onClose, onDone }: {
  asset: { id: string; name: string }; plan?: Any | null; plans?: Any[]; onClose: () => void; onDone: (r: Any) => void
}) {
  const options = plans ?? (plan ? [plan] : [])
  const [planId, setPlanId] = useState<string>(plan?.id ?? options[0]?.id ?? '')
  const cur = options.find((p) => p.id === planId)
  const [summary, setSummary] = useState(plan?.task ?? options[0]?.task ?? '')
  const [doneOn, setDoneOn] = useState(todayISO())
  const [by, setBy] = useState<string>(plan?.vendor_id ?? options[0]?.vendor_id ?? 'T-01')
  const [cost, setCost] = useState('')
  const [certUntil, setCertUntil] = useState('')
  const [files, setFiles] = useState<ProofFile[]>([])
  const [who, setWho] = useState<Any[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState<Any>(null)
  useEffect(() => { getJSON('/api/v1/assignees').then(setWho).catch(() => setWho([])) }, [])
  const amount = Number(cost) || 0
  const outside = who.some((o) => o.id === by && o.type === 'vendor')
  const rule = evidenceRule(cur?.evidence, cur?.task_type, outside, amount)
  const kinds = files.map((f) => f.kind)
  const missing = !cur ? 'Choose the job' : rule === 'Photo+Checklist' ? RULE_TEXT[rule]
    : rule === 'Bill' && !kinds.includes('invoice') ? 'Add the bill' : rule === 'Certificate' && !kinds.includes('certificate') ? 'Add the certificate'
      : rule === 'Certificate' && !certUntil ? 'Enter the certificate valid-until date' : ''

  const submit = async () => {
    setBusy(true); setErr('')
    try {
      const r = await postJSON('/api/v1/work/submit', {
        kind: 'planned', plan_id: planId, summary: summary.trim(), done_on: isoToTs(doneOn), cost: amount, done_by_id: by,
        cert_valid_until: certUntil ? isoToTs(certUntil) : undefined,
        proofs: files.map(({ kind, filename, mime, data }) => ({ kind, filename, mime, data })),
      })
      setResult(r)
      onDone(r)
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }

  if (result) {
    return (
      <Modal title="Sent for approval" sub={asset.name} onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div style={{ textAlign: 'center', padding: '10px 0' }}>
          <div className="tone-good"><ICheckCircle size={44} /></div>
          <div style={{ fontWeight: 700, fontSize: 15, marginTop: 4 }}>Waiting for approval by the {result.approver_role === 'supervisor' ? 'supervisor or workshop manager' : 'workshop manager'}</div>
          <div className="card-sub" style={{ marginTop: 6 }}>The job stays due and its reminder stays on until someone else approves it. Nobody approves their own work.</div>
          <a href="#/approvals" className="btn btn-sm" style={{ display: 'inline-block', marginTop: 12 }} onClick={onClose}>Open Approvals</a>
        </div>
      </Modal>
    )
  }
  return (
    <Modal title="Work done: send for approval" sub={`${asset.name}${cur ? ` · ${cur.task}` : ''}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !!missing} onClick={submit} title={missing}>{busy ? 'Sending…' : 'Send for approval'}</button></>}>
      {options.length > 1 && (
        <div className="field"><label>Which planned job?</label>
          <select value={planId} onChange={(e) => { setPlanId(e.target.value); const p = options.find((x) => x.id === e.target.value); setSummary(p?.task ?? ''); if (p?.vendor_id) setBy(p.vendor_id) }}>
            {options.map((p) => <option key={p.id} value={p.id}>{p.task} · {p.state === 'overdue' ? `late by ${-p.days_left} days` : `due ${dateYIST(p.due)}`}</option>)}
          </select></div>
      )}
      <div className="field"><label>What was done</label>
        <textarea value={summary} placeholder="Work carried out, parts changed, readings and test result" onChange={(e) => setSummary(e.target.value)} /></div>
      <div className="field-row">
        <div className="field"><label>Date done</label><input type="date" value={doneOn} max={todayISO()} onChange={(e) => setDoneOn(e.target.value)} /></div>
        <div className="field"><label>Cost (₹) · 0 if covered</label><input type="number" min="0" value={cost} placeholder="0" onChange={(e) => setCost(e.target.value)} /></div>
      </div>
      <div className="field"><label>Done by</label>
        <select value={by} onChange={(e) => setBy(e.target.value)}>
          <optgroup label="In-house">{who.filter((o) => o.type === 'in_house').map((o) => <option key={o.id} value={o.id}>{o.name} · {o.detail}</option>)}</optgroup>
          <optgroup label="Outside companies">{who.filter((o) => o.type === 'vendor').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</optgroup>
        </select></div>
      <div className={`evidence-rule ${missing ? 'missing' : 'ok'}`}><b>Mandatory evidence:</b> {RULE_TEXT[rule]}
        {rule === 'Photo+Checklist' && cur && <> · <a href={`#/floor/work?job=planned:${cur.id}`}>open on the shop-floor view</a></>}</div>
      {rule === 'Certificate' && <div className="field"><label>Certificate valid until</label><input type="date" value={certUntil} onChange={(e) => setCertUntil(e.target.value)} /></div>}
      {rule !== 'Photo+Checklist' && <ProofPicker files={files} setFiles={setFiles} cost={amount} required={rule === 'Bill' ? 'invoice' : 'certificate'} />}
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ repair done on the desktop -> send for approval
export function RepairDoneModal({ ticket, onClose, onDone }: { ticket: Any; onClose: () => void; onDone: () => void }) {
  const [rc, setRc] = useState({ action_taken: '', cost: '' })
  const [fixed, setFixed] = useState(new Date(Date.now() + 19800_000).toISOString().slice(0, 16))
  const [files, setFiles] = useState<ProofFile[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const amount = Number(rc.cost) || 0
  const vendor = ticket.sla?.assignee?.type === 'vendor'
  const rule = evidenceRule(undefined, undefined, vendor, amount)
  const missing = !rc.action_taken.trim() ? 'Describe the repair' : rule === 'Photo+Checklist' ? RULE_TEXT[rule] : !files.some((f) => f.kind === 'invoice') ? 'Add the bill' : ''
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      await postJSON('/api/v1/work/submit', {
        ticket_id: ticket.id, summary: rc.action_taken.trim(), cost: amount, fixed_at: Date.parse(`${fixed}:00+05:30`) / 1000,
        done_by_id: vendor ? ticket.assignee_id : undefined, proofs: files.map(({ kind, filename, mime, data }) => ({ kind, filename, mime, data })),
      })
      onDone()
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  return (
    <Modal title="Repair done: send for approval" sub={`${ticket.id} · ${ticket.title}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !!missing} title={missing} onClick={submit}>{busy ? 'Sending…' : 'Send for approval'}</button></>}>
      <div className="field"><label>What was repaired</label><textarea value={rc.action_taken} placeholder="Repair done, parts replaced, test result" onChange={(e) => setRc({ ...rc, action_taken: e.target.value })} /></div>
      <div className="field-row">
        <div className="field"><label>Working again at (fix time)</label><input type="datetime-local" value={fixed} onChange={(e) => setFixed(e.target.value)} /></div>
        <div className="field"><label>Repair cost (₹) · 0 if covered by AMC</label><input type="number" min="0" value={rc.cost} placeholder="0" onChange={(e) => setRc({ ...rc, cost: e.target.value })} /></div>
      </div>
      <div className={`evidence-rule ${missing ? 'missing' : 'ok'}`}><b>Mandatory evidence:</b> {RULE_TEXT[rule]}
        {rule === 'Photo+Checklist' && <> · <a href={`#/floor/work?job=breakdown:${ticket.id}`}>open on the shop-floor view</a></>}</div>
      {rule === 'Bill' && <ProofPicker files={files} setFiles={setFiles} cost={amount} required="invoice" />}
      <div className="hint">"Not working" time stops at the fix time. The ticket closes and its alert clears only after someone else approves it.</div>
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ maintenance plan + history for one equipment (used in the lift drill-down)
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
          <div><div className="card-title">Maintenance due</div><div className="card-sub">Planned maintenance for this lift · reminders go out before each due date</div></div>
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
                  <td><button className="btn btn-sm" onClick={() => setDone(p)}>Work done</button></td>
                </tr>
              ))}
              {plans.data && !list.length && <tr><td colSpan={3} className="empty">No planned tasks</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><div><div className="card-title">Maintenance history</div><div className="card-sub">Latest completed maintenance, with any invoices and reports attached</div></div></div>
        <div className="list" style={{ marginTop: 6 }}>
          {(recs.data || []).map((r) => (
            <div className="list-item" key={r.id}>
              <div className="li-main">
                <div className="li-title">{r.kind} · {dateYIST(r.ts)}</div>
                <div className="li-detail">{r.summary}</div>
                <div className="li-meta"><span className="card-sub">{r.by}{r.cost ? ` · ${inr(r.cost)}` : ''}</span>{r.proofs.length > 0 && <ProofChips proofs={r.proofs} />}</div>
              </div>
            </div>
          ))}
          {recs.data && !recs.data.length && <div className="empty">No maintenance recorded yet</div>}
        </div>
      </div>
      {done && <CompleteServiceModal asset={{ id: assetId, name: assetName }} plan={done} onClose={() => setDone(null)} onDone={refresh} />}
    </div>
  )
}
