// Alerts & reminders for the outlet's own users (never RO / HO): every alert shows its owner, its state
// (Sent -> Seen "OK, I will do it" -> Done) and who it goes to next if it is ignored. In-app only; email / WhatsApp proposed.
import { shortName, shortTask } from '../workshopText'
import { useState } from 'react'
import { getJSON, postJSON, usePoll, type Any } from '../api'
import { can, useSession } from '../auth'
import { KpiCard, MoreBtn, useOpenRow } from '../components'
import { RenewModal } from '../contracts'
import { dateTimeIST, dateYIST } from '../format'
import { notifyChanged } from '../flow'
import { IAlert, IBell, ICalendar, ICheckCircle, IShield, ITicket, IWrench } from '../icons'
import { CompleteServiceModal, RepairDoneModal } from '../serviceUi'
import { PlanTaskModal } from './Planning'

const TABS: [string, string][] = [['all', 'All'], ['due', 'Due'], ['late', 'Overdue'], ['breakdown', 'Breakdowns'], ['approval', 'Pending approval'],
  ['renewal', 'AMC / calibration'], ['warranty', 'Warranty']]
const KIND_TAG: Record<string, [string, string]> = {
  due: ['Maintenance due', 'b-blue'], late: ['Overdue', 'b-red'], breakdown: ['Out of service', 'b-red'], approval: ['In review', 'b-blue'],
  renewal: ['Renewal', 'b-purple'], calibration_expired: ['Calibration expired', 'b-red'], warranty: ['Warranty', 'b-slate'],
}
const SEV_BG: Record<string, string> = { critical: 'var(--red-soft)', warning: 'var(--amber-soft)', info: 'var(--blue-soft)' }
const SEV_COLOR: Record<string, string> = { critical: 'var(--red)', warning: 'var(--amber)', info: 'var(--blue)' }

function ReminderIcon({ r }: { r: Any }) {
  const c = SEV_COLOR[r.severity] ?? 'var(--muted)'
  if (r.kind === 'renewal' || r.kind === 'calibration_expired' || r.kind === 'warranty') return <IShield color={c} />
  if (r.kind === 'breakdown') return <ITicket color={c} />
  if (r.kind === 'approval') return <ICheckCircle color={c} />
  return r.severity === 'info' ? <ICalendar color={c} /> : <IAlert color={c} />
}

