import { useState } from 'react'
import { postJSON, type Any } from './api'
import { dateIST, dateTimeIST, dateYIST, inr } from './format'
import { ICalendar } from './icons'
import { notifyChanged } from './flow'
import { Modal } from './maint'

// AMC / calibration contracts: renewal tracker with 90 / 60 / 30-day reminders (shown under Maintenance due & planning).

export function Stages({ c }: { c: Any }) {
  const sent = new Set((c.reminders || []).map((r: Any) => r.stage))
  return (
    <span className="stages">
      {['90-day', '60-day', '30-day'].map((s) => (
        <span key={s} className={`stage ${sent.has(s) ? 'sent' : ''}`} title={sent.has(s) ? 'Reminder sent' : 'Not yet due'}>{s.replace('-day', '')}</span>
      ))}
      {c.days_left < 0 && <span className="stage over">EXPIRED</span>}
    </span>
  )
}

export const DaysLeft = ({ d }: { d: number }) => (
  <span className={`days ${d < 0 ? 'tone-bad' : d <= 30 ? 'tone-bad' : d <= 90 ? 'tone-warn' : 'tone-good'}`}>
    {d < 0 ? `${-d} days late` : `${d} days`}
  </span>
)

export function RenewModal({ c, onClose, onDone }: { c: Any; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = useState(String(Math.round((c.value * 1.06) / 500) * 500))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <Modal title={`Renew ${c.kind}`} sub={`${c.id} · ${c.vendor?.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy} onClick={async () => {
          setBusy(true); setErr('')
          try { await postJSON(`/api/v1/contracts/${c.id}/renew`, { value: Number(value) }); onDone(); notifyChanged() } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
        }}>Confirm renewal</button></>}>
      <div className="kv" style={{ padding: 0 }}>
        <span className="k">Current period</span><span>{dateYIST(c.start_ts)} – {dateYIST(c.end_ts)}</span>
        <span className="k">Current value</span><span>{inr(c.value)}</span>
        <span className="k">Coverage</span><span>{c.coverage}</span>
        {c.notes && <><span className="k">Note</span><span>{c.notes}</span></>}
      </div>
      <div className="field"><label>New contract value (₹ / year)</label><input type="number" value={value} onChange={(e) => setValue(e.target.value)} /></div>
      <div className="hint">New period starts {c.days_left < 0 ? 'today' : `on ${dateIST(c.end_ts + 60)}`} for 12 months. The PO reference is added by accounts.</div>
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}

export function ContractsPanel({ amc, onRenew }: { amc: Any; onRenew: (c: Any) => void }) {
  return (
    <div className="grid row-main">
      <div className="card">
        <div className="card-head">
          <div><div className="card-title">Contract Renewal Tracker</div><div className="card-sub">AMC and calibration contracts by expiry · reminders go to the works manager and service manager</div></div>
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Equipment</th><th>Contract</th><th>Vendor</th><th>Valid till</th><th className="num">Days left</th><th>Reminders</th><th className="num">Value</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {amc.contracts.map((c: Any) => (
                <tr key={c.id}>
                  <td><b>{c.asset.name}</b><div className="card-sub">{c.asset.make} {c.asset.model}</div></td>
                  <td className="mono">{c.id}<div className="card-sub" style={{ fontFamily: 'inherit' }}>{c.kind} · PM {c.visits_done}/{c.visits_per_year}</div></td>
                  <td>{c.vendor.name}</td>
                  <td>{dateYIST(c.end_ts)}</td>
                  <td className="num"><DaysLeft d={c.days_left} /></td>
                  <td><Stages c={c} /></td>
                  <td className="num">{inr(c.value)}</td>
                  <td>{c.days_left < 0 ? <span className="badge b-red">LAPSED</span> : c.stage ? <span className="badge b-amber">RENEWAL DUE</span> : <span className="badge b-green">ACTIVE</span>}
                    {c.notes && <div className="card-sub" style={{ maxWidth: 220 }}>{c.notes}</div>}</td>
                  <td>{c.stage && <button className="btn btn-sm" onClick={() => onRenew(c)}>Renew</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><div><div className="card-title">Reminders Sent</div><div className="card-sub">Automatic · email and WhatsApp</div></div></div>
        <div className="list" style={{ marginTop: 6 }}>
          {amc.reminders.map((r: Any) => (
            <div className="list-item" key={r.id}>
              <div className="li-ico" style={{ background: r.stage === 'Expired' || r.stage === 'Escalation' ? 'var(--red-soft)' : 'var(--blue-soft)' }}>
                <ICalendar color={r.stage === 'Expired' || r.stage === 'Escalation' ? 'var(--red)' : 'var(--blue)'} />
              </div>
              <div className="li-main">
                <div className="li-title">{r.stage} {r.stage.includes('day') ? 'renewal reminder' : r.stage === 'Expired' ? 'notice: contract expired' : 'to management'}</div>
                <div className="li-detail">{r.asset_name} · {r.contract_id}</div>
                <div className="li-detail">To {r.recipient} · {r.channel}</div>
              </div>
              <div className="li-time">{dateTimeIST(r.sent_at)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
