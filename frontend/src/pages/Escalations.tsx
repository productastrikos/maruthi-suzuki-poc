// Escalated items: what went past its owner inside the outlet (technician -> supervisor -> workshop manager), and what went past
// the workshop manager too. The Dealer Admin acts on them here: a job that waited past the manager can be approved or sent back,
// and any item can get a reminder to the workshop manager or a done-by date. The outlet's manager sees those notes read-only.
import { useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { notifyChanged } from '../flow'
import { dateIST, dateTimeIST } from '../format'
import { IAlert, IBell, ICalendar, ICheckCircle, IClock, IX } from '../icons'
import { ROLE_LABEL } from '../roles'
import type { RoleKey } from '../auth'
import { ApprovalView } from './floor/ApprovalView'

const KIND: Record<string, string> = {
  approval: 'Waiting for approval', late: 'Late maintenance', due: 'Maintenance due', breakdown: 'Breakdown', renewal: 'Contract renewal',
  calibration_expired: 'Calibration expired', warranty: 'Warranty',
}
const who = (o: Any) => (o ? `${ROLE_LABEL[o.role as RoleKey] ?? o.role_label} · ${o.name}` : '–')

function lastNote(a: Any) {
  const x = a.actions?.[0]
  if (!x) return null
  const what = x.action === 'deadline' ? `Done by ${dateIST(x.due_by)}` : 'Reminder sent'
  return <span className={`esc-note ${a.overdue_vs_dealer ? 'late' : ''}`} title={`${x.user_name} · ${dateTimeIST(x.at)}`}>
    {x.action === 'deadline' ? <ICalendar size={12} /> : <IBell size={12} />} {what}{x.note ? ` · “${x.note}”` : ''}</span>
}

/** What the Dealer Admin can do with one escalated item. */
function ActPanel({ a, reasons, onDone, onClose }: { a: Any; reasons: string[]; onDone: () => void; onClose: () => void }) {
  const canApprove = a.can.includes('approve')
  const [tab, setTab] = useState<'decide' | 'remind' | 'deadline'>(canApprove ? 'decide' : 'remind')
  const [note, setNote] = useState('')
  const [days, setDays] = useState(2)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  const send = async (action: 'remind' | 'deadline') => {
    setBusy(true); setErr('')
    try {
      await postJSON('/api/v1/escalations/action', { alert_id: a.id, action, note, days })
      setDone(action === 'remind' ? 'Reminder sent to the workshop manager.' : `Done-by date set: ${dateIST(Date.now() / 1000 + days * 86400)}.`)
      setNote('')
      notifyChanged()
      onDone()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="esc-act">
      <div className="esc-act-head">
        <div className="tabs" role="tablist">
          {a.work && <button role="tab" className={`tab ${tab === 'decide' ? 'active' : ''}`} onClick={() => setTab('decide')}>{canApprove ? 'Approve or send back' : 'The job'}</button>}
          <button role="tab" className={`tab ${tab === 'remind' ? 'active' : ''}`} onClick={() => setTab('remind')}>Remind manager</button>
          <button role="tab" className={`tab ${tab === 'deadline' ? 'active' : ''}`} onClick={() => setTab('deadline')}>Set done-by date</button>
        </div>
        <button className="btn btn-sm btn-ico" onClick={onClose} aria-label="Close"><IX size={12} /></button>
      </div>
      {tab === 'decide' && a.work && (
        <div className="esc-decide">
          <ApprovalView w={a.work} reasons={reasons} base="/api/v1/escalations/approvals" onDone={() => { notifyChanged(); onDone(); onClose() }} />
        </div>)}
      {tab !== 'decide' && (
        <div className="esc-form">
          {tab === 'deadline' && (
            <div className="field"><label>Must be done within</label>
              <div className="adm-btns">{[1, 2, 3, 7].map((d) => (
                <button key={d} className={`btn btn-sm ${days === d ? 'adm-on' : ''}`} onClick={() => setDays(d)}>{d === 1 ? '1 day' : `${d} days`}</button>))}
                <span className="adm-hint" style={{ alignSelf: 'center' }}>by {dateIST(Date.now() / 1000 + days * 86400)}</span></div></div>)}
          <div className="field"><label>Note to {a.owner?.role === 'dealer_admin' ? 'the workshop manager' : who(a.owner)} (optional)</label>
            <input value={note} maxLength={300} placeholder={tab === 'remind' ? 'For example: please close this today and confirm' : 'For example: the AMC vendor must visit by then'}
              onChange={(e) => setNote(e.target.value)} /></div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn btn-primary btn-ico" disabled={busy} onClick={() => send(tab)}>
              {tab === 'remind' ? <><IBell size={14} /> Send reminder</> : <><ICalendar size={14} /> Set done-by date</>}</button>
            {done && <span className="tone-good"><ICheckCircle size={14} /> {done}</span>}
            {err && <span className="tone-bad">{err}</span>}
          </div>
          <div className="adm-hint">Recorded with your name and time, shown to the outlet's workshop manager on this item, and kept in the audit log.</div>
        </div>)}
      {a.actions?.length > 0 && (
        <div className="esc-history">
          <b>What was done</b>
          {a.actions.map((x: Any, i: number) => (
            <div key={i}><span className="adm-hint">{dateTimeIST(x.at)}</span> {x.user_name}: {x.action === 'deadline' ? `done by ${dateIST(x.due_by)}` : 'reminded the manager'}{x.note ? ` · “${x.note}”` : ''}</div>))}
        </div>)}
    </div>
  )
}

export function EscalationsPanel({ compact }: { compact?: boolean }) {
  const me = useSession()
  const e = usePoll<Any>('/api/v1/escalations', 30000)
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('id'))
  const items: Any[] = e.data?.items ?? []
  const dealer = me?.role === 'dealer_admin'
  const shown = compact ? items.slice(0, 4) : items
  return (
    <div className="card">
      <div className="card-head">
        <div><div className="card-title">Escalated items · {e.data?.outlet ?? 'pilot outlet'}{dealer && e.data?.with_you ? <span className="badge b-red" style={{ marginLeft: 8 }}>{e.data.with_you} WITH YOU</span> : null}</div>
          <div className="card-sub">{dealer ? 'Items that went past the workshop manager reach you. Approve or send back jobs that waited too long, remind the manager or set a done-by date.'
            : 'Escalation stays inside the outlet first (supervisor, then workshop manager); notes from the Dealer Admin show here'}</div></div>
        {compact && <a className="btn btn-sm" href="#/escalations">See all {items.length > 4 ? `(${items.length})` : ''}</a>}
      </div>
      {!e.data ? <div className="loading">Loading…</div> : !items.length ? <div className="empty">Nothing escalated.</div> : (
        <div className="esc-list">
          {shown.map((a) => (
            <div key={a.id} className={`esc-row ${a.with_you ? 'mine' : ''} ${open === a.id ? 'open' : ''}`}>
              <div className="esc-main">
                <span className="esc-ico">{a.owner?.role === 'dealer_admin' ? <IAlert size={17} color="var(--red)" /> : <IClock size={17} color="var(--amber)" />}</span>
                <div className="esc-text">
                  <div className="esc-title"><b>{a.title}</b>{a.with_you && <span className="badge b-red">WITH YOU</span>}</div>
                  <div className="card-sub">{KIND[a.kind] ?? a.kind} · {a.asset_name}{a.detail ? ` · ${a.detail}` : ''}</div>
                  <div className="esc-meta">
                    <span>Now with <b>{who(a.owner)}</b></span>
                    {a.escalated_from && <span>from {who(a.escalated_from)}</span>}
                    <span>Why: {a.trigger}</span>
                    {lastNote(a)}
                  </div>
                </div>
                {dealer && a.can?.length > 0 && (
                  open === a.id ? null : <button className={`btn btn-sm ${a.can.includes('approve') ? 'btn-primary' : ''}`} onClick={() => setOpen(a.id)}>
                    {a.can.includes('approve') ? 'Review & decide' : 'Act'}</button>)}
              </div>
              {dealer && open === a.id && <ActPanel a={a} reasons={e.data.reasons ?? []} onDone={e.reload} onClose={() => setOpen(null)} />}
            </div>))}
        </div>)}
    </div>
  )
}

export default function Escalations() {
  const me = useSession()
  return (
    <>
      <div className="page-head"><div><h2>Escalated items</h2>
        <div className="sub">{me?.role === 'dealer_admin' ? 'Work that waited too long with its owner in your outlets, and what you can do about it'
          : 'Work that waited too long with its owner in your outlet'}</div></div></div>
      <EscalationsPanel />
    </>
  )
}
