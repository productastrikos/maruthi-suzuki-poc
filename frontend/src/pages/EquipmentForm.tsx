import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { getJSON, patchJSON, postJSON, usePoll, type Any } from '../api'
import { can, useSession } from '../auth'
import { FREQUENCIES, remindFor } from '../data/master'
import { notifyChanged } from '../flow'
import { CatIcon, ICheckCircle, IQr } from '../icons'
import { Modal } from '../maint'
import { isoToTs, todayISO, tsToIso } from '../serviceUi'
import { QrScanner } from './floor/kit'

export const addDays = (iso: string, n: number) => tsToIso(isoToTs(iso) + n * 86400)
const IMPORTANCE = ['Normal', 'Very important']
const DEACTIVATE_REASONS = ['Sold', 'Scrapped', 'Replaced by a new machine', 'Moved to another outlet', 'Registered by mistake', 'Other']

interface PlanRow { task: string; every_days: number; remind_days: number; due: string; vendor_id: string }

export function QrBlock({ id, tag }: { id: string; tag: string }) {
  const [svg, setSvg] = useState('')
  const url = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}app/#/report/${id}`   // opens the phone app
  useEffect(() => { QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then(setSvg) }, [url])
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
      <div className="qr-box" dangerouslySetInnerHTML={{ __html: svg }} style={{ width: 112, height: 112, flexShrink: 0 }} />
      <div>
        <div className="card-title">QR sticker {tag}</div>
        <div className="card-sub" style={{ marginTop: 4, lineHeight: 1.5 }}>Print it and fix it on the machine. Scanning it in the shop-floor app opens this machine for "Machine not working" or "Work done".</div>
      </div>
    </div>
  )
}

export function Freq({ days, onChange }: { days: number; onChange: (d: number) => void }) {
  const std = FREQUENCIES.some(([, d]) => d === days)
  return (
    <span style={{ display: 'flex', gap: 4 }}>
      <select value={std ? days : 'custom'} onChange={(e) => onChange(e.target.value === 'custom' ? days + 1 : Number(e.target.value))} aria-label="Frequency">
        {FREQUENCIES.map(([l, d]) => <option key={d} value={d}>{l}</option>)}
        <option value="custom">Every … days</option>
      </select>
      {!std && <input type="number" min={1} max={3650} value={days} style={{ width: 70 }} onChange={(e) => onChange(Math.max(1, Number(e.target.value) || 1))} aria-label="Days" />}
    </span>
  )
}

interface Form { name: string; make: string; model: string; serial: string; bay_id: string; installed: string; warranty_end: string
  criticality: string; qty: string; asset_tag: string; notes: string; purchase_date: string; purchase_cost: string }

