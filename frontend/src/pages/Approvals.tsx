// Approvals queue for the workshop manager (and the supervisor for small, routine in-house jobs).
import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { CatIcon } from '../icons'
import { elapsed, shortTask, shortName } from '../workshopText'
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
        </div>
      </div>
      {!a.data ? <div className="loading">Loading approvals…</div> : !items.length ? <div className="card"><div className="empty">Nothing is waiting for approval.</div></div> : (
        <div className="grid" style={{ gridTemplateColumns: 'minmax(280px, 1fr) 2fr', alignItems: 'start' }}>
          <div className="card">
            <div className="card-head"><div><div className="card-title" title={`Escalates after ${a.data.wait_limit_h} hours`}>Pending review ({items.length})</div></div></div>
            <div className="list" style={{ marginTop: 6 }}>
              {items.map((w) => (
                <button key={w.id} className={`list-item ap-row ${cur?.id === w.id ? 'on' : ''}`} onClick={() => setOpen(w.id)}>
                  <div className="li-ico"><CatIcon id={w.asset.cat_id ?? ''} size={18} /></div>
                  <div className="li-main" style={{ textAlign: 'left' }}>
                    <div className="li-title">{shortName(w.asset.name)}</div>
                    <div className="li-detail">{shortTask(w.task ?? w.problem)}</div>
                  </div>
                  <span className="queue-age" title={w.can_decide ? 'Time pending' : w.cannot_reason}>{w.can_decide ? elapsed(w.waiting_h) : 'Review only'}</span>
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
