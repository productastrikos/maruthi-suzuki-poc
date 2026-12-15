import { useMemo, useState } from 'react'
import { usePoll, type Any } from '../api'
import { KpiCard } from '../components'
import { FlowBar } from '../flow'
import { dateYIST, dateTimeIST, duration, inr, inrShort } from '../format'
import { IClock, IRupee, ITicket, IWrench } from '../icons'
import { Impact, Priority, TicketStatus } from '../maint'
import { CompleteServiceModal, DueBadge, ProofChips, ResolveTicketModal } from '../serviceUi'

const KIND_TONE: Record<string, string> = { 'Breakdown repair': 'b-red', 'Planned service': 'b-blue', 'PM visit': 'b-blue', Calibration: 'b-purple' }

export default function ServiceRecords() {
  const [tab, setTab] = useState<'awaiting' | 'done'>('awaiting')
  const awaiting = usePoll<Any>('/api/v1/service/awaiting', 8000)
  const records = usePoll<Any[]>('/api/v1/service/records?limit=400', 10000)
  const sum = usePoll<Any>('/api/v1/flow/summary', 10000)
  const [completing, setCompleting] = useState<Any>(null)
  const [resolving, setResolving] = useState<Any>(null)
  const [kind, setKind] = useState('')
  const [proof, setProof] = useState('')
  const [q, setQ] = useState('')
  const refresh = () => { awaiting.reload(); records.reload(); sum.reload() }
  const recs: Any[] = useMemo(() => records.data ?? [], [records.data])
  const kinds = useMemo(() => [...new Set(recs.map((r) => r.kind))], [recs])
  const shown = recs.filter((r) => (!kind || r.kind === kind) && (!proof || (proof === 'with' ? r.proofs.length : !r.proofs.length))
    && (!q || `${r.asset.name} ${r.summary} ${r.by} ${r.ticket_id || ''}`.toLowerCase().includes(q.toLowerCase())))
  const s = sum.data?.completion
  const breakdowns: Any[] = awaiting.data?.breakdowns ?? []
  const planned: Any[] = awaiting.data?.planned ?? []
  const withProof = recs.filter((r) => r.proofs.length).length
  const platformRecs = recs.filter((r) => r.source !== 'seed' || r.proofs.length)   // recorded on the platform (not pre-platform history)

  return (
    <>
      <FlowBar step={4} />
      <div className="page-head">
        <div>
          <h2>Service Completion &amp; Proof</h2>
          <div className="sub">Close the loop: a repair or maintenance is recorded as done only with its invoice, service report or photo attached</div>
        </div>
      </div>

      {s && (
        <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <KpiCard icon={<ITicket />} title="Awaiting Completion" value={s.breakdowns + s.planned}
            subs={[{ lbl: 'Breakdowns', val: s.breakdowns }, { lbl: 'Due / overdue', val: s.planned }]}
            status={s.breakdowns + s.planned ? { text: 'OPEN WORK', tone: 'warn' } : { text: 'ALL CLOSED', tone: 'good' }} />
          <KpiCard icon={<IWrench />} title="Completed · 30 days" value={s.completed_30d} subs={[{ lbl: 'Records', val: recs.length }, { lbl: 'With proof', val: withProof }]}
            status={{ text: 'UPDATED ON SAVE', tone: 'muted' }} />
          <KpiCard icon={<IRupee />} title="Service Spend · 30 days" value={inrShort(s.spend_30d)} subs={[{ lbl: 'Backed by', val: 'invoices' }]} status={{ text: 'PER INVOICE', tone: 'muted' }} />
          <KpiCard icon={<IClock />} title="Proof Coverage" value={platformRecs.length ? Math.round((platformRecs.filter((r) => r.proofs.length).length / platformRecs.length) * 100) : '–'} unit="%"
            subs={[{ lbl: 'Recorded here', val: platformRecs.length }, { lbl: 'Pre-platform history', val: `${recs.length - withProof} · no document` }]}
            status={{ text: 'PROOF REQUIRED ON SAVE', tone: 'good' }} />
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'awaiting'} className={`tab ${tab === 'awaiting' ? 'active' : ''}`} onClick={() => setTab('awaiting')}>Awaiting completion ({breakdowns.length + planned.length})</button>
            <button role="tab" aria-selected={tab === 'done'} className={`tab ${tab === 'done' ? 'active' : ''}`} onClick={() => setTab('done')}>Completed with proof ({recs.length})</button>
          </div>
          {tab === 'done' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input className="search" placeholder="Search equipment, work, vendor…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search service records" />
              <select className="role-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Service type"><option value="">All types</option>{kinds.map((x) => <option key={x}>{x}</option>)}</select>
              <select className="role-select" value={proof} onChange={(e) => setProof(e.target.value)} aria-label="Proof filter">
                <option value="">Any proof</option><option value="with">With document</option><option value="without">Legacy · no document</option></select>
            </div>
          )}
        </div>

        {tab === 'awaiting' && (
          <div style={{ padding: '4px 0 10px' }}>
            <div className="group-lbl" style={{ padding: '10px 16px 0' }}>Breakdown repairs · resolve with the repair invoice or report</div>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Ticket</th><th>Equipment</th><th>Issue</th><th>Status</th><th>Assigned to</th><th className="num">Open for</th><th></th></tr></thead>
                <tbody>
                  {breakdowns.map((t) => (
                    <tr key={t.id}>
                      <td className="mono"><a href={`#/ticket/${t.id}`}>{t.id}</a><div className="card-sub">{dateTimeIST(t.opened_at)}</div></td>
                      <td><b>{t.asset.name}</b><div className="card-sub">{t.asset.location}</div></td>
                      <td>{t.title}<div className="card-sub"><Priority p={t.priority} /> <Impact i={t.impact} /></div></td>
                      <td><TicketStatus s={t.status} /></td>
                      <td>{t.sla.assignee ? t.sla.assignee.name : <span className="badge b-red">UNASSIGNED</span>}</td>
                      <td className="num">{duration(t.age_s)}</td>
                      <td><div className="row-actions"><button className="btn btn-sm btn-primary" onClick={() => setResolving(t)}>Resolve with proof</button>
                        <a className="btn btn-sm" href={`#/ticket/${t.id}`}>Open</a></div></td>
                    </tr>))}
                </tbody>
              </table>
              {awaiting.data && !breakdowns.length && <div className="empty">No open breakdowns.</div>}
            </div>
            <div className="group-lbl" style={{ padding: '14px 16px 0' }}>Planned maintenance · overdue or due soon</div>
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
                      <td><button className="btn btn-sm btn-primary" onClick={() => setCompleting(p)}>Mark done</button></td>
                    </tr>))}
                </tbody>
              </table>
              {awaiting.data && !planned.length && <div className="empty">Nothing overdue or due soon.</div>}
            </div>
          </div>
        )}

        {tab === 'done' && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Date</th><th>Equipment</th><th>Service</th><th>Type</th><th>Done by</th><th className="num">Cost</th><th>Proof</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={r.legacy ? 'legacy' : ''}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dateYIST(r.ts)}</td>
                    <td><b>{r.asset.name}</b><div className="card-sub">{r.asset.location}</div></td>
                    <td style={{ maxWidth: 420 }}>{r.summary}{r.ticket_id && <div className="card-sub"><a href={`#/ticket/${r.ticket_id}`} className="mono">{r.ticket_id}</a></div>}</td>
                    <td><span className={`badge ${KIND_TONE[r.kind] || 'b-slate'}`}>{r.kind.toUpperCase()}</span></td>
                    <td>{r.by}</td>
                    <td className="num">{r.cost ? inr(r.cost) : '—'}</td>
                    <td>{r.proofs.length ? <ProofChips proofs={r.proofs} /> : <span className="badge b-slate" title="Recorded before document proof was required">LEGACY · NO DOCUMENT</span>}</td>
                  </tr>))}
              </tbody>
            </table>
            {records.data && !shown.length && <div className="empty">No service records match.</div>}
          </div>
        )}
      </div>

      {completing && <CompleteServiceModal asset={{ id: completing.asset_id, name: completing.asset.name }} plan={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
      {resolving && <ResolveTicketModal ticket={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); refresh() }} />}
    </>
  )
}
