import { useEffect, useState } from 'react'
import { getJSON, postJSON, type Any } from './api'
import { duration } from './format'
import { IMail, IMsg, IPhone } from './icons'

export const STATUS_CLS: Record<string, string> = {
  open: 'b-red', assigned: 'b-blue', in_progress: 'b-amber', waiting_parts: 'b-amber', waiting_approval: 'b-blue', resolved: 'b-green', closed: 'b-slate',
}
export const STATUS_TXT: Record<string, string> = {
  open: 'OPEN', assigned: 'ASSIGNED', in_progress: 'IN PROGRESS', waiting_parts: 'WAITING FOR PARTS', waiting_approval: 'WAITING FOR APPROVAL', resolved: 'FIXED', closed: 'CLOSED',
}

export const TicketStatus = ({ s }: { s: string }) => <span className={`badge ${STATUS_CLS[s] || 'b-slate'}`}>{STATUS_TXT[s] || s}</span>

export const Priority = ({ p }: { p: string }) => (
  <span className={`badge ${p === 'P1' ? 'b-red' : p === 'P2' ? 'b-amber' : 'b-slate'}`}>{p}</span>
)

export const Impact = ({ i }: { i: string }) =>
  i === 'down' ? <span className="badge b-red">NOT WORKING</span> : i === 'limited' ? <span className="badge b-amber">LIMITED USE</span>
    : <span className="badge b-green">RUNNING</span>

export function SlaText({ c, label }: { c: Any; label?: string }) {
  if (!c || c.state === 'unassigned') return <span className="tone-muted">—</span>
  const pre = label ? `${label} ` : ''
  if (c.state === 'met') return <span className="tone-good">{pre}met</span>
  if (c.state === 'breached') return <span className="tone-bad">{pre}missed by {duration(c.delta_s)}</span>
  if (c.state === 'overdue') return <span className="tone-bad">{pre}overdue {duration(Date.now() / 1000 - c.due)}</span>
  const left = c.due - Date.now() / 1000
  return <span className={left < 3600 ? 'tone-warn' : ''}>{pre}{duration(left)} left</span>
}

