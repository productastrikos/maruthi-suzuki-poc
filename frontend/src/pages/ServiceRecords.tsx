import { Fragment, useMemo, useState } from 'react'
import { StatusChip } from '../status'
import { usePoll, type Any } from '../api'
import { DetailRow, KpiCard, MoreBtn, useOpenRow } from '../components'
import { can, useFileUrl, useSession } from '../auth'
import { dateYIST, dateTimeIST, duration, inr, inrShort } from '../format'
import { IFile, IRupee, ITicket, IWrench } from '../icons'
import { Impact, Priority, TicketStatus } from '../maint'
import { CompleteServiceModal, DocIcon, DueBadge, KIND_LABEL, PROOF_KINDS, ProofChips, RepairDoneModal } from '../serviceUi'

const KIND_TONE: Record<string, string> = { 'Breakdown repair': 'b-red', 'Planned maintenance': 'b-blue', 'PM visit': 'b-blue', Calibration: 'b-purple' }
const DOC_TONE: Record<string, string> = { challan: 'b-purple', po: 'b-blue', invoice: 'b-green' }
const ATTACHED: Record<string, string> = { asset: 'Uploaded', service: 'Maintenance record', ticket: 'Repair ticket' }

type Tab = 'board' | 'awaiting' | 'approval' | 'done' | 'docs'

