// Escalated items: what went past its owner inside the outlet (technician -> supervisor -> workshop manager), and what went past
// the workshop manager too. The Dealer Admin acts on them here: a job that waited past the manager can be approved or sent back,
// and any item can get a reminder to the workshop manager or a done-by date. The outlet's manager sees those notes read-only.
import { useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { notifyChanged } from '../flow'
import { dateIST, dateTimeIST } from '../format'
import { IAlert, IBell, ICalendar, ICheckCircle, IClock } from '../icons'
import { ROLE_LABEL } from '../roles'
import type { RoleKey } from '../auth'
import { Modal } from '../maint'
import { elapsed, shortName, shortTask, dueLabel } from '../workshopText'
import { ApprovalView } from './floor/ApprovalView'

const KIND: Record<string, string> = {
  approval: 'Waiting for approval', late: 'Late maintenance', due: 'Maintenance due', breakdown: 'Breakdown', renewal: 'Contract renewal',
  calibration_expired: 'Calibration expired', warranty: 'Warranty',
}
function who(o: Any) {
  if (!o) return 'Unassigned'
  const role = ROLE_LABEL[o.role as RoleKey] ?? o.role_label
  return !o.name || role === o.name ? role : `${o.name} · ${role}`
}

function timing(a: Any) {
  if (a.due_by) return `${a.overdue_vs_dealer ? 'Missed deadline' : 'Due'} · ${dateIST(a.due_by)}`
  if (a.kind === 'approval') return a.work?.waiting_h != null ? `Pending ${elapsed(a.work.waiting_h)}` : 'Pending approval'
  if (a.kind === 'late' && a.days_left != null) return dueLabel(a.days_left)
  return KIND[a.kind] || a.kind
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
      setDone(action === 'remind' ? 'Reminder sent to the workshop manager.' : `Deadline set for ${dateIST(Date.now() / 1000 + days * 86400)}.`)
      setNote('')
      notifyChanged()
      onDone()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="esc-act">
      <div className="esc-act-head">
        <div className="tabs" role="tablist">
          {a.work && <button role="tab" className={`tab ${tab === 'decide' ? 'active' : ''}`} onClick={() => setTab('decide')}>{canApprove ? 'Review work' : 'Work details'}</button>}
          <button role="tab" className={`tab ${tab === 'remind' ? 'active' : ''}`} onClick={() => setTab('remind')}>Remind manager</button>
          <button role="tab" className={`tab ${tab === 'deadline' ? 'active' : ''}`} onClick={() => setTab('deadline')}>Set deadline</button>
        </div>

      </div>
      {tab === 'decide' && a.work && (
        <div className="esc-decide">
          <ApprovalView w={a.work} reasons={reasons} base="/api/v1/escalations/approvals" onDone={() => { notifyChanged(); onDone(); onClose() }} />
        </div>)}
      {tab !== 'decide' && (
        <div className="esc-form">
          {tab === 'deadline' && (
            <div className="field"><label>Complete within</label>
              <div className="adm-btns">{[1, 2, 3, 7].map((d) => (
                <button key={d} className={`btn btn-sm ${days === d ? 'adm-on' : ''}`} onClick={() => setDays(d)}>{d === 1 ? '1 day' : `${d} days`}</button>))}
                <span className="adm-hint" style={{ alignSelf: 'center' }}>by {dateIST(Date.now() / 1000 + days * 86400)}</span></div></div>)}
          <div className="field"><label htmlFor="manager-note">Note to the workshop manager (optional)</label>
            <input id="manager-note" value={note} maxLength={300} placeholder="Add a note…"
              onChange={(e) => setNote(e.target.value)} /></div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn btn-primary btn-ico" disabled={busy} onClick={() => send(tab)}>
              {tab === 'remind' ? <><IBell size={14} /> Send reminder</> : <><ICalendar size={14} /> Set deadline</>}</button>
            {done && <span className="tone-good"><ICheckCircle size={14} /> {done}</span>}
            {err && <span className="tone-bad">{err}</span>}
          </div>
          <div className="adm-hint">The manager will see this update. It will also appear in the audit log.</div>
        </div>)}
    </div>
  )
}

