import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { usePoll, type Any } from '../api'
import { dateIST, dateTimeIST, dateYIST, inr, num } from '../format'
import { IBack, IPlus, IQr } from '../icons'
import { Impact, Priority, RaiseTicket, SlaText, TicketStatus } from '../maint'
import { DaysLeft, RenewModal, Stages } from './Assets'

function QrTag({ assetId, tag }: { assetId: string; tag: string }) {
  const [svg, setSvg] = useState('')
  const url = `${window.location.origin}${window.location.pathname}#/report/${assetId}`
  useEffect(() => {
    QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then(setSvg)
  }, [url])
  return (
    <div className="card qr-card">
      <div className="qr-box" dangerouslySetInnerHTML={{ __html: svg }} style={{ width: 112, height: 112, flexShrink: 0 }} />
      <div>
        <div className="card-title" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><IQr size={15} /> QR tag {tag}</div>
        <div className="card-sub" style={{ marginTop: 4, lineHeight: 1.5 }}>Fixed on the machine. Anyone can scan it to report a breakdown in three taps – no login, no app.</div>
        <a href={`#/report/${assetId}`} className="btn btn-sm" style={{ display: 'inline-block', marginTop: 8 }}>Open scan screen</a>
      </div>
    </div>
  )
}

export default function AssetDetail({ assetId }: { assetId: string }) {
  const d = usePoll<Any>(`/api/v1/assets/${assetId}`, 10000)
  const [raise, setRaise] = useState(false)
  const [renew, setRenew] = useState(false)
  const x = d.data
  if (!x) return <div className="loading">Loading {assetId}…</div>
  const a = x.asset
  const c = x.contract
  const openT = x.tickets.filter((t: Any) => !['resolved', 'closed'].includes(t.status))

  return (
    <>
      <div style={{ marginBottom: 10 }}><a href="#/assets" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><IBack size={14} /> Assets &amp; AMC</a></div>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 380px', marginBottom: 14, alignItems: 'stretch' }}>
        <div className="card">
          <div className="card-head">
            <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>{a.name}</h2>
                <Impact i={openT.some((t: Any) => t.impact === 'down') ? 'down' : openT.length ? 'limited' : 'running'} />
                <span className="badge b-slate">{a.criticality.toUpperCase()} CRITICALITY</span>
              </div>
              <div className="card-sub" style={{ fontSize: 12.5 }}>{a.make} {a.model} · {a.category}</div>
            </div>
            <button className="btn btn-primary" onClick={() => setRaise(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPlus size={14} /> Raise ticket</button>
          </div>
          <div className="kv" style={{ gridTemplateColumns: '130px 1fr 130px 1fr' }}>
            <span className="k">Serial number</span><span className="mono">{a.serial}</span>
            <span className="k">Asset tag</span><span className="mono">{a.asset_tag}</span>
            <span className="k">Location</span><span>{a.location}</span>
            <span className="k">Installed</span><span>{a.installed}</span>
            <span className="k">Warranty</span><span>Expired {a.warranty_end}</span>
            <span className="k">Breakdowns (12 mo)</span><span>{x.stats.breakdowns_12m} · {num(x.stats.downtime_h_12m, 1)} working h down</span>
            <span className="k">Contract value / yr</span><span>{inr(x.stats.contract_value)}</span>
            <span className="k">Repairs outside AMC</span><span>{inr(x.stats.repair_spend_12m)}</span>
          </div>
        </div>
        <QrTag assetId={a.id} tag={a.asset_tag} />
      </div>

      {c && (
        <div className="card" style={{ marginBottom: 14, borderColor: c.days_left < 0 ? '#f0b4ae' : c.stage ? '#f3d49b' : undefined }}>
          <div className="card-head">
            <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <div className="card-title">Current {c.kind}</div>
                <span className="badge b-slate mono">{c.id}</span>
                {c.days_left < 0 ? <span className="badge b-red">LAPSED</span> : c.stage ? <span className="badge b-amber">RENEWAL DUE</span> : <span className="badge b-green">ACTIVE</span>}
              </div>
              <div className="card-sub">{c.vendor.name} · {c.coverage}</div>
            </div>
            {c.stage && <button className="btn btn-primary" onClick={() => setRenew(true)}>Renew contract</button>}
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', padding: 16 }}>
            <div><div className="tile lbl" style={{ padding: 0 }}>Period</div><div style={{ fontWeight: 600, marginTop: 4 }}>{dateYIST(c.start_ts)} – {dateYIST(c.end_ts)}</div></div>
            <div><div className="tile lbl" style={{ padding: 0 }}>Renewal in</div><div style={{ marginTop: 4, fontSize: 18 }}><DaysLeft d={c.days_left} /></div></div>
            <div><div className="tile lbl" style={{ padding: 0 }}>Reminders</div><div style={{ marginTop: 6 }}><Stages c={c} /></div>
              {c.next_reminder && <div className="card-sub" style={{ marginTop: 4 }}>Next: {c.next_reminder.stage}-day on {dateIST(c.next_reminder.ts)}</div>}</div>
            <div><div className="tile lbl" style={{ padding: 0 }}>{c.kind === 'Calibration' ? 'Visits done' : 'PM visits done'}</div><div style={{ fontWeight: 700, marginTop: 4, fontSize: 18 }}>{c.visits_done} / {c.visits_per_year}</div></div>
            <div><div className="tile lbl" style={{ padding: 0 }}>Value</div><div style={{ fontWeight: 700, marginTop: 4, fontSize: 18 }}>{inr(c.value)}</div></div>
          </div>
          {c.notes && <div style={{ padding: '0 16px 14px' }} className={c.days_left < 0 ? 'tone-bad' : 'tone-warn'}><b>{c.notes}</b></div>}
        </div>
      )}

      {openT.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><div className="card-title">Open tickets</div></div>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="t">
              <tbody>
                {openT.map((t: Any) => (
                  <tr key={t.id} className="click" onClick={() => { window.location.hash = `#/ticket/${t.id}` }}>
                    <td className="mono">{t.id}</td><td><b>{t.title}</b><div className="card-sub">{dateTimeIST(t.opened_at)}</div></td>
                    <td><Priority p={t.priority} /> <TicketStatus s={t.status} /></td>
                    <td>{t.sla.assignee?.name}</td><td>Fix SLA: <SlaText c={t.sla.resolution} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid row-charts" style={{ marginTop: 0 }}>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Service History</div><div className="card-sub">PM visits, calibrations, repairs and renewals</div></div></div>
          <div className="timeline" style={{ maxHeight: 520, overflowY: 'auto' }}>
            {x.service_log.map((s: Any) => (
              <div className="tl-item" key={s.id}>
                <span className={`tl-dot ${s.kind === 'Breakdown repair' ? 'k-opened' : s.kind === 'Contract renewed' ? 'k-assigned' : 'k-resolved'}`} />
                <div>
                  <div className="tl-text"><b>{s.kind}</b> – {s.summary}</div>
                  <div className="tl-meta">{dateYIST(s.ts)} · {s.vendor_name}{s.cost ? ` · ${inr(s.cost)}` : ''}{s.ticket_id ? ` · ${s.ticket_id}` : ''}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="grid">
          <div className="card">
            <div className="card-head"><div><div className="card-title">Contract History</div><div className="card-sub">Renewed on time when signed before expiry</div></div></div>
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table className="t">
                <thead><tr><th>Contract</th><th>Period</th><th className="num">Value</th><th>Renewal</th></tr></thead>
                <tbody>
                  {x.contracts.map((k: Any) => {
                    const late = k.renewed_on ? Math.round((k.renewed_on - k.end_ts) / 86400) : null
                    return (
                      <tr key={k.id}>
                        <td className="mono">{k.id}<div className="card-sub" style={{ fontFamily: 'inherit' }}>{k.vendor_name}</div></td>
                        <td>{dateYIST(k.start_ts)} – {dateYIST(k.end_ts)}</td>
                        <td className="num">{inr(k.value)}</td>
                        <td>{k.status === 'renewed' ? (late != null && late > 0 ? <span className="badge b-red">{late} d LATE</span> : <span className="badge b-green">ON TIME</span>)
                          : k.status === 'lapsed' ? <span className="badge b-red">NOT RENEWED</span> : <span className="badge b-blue">CURRENT</span>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><div><div className="card-title">Breakdown Tickets</div><div className="card-sub">All time</div></div></div>
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table className="t">
                <tbody>
                  {x.tickets.map((t: Any) => (
                    <tr key={t.id} className="click" onClick={() => { window.location.hash = `#/ticket/${t.id}` }}>
                      <td className="mono">{t.id}<div className="card-sub">{dateIST(t.opened_at)}</div></td>
                      <td><b>{t.title}</b><div className="card-sub">{t.sla.assignee?.name}</div></td>
                      <td><TicketStatus s={t.status} /></td>
                      <td className="num">{t.downtime_h ? `${num(t.downtime_h, 1)} h` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
      {raise && <RaiseTicket assetId={a.id} onClose={() => setRaise(false)} onCreated={(t) => { setRaise(false); window.location.hash = `#/ticket/${t.id}` }} />}
      {renew && c && <RenewModal c={c} onClose={() => setRenew(false)} onDone={() => { setRenew(false); d.reload() }} />}
    </>
  )
}
