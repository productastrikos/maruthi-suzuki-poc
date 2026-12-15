import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { getJSON, patchJSON, postJSON, type Any } from '../api'
import { CATEGORIES, EVERY_DAYS, FREQUENCIES, GROUPS, remindFor, type Category } from '../data/master'
import { notifyChanged } from '../flow'
import { Modal } from '../maint'
import { isoToTs, todayISO, tsToIso } from '../serviceUi'

export const addDays = (iso: string, n: number) => tsToIso(isoToTs(iso) + n * 86400)
const CRIT = ['Low', 'Medium', 'High', 'Critical']

interface PlanRow { task: string; every_days: number; remind_days: number; due: string; vendor_id: string }

function defaultPlan(cat: Category): PlanRow[] {
  return cat.plan.filter((p) => !['Daily', 'Weekly'].includes(p.every)).map((p) => {
    const d = EVERY_DAYS[p.every]
    return { task: p.task, every_days: d, remind_days: remindFor(d), due: addDays(todayISO(), d), vendor_id: '' }
  })
}

export function QrBlock({ id, tag }: { id: string; tag: string }) {
  const [svg, setSvg] = useState('')
  const url = `${window.location.origin}${window.location.pathname}#/report/${id}`
  useEffect(() => { QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then(setSvg) }, [url])
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
      <div className="qr-box" dangerouslySetInnerHTML={{ __html: svg }} style={{ width: 112, height: 112, flexShrink: 0 }} />
      <div>
        <div className="card-title">QR tag {tag}</div>
        <div className="card-sub" style={{ marginTop: 4, lineHeight: 1.5 }}>Print and fix it on the machine. Anyone can scan it to report a breakdown in three taps: no login, no app.</div>
        <a href={`#/report/${id}`} className="btn btn-sm" style={{ display: 'inline-block', marginTop: 8 }} target="_blank" rel="noreferrer">Open scan screen</a>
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

interface Form { name: string; make: string; model: string; serial: string; location: string; installed: string; warranty_end: string
  criticality: string; qty: string; asset_tag: string; notes: string }

function Fields({ f, set, lift, tagHint }: { f: Form; set: (k: keyof Form, v: string) => void; lift?: boolean; tagHint: string }) {
  const inp = (k: keyof Form, label: string, props: Any = {}) => (
    <div className="field"><label>{label}</label><input value={f[k]} onChange={(e) => set(k, e.target.value)} {...props} /></div>
  )
  return (
    <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      {!lift && inp('name', 'Equipment name *', { placeholder: 'e.g. Tyre Changer', maxLength: 120 })}
      {inp('make', 'Make', { maxLength: 80 })}
      {inp('model', 'Model', { maxLength: 80 })}
      {inp('serial', 'Serial number', { maxLength: 60 })}
      {inp('location', 'Location in the workshop', { placeholder: 'e.g. Tyre bay · Ground floor', maxLength: 120 })}
      {inp('installed', 'Installed on', { type: 'date', max: todayISO() })}
      {inp('warranty_end', 'Warranty valid till', { type: 'date' })}
      {inp('asset_tag', 'QR / asset tag', { placeholder: tagHint, maxLength: 40 })}
      <div className="field"><label>Criticality</label>
        <div className="choice">{CRIT.map((c) => <button type="button" key={c} className={f.criticality === c ? 'on' : ''} onClick={() => set('criticality', c)}>{c}</button>)}</div></div>
      {!lift && inp('qty', 'Quantity (identical units)', { type: 'number', min: 1, max: 999 })}
      <div className="field" style={{ gridColumn: '1 / -1' }}><label>Notes</label>
        <textarea value={f.notes} maxLength={500} style={{ minHeight: 56 }} onChange={(e) => set('notes', e.target.value)} /></div>
    </div>
  )
}

const emptyForm = (name = ''): Form => ({ name, make: '', model: '', serial: '', location: '', installed: '', warranty_end: '', criticality: 'Medium', qty: '1', asset_tag: '', notes: '' })

// ------------------------------------------------------------------ flow step 1: register a new equipment
export function RegisterEquipmentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState(1)
  const [cat, setCat] = useState<Category | null>(null)
  const [f, setF] = useState<Form>(emptyForm())
  const [plan, setPlan] = useState<PlanRow[]>([])
  const [vendors, setVendors] = useState<Any[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [created, setCreated] = useState<Any>(null)
  useEffect(() => { getJSON('/api/v1/assignees').then((o: Any[]) => setVendors(o.filter((x) => x.type === 'vendor'))).catch(() => undefined) }, [])
  const set = (k: keyof Form, v: string) => setF((p) => ({ ...p, [k]: v }))
  const pick = (c: Category) => { setCat(c); setF(emptyForm(c.name)); setPlan(defaultPlan(c)); setStep(2); setErr('') }
  const upd = (i: number, patch: Partial<PlanRow>) => setPlan((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const submit = async () => {
    if (!cat) return
    setBusy(true); setErr('')
    try {
      const r = await postJSON('/api/v1/equipment', {
        ...f, qty: Number(f.qty) || 1, cat_id: cat.id, category: cat.name, group: cat.group,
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
      <Modal title="Equipment registered" sub={`${created.name} · ${created.id}`} onClose={onClose}
        footer={<><button className="btn" onClick={() => { setCreated(null); setCat(null); setStep(1); setF(emptyForm()); setPlan([]) }}>Register another</button>
          <button className="btn btn-primary" onClick={onClose}>Done</button></>}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 40 }}>✅</div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Added to the equipment register</div>
          <div className="card-sub" style={{ marginTop: 4 }}>{created.plan.count} planned task{created.plan.count === 1 ? '' : 's'} created: reminders will start before the first due date.</div>
        </div>
        <QrBlock id={created.id} tag={created.asset_tag} />
      </Modal>
    )
  }

  const stepper = (
    <div className="steps">{['Type', 'Details', 'Maintenance plan'].map((n, i) => (
      <div key={n} className={`step ${step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}`}><span>{step > i + 1 ? '✓' : i + 1}</span>{n}</div>))}</div>
  )
  const canNext2 = f.name.trim().length > 0
  return (
    <Modal wide title="Register new equipment" sub="Add it to the workshop register and set its maintenance plan" onClose={onClose}
      footer={<>
        {step > 1 && <button className="btn" onClick={() => setStep(step - 1)}>Back</button>}
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>Cancel</button>
        {step === 2 && <button className="btn btn-primary" disabled={!canNext2} onClick={() => setStep(3)}>Next: maintenance plan</button>}
        {step === 3 && <button className="btn btn-primary" disabled={busy || !canNext2} onClick={submit}>{busy ? 'Saving…' : 'Register equipment'}</button>}
      </>}>
      {stepper}
      {step === 1 && GROUPS.map((g) => (
        <div key={g}>
          <div className="group-lbl">{g}</div>
          <div className="tiles-pick">
            {CATEGORIES.filter((c) => c.group === g).map((c) => (
              <button type="button" key={c.id} className={`tile-pick ${cat?.id === c.id ? 'on' : ''}`} onClick={() => pick(c)}>
                <span style={{ fontSize: 22 }}>{c.icon}</span><b>{c.name}</b>
                {c.iot && <span className="badge b-blue">IOT KIT AVAILABLE</span>}
              </button>))}
          </div>
        </div>
      ))}
      {step === 2 && cat && (
        <>
          <div className="hint"><b>{cat.icon} {cat.name}</b> · {cat.group}</div>
          {cat.iot && <div className="advisory" style={{ margin: 0 }}><span className="tag">IOT</span>A two-post lift registered here is tracked for service dues straight away. Live monitoring and the drill-down start once a gateway and sensor kit are commissioned on it.</div>}
          <Fields f={f} set={set} tagHint="Auto-generated if left empty" />
          {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
        </>
      )}
      {step === 3 && cat && (
        <>
          <div className="hint">Starts from the MSIL default for <b>{cat.name}</b> (monthly and longer). Change the dates to match when each task was last done. Reminders go out before every due date.</div>
          <div className="table-wrap">
            <table className="t plan-edit">
              <thead><tr><th>Task</th><th>Repeats</th><th>First due</th><th>Remind (days before)</th><th>Done by</th><th></th></tr></thead>
              <tbody>
                {plan.map((p, i) => (
                  <tr key={i}>
                    <td><input value={p.task} maxLength={200} onChange={(e) => upd(i, { task: e.target.value })} aria-label="Task" /></td>
                    <td><Freq days={p.every_days} onChange={(d) => upd(i, { every_days: d, remind_days: remindFor(d) })} /></td>
                    <td><input type="date" value={p.due} onChange={(e) => upd(i, { due: e.target.value })} aria-label="First due date" /></td>
                    <td><input type="number" min={0} max={365} value={p.remind_days} style={{ width: 70 }} onChange={(e) => upd(i, { remind_days: Number(e.target.value) || 0 })} aria-label="Reminder days before" /></td>
                    <td><select value={p.vendor_id} onChange={(e) => upd(i, { vendor_id: e.target.value })} aria-label="Done by">
                      <option value="">In-house team</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></td>
                    <td><button type="button" className="btn btn-sm" onClick={() => setPlan(plan.filter((_, j) => j !== i))} aria-label="Remove task">✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div><button type="button" className="btn btn-sm" onClick={() => setPlan([...plan, { task: '', every_days: 90, remind_days: 7, due: addDays(todayISO(), 90), vendor_id: '' }])}>＋ Add task</button></div>
          {!plan.length && <div className="hint tone-warn">No planned task: this equipment will never show up in service dues.</div>}
          {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
        </>
      )}
    </Modal>
  )
}

// ------------------------------------------------------------------ flow step 1: update an existing equipment
export function EditEquipmentModal({ item, onClose, onDone }: { item: Any; onClose: () => void; onDone: () => void }) {
  const lift = item.kind === 'lift'
  const [tab, setTab] = useState<'details' | 'qr' | 'remove'>('details')
  const [f, setF] = useState<Form>({ name: item.name, make: item.make || '', model: item.model || '', serial: item.serial || '', location: item.location || '',
    installed: item.installed || '', warranty_end: item.warranty_end || '', criticality: item.criticality || 'Medium', qty: String(item.qty || 1),
    asset_tag: item.asset_tag || '', notes: item.notes || '' })
  const [catId, setCatId] = useState<string>(item.cat_id || '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k: keyof Form, v: string) => setF((p) => ({ ...p, [k]: v }))
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('')
    try { await fn(); onDone(); notifyChanged(); onClose() } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  const save = () => run(() => {
    const cat = CATEGORIES.find((c) => c.id === catId)
    return patchJSON(`/api/v1/equipment/${item.id}`, {
      ...f, qty: Number(f.qty) || 1, ...(!lift && cat ? { cat_id: cat.id, category: cat.name, group: cat.group } : {}),
    })
  })
  return (
    <Modal wide title={`Edit ${item.name}`} sub={`${item.id} · ${item.asset_tag}`} onClose={onClose}
      footer={tab === 'details' ? <><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !f.name.trim()} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button></> : undefined}>
      <div className="tabs" style={{ justifySelf: 'start' }}>
        {([['details', 'Details'], ['qr', 'QR tag'], ...(lift ? [] : [['remove', item.retired ? 'Restore' : 'Remove']])] as [string, string][]).map(([v, l]) => (
          <button key={v} className={`tab ${tab === v ? 'active' : ''}`} onClick={() => setTab(v as typeof tab)}>{l}</button>))}
      </div>
      {tab === 'details' && (
        <>
          {lift && <div className="hint">IoT-monitored lift: the name, bay and gateway are fixed by the sensor installation. Maintenance tasks for it are edited under <a href="#/planning">Service dues &amp; planning</a>.</div>}
          {!lift && (
            <div className="field"><label>Category</label>
              <select value={catId} onChange={(e) => setCatId(e.target.value)}>
                {!CATEGORIES.some((c) => c.id === catId) && <option value={catId}>{item.category}</option>}
                {GROUPS.map((g) => <optgroup key={g} label={g}>{CATEGORIES.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
              </select></div>
          )}
          <Fields f={f} set={set} lift={lift} tagHint="" />
          {!lift && <div className="hint">Maintenance tasks and due dates are managed under <a href="#/planning">Service dues &amp; planning</a>.</div>}
        </>
      )}
      {tab === 'qr' && <QrBlock id={item.id} tag={item.asset_tag} />}
      {tab === 'remove' && (item.retired ? (
        <>
          <div className="hint">This equipment was removed{item.retired_reason ? `: ${item.retired_reason}` : ''}. Restoring puts it back in the register and in service dues.</div>
          <div><button className="btn btn-primary" disabled={busy} onClick={() => run(() => patchJSON(`/api/v1/equipment/${item.id}`, { retired: false }))}>Restore equipment</button></div>
        </>
      ) : (
        <>
          <div className="hint">Use this when the machine is sold, scrapped or replaced. Its service history and documents stay on record; it stops appearing in the register, dues and reminders.</div>
          <div className="field"><label>Reason</label><input value={reason} maxLength={200} placeholder="e.g. Sold to scrap dealer" onChange={(e) => setReason(e.target.value)} /></div>
          <div><button className="btn" style={{ color: 'var(--red)', borderColor: '#f0b4ae' }} disabled={busy || !reason.trim()}
            onClick={() => { if (confirm(`Remove ${item.name} from the active register?`)) run(() => postJSON(`/api/v1/equipment/${item.id}/retire`, { reason })) }}>Remove from register</button></div>
        </>
      ))}
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}
