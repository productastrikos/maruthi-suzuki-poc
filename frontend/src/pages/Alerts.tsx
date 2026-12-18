// Alerts & reminders for the outlet's own users (never RO / HO): every alert shows its owner, its state
// (Sent -> Seen "OK, I will do it" -> Done) and who it goes to next if it is ignored. In-app only; email / WhatsApp proposed.
import { useState } from 'react'
import { getJSON, postJSON, usePoll, type Any } from '../api'
import { can, useSession } from '../auth'
import { KpiCard, MoreBtn, useOpenRow } from '../components'
import { RenewModal } from '../contracts'
import { dateTimeIST, dateYIST } from '../format'
import { notifyChanged } from '../flow'
import { IAlert, IBell, ICalendar, ICheckCircle, IShield, ITicket, IWrench } from '../icons'
import { CompleteServiceModal, RepairDoneModal } from '../serviceUi'
import { StatusChip } from '../status'
import { PlanTaskModal } from './Planning'

const TABS: [string, string][] = [['all', 'All'], ['due', 'Due'], ['late', 'Late'], ['breakdown', 'Not working'], ['approval', 'Waiting for approval'],
  ['renewal', 'AMC / calibration'], ['warranty', 'Warranty']]
const KIND_TAG: Record<string, [string, string]> = {
  due: ['MAINTENANCE DUE', 'b-blue'], late: ['LATE', 'b-red'], breakdown: ['NOT WORKING', 'b-red'], approval: ['WAITING FOR APPROVAL', 'b-blue'],
  renewal: ['RENEWAL', 'b-purple'], calibration_expired: ['CALIBRATION EXPIRED', 'b-red'], warranty: ['WARRANTY', 'b-slate'],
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

function State({ s }: { s: string }) {
  return s === 'Seen' ? <StatusChip kind="ok" text="Seen: OK, I will do it" /> : s === 'Waiting for approval' ? <StatusChip kind="waiting" text="Work done: waiting for approval" />
    : <StatusChip kind="due" text="Sent" />
}

export default function Alerts() {
  const me = useSession()
  const rem = usePoll<Any>('/api/v1/reminders', 15000)
  const [tab, setTab] = useState('all')
  const [completing, setCompleting] = useState<Any>(null)
  const [rescheduling, setRescheduling] = useState<Any>(null)
  const [renew, setRenew] = useState<Any>(null)
  const [resolving, setResolving] = useState<Any>(null)
  const [err, setErr] = useState('')
  const items: Any[] = rem.data?.items ?? []
  const k = rem.data?.kpis
  const shown = items.filter((r) => tab === 'all' || r.kind === tab || (tab === 'renewal' && r.kind === 'calibration_expired'))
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
          <h2>Alerts &amp; Reminders</h2>
          <div className="sub">What needs doing at this outlet, and who owns it. Click "More" for the owner and next steps.</div>
        </div>
        {can(me, 'settings.write') && <a className="btn" href="#/settings">Trigger times</a>}
      </div>
      {k && (
        <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <KpiCard icon={<IWrench />} title="Late maintenance" value={k.late} subs={[{ lbl: 'Due', val: k.due }, { lbl: 'To manager after', val: `${rem.data.settings.late_escalate_days} days late` }]}
            status={k.late ? { text: 'FOLLOW UP', tone: 'bad' } : { text: 'ON TIME', tone: 'good' }} link="#/planning" />
          <KpiCard icon={<ITicket />} title="Machines not working" value={k.breakdowns} subs={[{ lbl: 'Owner', val: 'Supervisor' }, { lbl: 'Then', val: 'Workshop manager' }]}
            status={k.breakdowns ? { text: 'UNDER REPAIR', tone: 'warn' } : { text: 'NONE', tone: 'good' }} link="#/tickets" />
          <KpiCard icon={<ICheckCircle />} title="Waiting for approval" value={k.approvals} subs={[{ lbl: 'To Dealer Admin after', val: `${rem.data.settings.approval_wait_h} h` }]}
            status={k.approvals ? { text: 'TO APPROVE', tone: 'warn' } : { text: 'NONE', tone: 'good' }} link="#/approvals" />
          <KpiCard icon={<IBell />} title="Seen by the owner" value={`${k.seen}/${k.total}`} subs={[{ lbl: 'Escalated', val: k.escalated }]}
            status={{ text: 'OK, I WILL DO IT', tone: 'muted' }} />
        </div>
      )}
      {err && <div className="tone-bad" style={{ margin: '0 0 10px', fontWeight: 600 }}>{err}</div>}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head">
          <div className="tabs" role="tablist">
            {TABS.map(([v, l]) => (
              <button key={v} role="tab" aria-selected={tab === v} className={`tab ${tab === v ? 'active' : ''}`} onClick={() => setTab(v)}>
                {l}{v !== 'all' ? ` (${items.filter((r) => r.kind === v || (v === 'renewal' && r.kind === 'calibration_expired')).length})` : ''}</button>))}
          </div>
          
        </div>
        {!rem.data ? <div className="loading">Loading…</div> : (
          <div className="list" style={{ marginTop: 6 }}>
            {shown.map((r) => {
              const [tagTxt, tagCls] = KIND_TAG[r.kind] ?? [String(r.kind).toUpperCase(), 'b-slate']
              const last = (r.sent ?? [])[(r.sent ?? []).length - 1]
              return (
                <div className="list-item" key={r.id}>
                  <div className="li-ico" style={{ background: SEV_BG[r.severity] }}><ReminderIcon r={r} /></div>
                  <div className="li-main">
                    <div className="li-title"><a href={`#/machine/${r.asset_id}`}>{r.asset_name}</a> · {r.title}</div>
                    <div className="li-meta">
                      <span className={`badge ${tagCls}`}>{tagTxt}</span>
                      <State s={r.state} />
                      {r.escalated && <span className="tone-bad" style={{ fontWeight: 600 }}>⚠ Escalated</span>}
                      {r.action?.type === 'complete' && r.state !== 'Waiting for approval' &&
                        <button className="btn btn-sm btn-primary" onClick={() => withPlan(r, (p) => setCompleting(p))}>Work done</button>}
                      {r.action?.type === 'renew' && can(me, 'vendors.write') && <button className="btn btn-sm btn-primary" onClick={() => setRenew(r.action.contract)}>Renew contract</button>}
                      {r.action?.type === 'ticket' && r.state !== 'Waiting for approval' &&
                        <button className="btn btn-sm btn-primary" onClick={() => setResolving({ id: r.action.ticket_id, title: r.title })}>Repair done</button>}
                      {(r.action?.type === 'approve' || r.state === 'Waiting for approval') && can(me, 'work.approve') && <a className="btn btn-sm btn-primary" href="#/approvals">Open approvals</a>}
                      {r.state === 'Sent' && (mine(r) || can(me, 'work.approve')) && r.kind !== 'approval' &&
                        <button className="btn btn-sm" onClick={() => seen(r)}>👍 OK, I will do it</button>}
                      <MoreBtn open={openRow === r.id} onClick={() => toggleRow(r.id)} />
                    </div>
                    {openRow === r.id && (
                      <div className="alert-more">
                        {r.detail && <div className="li-detail">{r.detail}</div>}
                        <div className="alert-owner">
                          <span><b>Owner:</b> {r.owner?.role_label} {r.owner?.name}</span>
                          <span className={r.escalated ? 'tone-bad' : 'card-sub'}>{r.next_step}</span>
                        </div>
                        {last && <div className="card-sub" title={r.sent.map((s: Any) => `${s.stage}: ${dateTimeIST(s.ts)} → ${s.to}`).join('\n')}>{last.stage} {dateTimeIST(last.ts)}</div>}
                        <div className="row-actions">
                          {r.action?.type === 'complete' && r.state !== 'Waiting for approval' && can(me, 'plan.change') &&
                            <button className="btn btn-sm" onClick={() => withPlan(r, (p) => setRescheduling(p))}>Change date</button>}
                          {r.action?.type === 'ticket' && <a className="btn btn-sm" href={`#/ticket/${r.action.ticket_id}`}>Open ticket</a>}
                        </div>
                      </div>)}
                  </div>
                  <div className="li-time">{['due', 'late', 'renewal', 'warranty'].includes(r.kind) ? <>due<br />{dateYIST(r.due)}</> : dateYIST(r.due)}</div>
                </div>
              )
            })}
            {!shown.length && <div className="empty">No alerts here: everything is on time.</div>}
          </div>
        )}
      </div>
      {completing && <CompleteServiceModal asset={{ id: completing.asset_id, name: completing.asset.name }} plan={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
      {rescheduling && <PlanTaskModal plan={rescheduling} onClose={() => setRescheduling(null)} onDone={refresh} />}
      {renew && <RenewModal c={renew} onClose={() => setRenew(null)} onDone={() => { setRenew(null); refresh() }} />}
      {resolving && <RepairDoneModal ticket={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); refresh() }} />}
    </>
  )
}
