import { useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { SHOW_IOT } from '../config'
import { clock, dateIST, dateTimeIST, inr, num } from '../format'
import { IBack, IMsg, ISpark } from '../icons'
import { ContactVendor, Impact, Priority, SlaText, TicketStatus } from '../maint'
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
    <>
      <div style={{ marginBottom: 10 }}><a href="#/tickets" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><IBack size={14} /> Breakdown Tickets</a></div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head" style={{ paddingBottom: 12 }}>
          <div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge b-slate mono">{t.id}</span>
              <TicketStatus s={t.status} /><Priority p={t.priority} /><Impact i={t.impact} />
              {t.escalated_at && open && <span className="badge b-purple">ESCALATED</span>}
              <span className="badge b-blue">{t.source.toUpperCase()}</span>
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 8 }}>{t.title}</div>
            <div className="card-sub" style={{ fontSize: 12.5 }}>
              {t.asset.kind === 'lift' ? <a href={SHOW_IOT ? `#/lift/${t.asset_id}` : '#/monitoring'}><b>{t.asset.name}</b></a> : <b>{t.asset.name}</b>} · {t.asset.location} · {t.asset.asset_tag} · S/N {t.asset.serial}
            </div>
            <div className="card-sub">Opened {dateTimeIST(t.opened_at)} by {t.reported_by} · Category {t.category}</div>
            <ol className="tk-steps">
              {steps.map(([label, ts], i) => (
                <li key={label} className={ts ? 'done' : i === steps.findIndex(([, x]) => !x) ? 'now' : ''}>
                  <b>{label}</b><span>{ts ? dateTimeIST(ts) : t.status === 'waiting_approval' && label === 'Approved' ? 'Waiting for approval' : '–'}</span>
                </li>))}
            </ol>
          </div>
          {t.impact === 'down' && (
            <div style={{ textAlign: 'right' }}>
              <div className="stat-lbl" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)' }}>{open ? 'DOWNTIME CLOCK' : 'TOTAL DOWNTIME'}</div>
              <div style={{ fontSize: 24, fontWeight: 800 }} className={open ? 'tone-bad' : ''}>{clock(since)}</div>
              <div className="card-sub">{num(t.downtime_h, 1)} working h{t.downtime_cost ? ` · ${inr(t.downtime_cost)} bay time` : ''}</div>
            </div>
          )}
        </div>
        {t.status !== 'closed' && (
          <div className="actions">
            <select className="btn" value={assignee} onChange={(e) => setAssignee(e.target.value)} style={{ fontWeight: 500 }}>
              <option value="">{t.sla.assignee ? `Re-assign (now: ${t.sla.assignee.name})` : 'Assign to…'}</option>
              <optgroup label="In-house">{t.assignee_options.filter((o: Any) => o.type === 'in_house').map((o: Any) => <option key={o.id} value={o.id}>{o.name} – {o.detail}</option>)}</optgroup>
              <optgroup label="Vendors">{t.assignee_options.filter((o: Any) => o.type === 'vendor').map((o: Any) => <option key={o.id} value={o.id}>{o.name}{o.recommended ? ' ★ AMC' : ''}</option>)}</optgroup>
            </select>
            <button className="btn" disabled={!assignee || busy} onClick={() => { act(`/api/v1/tickets/${t.id}/assign`, { assignee_id: assignee }); setAssignee('') }}>Assign</button>
            <button className="btn" onClick={() => setContact(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IMsg size={14} /> Contact {t.vendor ? 'vendor' : 'assignee'}</button>
            <span style={{ flex: 1 }} />
            {['open', 'assigned'].includes(t.status) && <button className="btn" disabled={busy} onClick={() => setStatus('in_progress')}>Mark on site</button>}
            {['assigned', 'in_progress'].includes(t.status) && <button className="btn" disabled={busy} onClick={() => setStatus('waiting_parts', { note: 'spares ordered' })}>Waiting for parts</button>}
            {t.status === 'waiting_parts' && <button className="btn" disabled={busy} onClick={() => setStatus('in_progress', { note: 'parts received' })}>Parts received</button>}
            {open && t.status !== 'waiting_approval' && <button className="btn btn-primary" disabled={busy} onClick={() => setResolve('resolved')}>Repair done: send for approval</button>}
            {t.status === 'waiting_approval' && <a className="btn btn-primary" href="#/approvals">Waiting for approval: open Approvals</a>}
          </div>
        )}
      </div>

      <div className="grid row-ticket">
        <div className="grid">
          <div className="card">
            <div className="card-head"><div className="card-title">Details</div></div>
            <div className="kv">
              {t.description && <><span className="k">Reported issue</span><span>{t.description}</span></>}
              <span className="k">Root cause</span><span>{t.root_cause || <span className="tone-muted">Not yet identified</span>}</span>
              {t.action_taken && <><span className="k">Action taken</span><span>{t.action_taken}</span></>}
              {t.parts?.length > 0 && <><span className="k">Parts</span><span>{t.parts.join(' · ')}</span></>}
              {t.cost != null && <><span className="k">Repair cost</span><span>{t.cost ? inr(t.cost) : 'Nil (covered)'}</span></>}
            </div>
            {t.evidence?.length > 0 && (
              <div style={{ padding: '0 16px 14px' }}>
                <div className="stat-lbl" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)', letterSpacing: '0.05em' }}>LIFT MONITORING DATA</div>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.7 }}>{t.evidence.map((e: string, i: number) => <li key={i}>{e}</li>)}</ul>
                {t.first_warning_at && (
                  <div className="warned"><ISpark color="var(--purple)" />
                    <span><b style={{ color: 'var(--purple)' }}>Early warning on {dateIST(t.first_warning_at)}</b> – {Math.round((t.opened_at - t.first_warning_at) / 86400)} days before the breakdown.</span></div>
                )}
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-head"><div><div className="card-title">Documents</div><div className="card-sub">Invoice, challan, maintenance report or photos of this repair (optional)</div></div></div>
            <div style={{ padding: '10px 16px 14px' }}>
              {t.proofs?.length ? <ProofChips proofs={t.proofs} />
                : <span className="tone-muted">{open ? 'The bill or photos are added when the repair is sent for approval.' : 'No documents attached.'}</span>}
            </div>
          </div>
          <div className="card">
            <div className="card-head"><div><div className="card-title">Activity</div><div className="card-sub">Every action is time-stamped for SLA and audit</div></div></div>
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
          </div>
        </div>

        <div className="grid">
          <div className="card">
            <div className="card-head" style={{ paddingBottom: 10 }}><div><div className="card-title">SLA</div><div className="card-sub">{t.sla.assignee ? `${t.sla.assignee.name} · ${t.sla.assignee.type === 'vendor' ? 'vendor contract' : 'in-house target'}` : 'Not assigned'}</div></div></div>
            <SlaRow label="Response" c={t.sla.response} hours={t.sla.response_sla_h} />
            <SlaRow label="Resolution" c={t.sla.resolution} hours={t.sla.resolution_sla_h} />
          </div>
          {t.vendor ? (
            <div className="card vendor-card">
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
            <div className="card vendor-card">
              <div className="card-title">{t.sla.assignee.name}</div>
              <div className="card-sub">{t.sla.assignee.detail} · in-house</div>
            </div>
          )}
          <div className="card">
            <div className="card-head"><div><div className="card-title">Contract cover</div></div></div>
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
          </div>
        </div>
      </div>

      {contact && <ContactVendor ticket={t} onClose={() => setContact(false)} onDone={() => { setContact(false); d.reload() }} />}
      {resolve && <RepairDoneModal ticket={t} onClose={() => setResolve(null)} onDone={() => { setResolve(null); d.reload() }} />}
    </>
  )
}
