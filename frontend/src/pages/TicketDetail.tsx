import { useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { SHOW_IOT } from '../config'
import { clock, dateIST, dateTimeIST, inr, num } from '../format'
import { IBack, IMsg, ISpark } from '../icons'
import { ContactVendor, Impact, Priority, SlaText, TicketStatus } from '../maint'
import { shortName, shortTask } from '../workshopText'
import { ProofChips, RepairDoneModal } from '../serviceUi'

function SlaRow({ label, c, hours }: { label: string; c: Any; hours?: number }) {
  if (!c || c.state === 'unassigned') return null
  const now = Date.now() / 1000
  const total = (hours || 1) * 3600
  const used = c.done ? c.done - (c.due - total) : now - (c.due - total)
  const pct = Math.min(100, Math.max(0, (used / total) * 100))
  const color = c.state === 'met' ? 'var(--green)' : c.state === 'breached' || c.state === 'overdue' ? 'var(--red)' : pct > 75 ? 'var(--amber)' : 'var(--blue)'
  return (
    <div style={{ padding: '0 16px 12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
        <span><b>{label}</b> <span className="tone-muted">({hours} h)</span></span>
        <SlaText c={c} />
      </div>
      <div className="sla-bar"><i style={{ width: `${pct}%`, background: color }} /></div>
      <div className="card-sub" style={{ marginTop: 3 }}>Due {dateTimeIST(c.due)}{c.done ? ` · done ${dateTimeIST(c.done)}` : ''}</div>
    </div>
  )
}

export default function TicketDetail({ ticketId }: { ticketId: string }) {
  const d = usePoll<Any>(`/api/v1/tickets/${ticketId}`, 4000)
  const [contact, setContact] = useState(false)
  const [resolve, setResolve] = useState<string | null>(null)
  const [assignee, setAssignee] = useState('')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const t = d.data
  if (!t) return <div className="loading">Loading {ticketId}…</div>

  const act = async (url: string, body: Any = {}) => {
    setBusy(true)
    try { await postJSON(url, body); await d.reload() } finally { setBusy(false) }
  }
  const setStatus = (status: string, extra: Any = {}) => act(`/api/v1/tickets/${t.id}/status`, { status, ...extra })
  const open = !['resolved', 'closed'].includes(t.status)      // waiting_approval is still open work until approved
  const since = (t.resolved_at || t.closed_at || Date.now() / 1000) - t.opened_at
  const c = t.contract
  const ev: Any[] = t.events ?? []
  const firstOf = (kinds: string[]) => ev.find((e) => kinds.includes(e.kind))?.ts
  const steps: [string, number | null | undefined][] = [
    ['Reported', t.opened_at],
    ['Seen', t.responded_at ?? firstOf(['in_progress', 'assigned'])],
    ['Fixed', t.resolved_at ?? firstOf(['waiting_approval', 'resolved'])],
    ['Approved', t.closed_at ?? (t.status === 'closed' ? firstOf(['closed']) : null)],
  ]

  return (
    <div className="repair-page">
      <div className="repair-nav">
        <a href="#/tickets"><IBack size={15} /> Breakdown tickets</a>
        <span>{t.id}</span>
      </div>
      <section className="card repair-head">
        <div className="repair-title">
          <div>
            <h2>{shortTask(t.title)}</h2>
            <div className="repair-location">
              {t.asset.kind === 'lift' ? <a href={SHOW_IOT ? `#/lift/${t.asset_id}` : '#/monitoring'}><b>{shortName(t.asset.name)}</b></a> : <b>{shortName(t.asset.name)}</b>} · {t.asset.location}
            </div>
          </div>
          <div className="repair-state">
            <TicketStatus s={t.status} />
            {open && t.status !== 'waiting_approval' && <Impact i={t.impact} />}
            {t.escalated_at && open && <span className="badge b-purple">Escalated</span>}
          </div>
        </div>
        <div className="repair-controls">
          <div className="repair-owner">
            <span>Assigned to</span>
            <b>{t.sla.assignee?.name ?? 'Unassigned'}</b>
          </div>
          {t.status !== 'closed' && <>
            <details className="repair-assign">
              <summary>{t.sla.assignee ? 'Reassign' : 'Assign'}</summary>
              <div>
                <select className="role-select" aria-label="Choose assignee" value={assignee} onChange={e => setAssignee(e.target.value)}>
                  <option value="">Choose assignee…</option>
                  <optgroup label="In-house">{t.assignee_options.filter((o: Any) => o.type === 'in_house').map((o: Any) => <option key={o.id} value={o.id}>{o.name} – {o.detail}</option>)}</optgroup>
                  <optgroup label="Vendors">{t.assignee_options.filter((o: Any) => o.type === 'vendor').map((o: Any) => <option key={o.id} value={o.id}>{o.name}{o.recommended ? ' ★ AMC' : ''}</option>)}</optgroup>
                </select>
                <button className="btn" disabled={!assignee || busy} onClick={() => { act(`/api/v1/tickets/${t.id}/assign`, { assignee_id: assignee }); setAssignee('') }}>Assign</button>
              </div>
            </details>
            <button className="btn" onClick={() => setContact(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IMsg size={14} /> Contact {t.vendor ? 'vendor' : 'assignee'}</button>
            <div className="repair-progress">
              {['open', 'assigned'].includes(t.status) && <button className="btn" disabled={busy} onClick={() => setStatus('in_progress')}>Mark on site</button>}
              {['assigned', 'in_progress'].includes(t.status) && <button className="btn" disabled={busy} onClick={() => setStatus('waiting_parts', { note: 'spares ordered' })}>Waiting for parts</button>}
              {t.status === 'waiting_parts' && <button className="btn" disabled={busy} onClick={() => setStatus('in_progress', { note: 'parts received' })}>Parts received</button>}
              {open && t.status !== 'waiting_approval' && <button className="btn btn-primary" disabled={busy} onClick={() => setResolve('resolved')}>Log repair</button>}
              {t.status === 'waiting_approval' && <a className="btn btn-primary" href="#/approvals">Open approvals</a>}
            </div>
          </>}
        </div>
      </section>

      <div className="grid row-ticket">
        <div className="grid repair-stack">
          <section className="card repair-issue">
            <h3>Repair details</h3>
            <div className="kv">
              <span className="k">Reported issue</span><span>{t.description || t.title}</span>
              <span className="k">Root cause</span><span>{t.root_cause || <span className="tone-muted">Not yet identified</span>}</span>
              {t.action_taken && <><span className="k">Action taken</span><span>{t.action_taken}</span></>}
              {t.parts?.length > 0 && <><span className="k">Parts</span><span>{t.parts.join(' · ')}</span></>}
              {t.cost != null && <><span className="k">Repair cost</span><span>{t.cost ? inr(t.cost) : 'Nil (covered)'}</span></>}
            </div>
            <details className="repair-fold">
              <summary>Report &amp; equipment details</summary>
              <div className="kv">
                <span className="k">Breakdown</span><span>{t.title}</span>
                <span className="k">Priority</span><span><Priority p={t.priority} /> <Impact i={t.impact} /></span>
                <span className="k">Reported by</span><span>{t.reported_by} · {dateTimeIST(t.opened_at)}</span>
              <span className="k">Reported via</span><span>{t.source} · {t.category}</span>
              <span className="k">Equipment ID</span><span>{t.asset.asset_tag || t.asset_id}{t.asset.serial && <span className="card-sub"> · S/N {t.asset.serial}</span>}</span>
              </div>
            </details>
            {t.evidence?.length > 0 && (
              <details className="repair-fold">
                <summary>Lift readings ({t.evidence.length})</summary>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.7 }}>{t.evidence.map((e: string, i: number) => <li key={i}>{e}</li>)}</ul>
                {t.first_warning_at && (
                  <div className="warned"><ISpark color="var(--purple)" />
                    <span><b style={{ color: 'var(--purple)' }}>Early warning on {dateIST(t.first_warning_at)}</b> – {Math.round((t.opened_at - t.first_warning_at) / 86400)} days before the breakdown.</span></div>
                )}
              </details>
            )}
            <details className="repair-fold">
              <summary>Documents ({t.proofs?.length ?? 0})</summary>
            <div style={{ padding: '10px 16px 14px' }}>
              {t.proofs?.length ? <ProofChips proofs={t.proofs} />
                : <span className="tone-muted">{open ? 'The bill or photos are added when the repair is sent for approval.' : 'No documents attached.'}</span>}
            </div>
            </details>
          </section>
          <details className="card repair-log">
            <summary>Activity &amp; updates ({ev.length})</summary>
            <ol className="tk-steps">
              {steps.map(([label, ts], i) => (
                <li key={label} className={ts ? 'done' : i === steps.findIndex(([, x]) => !x) ? 'now' : ''}>
                  <b>{label}</b><span>{ts ? dateTimeIST(ts) : t.status === 'waiting_approval' && label === 'Approved' ? 'Waiting for approval' : '–'}</span>
                </li>))}
            </ol>
            <div className="timeline">
              {t.events.map((e: Any) => (
                <div className="tl-item" key={e.id}>
                  <span className={`tl-dot k-${e.kind}`} />
                  <div><div className="tl-text">{e.text}</div><div className="tl-meta">{dateTimeIST(e.ts)}{e.actor ? ` · ${e.actor}` : ''}</div></div>
                </div>
              ))}
            </div>
            {t.status !== 'closed' && (
              <div style={{ display: 'flex', gap: 8, padding: '0 16px 16px' }}>
                <input className="btn" style={{ flex: 1, fontWeight: 400, textAlign: 'left' }} placeholder="Add an update…" value={comment} onChange={(e) => setComment(e.target.value)} />
                <button className="btn" disabled={!comment || busy} onClick={() => { act(`/api/v1/tickets/${t.id}/comment`, { text: comment }); setComment('') }}>Post</button>
              </div>
            )}
          </details>
        </div>
        <div className="grid repair-stack">
          <section className="card repair-target">
            <h3>Service targets</h3>
            {t.impact === 'down' && <div className="repair-time">
              <div><span>{open ? 'Downtime' : 'Total downtime'}</span><b>{num(t.downtime_h, 1)} working h</b></div>
              <details><summary>Time &amp; cost</summary>
                <div>Elapsed time · {clock(since)}</div>
                {!!t.downtime_cost && <div>Bay time cost · {inr(t.downtime_cost)}</div>}
              </details>
            </div>}
            {!t.sla.assignee && <div className="repair-time">No assignee yet</div>}
            <SlaRow label="Response" c={t.sla.response} hours={t.sla.response_sla_h} />
            <SlaRow label="Resolution" c={t.sla.resolution} hours={t.sla.resolution_sla_h} />
          </section>
          <details className="card repair-cover">
            <summary>Assignment &amp; contract</summary>
          {t.vendor ? (
            <div className="vendor-card">
              <div className="card-title">{t.vendor.name}</div>
              <div className="card-sub">{t.vendor.category} · {t.vendor.engagement}</div>
              <div className="kv" style={{ padding: 0, gridTemplateColumns: '100px 1fr' }}>
                <span className="k">Contact</span><span><b>{t.vendor.contact}</b> · {t.vendor.role}</span>
                <span className="k">Phone</span><span className="mono">{t.vendor.phone}</span>
                <span className="k">Escalation</span><span>{t.vendor.escalation}</span>
              </div>
              <button className="btn" onClick={() => setContact(true)}>Contact vendor</button>
            </div>
          ) : t.sla.assignee && (
            <div className="vendor-card">
              <div className="card-title">{t.sla.assignee.name}</div>
              <div className="card-sub">{t.sla.assignee.detail} · in-house</div>
            </div>
          )}
            <div style={{ padding: '8px 16px 14px', fontSize: 12.5 }}>
              {c ? (
                <>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <b className="mono">{c.id}</b>
                    {c.status === 'active' ? <span className="badge b-green">ACTIVE</span> : <span className="badge b-red">LAPSED</span>}
                  </div>
                  <div className="card-sub" style={{ marginTop: 4 }}>{c.kind} with {c.vendor?.name} · valid till {dateIST(c.end_ts)}</div>
                  <div style={{ marginTop: 6 }}>{c.coverage}</div>
                  {c.covers_assignee ? <div className="tone-good" style={{ marginTop: 6, fontWeight: 600 }}>✔ Labour covered under AMC</div>
                    : c.status === 'active' ? <div className="tone-warn" style={{ marginTop: 6, fontWeight: 600 }}>Assignee is not the AMC vendor – visit chargeable</div> : null}
                </>
              ) : <span className="tone-warn">No AMC on this asset – vendor visits are chargeable.</span>}
            </div>
          </details>
        </div>
      </div>
      {contact && <ContactVendor ticket={t} onClose={() => setContact(false)} onDone={() => { setContact(false); d.reload() }} />}
      {resolve && <RepairDoneModal ticket={t} onClose={() => setResolve(null)} onDone={() => { setResolve(null); d.reload() }} />}
    </div>
  )
}
