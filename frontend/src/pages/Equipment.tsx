import { useMemo, useState } from 'react'
import { getJSON, usePoll, type Any } from '../api'
import { KpiCard } from '../components'
import { SHOW_IOT } from '../config'
import { dateYIST, inr } from '../format'
import { CatIcon, IAlert, IGrid, ILift, IPaperclip, IPlus, IShield, IWrench } from '../icons'
import { shortName } from '../workshopText'
import { Modal, RaiseTicket } from '../maint'
import { CompleteServiceModal } from '../serviceUi'
import { StatusChip, machineStatus, DESK_WORDS } from '../status'
import { GROUPS } from '../data/master'
import { EditEquipmentModal, RegisterEquipmentModal } from './EquipmentForm'

const matches = (i: Any, q: string) => !q || [i.name, i.make, i.model, i.serial, i.asset_tag, i.location, i.category, i.id].join(' ').toLowerCase().includes(q.toLowerCase())

function NextService({ i, details }: { i: Any; details: boolean }) {
  const n = i.plan.next
  if (!n) return <span className="tone-muted">No plan</span>
  return <div title={n.task}>{dateYIST(n.due)}{details && <div className="card-sub">{n.task}</div>}</div>
}

const displayGroup = (i: Any) => i.group === 'Workshop machinery' ? 'Workshop equipment' : i.group

function LastService({ i }: { i: Any }) {
  const l = i.last_service
  if (!l) return <span className="tone-muted">—</span>
  return <>{dateYIST(l.ts)}<div className="card-sub">{l.kind}{l.has_proof && <span title="Invoice or report on file" style={{ marginLeft: 5, verticalAlign: '-2px' }}><IPaperclip size={12} /></span>}</div></>
}

function Status({ i }: { i: Any }) {
  const [k, t] = machineStatus(i.status, i.plan.overdue > 0, i.plan.next?.days_left ?? null, DESK_WORDS)
  return <StatusChip kind={k} text={t} />
}

