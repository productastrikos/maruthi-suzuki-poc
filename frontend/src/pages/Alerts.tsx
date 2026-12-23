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

const SEV_WORD: Record<string, string> = { critical: 'Critical', warning: 'Warning', info: 'Information' }
// triage groups, most urgent first (the usual alert-console order: act now, coming up, for information)
const GROUPS: [string, string, string][] = [
  ['now', 'Act now', 'Critical or escalated: machine down, late or lapsed'],
  ['soon', 'Coming up', 'Due soon or waiting for someone'],
  ['info', 'For information', 'No action needed yet'],
]
const groupOf = (r: Any) => (r.severity === 'critical' || r.escalated ? 'now' : r.severity === 'warning' ? 'soon' : 'info')
const initials = (n?: string) => (n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

/** Where the alert is in its life: Sent -> Acknowledged ("OK, I will do it") -> Work done (waiting for approval) -> Closed. */
function Lifecycle({ s }: { s: string }) {
  const at = s === 'Waiting for approval' ? 2 : s === 'Seen' ? 1 : 0
  return (
    <span className="al-life" title={s === 'Seen' ? 'The owner said: OK, I will do it' : s}>
      {['Sent', 'Acknowledged', 'Work done', 'Closed'].map((l, i) => <span key={l} className={i < at ? 'done' : i === at ? 'now' : ''}>{l}</span>)}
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
          <h2>Alerts &amp; Reminders</h2>
          <div className="sub">What needs doing at this outlet, most urgent first, with who owns each alert and where it goes if nobody acts.</div>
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
      <div className="card al-console" style={{ marginBottom: 14 }}>
        <div className="al-bar">
          <div className="al-sev">
            {(['critical', 'warning', 'info'] as const).map((sv) => {
              const n = items.filter((r) => r.severity === sv).length
              return <button key={sv} className={`al-sev-btn ${sv} ${sev === sv ? 'on' : ''}`} onClick={() => setSev(sev === sv ? '' : sv)} aria-pressed={sev === sv}>
                <b>{n}</b><span>{SEV_WORD[sv]}</span></button>
            })}
            <button className={`al-sev-btn esc ${sev === 'escalated' ? 'on' : ''}`} onClick={() => setSev(sev === 'escalated' ? '' : 'escalated')} aria-pressed={sev === 'escalated'}>
              <b>{items.filter((r) => r.escalated).length}</b><span>Escalated</span></button>
            <button className={`al-sev-btn unack ${sev === 'unseen' ? 'on' : ''}`} onClick={() => setSev(sev === 'unseen' ? '' : 'unseen')} aria-pressed={sev === 'unseen'}>
              <b>{items.filter((r) => r.state === 'Sent').length}</b><span>Not acknowledged</span></button>
          </div>
          <div className="tabs" role="tablist">
            {TABS.map(([v, l]) => (
              <button key={v} role="tab" aria-selected={tab === v} className={`tab ${tab === v ? 'active' : ''}`} onClick={() => setTab(v)}>
                {l}{v !== 'all' ? ` (${items.filter((r) => r.kind === v || (v === 'renewal' && r.kind === 'calibration_expired')).length})` : ''}</button>))}
          </div>
        </div>
      </div>
      {!rem.data ? <div className="card"><div className="loading">Loading…</div></div> : !shown.length ? <div className="card"><div className="empty">No alerts here: everything is on time.</div></div> : (
        <div className="al-sections">{
          GROUPS.map(([gk, gl, gs]) => {
            const list = shown.filter((r) => groupOf(r) === gk)
            if (!list.length) return null
            return (
              <section key={gk} className={`card al-group al-g-${gk}`}>
                <div className={`al-group-head ${gk}`}><div><h3>{gl}</h3><span>{gs}</span></div><em>{list.length}</em></div>
                {list.map((r) => {
                  const [tagTxt, tagCls] = KIND_TAG[r.kind] ?? [String(r.kind).toUpperCase(), 'b-slate']
                  const last = (r.sent ?? [])[(r.sent ?? []).length - 1]
                  const open = openRow === r.id
                  return (
                    <div className={`al-row sev-${r.severity} ${open ? 'open' : ''}`} key={r.id}>
                      <div className="al-main" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) toggleRow(r.id) }}>
                        <div className="al-ico" style={{ background: SEV_BG[r.severity] }}><ReminderIcon r={r} /></div>
                        <div className="al-text">
                          <div className="al-title">{r.title}</div>
                          <div className="al-asset"><a href={`#/machine/${r.asset_id}`}>{r.asset_name}</a>{r.location ? ` · ${r.location}` : ''}</div>
                          <div className="al-meta">
                            <span className={`badge ${tagCls}`}>{tagTxt}</span>
                            {r.escalated && <span className="badge b-red">ESCALATED</span>}
                            <span className="al-owner"><i>{initials(r.owner?.name)}</i>{r.owner?.role_label} · {r.owner?.name}</span>
                            <Lifecycle s={r.state} />
                          </div>
                        </div>
                        <div className="al-side">
                          <div className="al-when">{['due', 'late', 'renewal', 'warranty', 'calibration_expired'].includes(r.kind) ? <><span>Due</span><b>{dateYIST(r.due)}</b></> : <><span>Since</span><b>{dateYIST(r.due)}</b></>}</div>
                          <div className="al-actions">
                            {r.action?.type === 'complete' && r.state !== 'Waiting for approval' &&
                              <button className="btn btn-primary" onClick={() => withPlan(r, (p) => setCompleting(p))}>Work done</button>}
                            {r.action?.type === 'renew' && can(me, 'vendors.write') && <button className="btn btn-primary" onClick={() => setRenew(r.action.contract)}>Renew contract</button>}
                            {r.action?.type === 'ticket' && r.state !== 'Waiting for approval' &&
                              <button className="btn btn-primary" onClick={() => setResolving({ id: r.action.ticket_id, title: r.title })}>Repair done</button>}
                            {(r.action?.type === 'approve' || r.state === 'Waiting for approval') && can(me, 'work.approve') && <a className="btn btn-primary" href="#/approvals">Open approvals</a>}
                            {r.state === 'Sent' && (mine(r) || can(me, 'work.approve')) && r.kind !== 'approval' &&
                              <button className="btn" onClick={() => seen(r)}>Acknowledge</button>}
                            <MoreBtn open={open} onClick={() => toggleRow(r.id)} label="Details" />
                          </div>
                        </div>
                      </div>
                      {open && (
                        <div className="al-more">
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
                            <a className="btn btn-sm" href={`#/machine/${r.asset_id}`}>Open machine</a>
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