const SEV_WORD: Record<string, string> = { critical: 'Critical', warning: 'Warning', info: 'Information' }
// triage groups, most urgent first (the usual alert-console order: act now, coming up, for information)
const GROUPS: [string, string, string][] = [
  ['now', 'Needs attention', 'Critical or escalated: equipment down, late or lapsed'],
  ['soon', 'Upcoming', 'Due soon or waiting for someone'],
  ['info', 'For information', 'No action needed yet'],
]
const groupOf = (r: Any) => (r.severity === 'critical' || r.escalated ? 'now' : r.severity === 'warning' ? 'soon' : 'info')
const initials = (n?: string) => (n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

/** Where the alert is in its life: Sent -> Acknowledged ("OK, I will do it") -> Work done (waiting for approval) -> Closed. */
function Lifecycle({ s }: { s: string }) {
  const at = s === 'Waiting for approval' ? 2 : s === 'Seen' ? 1 : 0
  return (
    <span className="al-life" title={s === 'Seen' ? 'Acknowledged' : s}>
      {['Sent', 'Acknowledged', 'Log service', 'Closed'].map((l, i) => <span key={l} className={i < at ? 'done' : i === at ? 'now' : ''}>{l}</span>)}
    </span>
  )
}

export default function Alerts() {
  const me = useSession()
  const rem = usePoll<Any>('/api/v1/reminders', 15000)
  const [tab, setTab] = useState('all')
  const [sev, setSev] = useState('')
  const [completing, setCompleting] = useState<Any>(null)
  const [rescheduling, setRescheduling] = useState<Any>(null)
  const [renew, setRenew] = useState<Any>(null)
  const [resolving, setResolving] = useState<Any>(null)
  const [err, setErr] = useState('')
  const items: Any[] = rem.data?.items ?? []
  const k = rem.data?.kpis
  const shown = items.filter((r) => (tab === 'all' || r.kind === tab || (tab === 'renewal' && r.kind === 'calibration_expired'))
    && (!sev || (sev === 'escalated' ? r.escalated : sev === 'unseen' ? r.state === 'Sent' : r.severity === sev)))
  const refresh = () => { rem.reload(); notifyChanged() }
  const withPlan = async (r: Any, then: (p: Any) => void) => {
    setErr('')
    try {
      const plans: Any[] = await getJSON(`/api/v1/equipment/${r.asset_id}/plans`)
      const p = plans.find((x) => x.id === r.action.plan_id)
      if (p) then(p); else setErr('That job is no longer planned.')
    } catch (e) { setErr(String((e as Error).message)) }
  }
  const seen = async (r: Any) => { await postJSON(`/api/v1/reminders/${encodeURIComponent(r.id)}/seen`); refresh() }
  const mine = (r: Any) => r.owner?.user_id === me?.id
  const [openRow, toggleRow] = useOpenRow()
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Alerts &amp; reminders</h2>
        </div>
        {can(me, 'settings.write') && <a className="btn" href="#/settings">Alert settings</a>}
      </div>
      {k && (
        <details className="alert-summary"><summary>Alert summary · {k.total} total</summary>
        <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <KpiCard icon={<IWrench />} title="Overdue maintenance" value={k.late} subs={[{ lbl: 'Due', val: k.due }, { lbl: 'To manager after', val: `${rem.data.settings.late_escalate_days} days late` }]}
            status={k.late ? { text: 'FOLLOW UP', tone: 'bad' } : { text: 'ON TIME', tone: 'good' }} link="#/planning" />
          <KpiCard icon={<ITicket />} title="Breakdowns" value={k.breakdowns} subs={[{ lbl: 'Owner', val: 'Supervisor' }, { lbl: 'Then', val: 'Workshop manager' }]}
            status={k.breakdowns ? { text: 'UNDER REPAIR', tone: 'warn' } : { text: 'NONE', tone: 'good' }} link="#/tickets" />
          <KpiCard icon={<ICheckCircle />} title="Waiting for approval" value={k.approvals} subs={[{ lbl: 'To Dealer Admin after', val: `${rem.data.settings.approval_wait_h} h` }]}
            status={k.approvals ? { text: 'TO APPROVE', tone: 'warn' } : { text: 'NONE', tone: 'good' }} link="#/approvals" />
          <KpiCard icon={<IBell />} title="Acknowledged" value={`${k.seen}/${k.total}`} subs={[{ lbl: 'Escalated', val: k.escalated }]}
            status={{ text: 'ACKNOWLEDGED', tone: 'muted' }} />
        </div></details>
      )}
      {err && <div className="tone-bad" style={{ margin: '0 0 10px', fontWeight: 600 }}>{err}</div>}
      <div className="focus-filters">
        <select aria-label="Alert type" value={tab} onChange={e => setTab(e.target.value)}>
          {TABS.map(([v, l]) => <option value={v} key={v}>{v === 'all' ? 'All alert types' : l}</option>)}
        </select>
        <select aria-label="Severity or status" value={sev} onChange={e => setSev(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(SEV_WORD).map(([v,l]) => <option key={v} value={v}>{l} ({items.filter(r => r.severity === v).length})</option>)}
          <option value="escalated">Escalated ({items.filter(r => r.escalated).length})</option>
          <option value="unseen">Unacknowledged ({items.filter(r => r.state === 'Sent').length})</option>
        </select>
        {(tab !== 'all' || sev) && <button className="btn btn-sm" onClick={() => { setTab('all'); setSev('') }}>Clear filters</button>}
      </div>
      {!rem.data ? <div className="card"><div className="loading">Loading…</div></div> : !shown.length ? <div className="card"><div className="empty">No matching alerts.</div></div> : (
        <div className="al-sections">{
          GROUPS.map(([gk, gl, gs]) => {
            const list = shown.filter((r) => groupOf(r) === gk)
            if (!list.length) return null
            return (
              <section key={gk} className={`card al-group al-g-${gk}`}>
                <div className={`al-group-head ${gk}`}><h3 title={gs}>{gl}</h3><em>{list.length}</em></div>
                {list.map((r) => {
                  const [tagTxt, tagCls] = KIND_TAG[r.kind] ?? [String(r.kind).toUpperCase(), 'b-slate']
                  const last = (r.sent ?? [])[(r.sent ?? []).length - 1]
                  const open = openRow === r.id
                  return (
                    <div className={`al-row sev-${r.severity} ${open ? 'open' : ''}`} key={r.id}>
                      <div className="al-main" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) toggleRow(r.id) }}>
                        <div className="al-ico" style={{ background: SEV_BG[r.severity] }}><ReminderIcon r={r} /></div>
                        <div className="al-text">
                          <a className="al-title" href={`#/machine/${r.asset_id}`}>{shortName(r.asset_name)}</a>
                          <div className="al-asset">{shortTask(r.title)}</div>
                        </div>
                        <div className="alert-state">
                          <span className={`badge ${tagCls}`}>{tagTxt}</span>
                          <span>{dateYIST(r.due)}</span>
                        </div>
                        <div className="al-side">
                          <div className="al-actions">
                            {r.action?.type === 'complete' && r.state !== 'Waiting for approval' &&
                              <button className="btn btn-primary" onClick={() => withPlan(r, (p) => setCompleting(p))}>Log service</button>}
                            {r.action?.type === 'renew' && can(me, 'vendors.write') && <button className="btn btn-primary" onClick={() => setRenew(r.action.contract)}>Renew contract</button>}
                            {r.action?.type === 'ticket' && r.state !== 'Waiting for approval' &&
                              <button className="btn btn-primary" onClick={() => setResolving({ id: r.action.ticket_id, title: r.title })}>Log repair</button>}
                            {(r.action?.type === 'approve' || r.state === 'Waiting for approval') && can(me, 'work.approve') && <a className="btn btn-primary" href="#/approvals">Open approvals</a>}
                            {r.state === 'Sent' && (mine(r) || can(me, 'work.approve')) && r.kind !== 'approval' &&
                              <button className="btn" onClick={() => seen(r)}>Acknowledge</button>}
                            <MoreBtn open={open} onClick={() => toggleRow(r.id)} label="Details" />
                          </div>
                        </div>
                      </div>
                      {open && (
                        <div className="al-more">
                          <b>{r.title}</b>
                          <div className="al-meta">
                            {r.location} · {SEV_WORD[r.severity]}
                            {r.escalated && <span className="badge b-red">Escalated</span>}
                            <span className="al-owner" title={r.owner?.role_label}><i>{initials(r.owner?.name)}</i>{r.owner?.name}</span>
                            {r.state === 'Seen' && <span className="badge b-blue">Acknowledged</span>}
                          </div>
                          <Lifecycle s={r.state} />
                          {r.detail && <div className="al-detail">{r.detail}</div>}
                          <div className="al-path"><span className="al-path-l">Escalation path</span>
                            {[r.escalated_from, r.owner, r.escalated ? null : r.escalates_to].filter(Boolean).map((x: Any, i: number, arr: Any[]) => (
                              <span key={i} className={`al-step ${x === r.owner ? 'now' : x === r.escalated_from ? 'past' : 'next'}`}>{x.role_label} · {x.name}{i < arr.length - 1 && <em>→</em>}</span>))}
                          </div>
                          <div className={r.escalated ? 'tone-bad' : 'card-sub'}>{r.next_step}</div>
                          {last && <div className="card-sub" title={r.sent.map((x: Any) => `${x.stage}: ${dateTimeIST(x.ts)} → ${x.to}`).join('\n')}>Last notified: {last.stage} · {dateTimeIST(last.ts)}</div>}
                          {r.seen_by && <div className="card-sub">Acknowledged by {r.seen_by}</div>}
                          <div className="row-actions">
                            {r.action?.type === 'complete' && r.state !== 'Waiting for approval' && can(me, 'plan.change') &&
                              <button className="btn btn-sm" onClick={() => withPlan(r, (p) => setRescheduling(p))}>Change date</button>}
                            {r.action?.type === 'ticket' && <a className="btn btn-sm" href={`#/ticket/${r.action.ticket_id}`}>Open ticket</a>}
                            <a className="btn btn-sm" href={`#/machine/${r.asset_id}`}>Open equipment</a>
                          </div>
                        </div>)}
                    </div>)
                })}
              </section>)
          })}
        </div>
      )}
      {completing && <CompleteServiceModal asset={{ id: completing.asset_id, name: completing.asset.name }} plan={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
      {rescheduling && <PlanTaskModal plan={rescheduling} onClose={() => setRescheduling(null)} onDone={refresh} />}
      {renew && <RenewModal c={renew} onClose={() => setRenew(null)} onDone={() => { setRenew(null); refresh() }} />}
      {resolving && <RepairDoneModal ticket={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); refresh() }} />}
    </>
  )
}
