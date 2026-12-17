import { useMemo, useState } from 'react'
import { getJSON, usePoll, type Any } from '../api'
import { KpiCard } from '../components'
import { SHOW_IOT } from '../config'
import { dateYIST } from '../format'
import { CatIcon, IAlert, IGrid, ILift, IPaperclip, IPlus, IShield, IWrench } from '../icons'
import { Impact, RaiseTicket } from '../maint'
import { CompleteServiceModal, DueBadge } from '../serviceUi'
import { GROUPS } from '../data/master'
import { EditEquipmentModal, RegisterEquipmentModal } from './EquipmentForm'

const matches = (i: Any, q: string) => !q || [i.name, i.make, i.model, i.serial, i.asset_tag, i.location, i.category, i.id].join(' ').toLowerCase().includes(q.toLowerCase())

function NextService({ i }: { i: Any }) {
  const n = i.plan.next
  if (!n) return <span className="tone-muted">No plan</span>
  return (
    <>
      <div style={{ maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={n.task}>{n.task}</div>
      <div><span className="card-sub">{dateYIST(n.due)}</span> <DueBadge state={n.state} days={n.days_left} /></div>
    </>
  )
}

function LastService({ i }: { i: Any }) {
  const l = i.last_service
  if (!l) return <span className="tone-muted">—</span>
  return <>{dateYIST(l.ts)}<div className="card-sub">{l.kind}{l.has_proof && <span title="Invoice or report on file" style={{ marginLeft: 5, verticalAlign: '-2px' }}><IPaperclip size={12} /></span>}</div></>
}

export default function Equipment({ overview }: { overview: Any }) {
  const [showRemoved, setShowRemoved] = useState(false)
  const list = usePoll<Any>(`/api/v1/equipment?include_retired=${showRemoved}`, 10000)
  const [group, setGroup] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)               // lifts expanded
  const [registering, setRegistering] = useState(false)
  const [editing, setEditing] = useState<Any>(null)
  const [completing, setCompleting] = useState<Any>(null)
  const [reporting, setReporting] = useState<string | null>(null)
  const items: Any[] = useMemo(() => list.data?.items ?? [], [list.data])
  const k = list.data?.kpis

  const lifts = items.filter((i) => i.iot)
  const liveState = (id: string) => (SHOW_IOT ? overview?.lifts?.find((l: Any) => l.id === id) : null)
  const liftMakes = [...new Set(lifts.map((i) => i.make).filter(Boolean))].join(' / ')
  const liftFloors = [...new Set(lifts.map((i) => String(i.location || '').split(' · ')[0]).filter(Boolean))].join(' & ')

  const startComplete = async (item: Any) => {
    const plans: Any[] = await getJSON(`/api/v1/equipment/${item.id}/plans`)
    const sorted = [...plans].sort((a, b) => a.due - b.due)
    setCompleting({ item, plans: sorted, plan: sorted[0] ?? null })
  }

  const visible = items.filter((i) => !i.iot && (!group || i.group === group) && matches(i, q) && (showRemoved || !i.retired))
  const liftsShown = (!group || group === 'Vehicle lifts') && lifts.filter((i) => matches(i, q))
  const allGroups = [...GROUPS, ...new Set(items.map((i) => i.group).filter((g) => g && !GROUPS.includes(g)))]
  const groups = allGroups.filter((g) => visible.some((i) => i.group === g) || (g === 'Vehicle lifts' && liftsShown && liftsShown.length))

  const liftSummary = (() => {
    const down = lifts.filter((i) => i.status === 'down').length
    const overdue = lifts.reduce((s, i) => s + i.plan.overdue, 0)
    const soon = lifts.reduce((s, i) => s + i.plan.due_soon, 0)
    const next = lifts.map((i) => i.plan.next).filter(Boolean).sort((a: Any, b: Any) => a.due - b.due)[0]
    return { down, overdue, soon, next }
  })()

  const actions = (i: Any) => (
    <div className="row-actions">
      {!i.retired && <button className="btn btn-sm btn-primary" onClick={(e) => { e.stopPropagation(); startComplete(i) }}>Mark done</button>}
      <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); setEditing(i) }}>{i.retired ? 'Restore…' : 'Edit'}</button>
      {!i.retired && <button className="btn btn-sm" title="Report a breakdown on this equipment" onClick={(e) => { e.stopPropagation(); setReporting(i.id) }}>Report</button>}
    </div>
  )

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Equipment Register</h2>
          <div className="sub">Every machine in the workshop, with its status and next maintenance · add new equipment or update an existing one</div>
        </div>
        <button className="btn btn-primary" onClick={() => setRegistering(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPlus size={14} /> Register equipment</button>
      </div>

      {!list.data ? <div className="loading">Loading equipment register…</div> : (
        <>
          <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <KpiCard icon={<IGrid />} title="Registered Equipment" value={k.items} unit="items"
              subs={[{ lbl: 'Units', val: k.units }, { lbl: 'Under AMC', val: k.with_amc }]} status={{ text: 'ALL LISTED', tone: 'muted' }} />
            <KpiCard icon={<IWrench />} title="Running" value={<>{k.units_running}<small>/ {k.units} units</small></>}
              subs={[{ lbl: 'Limited use', val: k.units_limited }, { lbl: 'Down', val: k.units_down }]}
              status={k.units_down ? { text: `${k.units_down} UNDER REPAIR`, tone: 'bad' } : k.units_limited ? { text: 'LIMITED USE', tone: 'warn' } : { text: 'ALL RUNNING', tone: 'good' }} link="#/service" />
            <KpiCard icon={<IAlert />} title="Maintenance Due" value={k.overdue + k.due_soon}
              subs={[{ lbl: 'Overdue', val: k.overdue }, { lbl: 'Due soon', val: k.due_soon }]}
              status={k.overdue ? { text: 'OVERDUE ITEMS', tone: 'bad' } : k.due_soon ? { text: 'DUE SOON', tone: 'warn' } : { text: 'UP TO DATE', tone: 'good' }} link="#/planning" />
            <KpiCard icon={<IShield />} title="AMC / Calibration Cover" value={k.with_amc} unit="items"
              subs={[{ lbl: 'Without cover', val: k.items - k.with_amc }, { lbl: 'Renewals', val: 'tracked' }]} status={{ text: 'CONTRACTS', tone: 'muted' }} link="#/alerts" />
          </div>

          <div className="card">
            <div className="card-head">
              <div><div className="card-title">All equipment</div><div className="card-sub">Mark maintenance done, edit details or report a breakdown from this list</div></div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input className="search" placeholder="Search name, make, serial, location…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search equipment" />
                <div className="tabs">
                  {[['', 'All'], ...allGroups.map((g) => [g, g])].map(([v, l]) => (
                    <button key={v} className={`tab ${group === v ? 'active' : ''}`} onClick={() => setGroup(v)}>{l}</button>))}
                </div>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="t eq">
                <thead><tr><th>Equipment</th><th>Make / model</th><th>Serial no.</th><th>Location</th><th>Status</th><th>Next maintenance</th><th>Last maintenance</th><th></th></tr></thead>
                <tbody>
                  {groups.map((g) => (
                    <GroupRows key={g} g={g}>
                      {g === 'Vehicle lifts' && liftsShown && liftsShown.length > 0 && (
                        <>
                          <tr className="click lift-group" onClick={() => setOpen(!open)} aria-expanded={open}>
                            <td><b><span className="chev">{open ? '▾' : '▸'}</span> <span className="eq-ico"><CatIcon id="lift-2p" size={15} /></span>Two-post lifts <span className="badge b-slate">× {lifts.length}</span>{' '}
                              {SHOW_IOT && <span className="badge b-blue">IOT</span>}</b>
                              <div className="card-sub">{lifts.length > 1 ? `${lifts[0].asset_tag} … ${lifts[lifts.length - 1].asset_tag}` : lifts[0].asset_tag} · {liftFloors}</div></td>
                            <td>{liftMakes}<div className="card-sub">{lifts[0].model}</div></td>
                            <td className="tone-muted">per lift</td>
                            <td>{liftFloors}</td>
                            <td>{liftSummary.down ? <span className="badge b-red">{liftSummary.down} DOWN</span> : <span className="badge b-green">RUNNING</span>}</td>
                            <td>{liftSummary.next ? <><div>{liftSummary.overdue ? `${liftSummary.overdue} overdue` : `${liftSummary.soon} due soon`} · {lifts.reduce((s, i) => s + i.plan.count, 0)} tasks</div>
                              <div><span className="card-sub">next {dateYIST(liftSummary.next.due)}</span> <DueBadge state={liftSummary.next.state} days={liftSummary.next.days_left} /></div></> : '—'}</td>
                            <td><span className="card-sub">per lift</span></td>
                            <td>{SHOW_IOT
                              ? <a className="btn btn-sm btn-primary" href="#/" onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><ILift size={13} /> Open drill-down</a>
                              : <div className="row-actions">
                                <a className="btn btn-sm btn-primary" href="#/monitoring" onClick={(e) => e.stopPropagation()}>Monitoring</a>
                                <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>{open ? 'Hide' : 'Show'}</button></div>}</td>
                          </tr>
                          {open && lifts.map((i) => {
                            const live = liveState(i.id)
                            return (
                              <tr key={i.id} className={SHOW_IOT ? 'click sub' : 'sub'} onClick={() => { if (SHOW_IOT) window.location.hash = i.drilldown }}>
                                <td style={{ paddingLeft: 34 }}>{SHOW_IOT ? <a href={i.drilldown} onClick={(e) => e.stopPropagation()}><b>{i.name}</b></a> : <b>{i.name}</b>}<div className="card-sub">{i.asset_tag}</div></td>
                                <td>{i.make}<div className="card-sub">{i.model}</div></td>
                                <td className="mono">{i.serial}</td>
                                <td>{i.location}</td>
                                <td>{live && live.status !== 'down' ? <span className={`badge ${live.status === 'offline' ? 'b-slate' : 'b-green'}`}>{live.status === 'offline' ? 'NO DATA' : live.status.replace('_', ' ').toUpperCase()}</span> : <Impact i={i.status} />}</td>
                                <td><NextService i={i} /></td>
                                <td><LastService i={i} /></td>
                                <td><div className="row-actions">
                                  <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); startComplete(i) }}>Mark done</button>
                                  <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); setEditing(i) }}>Edit</button>
                                  <button className="btn btn-sm" title="Report a breakdown on this lift" onClick={(e) => { e.stopPropagation(); setReporting(i.id) }}>Report</button>
                                </div></td>
                              </tr>
                            )
                          })}
                        </>
                      )}
                      {visible.filter((i) => i.group === g).map((i) => (
                        <tr key={i.id} className={i.retired ? 'removed' : ''}>
                          <td><b><span className="eq-ico"><CatIcon id={i.cat_id} size={15} /></span>{i.name}</b>{i.qty > 1 && <span className="badge b-slate" style={{ marginLeft: 6 }}>× {i.qty}</span>}
                            {i.source === 'user' && <span className="badge b-purple" style={{ marginLeft: 6 }}>NEW</span>}
                            <div className="card-sub">{i.asset_tag} · {i.criticality}</div></td>
                          <td>{i.make}<div className="card-sub">{i.model}</div></td>
                          <td className="mono">{i.serial}</td>
                          <td>{i.location}</td>
                          <td>{i.retired ? <span className="badge b-slate">REMOVED</span> : <Impact i={i.status} />}
                            {i.contract && <div className="card-sub">{i.contract.kind} {i.contract.days_left < 0 ? 'lapsed' : `· ${i.contract.days_left} d`}</div>}</td>
                          <td>{i.retired ? <span className="tone-muted">—</span> : <NextService i={i} />}</td>
                          <td><LastService i={i} /></td>
                          <td>{actions(i)}</td>
                        </tr>
                      ))}
                    </GroupRows>
                  ))}
                </tbody>
              </table>
              {!groups.length && <div className="empty">No equipment matches.</div>}
            </div>
            <div className="foot-note">
              <span>Workshop machinery and vehicle lifts</span>
              {k.retired > 0 && <label style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} /> Show removed ({k.retired})</label>}
              {k.retired === 0 && showRemoved && <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked onChange={() => setShowRemoved(false)} /> Show removed</label>}
            </div>
          </div>
        </>
      )}

      {registering && <RegisterEquipmentModal onClose={() => setRegistering(false)} onDone={list.reload} />}
      {editing && <EditEquipmentModal item={editing} onClose={() => setEditing(null)} onDone={list.reload} />}
      {completing && <CompleteServiceModal asset={{ id: completing.item.id, name: completing.item.name }} plan={completing.plan} plans={completing.plans}
        onClose={() => setCompleting(null)} onDone={list.reload} />}
      {reporting && <RaiseTicket assetId={reporting} onClose={() => setReporting(null)} onCreated={(t) => { setReporting(null); window.location.hash = `#/ticket/${t.id}` }} />}
    </>
  )
}

function GroupRows({ g, children }: { g: string; children: React.ReactNode }) {
  return (
    <>
      <tr className="group-row"><td colSpan={8}>{g}</td></tr>
      {children}
    </>
  )
}
