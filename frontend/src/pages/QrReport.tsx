import { useEffect, useState } from 'react'
import { getJSON, postJSON, type Any } from '../api'
import { ICheckCircle } from '../icons'
import { t, type Key } from '../i18n'
import { loadRole } from '../roles'

// Opened by scanning a machine's QR sticker on the shop floor: plain words only (i18n/en.ts).
const ISSUES: Record<string, Key[]> = {
  lift: ['issue.notLifting', 'issue.notLowering', 'issue.lockStuck', 'issue.uneven', 'issue.noise', 'issue.other'],
  'Wheel alignment': ['issue.camera', 'issue.wrongReadings', 'issue.turntable', 'issue.software', 'issue.other'],
  'Wheel balancing': ['issue.inconsistent', 'issue.notSpinning', 'issue.display', 'issue.other'],
  'Compressed air': ['issue.lowPressure', 'issue.water', 'issue.tripping', 'issue.leak', 'issue.other'],
  'Emission testing (PUC)': ['issue.calDue', 'issue.leakTest', 'issue.unstable', 'issue.printer', 'issue.other'],
}
const CALIBRATION_ISSUES: Key[] = ['issue.calDue', 'issue.wrongReadings', 'issue.inconsistent', 'issue.unstable']

export default function QrReport({ assetId }: { assetId: string }) {
  const [asset, setAsset] = useState<Any>(null)
  const [issue, setIssue] = useState<Key | ''>('')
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
  if (!asset) return <div className="qr-page"><div className="phone"><div className="phone-body">{t('loading')}</div></div></div>
  const opts: Key[] = ISSUES[asset.kind === 'lift' ? 'lift' : asset.category] || ['issue.notWorking', 'issue.other']
  const submit = async () => {
    if (!issue) return
    setBusy(true)
    try {
      const tk = await postJSON('/api/v1/tickets', {
        asset_id: asset.id, title: t(issue), category: CALIBRATION_ISSUES.includes(issue) ? 'Calibration' : 'Mechanical',
        impact, source: 'QR scan', reported_by: name || 'Bay technician',
        description: `${t(issue)}. ${t('qr.reportedBy', { tag: asset.asset_tag })}`,
      })
      setDone(tk)
    } finally { setBusy(false) }
  }
  const tech = loadRole() === 'tech'      // technicians go back to their own screens, not the desktop ticket page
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
            <div className="tone-good" style={{ textAlign: 'center' }}><ICheckCircle size={44} /></div>
            <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 16 }}>{t('qr.doneTitle')}</div>
            <div style={{ textAlign: 'center' }} className="card-sub">{t('qr.doneJob', { id: done.id, name: done.sla?.assignee?.name ?? '—' })}</div>
            <div className="hint" style={{ textAlign: 'center' }}>{t('qr.doneHint')}</div>
            {tech
              ? <a className="btn btn-primary" style={{ textAlign: 'center' }} href="#/floor/home">{t('btn.home')}</a>
              : <a className="btn btn-primary" style={{ textAlign: 'center' }} href={`#/ticket/${done.id}`}>{t('qr.viewJob')}</a>}
          </div>
        ) : (
          <div className="phone-body">
            <div>
              <div className="field"><label>{t('qr.q1')}</label></div>
              <div className="big-choice">{opts.map((o) => <button key={o} className={issue === o ? 'on' : ''} onClick={() => setIssue(o)}>{t(o)}</button>)}</div>
            </div>
            <div>
              <div className="field"><label>{t('qr.q2')}</label></div>
              <div className="big-choice" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                {([['down', 'qr.no'], ['limited', 'qr.partly'], ['running', 'qr.yes']] as [string, Key][]).map(([v, l]) => (
                  <button key={v} className={impact === v ? 'on' : ''} onClick={() => setImpact(v)}>{t(l)}</button>))}
              </div>
            </div>
            <div className="field"><label>{t('qr.name')}</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('qr.namePh')} /></div>
            <button className="btn btn-primary" style={{ padding: 12, fontSize: 14 }} disabled={!issue || !impact || busy} onClick={submit}>{t('qr.send')}</button>
          </div>
        )}
      </div>
    </div>
  )
}
