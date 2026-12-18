// Settings (workshop manager): alert trigger times, depreciation method and the typical AMC price. Defaults until MSIL confirms.
import { useEffect, useState } from 'react'
import { putJSON, usePoll, type Any } from '../api'

export default function Settings() {
  const s = usePoll<Any>('/api/v1/settings', 600000)
  const [f, setF] = useState<Any>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => { if (s.data && !f) setF(s.data) }, [s.data, f])
  if (!f) return <div className="loading">Loading settings…</div>
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v })
  const save = async () => {
    setMsg('')
    try {
      setF(await putJSON('/api/v1/settings', {
        late_escalate_days: Number(f.late_escalate_days), approval_wait_h: Number(f.approval_wait_h), depreciation_method: f.depreciation_method,
        useful_life_years: Number(f.useful_life_years), residual_pct: Number(f.residual_pct), typical_amc_price: Number(f.typical_amc_price),
        renewal_days: String(f.renewal_days).split(',').map((x: string) => Number(x.trim())).filter(Boolean),
        warranty_days: String(f.warranty_days).split(',').map((x: string) => Number(x.trim())).filter(Boolean),
      }))
      setMsg('Saved. The change is in the audit log.')
    } catch (e) { setMsg((e as Error).message) }
  }
  const num = (k: string, label: string, hint: string) => (
    <div className="field"><label>{label}</label><input type="number" value={f[k]} onChange={(e) => set(k, e.target.value)} /><div className="hint">{hint}</div></div>)
  return (
    <>
      <div className="page-head"><div><h2>Settings</h2><div className="sub">Defaults until MSIL confirms them · every change is recorded in the audit log</div></div></div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <div className="card" style={{ padding: 16 }}>
          <div className="card-title">Alert triggers</div>
          <div className="card-sub" style={{ marginBottom: 10 }}>Alerts go only to the outlet's own users, never to RO or HO</div>
          {num('late_escalate_days', 'Late maintenance goes to the workshop manager after (days)', 'Default 3')}
          {num('approval_wait_h', 'Work waiting for approval goes to the Dealer Admin after (hours)', 'Default 24')}
          <div className="field"><label>AMC / calibration renewal reminders (days before)</label><input value={f.renewal_days} onChange={(e) => set('renewal_days', e.target.value)} /><div className="hint">Default 90, 60, 30</div></div>
          <div className="field"><label>Warranty reminders (days before it ends)</label><input value={f.warranty_days} onChange={(e) => set('warranty_days', e.target.value)} /><div className="hint">Default 90, 30</div></div>
        </div>
        <div className="card" style={{ padding: 16 }}>
          <div className="card-title">Machine value and AMC</div>
          <div className="card-sub" style={{ marginBottom: 10 }}>Shown on every machine page as an assumption</div>
          <div className="field"><label>Depreciation method</label><select value={f.depreciation_method} onChange={(e) => set('depreciation_method', e.target.value)}>
            <option>Straight-line</option><option>Written-down value</option></select><div className="hint">Default straight-line</div></div>
          {num('useful_life_years', 'Useful life (years)', 'Default 15 (Companies Act, Schedule II, general plant)')}
          {num('residual_pct', 'Residual value (%)', 'Default 5')}
          {num('typical_amc_price', 'Typical AMC price per year (₹), used for "AMC suggested"', 'Default ₹20,000; a machine type can have its own price in the master')}
        </div>
      </div>
      <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center' }}><button className="btn btn-primary" onClick={save}>Save settings</button>{msg && <span className="hint">{msg}</span>}</div>
    </>
  )
}
