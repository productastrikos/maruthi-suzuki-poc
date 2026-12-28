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
  const field = (key: string, label: string, unit: string, list = false) => (
    <label className="pref-row">
      <span>{label}</span>
      <span><input type={list ? 'text' : 'number'} value={f[key]} onChange={e => set(key, e.target.value)} />{unit}</span>
    </label>)
  return <>
    <div className="page-head"><h2>Settings</h2></div>
    <div className="preferences">
      <section className="card">
        <h3>Alerts & reminders</h3>
        {field('late_escalate_days', 'Overdue maintenance · notify manager after', 'days')}
        {field('approval_wait_h', 'Pending approval · notify dealer admin after', 'hours')}
        {field('renewal_days', 'AMC & calibration renewal', 'days before', true)}
        {field('warranty_days', 'Warranty expiry', 'days before', true)}
        <details><summary>Reminder settings</summary>Use commas to set multiple reminders. Only users at this outlet receive alerts.</details>
      </section>
      <section className="card">
        <h3>Equipment value & AMC</h3>
        <label className="pref-row"><span>Depreciation method</span>
          <select value={f.depreciation_method} onChange={e => set('depreciation_method', e.target.value)}>
            <option>Straight-line</option><option>Written-down value</option>
          </select>
        </label>
        {field('useful_life_years', 'Useful life', 'years')}
        {field('residual_pct', 'Residual value', '%')}
        {field('typical_amc_price', 'Annual AMC estimate', '₹')}
        <details><summary>How estimates work</summary>These values help estimate equipment value and suggest maintenance contracts. Equipment-specific AMC prices take priority.</details>
      </section>
    </div>
    <div className="pref-actions">
      <button className="btn btn-primary" onClick={save}>Save settings</button>
      <span role="status">{msg || 'Changes are recorded in the audit log.'}</span>
    </div>
  </>
}
