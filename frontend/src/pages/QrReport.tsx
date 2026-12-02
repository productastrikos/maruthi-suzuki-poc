import { useEffect, useState } from 'react'
import { getJSON, postJSON, type Any } from '../api'

const ISSUES: Record<string, string[]> = {
  lift: ['Not lifting', 'Not lowering', 'Lock not releasing', 'Oil leak', 'Noise / jerky', 'Other'],
  'Wheel alignment': ['Cameras not detecting', 'Wrong readings', 'Turntable stuck', 'Software error', 'Other'],
  'Wheel balancing': ['Inconsistent readings', 'Not spinning', 'Display error', 'Other'],
  'Compressed air': ['Low pressure', 'Water in air line', 'Tripping / stopping', 'Noise / leak', 'Other'],
  'AC service': ['Vacuum not reached', 'Gas recovery fault', 'Scale / display error', 'Other'],
  'Emission testing (PUC)': ['Calibration due', 'Leak test failing', 'Readings unstable', 'Printer / software', 'Other'],
}

export default function QrReport({ assetId }: { assetId: string }) {
  const [asset, setAsset] = useState<Any>(null)
  const [issue, setIssue] = useState('')
  const [impact, setImpact] = useState('')
  const [name, setName] = useState('')
  const [done, setDone] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (assetId.startsWith('EQ-')) getJSON(`/api/v1/assets/${assetId}`).then((a) => setAsset({ ...a.asset, kind: 'equipment' }))
    else getJSON('/api/v1/workshop').then((w) => {
      const l = w.lifts.find((x: Any) => x.id === assetId)
      if (l) setAsset({ id: l.id, name: `2-Post Lift ${l.id}`, location: `${l.floor_name} · Bay ${String(l.bay).padStart(2, '0')}`, asset_tag: l.asset_tag, category: 'lift', kind: 'lift' })
    })
  }, [assetId])
  if (!asset) return <div className="qr-page"><div className="phone"><div className="phone-body">Loading…</div></div></div>
  const opts = ISSUES[asset.kind === 'lift' ? 'lift' : asset.category] || ['Not working', 'Other']
  const submit = async () => {
    setBusy(true)
    try {
      const t = await postJSON('/api/v1/tickets', {
        asset_id: asset.id, title: issue, category: issue === 'Calibration due' || issue.includes('reading') ? 'Calibration' : 'Mechanical',
        impact, source: 'QR scan', reported_by: name || 'Bay technician',
        description: `${issue}. Reported from QR tag ${asset.asset_tag}.`,
      })
      setDone(t)
    } finally { setBusy(false) }
  }
  return (
    <div className="qr-page">
      <div className="phone">
        <div className="phone-head">
          <img src="./astrikos-logo.png" alt="Astrikos" style={{ height: 22, filter: 'brightness(1.6)' }} />
          <div style={{ fontWeight: 700, fontSize: 16, marginTop: 10 }}>{asset.name}</div>
          <div style={{ opacity: 0.7, fontSize: 12 }}>{asset.location} · {asset.asset_tag}</div>
        </div>
        {done ? (
          <div className="phone-body">
            <div style={{ fontSize: 40, textAlign: 'center' }}>✅</div>
            <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 16 }}>Breakdown reported</div>
            <div style={{ textAlign: 'center' }} className="card-sub">Ticket <b className="mono">{done.id}</b> · assigned to {done.sla?.assignee?.name}</div>
            <div className="hint" style={{ textAlign: 'center' }}>The downtime clock has started. You will get an update when the technician is on the way.</div>
            <a className="btn btn-primary" style={{ textAlign: 'center' }} href={`#/ticket/${done.id}`}>View ticket</a>
          </div>
        ) : (
          <div className="phone-body">
            <div>
              <div className="field"><label>1 · What is the problem?</label></div>
              <div className="big-choice">{opts.map((o) => <button key={o} className={issue === o ? 'on' : ''} onClick={() => setIssue(o)}>{o}</button>)}</div>
            </div>
            <div>
              <div className="field"><label>2 · Can it still be used?</label></div>
              <div className="big-choice" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                {[['down', 'No'], ['limited', 'Partly'], ['running', 'Yes']].map(([v, l]) => <button key={v} className={impact === v ? 'on' : ''} onClick={() => setImpact(v)}>{l}</button>)}
              </div>
            </div>
            <div className="field"><label>Your name (optional)</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bay 4 technician" /></div>
            <button className="btn btn-primary" style={{ padding: 12, fontSize: 14 }} disabled={!issue || !impact || busy} onClick={submit}>3 · Report breakdown</button>
          </div>
        )}
      </div>
    </div>
  )
}
