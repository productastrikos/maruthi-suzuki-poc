import { useState } from 'react'
import { getJSON, usePoll, type Any } from '../api'
import { AlertList, KpiCard } from '../components'
import { RenewModal } from '../contracts'
import { FlowBar } from '../flow'
import { dateTimeIST, dateYIST } from '../format'
import { IAlert, IBell, ICalendar, IShield, ITicket, IWrench } from '../icons'
import { CompleteServiceModal, ResolveTicketModal } from '../serviceUi'
import { PlanTaskModal } from './Planning'

const TABS: [string, string][] = [['all', 'All'], ['service_due', 'Service due'], ['contract_renewal', 'Contracts'], ['breakdown', 'Breakdowns'], ['iot', 'Lift sensors']]
const TYPE_TAG: Record<string, [string, string]> = {
  service_due: ['SERVICE DUE', 'b-blue'], contract_renewal: ['CONTRACT', 'b-purple'], breakdown: ['BREAKDOWN', 'b-red'],
}
const SEV_BG: Record<string, string> = { critical: 'var(--red-soft)', warning: 'var(--amber-soft)', info: 'var(--blue-soft)' }
const SEV_COLOR: Record<string, string> = { critical: 'var(--red)', warning: 'var(--amber)', info: 'var(--blue)' }

function ReminderIcon({ r }: { r: Any }) {
  const c = SEV_COLOR[r.severity]
  return r.type === 'contract_renewal' ? <IShield color={c} /> : r.type === 'breakdown' ? <ITicket color={c} /> : r.severity === 'info' ? <ICalendar color={c} /> : <IAlert color={c} />
}