export function Modal({ title, sub, onClose, children, footer, wide }: {
  title: string; sub?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div><div className="card-title" style={{ fontSize: 15 }}>{title}</div>{sub && <div className="card-sub">{sub}</div>}</div>
          <button className="btn btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

const CATEGORIES = ['Mechanical', 'Pneumatic', 'Electrical', 'Power supply', 'Controls', 'Safety system', 'Calibration', 'General']

export function RaiseTicket({ assetId, onClose, onCreated }: { assetId?: string; onClose: () => void; onCreated: (t: Any) => void }) {
  const [assets, setAssets] = useState<Any[]>([])
  const [opts, setOpts] = useState<Any[]>([])
  const [f, setF] = useState<Any>({ asset_id: assetId || '', category: 'Mechanical', impact: 'down', priority: '', title: '', description: '', reported_by: '', assignee_id: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    Promise.all([getJSON('/api/v1/assets'), getJSON('/api/v1/workshop')]).then(([a, w]) => {
      setAssets([...a.equipment.map((e: Any) => ({ id: e.id, name: `${e.name} · ${e.make} ${e.model}` })),
        ...w.lifts.map((l: Any) => ({ id: l.id, name: `2-Post Lift ${l.id} · ${l.floor_name} Bay ${String(l.bay).padStart(2, '0')}` }))])
    })
  }, [])
  useEffect(() => {
    if (!f.asset_id) return
    getJSON(`/api/v1/assignees?asset_id=${f.asset_id}`).then((o: Any[]) => {
      setOpts(o)
      const rec = o.find((x) => x.recommended)
      setF((p: Any) => ({ ...p, assignee_id: rec?.id || p.assignee_id }))
    })
  }, [f.asset_id])
  const set = (k: string, v: Any) => setF((p: Any) => ({ ...p, [k]: v }))
  const submit = async () => {
    setBusy(true)
    try {
      const t = await postJSON('/api/v1/tickets', { ...f, priority: f.priority || undefined, source: 'Desk' })
      onCreated(t)
    } finally { setBusy(false) }
  }
  const rec = opts.find((o) => o.recommended)
  return (
    <Modal title="Machine not working: raise a breakdown ticket" sub="Assignee is suggested from the machine's AMC contract" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !f.asset_id || !f.title} onClick={submit}>Raise ticket</button></>}>
      <div className="field"><label>Asset</label>
        <select value={f.asset_id} onChange={(e) => set('asset_id', e.target.value)}>
          <option value="">Select asset…</option>
          {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select></div>
      <div className="field"><label>What is wrong?</label>
        <input value={f.title} placeholder="e.g. Compressor tripping, lift not lowering" onChange={(e) => set('title', e.target.value)} /></div>
      <div className="field"><label>Details</label>
        <textarea value={f.description} placeholder="Symptoms, when it started, what was tried" onChange={(e) => set('description', e.target.value)} /></div>
      <div className="field-row">
        <div className="field"><label>Category</label>
          <select value={f.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="field"><label>Priority</label>
          <select value={f.priority} onChange={(e) => set('priority', e.target.value)}>
            <option value="">Auto (from impact)</option><option value="P1">P1 · Critical</option><option value="P2">P2 · High</option>
            <option value="P3">P3 · Medium</option><option value="P4">P4 · Low</option></select></div>
      </div>
      <div className="field"><label>Can it still be used?</label>
        <div className="choice">
          {[['down', 'No – stopped'], ['limited', 'Limited use'], ['running', 'Yes – working']].map(([v, l]) => (
            <button key={v} className={f.impact === v ? 'on' : ''} onClick={() => set('impact', v)}>{l}</button>))}
        </div></div>
      <div className="field-row">
        <div className="field"><label>Assign to</label>
          <select value={f.assignee_id} onChange={(e) => set('assignee_id', e.target.value)}>
            <optgroup label="In-house">{opts.filter((o) => o.type === 'in_house').map((o) => <option key={o.id} value={o.id}>{o.name} – {o.detail}{o.recommended ? ' ★' : ''}</option>)}</optgroup>
            <optgroup label="Outside companies">{opts.filter((o) => o.type === 'vendor').map((o) => <option key={o.id} value={o.id}>{o.name}{o.recommended ? ' ★ (AMC)' : ''}</option>)}</optgroup>
          </select>
          {rec && <div className="hint" style={{ marginTop: 4 }}>★ Suggested: {rec.name}{rec.type === 'vendor' ? ' – active AMC on this asset' : ''}</div>}
        </div>
        <div className="field"><label>Reported by (optional; your name is recorded)</label>
          <input value={f.reported_by} placeholder="e.g. Service advisor" onChange={(e) => set('reported_by', e.target.value)} /></div>
      </div>
    </Modal>
  )
}

export function ContactVendor({ ticket, onClose, onDone }: { ticket: Any; onClose: () => void; onDone: (t: Any) => void }) {
  const v = ticket.vendor
  const a = ticket.sla?.assignee
  const [note, setNote] = useState(`${ticket.id} – ${ticket.asset.name}: ${ticket.title}. Please confirm ETA.`)
  const [busy, setBusy] = useState(false)
  const send = async (channel: string) => {
    setBusy(true)
    try { onDone(await postJSON(`/api/v1/tickets/${ticket.id}/contact`, { channel, note: channel === 'call' ? 'spoke to engineer' : note })) } finally { setBusy(false) }
  }
  return (
    <Modal title={v ? `Contact ${v.name}` : `Contact ${a?.name || 'assignee'}`} sub={v ? `${v.category} · ${v.engagement}` : a?.detail} onClose={onClose}>
      {v ? (
        <div className="kv" style={{ padding: 0 }}>
          <span className="k">Contact person</span><span><b>{v.contact}</b> · {v.role}</span>
          <span className="k">Phone / WhatsApp</span><span className="mono">{v.phone}</span>
          <span className="k">Escalation</span><span>{v.escalation}</span>
          <span className="k">SLA</span><span>Response {v.response_sla_h} h · Resolution {v.resolution_sla_h} h</span>
          <span className="k">Location</span><span>{v.city}</span>
        </div>
      ) : <div className="hint">In-house team member – message goes to the workshop app.</div>}
      <div className="field"><label>Message</label><textarea value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingBottom: 8 }}>
        <button className="btn btn-primary" disabled={busy} onClick={() => send('whatsapp')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IMsg size={14} /> Send WhatsApp</button>
        <button className="btn" disabled={busy} onClick={() => send('email')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IMail size={14} /> Send email</button>
        <button className="btn" disabled={busy} onClick={() => send('call')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPhone size={14} /> Log call</button>
        <button className="btn" disabled={busy} onClick={() => send('escalate')} style={{ marginLeft: 'auto' }}>Escalate</button>
      </div>
    </Modal>
  )
}
