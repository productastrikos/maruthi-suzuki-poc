import { Fragment, useEffect, useMemo, useState } from 'react'
import { deleteJSON, getJSON, patchJSON, postJSON, usePoll, type Any } from '../api'
import { ContractsPanel, RenewModal } from '../contracts'
import { DetailRow, KpiCard, MoreBtn, useOpenRow } from '../components'
import { can, useSession } from '../auth'
import { notifyChanged } from '../flow'
import { dateYIST } from '../format'
import { IAlert, ICalendar, IClock, IPlus, IWrench } from '../icons'
import { shortName, shortTask, dueLabel } from '../workshopText'
import { Modal } from '../maint'
import { CompleteServiceModal, DueBadge, isoToTs, todayISO, tsToIso } from '../serviceUi'
import { remindFor } from '../data/master'
import { addDays, Freq } from './EquipmentForm'

const STATES: [string, string][] = [['', 'All'], ['overdue', 'Overdue'], ['due_soon', 'Due soon'], ['upcoming', 'Next 30 days'], ['scheduled', 'Later'], ['sent', 'In review']]

// ------------------------------------------------------------------ add / edit / reschedule a planned task
export function PlanTaskModal({ plan, onClose, onDone }: { plan: Any | null; onClose: () => void; onDone: () => void }) {
  const editing = !!plan
  const [items, setItems] = useState<Any[]>([])
  const [vendors, setVendors] = useState<Any[]>([])
  const [assetId, setAssetId] = useState<string>(plan?.asset_id ?? '')
  const [task, setTask] = useState<string>(plan?.task ?? '')
  const [every, setEvery] = useState<number>(plan?.every_days ?? 90)
  const [remind, setRemind] = useState<number>(plan?.remind_days ?? 7)
  const [due, setDue] = useState<string>(plan ? tsToIso(plan.due) : addDays(todayISO(), 30))
  const [vendor, setVendor] = useState<string>(plan?.vendor_id ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    getJSON('/api/v1/equipment').then((r: Any) => setItems(r.items.filter((i: Any) => !i.retired))).catch(() => undefined)
    getJSON('/api/v1/assignees').then((o: Any[]) => setVendors(o.filter((x) => x.type === 'vendor'))).catch(() => undefined)
  }, [])
  const save = async () => {
    setBusy(true); setErr('')
    try {
      const body = { task: task.trim(), every_days: every, remind_days: remind, vendor_id: vendor || null,
        ...(!editing || due !== tsToIso(plan!.due) ? { due_on: isoToTs(due) } : {}) }
      if (editing) await patchJSON(`/api/v1/plans/${plan!.id}`, body)
      else await postJSON('/api/v1/plans', { ...body, asset_id: assetId })
      onDone(); notifyChanged(); onClose()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!confirm('Remove this planned task? Its past maintenance records stay on file.')) return
    setBusy(true)
    try { await deleteJSON(`/api/v1/plans/${plan!.id}`); onDone(); notifyChanged(); onClose() } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  return (
    <Modal title={editing ? 'Edit planned task' : 'Add planned task'} sub={editing ? `${plan.asset.name}` : 'Schedule recurring maintenance for equipment'} onClose={onClose}
      footer={<>
        {editing && <button className="btn" style={{ color: 'var(--red)', marginRight: 'auto' }} disabled={busy} onClick={remove}>Remove task</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !task.trim() || (!editing && !assetId)} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
      {!editing && (
        <div className="field"><label>Equipment</label>
          <select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
            <option value="">Select equipment…</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.iot ? '' : ` · ${i.location}`}</option>)}
          </select></div>
      )}
      <div className="field"><label>Task</label><input value={task} maxLength={200} placeholder="e.g. Calibration check" onChange={(e) => setTask(e.target.value)} /></div>
      <div className="field-row">
        <div className="field"><label>Repeats</label><Freq days={every} onChange={(d) => { setEvery(d); setRemind(remindFor(d)) }} /></div>
        <div className="field"><label>Remind (days before)</label><input type="number" min={0} max={365} value={remind} onChange={(e) => setRemind(Number(e.target.value) || 0)} /></div>
      </div>
      <div className="field-row">
        <div className="field"><label>{editing ? 'Next due (change to reschedule)' : 'First due'}</label><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        <div className="field"><label>Done by</label>
          <select value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">In-house team</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
      </div>
      {editing && <div className="hint">After maintenance is marked done, the next due date moves forward by the repeat interval automatically.</div>}
      {err && <div className="tone-bad" style={{ fontWeight: 600 }}>{err}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ month calendar of planned maintenance
function Calendar({ items, onPick }: { items: Any[]; onPick: (p: Any) => void }) {
  const t = todayISO()
  const [ym, setYm] = useState<[number, number]>([Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1])
  const [y, m] = ym
  const first = new Date(Date.UTC(y, m, 1))
  const lead = (first.getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const byDay = useMemo(() => {
    const map: Record<string, Any[]> = {}
    items.forEach((p) => { const k = tsToIso(p.due); (map[k] ||= []).push(p) })
    return map
  }, [items])
  const overdue = items.filter((p) => p.state === 'overdue')
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  const shift = (d: number) => setYm(([yy, mm]) => { const x = new Date(Date.UTC(yy, mm + d, 1)); return [x.getUTCFullYear(), x.getUTCMonth()] })
  return (
    <div>
      <div className="card-head">
        <div><div className="card-title">{first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</div>
          <div className="card-sub">Click a job for Log service · red = late, amber = due soon</div></div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-sm" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <button className="btn btn-sm" onClick={() => setYm([Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1])}>Today</button>
          <button className="btn btn-sm" onClick={() => shift(1)} aria-label="Next month">›</button>
        </div>
      </div>
      {overdue.length > 0 && (
        <div className="overdue-strip"><b className="tone-bad">{overdue.length} late</b>
          {overdue.slice(0, 8).map((p) => <button key={p.id} className="cal-chip over" onClick={() => onPick(p)} title={p.task}>{shortName(p.asset.name)} · {shortTask(p.task)}</button>)}
          {overdue.length > 8 && <span className="card-sub">+{overdue.length - 8} more in the schedule</span>}</div>
      )}
      <div className="cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-h">{d}</div>)}
        {cells.map((d, i) => {
          const iso = d ? `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''
          const list = d ? byDay[iso] || [] : []
          return (
            <div key={i} className={`cal-d ${d ? '' : 'pad'} ${iso === t ? 'today' : ''}`}>
              {d && <span className="cal-n">{d}</span>}
              {list.slice(0, 3).map((p) => (
                <button key={p.id} className={`cal-chip ${p.state === 'overdue' ? 'over' : p.state === 'due_soon' ? 'soon' : ''}`} onClick={() => onPick(p)} title={`${p.asset.name}: ${p.task}`}>
                  {shortName(p.asset.name)} · {shortTask(p.task)}
                </button>))}
              {list.length > 3 && <span className="card-sub">+{list.length - 3} more</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ kanban board: one column per due state
const COLS: { key: string; title: string; sub: string; tone: string }[] = [
  { key: 'overdue', title: 'Overdue', sub: 'Past the due date', tone: 'red' },
  { key: 'due_soon', title: 'Due soon', sub: 'Inside the reminder window', tone: 'amber' },
  { key: 'upcoming', title: 'Next 30 days', sub: 'Coming up', tone: 'blue' },
  { key: 'scheduled', title: 'Later', sub: 'More than 30 days away', tone: 'slate' },
  { key: 'sent', title: 'In review', sub: 'Pending approval', tone: 'green' },
]

const FIRST = 2           // cards shown per column before "Show all": keeps the board short, no scrollbars inside columns

function Board({ items, sentIds, canDo, onWork, onOpen }: { items: Any[]; sentIds: Set<string>; canDo: boolean; onWork: (p: Any) => void; onOpen: (p: Any) => void }) {
  const col = (p: Any) => (sentIds.has(p.id) ? 'sent' : p.state)
  const [more, setMore] = useState<Record<string, boolean>>({})
  return (
    <div className="kb">
      {COLS.map((c) => {
        const all = items.filter((p) => col(p) === c.key).sort((a, b) => a.due - b.due)
        const list = more[c.key] ? all : all.slice(0, FIRST)
        return (
          <div key={c.key} className={`kb-col kb-${c.tone}`}>
            <div className="kb-head"><b title={c.sub}>{c.title}</b><em>{all.length}</em></div>
            <div className="kb-cards">
              {list.map((p) => (
                <div key={p.id} className="kb-card" role="button" tabIndex={0} onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) onOpen(p) }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(p) }}>
                  <div className="kb-machine">{shortName(p.asset.name)}</div>
                  <div className="kb-task" title={p.task}>{shortTask(p.task)}</div>
                  <div className="kb-due"><ICalendar size={14} /> {c.key === 'overdue' || c.key === 'due_soon' ? dueLabel(p.days_left) : dateYIST(p.due)}</div>
                  {canDo && c.key !== 'sent' && (c.key === 'overdue' || c.key === 'due_soon') &&
                    <button className="btn btn-primary kb-btn" onClick={() => onWork(p)}><IWrench size={15} /> Log service</button>}
                </div>))}
              {all.length > FIRST && <button className="kb-more" onClick={() => setMore({ ...more, [c.key]: !more[c.key] })}>
                {more[c.key] ? 'Show fewer' : `Show all ${all.length}`}</button>}
              {!all.length && <div className="kb-empty">{c.key === 'overdue' ? 'Nothing late' : 'Nothing here'}</div>}
            </div>
          </div>)
      })}
    </div>
  )
}

// supervisor: ask the workshop manager to change a due date
function DateRequestModal({ plan, onClose, onDone }: { plan: Any; onClose: () => void; onDone: () => void }) {
  const [due, setDue] = useState(tsToIso(plan.due))
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const send = async () => {
    try { await postJSON(`/api/v1/plans/${plan.id}/request`, { due_on: isoToTs(due), reason }); onDone(); onClose() } catch (e) { setErr((e as Error).message) }
  }
  return (
    <Modal title="Ask to change the due date" sub={`${plan.asset.name} · ${plan.task}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!due} onClick={send}>Send to the workshop manager</button></>}>
      <div className="field"><label>New due date</label><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
      <div className="field"><label>Why (optional)</label><input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></div>
      <div className="hint">Only the workshop manager changes plans. The request and the decision are kept in the audit log.</div>
      {err && <div className="tone-bad">{err}</div>}
    </Modal>
  )
}

function DateRequests({ onDone }: { onDone: () => void }) {
  const reqs = usePoll<Any[]>('/api/v1/plans/requests', 20000)
  const decide = async (id: number, d: 'approve' | 'reject') => { await postJSON(`/api/v1/plans/requests/${id}/${d}`); reqs.reload(); onDone(); notifyChanged() }
  if (!reqs.data?.length) return null
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head"><div><div className="card-title">Date-change requests ({reqs.data.length})</div><div className="card-sub">From the supervisor · approve to move the due date</div></div></div>
      <table className="t" style={{ marginTop: 8 }}><thead><tr><th>Equipment / job</th><th>Due now</th><th>Asked for</th><th>Why</th><th>By</th><th></th></tr></thead>
        <tbody>{reqs.data.map((r) => <tr key={r.id}><td><b>{r.asset}</b><div className="card-sub">{r.task}</div></td><td>{dateYIST(r.due)}</td><td>{dateYIST(r.new_due)}</td>
          <td>{r.reason || '—'}</td><td>{r.by}</td><td><div className="row-actions"><button className="btn btn-sm btn-primary" onClick={() => decide(r.id, 'approve')}>Approve</button>
            <button className="btn btn-sm" onClick={() => decide(r.id, 'reject')}>Reject</button></div></td></tr>)}</tbody></table>
    </div>
  )
}

export default function Planning() {
  const me = useSession()
  const [asking, setAsking] = useState<Any>(null)
  const plan = usePoll<Any>('/api/v1/planning', 10000)
  const amc = usePoll<Any>('/api/v1/amc', 15000)
  const [tab, setTab] = useState<'board' | 'schedule' | 'calendar' | 'contracts'>('board')
  const waiting = usePoll<Any>('/api/v1/waiting-approval', 15000)
  const sentIds = useMemo(() => new Set<string>((waiting.data?.items ?? []).map((w: Any) => w.plan_id).filter(Boolean)), [waiting.data])
  const [detail, setDetail] = useState<Any>(null)
  const [openRow, toggleRow] = useOpenRow()
  const [state, setState] = useState('')
  const [group, setGroup] = useState('')
  const [q, setQ] = useState('')
  const [completing, setCompleting] = useState<Any>(null)
  const [editing, setEditing] = useState<Any | 'new' | null>(null)
  const [renew, setRenew] = useState<Any>(null)
  const items: Any[] = useMemo(() => plan.data?.items ?? [], [plan.data])
  const [requested, setRequested] = useState(() => new URLSearchParams(window.location.hash.split('?')[1]).get('job'))
  useEffect(() => {
    if (!requested || !items.length) return
    const job = items.find(p => String(p.id) === requested)
    if (job) setDetail(job)
    setRequested(null)
    window.history.replaceState(null, '', '#/planning')
  }, [requested, items])
  const groups = useMemo(() => [...new Set(items.map((p) => p.asset.group))], [items])
  const overdue = items.filter(p => p.state === 'overdue' && !sentIds.has(p.id))
  const soon = items.filter(p => p.state === 'due_soon' && !sentIds.has(p.id))
  const filtered = items.filter((p) => (!group || p.asset.group === group)
    && (!q || `${p.asset.name} ${p.task} ${p.asset.location} ${shortTask(p.task)}`.toLowerCase().includes(q.toLowerCase())))
  const shown = filtered.filter(p => !state || (sentIds.has(p.id) ? 'sent' : p.state) === state)
  const k = plan.data?.kpis
  const refresh = () => { plan.reload(); amc.reload(); waiting.reload() }

  return (
    <>
      <div className="page-head plan-head">
        <div>
          <h2>Maintenance plan</h2>
        </div>
        {can(me, 'plan.change') && <button className="btn btn-primary" onClick={() => setEditing('new')} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPlus size={14} /> Schedule job</button>}
      </div>

      {can(me, 'plan.change') && <DateRequests onDone={() => plan.reload()} />}
      {!k ? <div className="loading">Loading maintenance plan…</div> : (
        <>
          <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <KpiCard icon={<IAlert />} title="Overdue" value={overdue.length} subs={[{ lbl: 'In review', val: items.filter(p => p.state === 'overdue' && sentIds.has(p.id)).length }, { lbl: 'Equipment', val: new Set(overdue.map(p => p.asset_id)).size }, { lbl: 'Of jobs', val: k.total }]}
              status={overdue.length ? { text: 'DETAILS', tone: 'bad' } : { text: 'NONE LATE', tone: 'good' }} />
            <KpiCard icon={<IClock />} title="Due soon" value={soon.length} subs={[{ lbl: 'Reminder window', val: 'per task' }, { lbl: 'Next 30 d', val: k.next_30 }]}
              status={soon.length ? { text: 'DETAILS', tone: 'warn' } : { text: 'NOTHING SOON', tone: 'good' }} link="#/alerts" />
            <KpiCard icon={<ICalendar />} title="Planned jobs" value={k.total} subs={[{ lbl: 'Later than 30 d', val: k.scheduled }, { lbl: 'Contracts', val: amc.data?.contracts.length ?? '–' }]}
              status={{ text: 'ALL EQUIPMENT', tone: 'muted' }} />
            <KpiCard icon={<IWrench />} title="Approved · 30 days" value={k.completed_30d} subs={[{ lbl: 'Next due', val: 'set on approval' }]}
              status={{ text: 'SEE MAINTENANCE RECORDS', tone: 'muted' }} link="#/service" />
          </div>

          <div className="card">
            <div className="card-head">
              <div className="tabs">
                {([['board', 'Board'], ['schedule', 'List'], ['calendar', 'Calendar'], ['contracts', 'AMC & calibration']] as const).map(([v, l]) => (
                  <button key={v} className={`tab ${tab === v ? 'active' : ''}`} onClick={() => setTab(v)}>{l}</button>))}
              </div>
              {(tab === 'schedule' || tab === 'board') && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input className="search" placeholder="Search equipment or task…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search maintenance plan" />
                  <select className="role-select" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Equipment group">
                    <option value="">All groups</option>{groups.map((g) => <option key={g}>{g}</option>)}</select>
                  {tab === 'schedule' && <div className="tabs">{STATES.map(([v, l]) => <button key={v} className={`tab ${state === v ? 'active' : ''}`} onClick={() => setState(v)}>{l}</button>)}</div>}
                  
                </div>
              )}
            </div>
            {tab === 'schedule' && (
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table className="t">
                  <thead><tr><th>Equipment</th><th>Planned job</th><th>Next due</th><th></th></tr></thead>
                  <tbody>
                    {shown.map((p) => (
                      <Fragment key={p.id}>
                      <tr className="row-click" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) toggleRow(p.id) }}>
                        <td><a href={`#/machine/${p.asset_id}`}><b>{p.asset.name}</b></a><div className="card-sub">{p.asset.location}</div></td>
                        <td style={{ maxWidth: 380 }}>{shortTask(p.task)}<div className="card-sub">{p.every_label}</div></td>
                        <td className="nowrap">{dateYIST(p.due)} {sentIds.has(p.id) ? <span className="badge b-blue">In review</span> : <DueBadge state={p.state} days={p.days_left} />}{p.rescheduled && <div className="card-sub">rescheduled</div>}</td>
                        <td><div className="row-actions" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                          {can(me, 'work.do') && !sentIds.has(p.id) && <button className={`btn btn-sm ${p.state === 'overdue' || p.state === 'due_soon' ? 'btn-primary' : ''}`} onClick={() => setCompleting(p)}>Log service</button>}
                          <MoreBtn open={openRow === p.id} onClick={() => toggleRow(p.id)} />
                        </div></td>
                      </tr>
                      {openRow === p.id && (
                        <DetailRow cols={4} items={[
                          ['Task', p.task],
                          ['Repeats', p.usage ? <>
                            <div className="usage-bar" title={`${p.usage.used} of ${p.usage.every} ${p.usage.unit} since the last greasing`}>
                              <i style={{ width: `${Math.min(100, (p.usage.used / p.usage.every) * 100)}%` }} /></div>
                            <span><b>{p.usage.used} / {p.usage.every}</b> {p.usage.unit} used</span></> : p.every_label],
                          ['Owner', p.owner ? <>{p.owner.name ?? p.owner.short} · {p.owner.kind === 'outside' ? 'Outside company' : p.owner.role}</> : (p.vendor ?? 'In-house')],
                          ['Last done', p.last_done.legacy ? <span className="tone-muted">~{dateYIST(p.last_done.ts)}</span> : <>{dateYIST(p.last_done.ts)} · {p.last_done.by}{p.last_done.has_proof ? ' · documents attached' : ''}</>],
                          ['Reminder', p.remind_days ? `${p.remind_days} d before` : 'On the day'],
                        ]}>
                          {can(me, 'plan.change') && <button className="btn btn-sm" onClick={() => setEditing(p)}>Edit / change date</button>}
                          {can(me, 'plan.request') && <button className="btn btn-sm" onClick={() => setAsking(p)}>Ask to change date</button>}
                        </DetailRow>)}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
                {!shown.length && <div className="empty">Nothing here.</div>}
              </div>
            )}
            {tab === 'board' && <Board items={filtered}
              sentIds={sentIds} canDo={can(me, 'work.do')} onWork={setCompleting} onOpen={setDetail} />}
            {tab === 'calendar' && <div style={{ padding: '0 0 4px' }}><Calendar items={items} onPick={x => { if (can(me, 'work.do') && !sentIds.has(x.id)) setCompleting(x); else setDetail(x) }} /></div>}
          </div>
          {tab === 'contracts' && amc.data && <div style={{ marginTop: 14 }}><ContractsPanel amc={amc.data} onRenew={setRenew} /></div>}
        </>
      )}

      {completing && <CompleteServiceModal asset={{ id: completing.asset_id, name: completing.asset.name }} plan={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
      {detail && (
        <Modal title={detail.asset.name} sub={`${detail.asset.location} · ${detail.task}`} onClose={() => setDetail(null)}
          footer={<>
            {can(me, 'plan.change') && <button className="btn" onClick={() => { setEditing(detail); setDetail(null) }}>Edit / change date</button>}
            {can(me, 'plan.request') && <button className="btn" onClick={() => { setAsking(detail); setDetail(null) }}>Ask to change date</button>}
            <a className="btn" href={`#/machine/${detail.asset_id}`}>Open equipment</a>
            {can(me, 'work.do') && !sentIds.has(detail.id) && <button className="btn btn-primary" onClick={() => { setCompleting(detail); setDetail(null) }}>Log service</button>}</>}>
          <div className="plan-detail">
            <div><span>Next due</span><b>{dateYIST(detail.due)}</b> <DueBadge state={detail.state} days={detail.days_left} /></div>
            <div><span>Repeats</span><b>{detail.usage ? `${detail.usage.used} / ${detail.usage.every} ${detail.usage.unit} used` : detail.every_label}</b></div>
            <div><span>Done by</span><b>{detail.owner ? <>{detail.owner.name ?? detail.owner.short} · {detail.owner.kind === 'outside' ? 'Outside company' : detail.owner.role}</> : (detail.vendor ?? 'In-house')}</b></div>
            <div><span>Last done</span><b>{detail.last_done.legacy ? `~${dateYIST(detail.last_done.ts)}` : `${dateYIST(detail.last_done.ts)} · ${detail.last_done.by}`}</b></div>
            <div><span>Reminder</span><b>{detail.remind_days ? `${detail.remind_days} days before` : 'On the day'}</b></div>
            {sentIds.has(detail.id) && <div><span>Status</span><b className="tone-good">Pending approval</b></div>}
          </div>
        </Modal>)}
      {asking && <DateRequestModal plan={asking} onClose={() => setAsking(null)} onDone={() => plan.reload()} />}
      {editing && <PlanTaskModal plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={refresh} />}
      {renew && <RenewModal c={renew} onClose={() => setRenew(null)} onDone={() => { setRenew(null); refresh() }} />}
    </>
  )
}