function EscalationDetails({ a }: { a: Any }) {
  return <div className="case-details">
    <dl className="case-facts">
      <dt>Issue</dt><dd>{a.title}</dd>
      {a.detail && <><dt>Details</dt><dd>{a.detail}</dd></>}
      <dt>Assigned to</dt><dd>{who(a.owner)}</dd>
      {a.escalated_from && <><dt>Escalated by</dt><dd>{who(a.escalated_from)}</dd></>}
      <dt>Reason</dt><dd>{a.trigger}</dd>
      {a.due_by && <><dt>Deadline</dt><dd>{dateTimeIST(a.due_by)}</dd></>}
    </dl>
    {!!a.actions?.length && <div className="esc-history">
      <b>Updates</b>
      {a.actions.map((x: Any, i: number) => (
        <div key={i}><span className="adm-hint">{dateTimeIST(x.at)}</span> · {x.user_name} · {x.action === 'deadline' ? `Deadline set for ${dateIST(x.due_by)}` : 'Reminder sent'}{x.note && ` · “${x.note}”`}</div>))}
    </div>}
  </div>
}

export function EscalationsPanel({ compact }: { compact?: boolean }) {
  const me = useSession()
  const e = usePoll<Any>('/api/v1/escalations', 30000)
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('id'))
  const items: Any[] = e.data?.items ?? []
  const dealer = me?.role === 'dealer_admin'
  const shown = compact ? items.slice(0, 3) : items
  const current = items.find(a => a.id === open)
  const canAct = dealer && !!current?.can?.length
  const close = () => setOpen(null)
  return (
    <section className={`card case-list ${compact ? 'case-preview' : ''}`}>
      <div className="case-heading">
        <div>
          {compact && <h3>Escalated items</h3>}
          <span>{e.data?.outlet}</span>
        </div>
        {compact ? <a href="#/escalations">View all ({items.length}) →</a> :
          dealer && e.data?.with_you > 0 && <span className="focus-status ft-sky">{e.data.with_you} for you</span>}
      </div>
      {!e.data ? <div className="loading">Loading…</div> : !items.length ? <div className="empty">No escalated items</div> :
        shown.map(a => {
          const review = dealer && a.can?.includes('approve')
          const urgent = a.with_you || a.overdue_vs_dealer
          const Icon = urgent ? IAlert : IClock
          return <button type="button" className={`case-row ${urgent ? 'ft-red' : 'ft-sky'}`} key={a.id}
            onClick={() => setOpen(a.id)} aria-haspopup="dialog">
            <i><Icon size={17} /></i>
            <span className="focus-item">
              <b>{shortName(a.asset_name)}</b>
              <small>{shortTask(a.title)}</small>
            </span>
            {(!compact || a.overdue_vs_dealer) && <span className="case-time">{timing(a)}</span>}
            {!compact && <span className="case-owner">{a.with_you ? 'You' : a.owner?.name || who(a.owner)}</span>}
            <span className={review ? 'btn btn-primary btn-sm' : 'case-link'}>
              {review ? 'Review' : dealer && a.can?.length ? 'Follow up' : 'Details'} →
            </span>
          </button>
        })}
      {current && <Modal title={shortName(current.asset_name)} sub={shortTask(current.title)} onClose={close} wide={!!current.work}>
        {canAct ? <>
          <ActPanel key={current.id} a={current} reasons={e.data.reasons ?? []} onDone={e.reload} onClose={close} />
          <details className="case-history"><summary>Escalation details &amp; updates ({current.actions?.length ?? 0})</summary>
            <EscalationDetails a={current} />
          </details>
        </> : <EscalationDetails a={current} />}
      </Modal>}
    </section>
  )
}

export default function Escalations() {
  return <>
    <div className="page-head"><h2>Escalated items</h2></div>
    <EscalationsPanel />
  </>
}