export default function ServiceRecords() {
  const me = useSession()
  const file = useFileUrl()
  const initial = (new URLSearchParams(window.location.hash.split('?')[1] || '').get('tab') as Tab) || 'board'
  const [openRow, toggleRow] = useOpenRow()
  const [tab, setTab] = useState<Tab>(['board', 'awaiting', 'approval', 'done', 'docs'].includes(initial) ? initial : 'board')
  const waiting = usePoll<Any>('/api/v1/waiting-approval', 15000)
  const wItems: Any[] = waiting.data?.items ?? []
  const awaiting = usePoll<Any>('/api/v1/service/awaiting', 15000)
  const records = usePoll<Any[]>('/api/v1/service/records?limit=400', 15000)
  const docs = usePoll<Any[]>('/api/v1/documents?limit=400', 15000)
  const sum = usePoll<Any>('/api/v1/flow/summary', 15000)
  const [completing, setCompleting] = useState<Any>(null)
  const [resolving, setResolving] = useState<Any>(null)
  const [kind, setKind] = useState('')
  const [withDocs, setWithDocs] = useState('')
  const [docKind, setDocKind] = useState('')
  const [q, setQ] = useState('')
  const refresh = () => { awaiting.reload(); records.reload(); sum.reload(); docs.reload() }
  const recs: Any[] = useMemo(() => records.data ?? [], [records.data])
  const allDocs: Any[] = useMemo(() => docs.data ?? [], [docs.data])
  const kinds = useMemo(() => [...new Set(recs.map((r) => r.kind))], [recs])
  const text = (t: string) => !q || t.toLowerCase().includes(q.toLowerCase())
  const shown = recs.filter((r) => (!kind || r.kind === kind) && (!withDocs || (withDocs === 'with' ? r.proofs.length : !r.proofs.length))
    && text(`${r.asset.name} ${r.summary} ${r.by} ${r.ticket_id || ''}`))
  const shownDocs = allDocs.filter((d) => (!docKind || d.kind === docKind) && text(`${d.asset.name} ${d.filename} ${d.ref_no || ''} ${d.note || ''} ${d.uploaded_by || ''}`))
  const s = sum.data?.completion
  const breakdowns: Any[] = awaiting.data?.breakdowns ?? []
  const planned: Any[] = awaiting.data?.planned ?? []
  const nDocs = (k: string[]) => allDocs.filter((d) => k.includes(d.kind)).length

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Maintenance Completion</h2>
          <div className="sub">Every job from open to closed: what still has to be done, what waits for a second person's approval, and what was finished.</div>
        </div>
      </div>

      {s && (
        <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <KpiCard icon={<ITicket />} title="Open work" value={s.breakdowns + s.planned}
            subs={[{ lbl: 'Not working', val: s.breakdowns }, { lbl: 'Due / late', val: s.planned }]}
            status={s.breakdowns + s.planned ? { text: 'OPEN WORK', tone: 'warn' } : { text: 'ALL CLOSED', tone: 'good' }} />
          <KpiCard icon={<IWrench />} title="Completed · 30 days" value={s.completed_30d} subs={[{ lbl: 'Records', val: recs.length }, { lbl: 'Next due', val: 'auto-updated' }]}
            status={{ text: 'UPDATED ON SAVE', tone: 'muted' }} />
          <KpiCard icon={<IRupee />} title="Who did the work · 30 days" value={<>{s.in_house_30d}<small> in-house</small></>}
            subs={[{ lbl: 'Vendors', val: `${s.outside_30d} jobs` }, { lbl: 'Vendor spend', val: inrShort(s.outside_cost_30d) }]}
            status={{ text: wItems.length ? `${wItems.length} WAITING FOR APPROVAL` : 'APPROVED WORK', tone: wItems.length ? 'warn' : 'muted' }} />
          <KpiCard icon={<IFile />} title="Documents on File" value={allDocs.length}
            subs={[{ lbl: 'Challans / POs', val: nDocs(['challan', 'po']) }, { lbl: 'Invoices', val: nDocs(['invoice']) }]}
            status={{ text: 'DASHBOARD + SHOP FLOOR', tone: 'muted' }} />
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'board'} className={`tab ${tab === 'board' ? 'active' : ''}`} onClick={() => setTab('board')}>Work board</button>
            <button role="tab" aria-selected={tab === 'awaiting'} className={`tab ${tab === 'awaiting' ? 'active' : ''}`} onClick={() => setTab('awaiting')}>Open work ({breakdowns.filter((t) => t.status !== 'waiting_approval').length + planned.length})</button>
            <button role="tab" aria-selected={tab === 'approval'} className={`tab ${tab === 'approval' ? 'active' : ''}`} onClick={() => setTab('approval')}>Waiting for approval ({wItems.length})</button>
            <button role="tab" aria-selected={tab === 'done'} className={`tab ${tab === 'done' ? 'active' : ''}`} onClick={() => setTab('done')}>Completed ({recs.length})</button>
            
            <button role="tab" aria-selected={tab === 'docs'} className={`tab ${tab === 'docs' ? 'active' : ''}`} onClick={() => setTab('docs')}>Documents ({allDocs.length})</button>
          </div>
          {tab === 'done' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input className="search" placeholder="Search equipment, work, vendor…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search maintenance records" />
              <select className="role-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Work type"><option value="">All types</option>{kinds.map((x) => <option key={x}>{x}</option>)}</select>
              <select className="role-select" value={withDocs} onChange={(e) => setWithDocs(e.target.value)} aria-label="Documents filter">
                <option value="">All records</option><option value="with">With documents</option><option value="without">Without documents</option></select>
            </div>
          )}
          {tab === 'docs' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input className="search" placeholder="Search equipment, file, reference no…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search documents" />
              <select className="role-select" value={docKind} onChange={(e) => setDocKind(e.target.value)} aria-label="Document type">
                <option value="">All document types</option>{PROOF_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </div>
          )}
        </div>

        {tab === 'board' && (() => {
          const todo: Any[] = [...breakdowns.filter((t) => t.status !== 'waiting_approval').map((t) => ({ kind: 'repair', t })), ...planned.map((p) => ({ kind: 'plan', p }))]
          const since = Date.now() / 1000 - 30 * 86400
          const done = recs.filter((r) => r.ts >= since)
          return (
            <div className="kb kb-3">
              <div className="kb-col kb-red">
                <div className="kb-head"><div><b>To do</b><span>Machines not working, and maintenance late or due soon</span></div><em>{todo.length}</em></div>
                <div className="kb-cards">
                  {todo.map((x) => x.kind === 'repair' ? (
                    <div key={x.t.id} className="kb-card wo-repair">
                      <div className="wo-type"><span className="badge b-red">REPAIR</span><Priority p={x.t.priority} /><Impact i={x.t.impact} /></div>
                      <div className="kb-task big">{x.t.title}</div>
                      <div className="kb-machine sm">{x.t.asset.name}<span className="card-sub"> · {x.t.asset.location}</span></div>
                      <div className="kb-foot"><span>Open for <b>{duration(x.t.age_s)}</b></span><span>{x.t.sla.assignee ? x.t.sla.assignee.name : <span className="badge b-red">UNASSIGNED</span>}</span></div>
                      <div className="kb-btns">{can(me, 'work.do') && <button className="btn btn-primary" onClick={() => setResolving(x.t)}>Repair done</button>}
                        <a className="btn" href={`#/ticket/${x.t.id}`}>Ticket</a></div>
                    </div>) : (
                    <div key={x.p.id} className="kb-card">
                      <div className="wo-type"><span className="badge b-blue">PLANNED</span><DueBadge state={x.p.state} days={x.p.days_left} /></div>
                      <div className="kb-task big">{x.p.task}</div>
                      <div className="kb-machine sm">{x.p.asset.name}<span className="card-sub"> · {x.p.asset.location}</span></div>
                      <div className="kb-foot"><span>Due <b>{dateYIST(x.p.due)}</b></span><span>{x.p.vendor ?? 'In-house'}</span></div>
                      {can(me, 'work.do') && <div className="kb-btns"><button className="btn btn-primary" onClick={() => setCompleting(x.p)}>Work done</button></div>}
                    </div>))}
                  {!todo.length && <div className="kb-empty">Nothing open</div>}
                </div>
              </div>
              <div className="kb-col kb-amber">
                <div className="kb-head"><div><b>Waiting for approval</b><span>Done, a second person checks the proof</span></div><em>{wItems.length}</em></div>
                <div className="kb-cards">
                  {wItems.map((w) => (
                    <div key={w.id} className="kb-card">
                      <div className="wo-type"><span className={`badge ${w.ticket_id ? 'b-red' : 'b-blue'}`}>{w.ticket_id ? 'REPAIR' : 'PLANNED'}</span>
                        <StatusChip kind={w.late ? 'late' : 'waiting'} text={`Waiting ${w.waiting_h} h`} /></div>
                      <div className="kb-task big">{w.task ?? w.problem}</div>
                      <div className="kb-machine sm">{w.asset.name}</div>
                      <div className="kb-foot"><span>By <b>{w.done_by}</b></span><span>{w.cost ? inr(w.cost) : 'No cost'}</span></div>
                      <div className="kb-foot"><span className="card-sub">Approver: {w.approver}</span><span>{w.evidence.map((e: string, i: number) => <span key={i} className="chip">{e === 'photo' ? 'Photo' : e === 'invoice' ? 'Bill' : e}</span>)}</span></div>
                      {can(me, 'work.approve') && <div className="kb-btns"><a className="btn btn-primary" href={`#/approvals?id=${w.id}`}>Review</a></div>}
                    </div>))}
                  {!wItems.length && <div className="kb-empty">Nothing waiting</div>}
                </div>
              </div>
              <div className="kb-col kb-green">
                <div className="kb-head"><div><b>Done · last 30 days</b><span>Approved and closed; the next due date moved on</span></div><em>{done.length}</em></div>
                <div className="kb-cards">
                  {done.slice(0, 15).map((r) => (
                    <div key={r.id} className="kb-card done">
                      <div className="wo-type"><span className={`badge ${KIND_TONE[r.kind] || 'b-slate'}`}>{r.kind.toUpperCase()}</span><span className="card-sub">{dateYIST(r.ts)}</span></div>
                      <div className="kb-task">{r.summary}</div>
                      <div className="kb-machine sm">{r.asset.name}</div>
                      <div className="kb-foot"><span>{r.by}</span><span>{r.cost ? inr(r.cost) : '—'}{r.proofs.length ? ` · ${r.proofs.length} doc${r.proofs.length > 1 ? 's' : ''}` : ''}</span></div>
                    </div>))}
                  {done.length > 15 && <button className="btn btn-sm" onClick={() => setTab('done')}>See all {done.length} in Completed</button>}
                  {!done.length && <div className="kb-empty">Nothing closed in 30 days</div>}
                </div>
              </div>
            </div>)
        })()}

        {tab === 'awaiting' && (
          <div style={{ padding: '4px 0 10px' }}>
            <div className="group-lbl" style={{ padding: '10px 16px 0' }}>Breakdown repairs</div>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Machine</th><th>Problem</th><th>Status</th><th className="num">Open for</th><th></th></tr></thead>
                <tbody>
                  {breakdowns.map((t) => (
                    <Fragment key={t.id}>
                    <tr className="row-click" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) toggleRow(t.id) }}>
                      <td><b>{t.asset.name}</b><div className="card-sub">{t.asset.location}</div></td>
                      <td>{t.title}<div className="card-sub"><Impact i={t.impact} /></div></td>
                      <td><TicketStatus s={t.status} /></td>
                      <td className="num">{duration(t.age_s)}</td>
                      <td><div className="row-actions" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>{t.status === 'waiting_approval' ? <button className="btn btn-sm" onClick={() => setTab('approval')}>Waiting for approval</button>
                        : can(me, 'work.do') && <button className="btn btn-sm btn-primary" onClick={() => setResolving(t)}>Send for approval</button>}
                        <MoreBtn open={openRow === t.id} onClick={() => toggleRow(t.id)} /></div></td>
                    </tr>
                    {openRow === t.id && (
                      <DetailRow cols={5} items={[
                        ['Ticket', <><a className="mono" href={`#/ticket/${t.id}`}>{t.id}</a> · opened {dateTimeIST(t.opened_at)}</>],
                        ['Priority', <Priority p={t.priority} />],
                        ['Assigned to', t.sla.assignee ? t.sla.assignee.name : <span className="badge b-red">UNASSIGNED</span>],
                      ]}><a className="btn btn-sm" href={`#/ticket/${t.id}`}>Open ticket</a></DetailRow>)}
                    </Fragment>))}
                </tbody>
              </table>
              {awaiting.data && !breakdowns.length && <div className="empty">No open breakdowns.</div>}
            </div>
            <div className="group-lbl" style={{ padding: '14px 16px 0' }}>Planned maintenance · late or due soon</div>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Equipment</th><th>Planned task</th><th>Due</th><th>Done by</th><th></th></tr></thead>
                <tbody>
                  {planned.map((p) => (
                    <tr key={p.id}>
                      <td><b>{p.asset.name}</b><div className="card-sub">{p.asset.location}</div></td>
                      <td style={{ maxWidth: 380 }}>{p.task}<div className="card-sub">{p.every_label}</div></td>
                      <td>{dateYIST(p.due)} <DueBadge state={p.state} days={p.days_left} /></td>
                      <td>{p.vendor ?? 'In-house'}</td>
                      <td>{can(me, 'work.do') && <button className="btn btn-sm btn-primary" onClick={() => setCompleting(p)}>Send for approval</button>}</td>
                    </tr>))}
                </tbody>
              </table>
              {awaiting.data && !planned.length && <div className="empty">Nothing late or due soon.</div>}
            </div>
          </div>
        )}

        {tab === 'approval' && (
          <div className="table-wrap" style={{ padding: '4px 0 10px' }}>
            <table className="t">
              <thead><tr><th>Machine</th><th>Work</th><th>Waiting</th><th></th></tr></thead>
              <tbody>{wItems.map((w) => (
                <Fragment key={w.id}>
                <tr className="row-click" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) toggleRow(w.id) }}>
                  <td><b>{w.asset.name}</b><div className="card-sub">{w.ticket_id ? 'Repair' : 'Planned maintenance'}</div></td>
                  <td style={{ maxWidth: 420 }}>{w.task ?? w.problem}</td>
                  <td><StatusChip kind={w.late ? 'late' : 'waiting'} text={`${w.waiting_h} h`} /></td>
                  <td><div className="row-actions" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                    {can(me, 'work.approve') && <a className="btn btn-sm btn-primary" href={`#/approvals?id=${w.id}`}>Open</a>}
                    <MoreBtn open={openRow === w.id} onClick={() => toggleRow(w.id)} /></div></td>
                </tr>
                {openRow === w.id && (
                  <DetailRow cols={4} items={[
                    ['Ticket', w.ticket_id ? <a className="mono" href={`#/ticket/${w.ticket_id}`}>{w.ticket_id}</a> : null],
                    ['Bill', w.cost ? inrShort(w.cost) : null],
                    ['Done by', <>{w.done_by} · sent by {w.submitted_by_name}</>],
                    ['Evidence', w.evidence.map((e: string, i: number) => <span key={i} className="chip">{e === 'photo' ? 'Photo (in-app)' : e === 'invoice' ? 'Bill' : e}</span>)],
                    ['Who approves', w.approver],
                  ]} />)}
                </Fragment>))}</tbody>
            </table>
            {waiting.data && !wItems.length && <div className="empty">Nothing is waiting for approval.</div>}
          </div>
        )}

        {tab === 'done' && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Date</th><th>Machine</th><th>Work</th><th className="num">Cost</th><th></th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <Fragment key={r.id}>
                  <tr className="row-click" onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) toggleRow(r.id) }}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dateYIST(r.ts)}</td>
                    <td><b>{r.asset.name}</b><div className="card-sub">{r.asset.location}</div></td>
                    <td style={{ maxWidth: 460 }}>{r.summary}</td>
                    <td className="num">{r.cost ? inr(r.cost) : '—'}</td>
                    <td style={{ textAlign: 'right' }}><MoreBtn open={openRow === r.id} onClick={() => toggleRow(r.id)} /></td>
                  </tr>
                  {openRow === r.id && (
                    <DetailRow cols={5} items={[
                      ['Type', <span className={`badge ${KIND_TONE[r.kind] || 'b-slate'}`}>{r.kind.toUpperCase()}</span>],
                      ['Done by', r.by],
                      ['Ticket', r.ticket_id ? <a href={`#/ticket/${r.ticket_id}`} className="mono">{r.ticket_id}</a> : null],
                      ['Documents', r.proofs.length ? <ProofChips proofs={r.proofs} /> : 'None'],
                    ]} />)}
                  </Fragment>))}
              </tbody>
            </table>
            {records.data && !shown.length && <div className="empty">No maintenance records match.</div>}
          </div>
        )}

        {tab === 'docs' && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Uploaded</th><th>Document</th><th>Type</th><th>Reference no.</th><th>Equipment</th><th>Linked to</th><th>By</th></tr></thead>
              <tbody>
                {shownDocs.map((d) => (
                  <tr key={d.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dateTimeIST(d.uploaded_at)}</td>
                    <td><a href={file(d.url)} target="_blank" rel="noreferrer" className="doc-link"><span className="doc-ico"><DocIcon mime={d.mime} /></span>{d.filename}</a>
                      {d.note && <div className="card-sub">{d.note}</div>}</td>
                    <td><span className={`badge ${DOC_TONE[d.kind] || 'b-slate'}`}>{(KIND_LABEL[d.kind] || d.label).toUpperCase()}</span></td>
                    <td className="mono">{d.ref_no || '—'}{d.doc_date && <div className="card-sub">{dateYIST(d.doc_date)}</div>}</td>
                    <td><b>{d.asset.name}</b><div className="card-sub">{d.asset.location}</div></td>
                    <td>{d.attached_to === 'ticket' ? <a href={`#/ticket/${d.ref_id}`} className="mono">{d.ref_id}</a> : ATTACHED[d.attached_to]}</td>
                    <td>{d.uploaded_by || '—'}</td>
                  </tr>))}
              </tbody>
            </table>
            {docs.data && !shownDocs.length && <div className="empty">No documents match.</div>}
            <div className="foot-note"><span>Delivery challans and purchase orders are uploaded from the shop-floor screens (Documents) or attached when maintenance is marked done.</span></div>
          </div>
        )}
      </div>

      {completing && <CompleteServiceModal asset={{ id: completing.asset_id, name: completing.asset.name }} plan={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
      {resolving && <RepairDoneModal ticket={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); refresh() }} />}
    </>
  )
}
