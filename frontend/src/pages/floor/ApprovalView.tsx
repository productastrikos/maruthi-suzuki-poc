// What the approver sees: machine, problem, work done, checks, photos, bill / certificate, cost, voice note, fix time,
// SLA, and two big buttons: Approve & close / Request changes (reason + optional voice note). Used on the phone and the desktop
// (pages/Approvals.tsx). Problems, checklist lines and send-back reasons are stored in English and shown in the
// approver's language when they are known phrases; the English text is what is sent back to the server.
import { useState } from 'react'
import { postJSON, type Any } from '../../api'
import { useFileUrl } from '../../auth'
import { notifyChanged } from '../../flow'
import { inr } from '../../format'
import { plainTask, t, localDateTime, tEnglish, useLang, approvalAge, type Key } from '../../i18n'
import { ICheckCircle, IUndo } from '../../icons'
import { StatusChip } from '../../status'
import { BackIcon, VoiceNote, type Voice } from './kit'

const EVIDENCE_KEY: Record<string, Key> = { Bill: 'ap.rule.bill', Certificate: 'ap.rule.cert', 'Photo+Checklist': 'ap.rule.photo' }

function slaText(state: string): string {
  if (state === 'met') return t('ap.slaMet')
  if (state === 'breached') return t('ap.slaMissed')
  return t('ap.slaState', { state })
}

/** base: where the decision is posted (the Dealer Admin decides escalated jobs through /api/v1/escalations/approvals). */
export function ApprovalView({ w, reasons, onDone, base = '/api/v1/approvals' }: { w: Any; reasons: string[]; onDone: () => void; base?: string }) {
  useLang()
  const file = useFileUrl()
  const [mode, setMode] = useState<'view' | 'back'>('view')
  const [reason, setReason] = useState('')
  const [voice, setVoice] = useState<Voice | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const act = async (kind: 'approve' | 'send-back') => {
    setBusy(true); setErr('')
    try {
      await postJSON(`${base}/${w.id}/${kind}`, kind === 'approve' ? {} : {
        reason, proofs: voice ? [{ kind: 'voice_note', filename: 'approver-note.webm', mime: voice.mime, data: voice.data }] : [],
      })
      notifyChanged()
      onDone()
    } catch (e) { setErr(tEnglish((e as Error).message)) } finally { setBusy(false) }
  }
  const photos = (w.proofs ?? []).filter((p: Any) => p.mime?.startsWith('image/'))
  const docs = (w.proofs ?? []).filter((p: Any) => !p.mime?.startsWith('image/') && !p.mime?.startsWith('audio/'))
  const audio = (w.proofs ?? []).filter((p: Any) => p.mime?.startsWith('audio/'))
  const rule = EVIDENCE_KEY[w.evidence_rule]
  return (
    <div className="ap-view">
      <div className="ap-head">
        <div>
          <div className="ap-machine">{tEnglish(w.asset.name)}</div>
          <div className="ap-sub">{tEnglish(w.asset.location)} · {w.id} · {t('ap.by', { name: w.submitted_by_name })}</div>
        </div>
        <StatusChip kind="waiting" text={approvalAge(w.waiting_h ?? 0)} />
      </div>
      <dl className="ap-dl">
        {w.problem && <><dt>{t('sum.problem')}</dt><dd>{tEnglish(w.problem)}{w.priority ? ` · ${w.priority}` : ''}</dd></>}
        {w.task && w.task !== w.summary && <><dt>{t('ap.job')}</dt><dd>{plainTask(w.task)}</dd></>}
        <dt>{t('sum.work')}</dt><dd>{tEnglish(w.summary)}</dd>
        <dt>{t('sum.who')}</dt><dd>{w.done_by}</dd>
        <dt>{t('sum.cost')}</dt><dd>{w.cost ? inr(w.cost) : t('sum.noCost')}</dd>
        {w.fixed_at && <><dt>{t('sum.fixed')}</dt><dd>{localDateTime(w.fixed_at)}{w.downtime_h != null && <div className="ap-note">{w.downtime_h < 0 ? t('ap.invalidTime') : t('ap.downtime', { h: w.downtime_h })}</div>}</dd></>}
        {w.sla?.resolution && <><dt>{t('ap.sla')}</dt><dd>{slaText(w.sla.resolution.state)}</dd></>}
        <dt>{t('ap.rule')}</dt><dd>{rule ? t(rule) : w.evidence_rule}{w.cert_valid_until ? ` · ${t('ap.validUntil', { date: localDateTime(w.cert_valid_until).split(',')[0] })}` : ''}</dd>
        {(w.checklist ?? []).length > 0 && <><dt>{t('sum.checks')}</dt><dd>{w.checklist.map((c: Any) => (
          <div key={c.item} className="ap-check">{c.ok ? <span className="tone-good">✓</span> : <span className="tone-bad">✗</span>} {tEnglish(c.item)}</div>))}</dd></>}
      </dl>
      {photos.length > 0 && <div className="ap-photos">{photos.map((p: Any) => (
        <a key={p.id} href={file(p.url)} target="_blank" rel="noreferrer"><img src={file(p.url)} alt={tEnglish(p.label)} /><span>{tEnglish(p.label)}{p.note ? ` · ${tEnglish(p.note)}` : ''}</span></a>))}</div>}
      {docs.length > 0 && <div className="ap-docs">{docs.map((p: Any) => <a key={p.id} href={file(p.url)} target="_blank" rel="noreferrer" className="btn btn-sm">{tEnglish(p.label)}: {p.filename}</a>)}</div>}
      {audio.map((p: Any) => <div key={p.id} className="ap-audio"><span>{t('sum.voice')}</span><audio controls src={file(p.url)} /></div>)}

      {mode === 'view' ? (
        <div className="ap-actions">
          {!w.can_decide && <div className="ap-cannot">{w.cannot_reason === 'You cannot approve your own work' ? t('ap.own') : tEnglish(w.cannot_reason)}</div>}
          <button className="fl-btn primary fl-tall" disabled={!w.can_decide || busy} onClick={() => act('approve')}><ICheckCircle size={22} /> {t('ap.ok')}</button>
          <button className="fl-btn fl-tall" disabled={!w.can_decide || busy} onClick={() => setMode('back')}><IUndo size={22} /> {t('ap.back')}</button>
        </div>
      ) : (
        <div className="ap-back">
          <div className="fl-label">{t('ap.reason')}</div>
          <div className="fl-choice">
            {reasons.map((r) => <button key={r} className={reason === r ? 'on' : ''} aria-pressed={reason === r} onClick={() => setReason(r)}><span>{tEnglish(r)}</span>{reason === r && <span className="fl-tick">✓</span>}</button>)}
          </div>
          <div className="fl-label" style={{ marginTop: 12 }}>{t('wd.voice')}</div>
          <VoiceNote value={voice} onChange={setVoice} />
          <div className="ap-actions">
            <button className="fl-btn fl-tall" onClick={() => setMode('view')}><BackIcon /> {t('btn.back')}</button>
            <button className="fl-btn primary fl-tall" disabled={!reason || busy} onClick={() => act('send-back')}><IUndo size={22} /> {t('ap.back')}</button>
          </div>
        </div>
      )}
      {err && <div className="fl-error">{err}</div>}
    </div>
  )
}