export default function Alerts() {
  const rem = usePoll<Any>('/api/v1/reminders', 8000)
  const iot = usePoll<Any[]>('/api/v1/alerts?status=active&limit=150', 5000)
  const [tab, setTab] = useState('all')
  const [completing, setCompleting] = useState<Any>(null)
  const [rescheduling, setRescheduling] = useState<Any>(null)
  const [renew, setRenew] = useState<Any>(null)
  const [resolving, setResolving] = useState<Any>(null)
  const [err, setErr] = useState('')
  const items: Any[] = rem.data?.items ?? []
  const k = rem.data?.kpis
  const iotList = iot.data ?? []
  const iotCritical = iotList.filter((a) => a.severity === 'critical').length
  const shown = items.filter((r) => tab === 'all' || r.type === tab)
  const refresh = () => { rem.reload(); iot.reload() }

  const withPlan = async (r: Any, then: (p: Any) => void) => {
    setErr('')
    try {
      const plans: Any[] = await getJSON(`/api/v1/equipment/${r.asset_id}/plans`)
      const p = plans.find((x) => x.id === r.action.plan_id)
      if (p) then(p); else setErr('That task is no longer planned.')
    } catch (e) { setErr(String((e as Error).message)) }
  }

  return (
    <>
      <FlowBar step={3} />
      <div className="page-head">
        <div>
          <h2>Alerts &amp; Reminders</h2>
          <div className="sub">Reminders go out before each due date, then escalate if nothing is done · breakdowns and lift sensor alerts are listed with them</div>
        </div>
        <div className="tabs" role="tablist">
          {TABS.map(([v, l]) => (
            <button key={v} role="tab" aria-selected={tab === v} className={`tab ${tab === v ? 'active' : ''}`} onClick={() => setTab(v)}>
              {l}{v === 'iot' && iotList.length > 0 ? ` (${iotList.length})` : v !== 'all' && v !== 'iot' ? ` (${items.filter((r) => r.type === v).length})` : ''}</button>))}
        </div>
      </div>

      {k && (
        <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <KpiCard icon={<IBell />} title="Needs Action" value={k.critical + iotCritical}
            subs={[{ lbl: 'Reminders', val: k.critical }, { lbl: 'Lift alerts', val: iotCritical }]}
            status={k.critical + iotCritical ? { text: 'CRITICAL', tone: 'bad' } : { text: 'NOTHING CRITICAL', tone: 'good' }} />
          <KpiCard icon={<IWrench />} title="Services Overdue" value={k.service_overdue} subs={[{ lbl: 'Due or overdue', val: k.service_due }, { lbl: 'Reminder', val: 'auto' }]}
            status={k.service_overdue ? { text: 'ESCALATING', tone: 'bad' } : { text: 'ON SCHEDULE', tone: 'good' }} link="#/planning" />
          <KpiCard icon={<IShield />} title="Contracts" value={k.contracts} subs={[{ lbl: 'Window', val: '90 / 60 / 30 d' }, { lbl: 'Via', val: 'Email + WhatsApp' }]}
            status={k.contracts ? { text: 'RENEWAL TRACKING', tone: 'warn' } : { text: 'ALL ACTIVE', tone: 'good' }} link="#/planning" />
          <KpiCard icon={<ITicket />} title="Open Breakdowns" value={k.breakdowns} subs={[{ lbl: 'Lift sensors', val: iotList.length }, { lbl: 'Close with', val: 'proof' }]}
            status={k.breakdowns ? { text: 'AWAITING REPAIR', tone: 'warn' } : { text: 'NONE OPEN', tone: 'good' }} link="#/service" />
        </div>
      )}
      {err && <div className="tone-bad" style={{ margin: '0 0 10px', fontWeight: 600 }}>{err}</div>}

      {tab !== 'iot' && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><div><div className="card-title">Reminders &amp; follow-ups</div><div className="card-sub">Most urgent first · each one closes when the service is marked done with proof</div></div></div>
          {!rem.data ? <div className="loading">Loading…</div> : (
            <div className="list" style={{ marginTop: 6 }}>
              {shown.map((r) => {
                const [tagTxt, tagCls] = TYPE_TAG[r.type]
                const last = r.sent[r.sent.length - 1]
                return (
                  <div className="list-item" key={r.id}>
                    <div className="li-ico" style={{ background: SEV_BG[r.severity] }}><ReminderIcon r={r} /></div>
                    <div className="li-main">
                      <div className="li-title">{r.drilldown ? <a href={r.drilldown}>{r.asset_name}</a> : r.asset_name} · {r.title}</div>
                      <div className="li-detail">{r.detail}</div>
                      <div className="li-meta">
                        <span className={`badge ${tagCls}`}>{tagTxt}</span>
                        {last ? <span className="card-sub" title={r.sent.map((s: Any) => `${s.stage}: ${dateTimeIST(s.ts)} · ${s.channel} → ${s.to}`).join('\n')}>
                          ✉ {last.stage} sent {dateTimeIST(last.ts)} · {last.channel}{r.sent.length > 1 ? ` (+${r.sent.length - 1} earlier)` : ''}</span>
                          : r.type !== 'breakdown' && <span className="card-sub">No reminder sent yet</span>}
                        {r.action.type === 'complete' && <>
                          <button className="btn btn-sm btn-primary" onClick={() => withPlan(r, (p) => setCompleting(p))}>Mark done</button>
                          <button className="btn btn-sm" onClick={() => withPlan(r, (p) => setRescheduling(p))}>Reschedule</button></>}
                        {r.action.type === 'renew' && <button className="btn btn-sm btn-primary" onClick={() => setRenew(r.action.contract)}>Renew contract</button>}
                        {r.action.type === 'ticket' && <>
                          <button className="btn btn-sm btn-primary" onClick={() => setResolving({ id: r.action.ticket_id, title: r.title })}>Resolve with proof</button>
                          <a className="btn btn-sm" href={`#/ticket/${r.action.ticket_id}`}>Open ticket</a></>}
                      </div>
                    </div>
                    <div className="li-time">{r.type === 'service_due' || r.type === 'contract_renewal' ? <>due<br />{dateYIST(r.due)}</> : dateYIST(r.due)}</div>
                  </div>
                )
              })}
              {!shown.length && <div className="empty">No reminders here: everything is on schedule.</div>}
            </div>
          )}
        </div>
      )}

      {(tab === 'all' || tab === 'iot') && (
        <div className="card">
          <div className="card-head"><div><div className="card-title">Lift sensor alerts</div><div className="card-sub">Two-post lifts · IoT rules, baseline deviations, safety rules and device health</div></div></div>
          <div style={{ paddingTop: 6 }}>
            {iot.data ? <AlertList alerts={iotList} onChange={iot.reload} /> : <div className="loading">Loading…</div>}
          </div>
        </div>
      )}

      {completing && <CompleteServiceModal asset={{ id: completing.asset_id, name: completing.asset.name }} plan={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
      {rescheduling && <PlanTaskModal plan={rescheduling} onClose={() => setRescheduling(null)} onDone={refresh} />}
      {renew && <RenewModal c={renew} onClose={() => setRenew(null)} onDone={() => { setRenew(null); refresh() }} />}
      {resolving && <ResolveTicketModal ticket={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); refresh() }} />}
    </>
  )
}
