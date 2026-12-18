// Approvals queue for the workshop manager (and the supervisor for small, routine in-house jobs).
import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { CatIcon } from '../icons'
import { StatusChip } from '../status'
import { ApprovalView } from './floor/ApprovalView'

export default function Approvals() {
  const a = usePoll<Any>('/api/v1/approvals', 15000)
  const [open, setOpen] = useState<string | null>(new URLSearchParams(window.location.hash.split('?')[1] || '').get('id'))
  const items: Any[] = a.data?.items ?? []
  const cur = items.find((w) => w.id === open) ?? items.find((w) => w.can_decide) ?? items[0]
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Approvals</h2>
          <div className="sub">Work done is closed only after a second person checks it · nobody approves their own work · the machine's
            "not working" time stopped at the fix time; waiting for approval is counted separately</div>
        </div>
      </div>
      {!a.data ? <div className="loading">Loading approvals…</div> : !items.length ? <div className="card"><div className="empty">Nothing is waiting for approval.</div></div> : (
        <div className="grid" style={{ gridTemplateColumns: 'minmax(280px, 1fr) 2fr', alignItems: 'start' }}>
          <div className="card">
            <div className="card-head"><div><div className="card-title">Waiting for approval ({items.length})</div>
              <div className="card-sub">After {a.data.wait_limit_h} h: a supervisor's item goes to the workshop manager; a manager's item shows on the Dealer Admin's escalated items</div></div></div>
            <div className="list" style={{ marginTop: 6 }}>
              {items.map((w) => (
                <button key={w.id} className={`list-item ap-row ${cur?.id === w.id ? 'on' : ''}`} onClick={() => setOpen(w.id)}>
                  <div className="li-ico"><CatIcon id={w.asset.cat_id ?? ''} size={18} /></div>
                  <div className="li-main" style={{ textAlign: 'left' }}>
                    <div className="li-title">{w.asset.name}</div>
                    <div className="li-detail">{w.task ?? w.problem} · by {w.submitted_by_name}</div>
                    <div style={{ marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <StatusChip kind="waiting" text={`Waiting ${w.waiting_h} h`} />
                      <span className="badge b-slate">{w.approver_role === 'supervisor' ? 'SUPERVISOR OR MANAGER' : 'MANAGER'}</span>
                      {!w.can_decide && <span className="badge b-red">{w.cannot_reason === 'You cannot approve your own work' ? 'YOUR OWN WORK' : 'NOT YOURS TO APPROVE'}</span>}
                    </div>
                  </div>
                </button>))}
            </div>
          </div>
          <div className="card" style={{ padding: 16 }}>
            {cur && <ApprovalView key={cur.id} w={cur} reasons={a.data.reasons} onDone={() => { setOpen(null); a.reload() }} />}
          </div>
        </div>
      )}
    </>
  )
}