function StickerField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [scan, setScan] = useState(false)
  return (
    <div className="field"><label>QR sticker (scan the sticker on the machine)</label>
      {scan ? <div style={{ maxWidth: 360 }}><QrScanner onCode={(c) => { onChange(c.replace(/^.*\//, '').slice(0, 40)); setScan(false) }} />
        <button type="button" className="btn btn-sm" onClick={() => setScan(false)}>Cancel scan</button></div> : (
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn btn-primary" onClick={() => setScan(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}><IQr size={14} /> Scan sticker</button>
          <input value={value} placeholder="or type the code (a new one is made if empty)" maxLength={40} onChange={(e) => onChange(e.target.value)} />
        </div>)}
    </div>
  )
}

function Fields({ f, set, lift, bays }: { f: Form; set: (k: keyof Form, v: string) => void; lift?: boolean; bays: Any[] }) {
  const inp = (k: keyof Form, label: string, props: Any = {}) => (
    <div className="field"><label>{label}</label><input value={f[k]} onChange={(e) => set(k, e.target.value)} {...props} /></div>
  )
  return (
    <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      {!lift && inp('name', 'Machine name *', { placeholder: 'e.g. Tyre Changer', maxLength: 120 })}
      {inp('make', 'Make', { maxLength: 80 })}
      {inp('model', 'Model', { maxLength: 80 })}
      {inp('serial', 'Serial number', { maxLength: 60 })}
      {!lift && (
        <div className="field"><label>Bay *</label>
          <select value={f.bay_id} onChange={(e) => set('bay_id', e.target.value)}>
            <option value="">Choose the bay…</option>{bays.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>
      )}
      {inp('installed', 'Installed on', { type: 'date', max: todayISO() })}
      {inp('warranty_end', 'Warranty valid till', { type: 'date' })}
      {inp('purchase_date', 'Purchase date (manager can fill later)', { type: 'date', max: todayISO() })}
      {inp('purchase_cost', 'Purchase cost (₹)', { type: 'number', min: 0 })}
      <StickerField value={f.asset_tag} onChange={(v) => set('asset_tag', v)} />
      <div className="field"><label>How important?</label>
        <div className="choice">{IMPORTANCE.map((c) => <button type="button" key={c} className={f.criticality === c ? 'on' : ''} onClick={() => set('criticality', c)}>{c}</button>)}</div></div>
      {!lift && inp('qty', 'Quantity (identical units)', { type: 'number', min: 1, max: 999 })}
      <div className="field" style={{ gridColumn: '1 / -1' }}><label>Notes</label>
        <textarea value={f.notes} maxLength={500} style={{ minHeight: 56 }} onChange={(e) => set('notes', e.target.value)} /></div>
    </div>
  )
}

const emptyForm = (name = '', importance = 'Normal'): Form => ({ name, make: '', model: '', serial: '', bay_id: '', installed: '', warranty_end: '',
  criticality: importance, qty: '1', asset_tag: '', notes: '', purchase_date: '', purchase_cost: '' })

function AskType({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: '', category: '', reason: '' })
  const [done, setDone] = useState(false)
  const [err, setErr] = useState('')
  const send = async () => { try { await postJSON('/api/v1/master/requests', f); setDone(true) } catch (e) { setErr((e as Error).message) } }
  return (
    <div className="ask-type">
      {done ? <div className="tone-good"><b>Request sent.</b> The Network Admin will approve or reject it; the type appears in this list once approved.</div> : <>
        <div className="card-title">Ask to add a new machine type</div>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <input placeholder="Machine (e.g. Brake tester)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input placeholder="Category (optional)" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
          <input placeholder="Why the workshop needs it (optional)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} style={{ gridColumn: '1 / -1' }} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}><button className="btn btn-primary btn-sm" disabled={!f.name.trim()} onClick={send}>Send request</button><button className="btn btn-sm" onClick={onClose}>Cancel</button></div>
        {err && <div className="tone-bad">{err}</div>}</>}
    </div>
  )
}

// ------------------------------------------------------------------ add a machine (types allowed for the outlet's format)
export function RegisterEquipmentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const me = useSession()
  const allowed = usePoll<Any>('/api/v1/master/allowed-types', 600000).data
  const bays = usePoll<Any[]>('/api/v1/bays', 600000).data ?? []
  const [step, setStep] = useState(1)
  const [type, setType] = useState<Any>(null)
  const [f, setF] = useState<Form>(emptyForm())
  const [plan, setPlan] = useState<PlanRow[]>([])
  const [vendors, setVendors] = useState<Any[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(new URLSearchParams(window.location.hash.split('?')[1] || '').get('ask') === '1')
  const [created, setCreated] = useState<Any>(null)
  useEffect(() => { getJSON('/api/v1/assignees').then((o: Any[]) => setVendors(o.filter((x) => x.type === 'vendor'))).catch(() => undefined) }, [])
  const set = (k: keyof Form, v: string) => setF((p) => ({ ...p, [k]: v }))
  const pick = (t: Any) => {
    setType(t); setF(emptyForm(t.name, t.default_importance)); setStep(2); setErr('')
    setPlan(t.tasks.filter((x: Any) => x.every_days >= 30).map((x: Any) => ({ task: x.task_name, every_days: x.every_days, remind_days: x.reminder_days || remindFor(x.every_days),
      due: addDays(todayISO(), x.every_days), vendor_id: '' })))
  }
  const upd = (i: number, patch: Partial<PlanRow>) => setPlan((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const submit = async () => {
    if (!type) return
    setBusy(true); setErr('')
    try {
      const r = await postJSON('/api/v1/equipment', {
        ...f, qty: Number(f.qty) || 1, type_code: type.type_code, purchase_cost: f.purchase_cost ? Number(f.purchase_cost) : undefined,
        plan: plan.filter((p) => p.task.trim()).map((p) => ({ task: p.task.trim(), every_days: p.every_days, remind_days: p.remind_days,
          due_on: isoToTs(p.due), vendor_id: p.vendor_id || undefined })),
      })
      setCreated(r)
      onDone()
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)); setStep(2) } finally { setBusy(false) }
  }
  if (created) {
    return (
      <Modal title="Machine added" sub={`${created.name} · ${created.id}`} onClose={onClose}
        footer={<><button className="btn" onClick={() => { setCreated(null); setType(null); setStep(1); setF(emptyForm()); setPlan([]) }}>Add another</button>
          <button className="btn btn-primary" onClick={onClose}>Done</button></>}>
        <div style={{ textAlign: 'center' }}>
          <div className="tone-good"><ICheckCircle size={44} /></div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Added to the machine register</div>
          <div className="card-sub" style={{ marginTop: 4 }}>{created.plan.count} planned job{created.plan.count === 1 ? '' : 's'} created: reminders start before the first due date.</div>
        </div>
        <QrBlock id={created.id} tag={created.asset_tag} />
      </Modal>
    )
  }
  const stepper = (
    <div className="steps">{['Type', 'Details', 'Maintenance plan'].map((n, i) => (
      <div key={n} className={`step ${step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}`}><span>{step > i + 1 ? '✓' : i + 1}</span>{n}</div>))}</div>
  )
  const canNext2 = f.name.trim().length > 0 && !!f.bay_id
  const groups = [...new Set<string>((allowed?.types ?? []).map((t: Any) => t.category as string))]
  return (
    <Modal wide title="Add machine" sub={allowed ? `Only the types allowed for this outlet's format: ${allowed.format?.name ?? ''}` : 'Loading the master list…'} onClose={onClose}
      footer={<>
        {step > 1 && <button className="btn" onClick={() => setStep(step - 1)}>Back</button>}
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>Cancel</button>
        {step === 2 && <button className="btn btn-primary" disabled={!canNext2} title={!f.bay_id ? 'Choose the bay' : ''} onClick={() => setStep(3)}>Next: maintenance plan</button>}
        {step === 3 && <button className="btn btn-primary" disabled={busy || !canNext2} onClick={submit}>{busy ? 'Saving…' : 'Add machine'}</button>}
      </>}>
      {stepper}
      {step === 1 && (
        <>
          {groups.map((g) => (
            <div key={g}>
              <div className="group-lbl">{g}</div>
              <div className="tiles-pick">
                {allowed.types.filter((t: Any) => t.category === g).map((t: Any) => (
                  <button type="button" key={t.type_code} className={`tile-pick ${type?.type_code === t.type_code ? 'on' : ''}`} onClick={() => pick(t)}>
                    <span className="tile-ico"><CatIcon id={t.icon} size={20} /></span><b>{t.name}</b>
                    <span className="card-sub">{t.rule === 'Mandatory' ? `Mandatory · at least ${t.min_qty}` : 'Optional'}</span>
                  </button>))}
              </div>
            </div>))}
          {can(me, 'machine.request_type') && (ask ? <AskType onClose={() => setAsk(false)} />
            : <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setAsk(true)}>Not in the list? Ask to add a new machine type</button>)}
        </>
      )}
      {step === 2 && type && (
        <>
          <div className="hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><CatIcon id={type.icon} size={15} /><b>{type.name}</b> · {type.category} · {type.type_code}</div>
          <Fields f={f} set={set} bays={bays} />
          {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
        </>
      )}
      {step === 3 && type && (
        <>
          <div className="hint">From the master list for <b>{type.name}</b> (monthly and longer jobs; daily and weekly checks stay on the shop floor). Reminders go out before every due date.</div>
          <div className="table-wrap">
            <table className="t plan-edit">
              <thead><tr><th>Job</th><th>Repeats</th><th>First due</th><th>Remind (days before)</th><th>Done by</th><th></th></tr></thead>
              <tbody>
                {plan.map((p, i) => (
                  <tr key={i}>
                    <td><input value={p.task} maxLength={200} onChange={(e) => upd(i, { task: e.target.value })} aria-label="Job" /></td>
                    <td><Freq days={p.every_days} onChange={(d) => upd(i, { every_days: d, remind_days: remindFor(d) })} /></td>
                    <td><input type="date" value={p.due} onChange={(e) => upd(i, { due: e.target.value })} aria-label="First due date" /></td>
                    <td><input type="number" min={0} max={365} value={p.remind_days} style={{ width: 70 }} onChange={(e) => upd(i, { remind_days: Number(e.target.value) || 0 })} aria-label="Reminder days before" /></td>
                    <td><select value={p.vendor_id} onChange={(e) => upd(i, { vendor_id: e.target.value })} aria-label="Done by">
                      <option value="">In-house team</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></td>
                    <td><button type="button" className="btn btn-sm" onClick={() => setPlan(plan.filter((_, j) => j !== i))} aria-label="Remove job">✕</button></td>
                  </tr>))}
              </tbody>
            </table>
          </div>
          <div><button type="button" className="btn btn-sm" onClick={() => setPlan([...plan, { task: '', every_days: 90, remind_days: 7, due: addDays(todayISO(), 90), vendor_id: '' }])}>＋ Add job</button></div>
          {!plan.length && <div className="hint tone-warn">No planned job: this machine will never show up in maintenance due.</div>}
          {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
        </>
      )}
    </Modal>
  )
}

// ------------------------------------------------------------------ edit a machine / deactivate (workshop manager)
export function EditEquipmentModal({ item, onClose, onDone }: { item: Any; onClose: () => void; onDone: () => void }) {
  const me = useSession()
  const lift = item.kind === 'lift'
  const bays = usePoll<Any[]>('/api/v1/bays', 600000).data ?? []
  const [tab, setTab] = useState<'details' | 'qr' | 'remove'>('details')
  const [f, setF] = useState<Form>({ name: item.name, make: item.make || '', model: item.model || '', serial: item.serial || '', bay_id: item.bay_id || '',
    installed: item.installed || '', warranty_end: item.warranty_end || '', criticality: item.criticality || 'Normal', qty: String(item.qty || 1),
    asset_tag: item.asset_tag || '', notes: item.notes || '', purchase_date: item.purchase_date || '', purchase_cost: item.purchase_cost ? String(item.purchase_cost) : '' })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k: keyof Form, v: string) => setF((p) => ({ ...p, [k]: v }))
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('')
    try { await fn(); onDone(); notifyChanged(); onClose() } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  const save = () => run(() => {
    const body: Any = { ...f, qty: Number(f.qty) || 1, purchase_cost: f.purchase_cost ? Number(f.purchase_cost) : null }
    if (lift) { delete body.bay_id; delete body.name; delete body.qty }
    if (!body.bay_id) delete body.bay_id
    return patchJSON(`/api/v1/equipment/${item.id}`, body)
  })
  const manager = can(me, 'machine.deactivate')
  return (
    <Modal wide title={`Edit ${item.name}`} sub={`${item.id} · QR sticker ${item.asset_tag}`} onClose={onClose}
      footer={tab === 'details' ? <><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !f.name.trim()} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button></> : undefined}>
      <div className="tabs" style={{ justifySelf: 'start' }}>
        {([['details', 'Details'], ['qr', 'QR sticker'], ...(lift || !manager ? [] : [['remove', item.retired ? 'Restore' : 'Deactivate']])] as [string, string][]).map(([v, l]) => (
          <button key={v} className={`tab ${tab === v ? 'active' : ''}`} onClick={() => setTab(v as typeof tab)}>{l}</button>))}
      </div>
      {tab === 'details' && (
        <>
          {lift && <div className="hint">Two-post lift: the name and bay come from the workshop bay layout. Its maintenance jobs are edited under <a href="#/planning">Maintenance due &amp; planning</a>.</div>}
          <Fields f={f} set={set} lift={lift} bays={bays} />
          <div className="hint">Every change is recorded in the machine's activity history.</div>
        </>
      )}
      {tab === 'qr' && <QrBlock id={item.id} tag={item.asset_tag} />}
      {tab === 'remove' && (item.retired ? (
        <>
          <div className="hint">This machine was deactivated{item.retired_reason ? `: ${item.retired_reason}` : ''}. Restoring puts it back in the register and in maintenance due.</div>
          <div><button className="btn btn-primary" disabled={busy} onClick={() => run(() => patchJSON(`/api/v1/equipment/${item.id}`, { retired: false }))}>Restore machine</button></div>
        </>
      ) : (
        <>
          <div className="hint">Deactivate when the machine is sold, scrapped or replaced. Nothing is deleted: its history, documents and reports stay on record.</div>
          <div className="field"><label>Reason</label>
            <div className="choice" style={{ flexWrap: 'wrap' }}>{DEACTIVATE_REASONS.map((r) => <button type="button" key={r} className={reason === r ? 'on' : ''} onClick={() => setReason(r)}>{r}</button>)}</div></div>
          <div><button className="btn" style={{ color: 'var(--red)', borderColor: '#f0b4ae' }} disabled={busy || !reason}
            onClick={() => { if (confirm(`Deactivate ${item.name}? Its history is kept.`)) run(() => postJSON(`/api/v1/equipment/${item.id}/retire`, { reason })) }}>Deactivate machine</button></div>
        </>
      ))}
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}
