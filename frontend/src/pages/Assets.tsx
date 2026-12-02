import { useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { KpiCard } from '../components'
import { dateIST, dateTimeIST, dateYIST, inr, inrShort } from '../format'
import { ICalendar, IRupee, IShield, IWrench } from '../icons'
import { Impact, Modal } from '../maint'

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
  <span className={`days ${d < 0 ? 'tone-bad' : d <= 30 ? 'tone-bad' : d <= 60 ? 'tone-warn' : d <= 90 ? 'tone-warn' : 'tone-good'}`}>
    {d < 0 ? `${-d} d overdue` : `${d} d`}
  </span>
)

export function RenewModal({ c, onClose, onDone }: { c: Any; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = useState(String(Math.round((c.value * 1.06) / 500) * 500))
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={`Renew ${c.kind}`} sub={`${c.id} · ${c.vendor?.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await postJSON(`/api/v1/contracts/${c.id}/renew`, { value: Number(value) }); onDone() } finally { setBusy(false) }
        }}>Confirm renewal</button></>}>
      <div className="kv" style={{ padding: 0 }}>
        <span className="k">Current period</span><span>{dateYIST(c.start_ts)} – {dateYIST(c.end_ts)}</span>
        <span className="k">Current value</span><span>{inr(c.value)}</span>
        <span className="k">Coverage</span><span>{c.coverage}</span>
        {c.notes && <><span className="k">Note</span><span>{c.notes}</span></>}
      </div>
      <div className="field"><label>New contract value (₹ / year)</label><input type="number" value={value} onChange={(e) => setValue(e.target.value)} /></div>
      <div className="hint">New period starts {c.days_left < 0 ? 'today' : `on ${dateIST(c.end_ts + 60)}`} for 12 months. The PO reference is added by accounts.</div>
    </Modal>
  )
}

export default function Assets() {
  const assets = usePoll<Any>('/api/v1/assets', 15000)
  const amc = usePoll<Any>('/api/v1/amc', 15000)
  const [renew, setRenew] = useState<Any>(null)
  if (!assets.data || !amc.data) return <div className="loading">Loading asset register…</div>
  const k = amc.data.kpis
  const late = amc.data.renewals_12m.filter((r: Any) => !r.on_time)

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Assets &amp; AMC</h2>
          <div className="sub">Workshop equipment register · AMC and calibration contracts · renewal reminders at 90, 60 and 30 days</div>
        </div>
      </div>
      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <KpiCard icon={<IShield />} title="Under Contract" value={<>{k.covered}<small>/ {k.equipment_total}</small></>}
          subs={[{ lbl: 'Lapsed', val: k.overdue }, { lbl: 'Lifts (18)', val: 'No AMC' }]}
          status={k.overdue ? { text: `${k.overdue} LAPSED`, tone: 'bad' } : { text: 'ALL COVERED', tone: 'good' }} />
        <KpiCard icon={<ICalendar />} title="Renewals Due · 90 d" value={k.due_90d}
          subs={[{ lbl: 'Overdue', val: k.overdue }, { lbl: 'Next expiry', val: (() => { const n = amc.data.contracts.find((c: Any) => c.days_left >= 0); return n ? `${n.days_left} d` : '–' })() }]}
          status={{ text: 'REMINDERS SENT', tone: 'muted' }} />
        <KpiCard icon={<IWrench />} title="On-time Renewals · 12 mo" value={k.on_time_pct_12m ?? '–'} unit="%"
          subs={[{ lbl: 'On time', val: `${k.on_time_12m} of ${k.renewals_12m}` }, { lbl: 'Target', val: '100%' }]}
          status={{ text: late.length ? `${late.length} LATE / LAPSED` : 'ON TARGET', tone: late.length ? 'warn' : 'good' }} />
        <KpiCard icon={<IRupee />} title="Annual Contract Value" value={inrShort(k.annual_value)}
          subs={[{ lbl: 'Contracts', val: amc.data.contracts.length }]} status={{ text: 'AMC + CALIBRATION', tone: 'muted' }} />
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head">
          <div><div className="card-title">Renewal Tracker</div><div className="card-sub">Contracts sorted by expiry · reminders go to the works manager and service manager</div></div>
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Asset</th><th>Contract</th><th>Vendor</th><th>Valid till</th><th className="num">Days left</th><th>Reminders</th><th className="num">Value</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {amc.data.contracts.map((c: Any) => (
                <tr key={c.id}>
                  <td><a href={`#/asset/${c.asset_id}`}><b>{c.asset.name}</b></a><div className="card-sub">{c.asset.make} {c.asset.model}</div></td>
                  <td className="mono">{c.id}<div className="card-sub" style={{ fontFamily: 'inherit' }}>{c.kind} · PM {c.visits_done}/{c.visits_per_year}</div></td>
                  <td>{c.vendor.name}</td>
                  <td>{dateYIST(c.end_ts)}</td>
                  <td className="num"><DaysLeft d={c.days_left} /></td>
                  <td><Stages c={c} /></td>
                  <td className="num">{inr(c.value)}</td>
                  <td>{c.days_left < 0 ? <span className="badge b-red">LAPSED</span> : c.stage ? <span className="badge b-amber">RENEWAL DUE</span> : <span className="badge b-green">ACTIVE</span>}
                    {c.notes && <div className="card-sub" style={{ maxWidth: 220 }}>{c.notes}</div>}</td>
                  <td>{c.stage && <button className="btn btn-sm" onClick={() => setRenew(c)}>Renew</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid row-main">
        <div className="card">
          <div className="card-head"><div><div className="card-title">Equipment Register</div><div className="card-sub">QR-tagged equipment · click to see AMC, service history and tickets</div></div></div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Asset</th><th>Make / model</th><th>Serial no.</th><th>Location</th><th>Status</th><th>Last service</th><th>Open tickets</th></tr></thead>
              <tbody>
                {assets.data.equipment.map((e: Any) => (
                  <tr key={e.id} className="click" onClick={() => { window.location.hash = `#/asset/${e.id}` }}>
                    <td><b>{e.name}</b><div className="card-sub">{e.asset_tag} · {e.criticality}</div></td>
                    <td>{e.make}<div className="card-sub">{e.model}</div></td>
                    <td className="mono">{e.serial}</td>
                    <td>{e.location}</td>
                    <td><Impact i={e.status} /></td>
                    <td>{e.last_service ? <>{dateYIST(e.last_service.ts)}<div className="card-sub">{e.last_service.kind}</div></> : '—'}</td>
                    <td>{e.open_tickets.length ? e.open_tickets.map((t: Any) => <div key={t.id}><span className="mono">{t.id}</span></div>) : <span className="tone-muted">—</span>}</td>
                  </tr>
                ))}
                <tr className="click" onClick={() => { window.location.hash = '#/' }}>
                  <td><b>Two-post lifts ×{assets.data.lifts.count}</b><div className="card-sub">IoT-monitored</div></td>
                  <td>Electro-hydraulic<div className="card-sub">4.0 t, twin cylinder</div></td>
                  <td className="tone-muted">per lift</td>
                  <td>Ground &amp; first floor</td>
                  <td>{assets.data.lifts.open_tickets.filter((t: Any) => t.impact === 'down').length ? <span className="badge b-red">{assets.data.lifts.open_tickets.filter((t: Any) => t.impact === 'down').length} DOWN</span> : <span className="badge b-green">RUNNING</span>}</td>
                  <td colSpan={2}><span className="badge b-amber">NO AMC</span><div className="card-sub" style={{ maxWidth: 260 }}>{assets.data.lifts.note}</div></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Reminders Sent</div><div className="card-sub">Automatic · email and WhatsApp</div></div></div>
          <div className="list" style={{ marginTop: 6 }}>
            {amc.data.reminders.map((r: Any) => (
              <div className="list-item" key={r.id}>
                <div className="li-ico" style={{ background: r.stage === 'Expired' || r.stage === 'Escalation' ? 'var(--red-soft)' : 'var(--blue-soft)' }}>
                  <ICalendar color={r.stage === 'Expired' || r.stage === 'Escalation' ? 'var(--red)' : 'var(--blue)'} />
                </div>
                <div className="li-main">
                  <div className="li-title">{r.stage} {r.stage.includes('day') ? 'renewal reminder' : r.stage === 'Expired' ? 'notice – contract expired' : 'to management'}</div>
                  <div className="li-detail">{r.asset_name} · {r.contract_id}</div>
                  <div className="li-detail">To {r.recipient} · {r.channel}</div>
                </div>
                <div className="li-time">{dateTimeIST(r.sent_at)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {renew && <RenewModal c={renew} onClose={() => setRenew(null)} onDone={() => { setRenew(null); amc.reload(); assets.reload() }} />}
    </>
  )
}
