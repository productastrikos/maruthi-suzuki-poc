import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { dateIST, inr, num } from '../format'
import { Modal } from '../maint'
import { IMail, IMsg, IPhone } from '../icons'

const pctTone = (p: number | null) => (p == null ? '' : p >= 90 ? 'tone-good' : p >= 70 ? 'tone-warn' : 'tone-bad')

function ContactCard({ v, onClose }: { v: Any; onClose: () => void }) {
  return (
    <Modal title={v.name} sub={`${v.category} · ${v.engagement}`} onClose={onClose}>
      <div className="kv" style={{ padding: 0 }}>
        <span className="k">Contact person</span><span><b>{v.contact}</b> · {v.role}</span>
        <span className="k">Phone / WhatsApp</span><span className="mono">{v.phone}</span>
        <span className="k">Escalation</span><span>{v.escalation}</span>
        <span className="k">Response SLA</span><span>{v.response_sla_h} h</span>
        <span className="k">Resolution SLA</span><span>{v.resolution_sla_h} h</span>
        <span className="k">City</span><span>{v.city}</span>
      </div>
      <div className="hint">To message the vendor about a specific breakdown, open the ticket and use “Contact vendor” so the message is logged against it.</div>
      <div style={{ display: 'flex', gap: 8, paddingBottom: 8 }}>
        <span className="btn" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPhone size={14} /> {v.phone}</span>
        <span className="btn" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IMsg size={14} /> WhatsApp</span>
        <span className="btn" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IMail size={14} /> Email on file</span>
      </div>
    </Modal>
  )
}

export default function Vendors() {
  const d = usePoll<Any[]>('/api/v1/vendors', 15000)
  const [sel, setSel] = useState<Any>(null)
  if (!d.data) return <div className="loading">Loading vendors…</div>
  const vendors = d.data.filter((v: Any) => !v.in_house)
  const team = d.data.filter((v: Any) => v.in_house)

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Outside companies (vendors) &amp; SLA</h2>
          <div className="sub">Maintenance partners and in-house team · SLA measured on every ticket over the last 180 days · use for AMC negotiation</div>
        </div>
      </div>
      <div className="grid vendor-grid" style={{ marginBottom: 14 }}>
        {vendors.map((v: Any) => (
          <div className="card vendor-card" key={v.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <div>
                <div className="card-title">{v.name}</div>
                <div className="card-sub">{v.category}</div>
              </div>
              <span className={`badge ${v.engagement.startsWith('AMC') || v.engagement.startsWith('Calibration') ? 'b-blue' : 'b-slate'}`}>{v.engagement.toUpperCase()}</span>
            </div>
            <div style={{ fontSize: 12.5 }}><b>{v.contact}</b> · {v.role} · <span className="mono">{v.phone}</span></div>
            <div className="score">
              <div><div className="l">Tickets</div><div className="v">{v.tickets_180d}{v.open_tickets ? <span className="tone-bad" style={{ fontSize: 11 }}> · {v.open_tickets} open</span> : ''}</div></div>
              <div><div className="l">Avg response</div><div className="v">{v.avg_response_h != null ? `${num(v.avg_response_h, 1)} h` : '–'}</div></div>
              <div><div className="l">Response SLA</div><div className={`v ${pctTone(v.response_sla_pct)}`}>{v.response_sla_pct != null ? `${v.response_sla_pct}%` : '–'}</div></div>
              <div><div className="l">Fix SLA</div><div className={`v ${pctTone(v.resolution_sla_pct)}`}>{v.resolution_sla_pct != null ? `${v.resolution_sla_pct}%` : '–'}</div></div>
            </div>
            <div className="card-sub">SLA: response {v.response_sla_h} h · resolution {v.resolution_sla_h} h</div>
            {v.contracts.length > 0 ? (
              <div style={{ fontSize: 12 }}>
                {v.contracts.map((c: Any) => (
                  <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 6, marginTop: 6 }}>
                    <span>{c.asset_name} <span className="mono card-sub">{c.id}</span></span>
                    <span className={c.status === 'lapsed' ? 'tone-bad' : ''}>{c.status === 'lapsed' ? 'Lapsed' : `till ${dateIST(c.end_ts)}`} · {inr(c.value)}</span>
                  </div>
                ))}
              </div>
            ) : <div className="card-sub">No active contract – billed per visit</div>}
            <button className="btn" onClick={() => setSel(v)}>Contact details</button>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="card-head"><div><div className="card-title">In-house Team</div><div className="card-sub">First responders · targets: response 1 h, fix 8 h</div></div></div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Name</th><th>Role</th><th className="num">Tickets (180 d)</th><th className="num">Open</th><th className="num">Avg response</th><th className="num">Response target met</th><th className="num">Avg time to fix</th><th className="num">Fix target met</th></tr></thead>
            <tbody>
              {team.map((t: Any) => (
                <tr key={t.id}>
                  <td><b>{t.name}</b></td><td>{t.role}</td><td className="num">{t.tickets_180d}</td><td className="num">{t.open_tickets}</td>
                  <td className="num">{t.avg_response_h != null ? `${num(t.avg_response_h, 1)} h` : '–'}</td>
                  <td className={`num ${pctTone(t.response_sla_pct)}`}>{t.response_sla_pct != null ? `${t.response_sla_pct}%` : '–'}</td>
                  <td className="num">{t.avg_resolution_h != null ? `${num(t.avg_resolution_h, 1)} h` : '–'}</td>
                  <td className={`num ${pctTone(t.resolution_sla_pct)}`}>{t.resolution_sla_pct != null ? `${t.resolution_sla_pct}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {sel && <ContactCard v={sel} onClose={() => setSel(null)} />}
    </>
  )
}