export default function Equipment({ readOnly = false, overview = null }: { readOnly?: boolean; overview?: Any }) {
  const [details, setDetails] = useState(false)
  const [showRemoved, setShowRemoved] = useState(false)
  const list = usePoll<Any>(`/api/v1/equipment?include_retired=${showRemoved}`, 10000)
  const [group, setGroup] = useState('')
  const [q, setQ] = useState('')
  const [registering, setRegistering] = useState(false)
  const [editing, setEditing] = useState<Any>(null)
  const [completing, setCompleting] = useState<Any>(null)
  const [reporting, setReporting] = useState<string | null>(null)
  const items: Any[] = useMemo(() => list.data?.items ?? [], [list.data])
  const k = list.data?.kpis

  const liveState = (id: string) => (SHOW_IOT ? overview?.lifts?.find((l: Any) => l.id === id) : null)

  const startComplete = async (item: Any) => {
    const plans: Any[] = await getJSON(`/api/v1/equipment/${item.id}/plans`)
    const sorted = [...plans].sort((a, b) => a.due - b.due)
    setCompleting({ item, plans: sorted, plan: sorted[0] ?? null })
  }

  // one row per machine, lifts included (each lift has its own serial and last maintenance)
  const visible = items.filter(i => (!group || displayGroup(i) === group) && matches(i, q) && (showRemoved || !i.retired))
  const allGroups = [...new Set([...GROUPS, ...items.map(displayGroup)])].filter(g => g && items.some(i => displayGroup(i) === g))
  const groups = allGroups.filter(g => visible.some(i => displayGroup(i) === g))
  const [options, setOptions] = useState<Any>(null)
  const actions = (i: Any) => readOnly ? <a className="btn btn-sm" href={`#/machine/${i.id}`}>Open</a> : (
    <div className="row-actions">
      {!i.retired && <button className="btn btn-sm quiet-action" onClick={() => startComplete(i)}>Log service</button>}
      <button className="btn btn-sm equipment-options" aria-label={`More actions for ${i.name}`} onClick={() => setOptions(i)}>•••</button>
    </div>
  )

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Equipment register</h2>
          <div className="sub">{readOnly && <span className="badge b-slate">Read only</span>}</div>
        </div>
        {!readOnly && <button className="btn btn-primary" onClick={() => setRegistering(true)} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><IPlus size={14} /> Add equipment</button>}
      </div>

      {!list.data ? <div className="loading">Loading equipment register…</div> : (
        <>
          <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <KpiCard icon={<IGrid />} title="Registered equipment" value={k.items} unit="types"
              subs={[{ lbl: 'Units', val: k.units }, { lbl: 'Under AMC', val: k.with_amc }]} status={{ text: 'ALL LISTED', tone: 'muted' }} />
            <KpiCard icon={<IWrench />} title="Running" value={<>{k.units_running}<small>/ {k.units} units</small></>}
              subs={[{ lbl: 'Limited use', val: k.units_limited }, { lbl: 'Out of service', val: k.units_down }]}
              status={k.units_down ? { text: `${k.units_down} OUT OF SERVICE`, tone: 'bad' } : k.units_limited ? { text: 'LIMITED USE', tone: 'warn' } : { text: 'OPERATIONAL', tone: 'good' }} link="#/service" />
            <KpiCard icon={<IAlert />} title="Maintenance due" value={k.overdue + k.due_soon}
              subs={[{ lbl: 'Late', val: k.overdue }, { lbl: 'Due soon', val: k.due_soon }]}
              status={k.overdue ? { text: 'LATE JOBS', tone: 'bad' } : k.due_soon ? { text: 'DUE SOON', tone: 'warn' } : { text: 'UP TO DATE', tone: 'good' }} link="#/planning" />
            <KpiCard icon={<IShield />} title="AMC & calibration" value={k.with_amc} unit="types"
              subs={[{ lbl: 'Without cover', val: k.items - k.with_amc }, { lbl: 'Renewals', val: 'tracked' }]} status={{ text: 'CONTRACTS', tone: 'muted' }} link="#/alerts" />
          </div>

          <div className="card">
            <div className="card-head">
              <div className="card-title">Equipment ({visible.length})</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input className="search" placeholder="Search equipment…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search equipment" />
                
                <div className="tabs">
                  {[['', 'All'], ...allGroups.map((g) => [g, g])].map(([v, l]) => (
                    <button key={v} className={`tab ${group === v ? 'active' : ''}`} onClick={() => setGroup(v)}>{l}</button>))}
                </div>
                <button className="btn" aria-pressed={details} onClick={() => setDetails(!details)}>{details ? 'Fewer columns' : 'More columns'}</button>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="t eq">
                <thead><tr><th className="c-name">Equipment</th>{details && <th>Make / model · serial</th>}<th>Bay</th><th>Status</th><th>Next maintenance</th>{details && <><th>Last maintenance</th><th className="num">Value</th></>}<th></th></tr></thead>
                <tbody>
                  {groups.map((g) => (
                    <GroupRows key={g} g={g} columns={details ? 8 : 5}>
                      {visible.filter((i) => displayGroup(i) === g).map((i) => (
                        <tr key={i.id} className={i.retired ? 'removed' : ''}>
                          <td className="c-name"><a href={`#/machine/${i.id}`} className="eq-name">
                            <span className="eq-thumb"><CatIcon id={i.cat_id ?? (i.iot ? 'lift-2p' : '')} size={20} /></span>
                            <span><b>{details ? i.name : shortName(i.name)}</b>{i.qty > 1 && <span className="badge b-slate" style={{ marginLeft: 6 }}>× {i.qty}</span>}
                              {details && i.source === 'user' && <span className="badge b-purple" style={{ marginLeft: 6 }}>NEW</span>}
                              {details && <span className="card-sub eq-sub">{i.asset_tag} · {i.criticality}</span>}</span></a>
                            {(details || readOnly) && i.iot && <a className="eq-iot" href="#/monitoring"><ILift size={12} /> Sensors</a>}</td>
                          {details && <td className="c-model">{i.make}<div className="card-sub" title={i.model}>{i.model}</div><div className="card-sub mono">{i.serial}</div></td>}
                          <td className="nowrap">{String(i.location || '').split(' · ').find((x) => x.startsWith('Bay')) ?? String(i.location || '').split(' · ')[0]}</td>
                          <td>{i.retired ? <span className="badge b-slate">DEACTIVATED</span> : liveState(i.id) && liveState(i.id).status !== 'down' ? <span className="badge b-green">{String(liveState(i.id).status).replace('_', ' ').toUpperCase()}</span> : <Status i={i} />}
                            {details && i.contract && <div className="card-sub">{i.contract.kind} {i.contract.days_left < 0 ? 'lapsed' : `· ${i.contract.days_left} d`}</div>}</td>
                          <td>{i.retired ? <span className="tone-muted">—</span> : <NextService i={i} details={details} />}</td>
                          {details && <>
                          <td><LastService i={i} /></td>
                          <td className="num nowrap">{i.purchase_cost ? inr(i.purchase_cost) : <span className="tone-muted">—</span>}
                            {i.amc_suggested && <div><span className="badge b-purple" title="Repair spend in the last 12 months is above a typical AMC price">AMC SUGGESTED</span></div>}</td>
                          </>}
                          <td>{actions(i)}</td>
                        </tr>
                      ))}
                    </GroupRows>
                  ))}
                </tbody>
              </table>
              {!groups.length && <div className="empty">No equipment matches.</div>}
            </div>
            {(k.retired > 0 || showRemoved) && <div className="foot-note">
              {k.retired > 0 && <label style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} /> Show deactivated ({k.retired})</label>}
              {k.retired === 0 && showRemoved && <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked onChange={() => setShowRemoved(false)} /> Show deactivated</label>}
            </div>}
          </div>
        </>
      )}

      {options && <Modal title={options.name} sub={options.asset_tag} onClose={() => setOptions(null)}>
        <div className="equipment-menu">
          <a className="btn" href={`#/machine/${options.id}`}>View equipment</a>
          {options.iot && <a className="btn" href="#/monitoring">Sensors</a>}
          <button className="btn" onClick={() => { setEditing(options); setOptions(null) }}>{options.retired ? 'Restore' : 'Edit equipment'}</button>
          {!options.retired && <button className="btn" onClick={() => { setReporting(options.id); setOptions(null) }}>Report breakdown</button>}
        </div>
      </Modal>}
      {registering && <RegisterEquipmentModal onClose={() => setRegistering(false)} onDone={list.reload} />}
      {editing && <EditEquipmentModal item={editing} onClose={() => setEditing(null)} onDone={list.reload} />}
      {completing && <CompleteServiceModal asset={{ id: completing.item.id, name: completing.item.name }} plan={completing.plan} plans={completing.plans}
        onClose={() => setCompleting(null)} onDone={list.reload} />}
      {reporting && <RaiseTicket assetId={reporting} onClose={() => setReporting(null)} onCreated={(t) => { setReporting(null); window.location.hash = `#/ticket/${t.id}` }} />}
    </>
  )
}

function GroupRows({ g, columns, children }: { g: string; columns: number; children: React.ReactNode }) {
  return (
    <>
      <tr className="group-row"><td colSpan={columns}>{g}</td></tr>
      {children}
    </>
  )
}
