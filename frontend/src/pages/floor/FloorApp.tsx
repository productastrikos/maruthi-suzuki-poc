// Shop-floor app for technicians and supervisors (and the workshop manager on a phone): Home with four big choices,
// never more than two taps deep, scan first and type last, a summary before sending, help on every screen.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { getJSON, postJSON, usePoll, type Any } from '../../api'
import { clearSession, useSession, type Me } from '../../auth'
import { notifyChanged } from '../../flow'
import { dateTimeIST, timeIST } from '../../format'
import { dueWords, initLang, plainTask, t, useLang, type Key } from '../../i18n'
import en from '../../i18n/en'
import { CatIcon, IAlert, ICheckCircle, IGrid, IList, ILogout, IPlus, IQr, IWrench } from '../../icons'
import { StatusChip, machineStatus, type StatusKind } from '../../status'
import { ApprovalView } from './ApprovalView'
import { BottomBar, CameraCapture, Choices, F, FloorHeader, HeaderTools, NumberPad, QrScanner, VoiceNote, go, type HelpTopic, type Shot, type Voice } from './kit'
import { ROLE_LABEL } from '../../roles'

const words = () => ({ ok: t('st.ok'), late: t('st.late'), down: t('st.notWorking'), partly: t('st.partly'), stopped: t('st.stopped'), due: dueWords })

function jobStatus(j: Any): [StatusKind, string] {
  if (j.state === 'waiting_approval') return ['waiting', t('st.waiting')]
  if (j.state === 'sent_back') return ['sentBack', t('st.sentBack')]
  if (j.kind === 'breakdown') return ['down', t('st.notWorking')]
  return [j.days_left < 0 ? 'late' : 'due', dueWords(j.days_left)]
}

function SidePanel() {
  const me = useSession()
  if (!me) return null
  const manager = me.role === 'workshop_manager' || me.role === 'supervisor'
  return (
    <aside className="fl-side">
      <img src="./astrikos-logo.png" alt="Astrikos" className="fl-side-logo" />
      <div className="fl-side-kicker">Shop-floor phone app</div>
      <h2>Machine Care</h2>
      <p>This is what a technician sees on a phone: four big choices, pictures and words on every button, scan first,
        no typing, voice notes, and Hindi, Kannada or English.</p>
      <div className="fl-side-user"><b>{me.person || me.name}</b><span>{ROLE_LABEL[me.role]} · {me.site_name}</span></div>
      {manager && <a className="fl-side-btn primary" href="#/equipment"><IGrid size={18} /> Open the workshop dashboard</a>}
      <a className="fl-side-btn" href="#/login"><ILogout size={18} /> Switch account</a>
      <div className="fl-side-note">Install it on a phone: open this site on the phone and choose "Add to Home screen".</div>
    </aside>
  )
}

function Shell({ title, help, active, children, onBack, hero }: { title: string; help: HelpTopic; active: string; children: React.ReactNode; onBack?: () => void; hero?: React.ReactNode }) {
  return (
    <div className="fl-app">
      <div className="fl-stage">
        <div className="fl-col">
          {hero ?? <FloorHeader title={title} help={help} onBack={onBack} />}
          <main className="fl-body">{children}</main>
          <BottomBar active={active} />
        </div>
        <SidePanel />
      </div>
    </div>
  )
}

function JobCard({ j, onSeen }: { j: Any; onSeen?: () => void }) {
  const [kind, text] = jobStatus(j)
  const seen = async (e: React.MouseEvent) => {
    e.preventDefault()
    await postJSON(`/api/v1/reminders/${encodeURIComponent(j.alert_id)}/seen`)
    onSeen?.()
  }
  const href = j.state === 'waiting_approval' ? undefined : `${F}/work?job=${j.kind}:${j.id}`
  return (
    <a className={`fl-card fl-job fl-job-${kind}`} href={href} aria-disabled={!href}>
      <div className={`fl-ico fl-ico-${kind}`}><CatIcon id={j.asset?.cat_id ?? (String(j.asset_id).startsWith('GF-L') ? 'lift-2p' : '')} size={26} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="fl-card-title">{j.asset?.name}</div>
        <div className="fl-card-sub">{j.kind === 'breakdown' ? `${t('job.breakdown')}: ${j.task}` : plainTask(j.task)}</div>
        <div style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <StatusChip kind={kind} text={text} />
          {j.vendor && <span className="fl-card-sub">{t('job.outside', { name: j.vendor })}</span>}
        </div>
        {j.state === 'sent_back' && j.sent_back_reason && <div className="fl-warn">{t('job.reason', { reason: j.sent_back_reason })}</div>}
        {j.state === 'todo' && (j.seen ? <div className="fl-card-sub" style={{ marginTop: 6 }}>✓ {t('btn.seen')}</div>
          : <button className="fl-btn fl-small" style={{ marginTop: 8 }} onClick={seen}>👍 {t('btn.okWillDo')}</button>)}
      </div>
      {href && <span className="fl-chev">›</span>}
    </a>
  )
}

// ------------------------------------------------------------------ Home: four big choices, then today's jobs
function Home({ me }: { me: Me }) {
  useLang()
  const home = usePoll<Any>('/api/v1/floor/home', 20000)
  const d = home.data
  const manager = me.role === 'workshop_manager' || me.role === 'supervisor'
  const today = (d?.jobs ?? []).filter((j: Any) => j.state !== 'waiting_approval' && (j.kind === 'breakdown' || j.days_left <= 7 || j.state === 'sent_back'))
  const c = d?.counts
  const hero = (
    <header className="fl-hero">
      <div className="fl-hero-bar">
        <span className="fl-hero-brand">Machine Care</span>
        <HeaderTools help="home" />
      </div>
      <div className="fl-hero-top">
        <div className="fl-avatar">{(me.person || me.name).split(' ').map((w) => w[0]).slice(0, 2).join('')}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="fl-hero-name">{me.person || me.name}</div>
          <div className="fl-hero-sub">{ROLE_LABEL[me.role]} · {me.site_name} · {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}</div>
        </div>
        <a className="fl-hero-switch" href="#/login" title="Switch account"><ILogout size={15} /><span>Switch</span></a>
      </div>
      <div className="fl-stats">
        <a href={`${F}/jobs`} className="fl-stat"><b>{c ? c.late : '–'}</b><span>{t('st.late')}</span></a>
        <a href={`${F}/jobs`} className="fl-stat"><b>{c ? c.due_7 : '–'}</b><span>{t('home.due7')}</span></a>
        <a href={`${F}/jobs`} className="fl-stat"><b>{c ? c.not_working : '–'}</b><span>{t('st.notWorking')}</span></a>
      </div>
    </header>
  )
  return (
    <Shell title={t('home.title')} help="home" active="home" hero={hero}>
      {manager && <a className="fl-btn full primary-outline fl-dash-btn" href="#/equipment" style={{ marginBottom: 14 }}><IGrid size={20} /> Open the workshop dashboard</a>}
      {manager && d && (
        <section style={{ marginBottom: 16 }}>
          <div className="fl-label">{t('home.approvalsFirst')} ({d.counts.approvals})</div>
          {d.approvals.length ? d.approvals.map((w: Any) => (
            <a key={w.id} className="fl-card" href={`${F}/approval/${w.id}`}>
              <div className="fl-ico"><CatIcon id={w.asset.cat_id ?? ''} size={26} /></div>
              <div style={{ flex: 1 }}><div className="fl-card-title">{w.asset.name}</div><div className="fl-card-sub">{w.task ?? w.problem} · {t('ap.by', { name: w.submitted_by_name })}</div></div>
              <StatusChip kind="waiting" text={t('ap.waiting', { h: w.waiting_h })} />
            </a>)) : <div className="fl-note">{t('home.noApprovals')}</div>}
        </section>
      )}
      <div className="fl-big">
        <a className="fl-bigbtn fl-red" href={`${F}/broken`}><i><IAlert size={34} /></i><span>{t('home.broken')}</span></a>
        <a className="fl-bigbtn fl-green" href={`${F}/work`}><i><IWrench size={34} /></i><span>{t('home.work')}</span></a>
        <a className="fl-bigbtn fl-blue" href={`${F}/jobs`}><i><IList size={34} /></i><span>{t('home.jobs')}</span>{d && d.jobs.length > 0 && <em>{d.jobs.length}</em>}</a>
        <a className="fl-bigbtn fl-dark" href={`${F}/scan`}><i><IQr size={34} /></i><span>{t('home.scan')}</span></a>
      </div>
      {manager && d && d.machines_not_working.length > 0 && (
        <section style={{ marginTop: 16 }}>
          <div className="fl-label">{t('home.notWorkingNow')}</div>
          {d.machines_not_working.map((m: Any) => (
            <a key={m.id} className="fl-card" href={`${F}/machine/${m.id}`}><div className="fl-ico"><CatIcon id={m.cat_id ?? ''} size={26} /></div>
              <div style={{ flex: 1 }}><div className="fl-card-title">{m.name}</div><div className="fl-card-sub">{m.open_problem}</div></div>
              <StatusChip kind={m.status === 'stopped' ? 'stopped' : 'down'} text={m.status === 'stopped' ? t('st.stopped') : t('st.notWorking')} /></a>))}
        </section>
      )}
      <section style={{ marginTop: 18 }}>
        <div className="fl-label">{t('home.today')}</div>
        {!d ? <div className="fl-note">{t('loading')}</div> : today.length ? today.slice(0, 5).map((j: Any) => <JobCard key={`${j.kind}${j.id}`} j={j} onSeen={home.reload} />)
          : <div className="fl-note">{t('home.none')}</div>}
        {d && d.jobs.length > 5 && <a className="fl-btn full" href={`${F}/jobs`}>{t('home.more', { n: d.jobs.length })}</a>}
      </section>
      <div className="fl-who">{t('signedInAs', { name: me.person || me.name })} · <button className="fl-link" onClick={() => { clearSession(); go('#/login') }}><ILogout size={15} /> {t('signOut')}</button>
        <span className="src-badge src-demo" style={{ marginLeft: 'auto' }}>{t('demoData')}</span></div>
    </Shell>
  )
}

// ------------------------------------------------------------------ My jobs
function Jobs() {
  useLang()
  const jobs = usePoll<Any[]>('/api/v1/floor/jobs', 20000)
  return (
    <Shell title={t('jobs.title')} help="jobs" active="jobs">
      {!jobs.data ? <div className="fl-note">{t('loading')}</div> : jobs.data.length ? jobs.data.map((j) => <JobCard key={`${j.kind}${j.id}`} j={j} onSeen={jobs.reload} />)
        : <div className="fl-note">{t('jobs.none')}</div>}
    </Shell>
  )
}

// ------------------------------------------------------------------ machines: scan or pick
function MachineList({ onPick, me }: { onPick: (id: string) => void; me: Me }) {
  const list = usePoll<Any[]>('/api/v1/floor/machines', 60000)
  return (
    <div>
      <div className="fl-label">{t('scan.pick')}</div>
      {(list.data ?? []).map((m) => {
        const [k, tx] = machineStatus(m.status, m.late > 0, m.next?.days_left ?? null, words())
        return (
          <button key={m.id} className="fl-card fl-pick" onClick={() => onPick(m.id)}>
            <div className="fl-ico"><CatIcon id={m.cat_id ?? ''} size={26} /></div>
            <div style={{ flex: 1, textAlign: 'left' }}><div className="fl-card-title">{m.name}</div><div className="fl-card-sub">{m.bay}{m.qty > 1 ? ` · ×${m.qty}` : ''}</div></div>
            <StatusChip kind={k} text={tx} />
          </button>)
      })}
      {me.perms.includes('machine.add') && <a className="fl-btn full" href={`${F}/add`} style={{ marginTop: 10 }}><IPlus size={20} /> {t('scan.addMachine')}</a>}
    </div>
  )
}

function Scan({ me }: { me: Me }) {
  useLang()
  const [err, setErr] = useState('')
  const onCode = useCallback(async (code: string) => {
    try { const m = await getJSON(`/api/v1/floor/scan?code=${encodeURIComponent(code)}`); go(`${F}/machine/${m.id}`) } catch { setErr(t('scan.notFound')) }
  }, [])
  return (
    <Shell title={t('scan.title')} help="scan" active="scan">
      <QrScanner onCode={onCode} />
      {err && <div className="fl-error">{err}</div>}
      <MachineList me={me} onPick={(id) => go(`${F}/machine/${id}`)} />
    </Shell>
  )
}

function Machine({ id }: { id: string }) {
  useLang()
  const m = usePoll<Any>(`/api/v1/floor/machine/${id}`, 30000).data
  if (!m) return <Shell title={t('machine.title')} help="scan" active="scan"><div className="fl-note">{t('loading')}</div></Shell>
  const [k, tx] = machineStatus(m.status, m.late > 0, m.next?.days_left ?? null, words())
  return (
    <Shell title={m.name} help="scan" active="scan" onBack={() => history.back()}>
      <div className="fl-card" style={{ alignItems: 'flex-start' }}>
        <div className="fl-ico"><CatIcon id={m.cat_id ?? ''} size={30} /></div>
        <div style={{ flex: 1 }}>
          <div className="fl-card-title">{m.name}</div>
          <div className="fl-card-sub">{t('machine.bay')}: {m.bay} · {m.asset_tag}</div>
          <div style={{ marginTop: 8 }}><StatusChip kind={k} text={tx} big /></div>
          {m.open_problem && <div className="fl-warn">{t('machine.problem', { text: m.open_problem })}</div>}
          {m.next && <div className="fl-card-sub" style={{ marginTop: 6 }}>{t('machine.next', { task: plainTask(m.next.task) })} · {dueWords(m.next.days_left)}</div>}
        </div>
      </div>
      <div className="fl-big" style={{ marginTop: 12 }}>
        <a className="fl-bigbtn fl-red" href={`${F}/broken?machine=${m.id}`}><IAlert size={36} /><span>{t('home.broken')}</span></a>
        <a className="fl-bigbtn fl-green" href={m.jobs.length ? `${F}/work?job=${m.jobs[0].kind}:${m.jobs[0].id}` : `${F}/work`}><IWrench size={36} /><span>{t('home.work')}</span></a>
      </div>
      {m.jobs.map((j: Any) => <JobCard key={`${j.kind}${j.id}`} j={j} />)}
      {m.recent.length > 0 && <><div className="fl-label" style={{ marginTop: 14 }}>{t('machine.recent')}</div>
        {m.recent.map((r: Any) => <div key={r.ts} className="fl-card fl-plain"><div><div className="fl-card-title" style={{ fontSize: 15 }}>{r.summary}</div>
          <div className="fl-card-sub">{dateTimeIST(r.ts)} · {r.by}</div></div></div>)}</>}
    </Shell>
  )
}

// ------------------------------------------------------------------ Machine not working
const ISSUES: Record<string, Key[]> = {
  'lift-2p': ['issue.notLifting', 'issue.notLowering', 'issue.lockStuck', 'issue.noise', 'issue.noPower', 'issue.other'],
  gas: ['issue.wrongReadings', 'issue.calDue', 'issue.notStarting', 'issue.other'],
  align: ['issue.wrongReadings', 'issue.calDue', 'issue.notStarting', 'issue.other'],
  balance: ['issue.wrongReadings', 'issue.calDue', 'issue.noise', 'issue.other'],
  wrench: ['issue.calDue', 'issue.notStarting', 'issue.leak', 'issue.broken', 'issue.other'],
  oil: ['issue.wrongReadings', 'issue.calDue', 'issue.leak', 'issue.other'],
  batt: ['issue.noPower', 'issue.wrongReadings', 'issue.broken', 'issue.other'],
}
const DEFAULT_ISSUES: Key[] = ['issue.notStarting', 'issue.leak', 'issue.noise', 'issue.broken', 'issue.other']

function Steps({ n, of }: { n: number; of: number }) {
  return <div className="fl-steps-bar">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</div>
}

function Broken({ me, machineId }: { me: Me; machineId: string }) {
  useLang()
  const machines = usePoll<Any[]>('/api/v1/floor/machines', 60000).data
  const [mid, setMid] = useState(machineId)
  const [step, setStep] = useState(machineId ? 1 : 0)
  const [issue, setIssue] = useState<Key | ''>('')
  const [impact, setImpact] = useState<'' | 'down' | 'limited' | 'running'>('')
  const [shot, setShot] = useState<Shot | null>(null)
  const [voice, setVoice] = useState<Voice | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState<Any>(null)
  const m = machines?.find((x) => x.id === mid)
  const opts = ISSUES[m?.cat_id ?? ''] ?? DEFAULT_ISSUES
  const send = async () => {
    setBusy(true); setErr('')
    try {
      const proofs = [
        ...(shot ? [{ kind: 'photo', filename: shot.filename, mime: shot.mime, data: shot.data, captured_in_app: shot.in_app, captured_at: shot.captured_at }] : []),
        ...(voice ? [{ kind: 'voice_note', filename: 'voice-note.webm', mime: voice.mime, data: voice.data }] : [])]
      const tk = await postJSON('/api/v1/tickets', {
        asset_id: mid, title: issue ? en[issue] : 'Not working', impact, source: 'QR scan', category: issue === 'issue.calDue' || issue === 'issue.wrongReadings' ? 'Calibration' : 'Mechanical',
        description: `${issue ? en[issue] : ''}. Reported on the shop-floor app.`, proofs,
      })
      notifyChanged()
      setDone(tk)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const back = () => (step > (machineId ? 1 : 0) ? setStep(step - 1) : history.back())
  if (done) {
    return (
      <Shell title={t('bd.title')} help="bd" active="broken">
        <div className="fl-done"><ICheckCircle size={72} /><div className="fl-h">{t('bd.sent')}</div><div className="fl-card-sub">{t('bd.sentJob', { id: done.id })}</div>
          <a className="fl-btn primary full fl-tall" href={`${F}/home`}>{t('btn.home')}</a></div>
      </Shell>)
  }
  return (
    <Shell title={t('bd.title')} help="bd" active="broken" onBack={back}>
      <Steps n={step + 1} of={6} />
      {step === 0 && <><div className="fl-h">{t('bd.pickMachine')}</div><MachineList me={me} onPick={(id) => { setMid(id); setStep(1) }} /></>}
      {step === 1 && m && <><div className="fl-machine-line"><CatIcon id={m.cat_id ?? ''} size={22} /> {m.name}</div><div className="fl-h">{t('bd.what')}</div>
        <Choices options={opts.map((k) => [k, t(k)] as [Key, string])} value={issue} onPick={(v) => { setIssue(v); setStep(2) }} /></>}
      {step === 2 && <><div className="fl-h">{t('bd.canUse')}</div>
        <Choices options={[['down', t('bd.stopped'), '⛔'], ['limited', t('bd.little'), '⚠️'], ['running', t('bd.yes'), '✅']]} value={impact} onPick={(v) => { setImpact(v); setStep(3) }} /></>}
      {step === 3 && <><div className="fl-h">{t('bd.photo')}</div><div className="fl-note">{t('bd.photoOptional')}</div>
        <CameraCapture label={t('bd.photo')} shot={shot} onShot={setShot} />
        <div className="fl-actions"><button className="fl-btn fl-tall" onClick={() => setStep(4)}>{shot ? t('btn.next') : t('btn.skip')}</button></div></>}
      {step === 4 && <><div className="fl-h">{t('wd.voice')}</div><VoiceNote value={voice} onChange={setVoice} />
        <div className="fl-actions"><button className="fl-btn primary fl-tall" onClick={() => setStep(5)}>{voice ? t('btn.next') : t('btn.skip')}</button></div></>}
      {step === 5 && m && (
        <>
          <div className="fl-h">{t('sum.title')}</div>
          <dl className="fl-sum">
            <dt>{t('sum.machine')}</dt><dd><CatIcon id={m.cat_id ?? ''} size={18} /> {m.name}</dd>
            <dt>{t('sum.problem')}</dt><dd>{issue && t(issue)}</dd>
            <dt>{t('sum.canUse')}</dt><dd>{impact === 'down' ? t('bd.stopped') : impact === 'limited' ? t('bd.little') : t('bd.yes')}</dd>
            <dt>{t('sum.photos')}</dt><dd>{shot ? <img src={shot.preview} alt="" className="fl-thumb" /> : '—'}</dd>
            <dt>{t('sum.voice')}</dt><dd>{voice ? <audio controls src={voice.url} /> : '—'}</dd>
          </dl>
          {err && <div className="fl-error">{err}</div>}
          <div className="fl-actions">
            <button className="fl-btn fl-tall" onClick={() => setStep(4)}>{t('btn.back')}</button>
            <button className="fl-btn primary fl-tall fl-grow" disabled={busy || !issue || !impact} onClick={send}>{busy ? t('btn.sending') : `➤ ${t('btn.send')}`}</button>
          </div>
        </>
      )}
    </Shell>
  )
}

// ------------------------------------------------------------------ Work done -> send for approval
function needsFor(job: Any, outside: boolean, cost: number): 'Bill' | 'Certificate' | 'Photo+Checklist' {
  if (job?.evidence === 'Certificate' || (job?.task_type === 'Calibration' && outside)) return 'Certificate'
  if (outside || cost > 0) return 'Bill'
  return 'Photo+Checklist'
}

function WorkDone({ me, jobRef }: { me: Me; jobRef: string }) {
  useLang()
  const jobs = usePoll<Any[]>('/api/v1/floor/jobs', 60000).data
  const [ref, setRef] = useState(jobRef)
  const job = useMemo(() => jobs?.find((j) => `${j.kind}:${j.id}` === ref), [jobs, ref])
  const [step, setStep] = useState(0)
  const [outside, setOutside] = useState<'' | 'me' | 'outside'>('')
  const [paid, setPaid] = useState<'' | 'no' | 'yes'>('')
  const [amount, setAmount] = useState('')
  const [fixed, setFixed] = useState<'' | 'now' | 'hour' | 'pick'>('')
  const [fixedIso, setFixedIso] = useState('')
  const [checks, setChecks] = useState<Record<string, boolean>>({})
  const [photo, setPhoto] = useState<Shot | null>(null)
  const [bill, setBill] = useState<Shot | null>(null)
  const [cert, setCert] = useState<Shot | null>(null)
  const [certUntil, setCertUntil] = useState('')
  const [voice, setVoice] = useState<Voice | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState<Any>(null)
  useEffect(() => { if (jobRef) setStep(1) }, [jobRef])
  const isOutside = outside === 'outside'
  const cost = paid === 'yes' ? Number(amount || 0) : 0
  const rule = needsFor(job, isOutside, cost)
  const breakdown = job?.kind === 'breakdown'
  const checklist: string[] = job?.checklist ?? []
  const missing: string[] = []
  if (rule === 'Photo+Checklist') {
    if (!photo) missing.push(t('wd.needPhoto'))
    if (checklist.some((c) => checks[c] === undefined)) missing.push(t('wd.needChecks'))
  }
  if (rule === 'Bill' && !bill) missing.push(t('wd.needBill'))
  if (rule === 'Certificate') {
    if (!cert) missing.push(t('wd.needCert'))
    if (!certUntil) missing.push(t('wd.needCertDate'))
  }
  const fixedTs = fixed === 'hour' ? Date.now() / 1000 - 3600 : fixed === 'pick' && fixedIso ? Date.parse(fixedIso) / 1000 : Date.now() / 1000
  // screens: 1 who, 2 paid, 3 fixed (repairs), 4 checks (in-house), 5 photos, 6 voice, 7 summary
  const flow = [1, 2, ...(breakdown ? [3] : []), ...(rule === 'Photo+Checklist' ? [4] : []), 5, 6, 7]
  const idx = Math.max(0, flow.indexOf(step))
  const next = () => setStep(flow[Math.min(flow.length - 1, idx + 1)])
  const back = () => (idx > 0 ? setStep(flow[idx - 1]) : jobRef ? history.back() : setStep(0))
  const shotProof = (s: Shot, kind: string) => ({ kind, filename: s.filename, mime: s.mime, data: s.data, captured_in_app: s.in_app, captured_at: s.captured_at })
  const send = async () => {
    setBusy(true); setErr('')
    try {
      const proofs = [
        ...(photo ? [shotProof(photo, 'photo')] : []), ...(bill ? [shotProof(bill, 'invoice')] : []), ...(cert ? [shotProof(cert, 'certificate')] : []),
        ...(voice ? [{ kind: 'voice_note', filename: 'voice-note.webm', mime: voice.mime, data: voice.data }] : [])]
      const w = await postJSON('/api/v1/work/submit', {
        kind: job.kind, plan_id: job.kind === 'planned' ? job.id : undefined, ticket_id: job.kind === 'breakdown' ? job.id : undefined,
        done_by_id: isOutside ? job.vendor_id || '' : me.tech_id || '', cost, fixed_at: breakdown ? fixedTs : undefined,
        checklist: rule === 'Photo+Checklist' ? checklist.map((c) => ({ item: c, ok: checks[c] })) : [],
        cert_valid_until: certUntil ? Date.parse(`${certUntil}T12:00:00+05:30`) / 1000 : undefined, proofs,
      })
      notifyChanged()
      setDone(w)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  if (done) {
    return (
      <Shell title={t('wd.title')} help="wd" active="work">
        <div className="fl-done"><ICheckCircle size={72} /><div className="fl-h">{t('wd.sent')}</div>
          <div className="fl-card-sub">{t('wd.sentHelp', { who: done.approver_role === 'supervisor' ? t('wd.supervisor') : t('wd.manager') })}</div>
          <StatusChip kind="waiting" text={t('st.waiting')} big />
          <a className="fl-btn primary full fl-tall" href={`${F}/home`}>{t('btn.home')}</a></div>
      </Shell>)
  }
  if (step === 0 || !job) {
    const open = (jobs ?? []).filter((j) => j.state !== 'waiting_approval')
    return (
      <Shell title={t('wd.title')} help="wd" active="work">
        <div className="fl-h">{t('wd.pickJob')}</div>
        {!jobs ? <div className="fl-note">{t('loading')}</div> : open.length ? open.map((j) => (
          <button key={`${j.kind}${j.id}`} className="fl-card fl-pick" onClick={() => { setRef(`${j.kind}:${j.id}`); setStep(1) }}>
            <div className="fl-ico"><CatIcon id={j.asset?.cat_id ?? ''} size={26} /></div>
            <div style={{ flex: 1, textAlign: 'left' }}><div className="fl-card-title">{j.asset?.name}</div><div className="fl-card-sub">{j.kind === 'breakdown' ? `${t('job.breakdown')}: ${j.task}` : plainTask(j.task)}</div></div>
            <StatusChip kind={jobStatus(j)[0]} text={jobStatus(j)[1]} />
          </button>)) : <div className="fl-note">{t('wd.noJobs')}</div>}
      </Shell>)
  }
  return (
    <Shell title={t('wd.title')} help="wd" active="work" onBack={back}>
      <Steps n={idx + 1} of={flow.length} />
      <div className="fl-machine-line"><CatIcon id={job.asset?.cat_id ?? ''} size={22} /> {job.asset?.name} · {job.kind === 'breakdown' ? job.task : plainTask(job.task)}</div>
      {step === 1 && <><div className="fl-h">{t('wd.who')}</div>
        <Choices options={[['me', `${t('wd.me')} (${me.person || me.name})`, '🧑‍🔧'] as ['me', string, string],
          ...(job.vendor_id ? [['outside', `${t('wd.outsideCo')}: ${job.vendor ?? job.assignee}`, '🏢'] as ['outside', string, string]] : [])]}
          value={outside} onPick={(v) => { setOutside(v); next() }} /></>}
      {step === 2 && <><div className="fl-h">{t('wd.paid')}</div>
        <Choices options={[['no', t('btn.no'), '✋'], ['yes', t('btn.yes'), '₹']]} value={paid} onPick={(v) => { setPaid(v); if (v === 'no') next() }} />
        {paid === 'yes' && <><div className="fl-label" style={{ marginTop: 12 }}>{t('wd.amount')}</div><NumberPad value={amount} onChange={setAmount} />
          <div className="fl-actions"><button className="fl-btn primary fl-tall fl-grow" disabled={!Number(amount)} onClick={next}>{t('btn.next')}</button></div></>}</>}
      {step === 3 && <><div className="fl-h">{t('wd.fixedWhen')}</div>
        <Choices options={[['now', t('wd.justNow'), '⏱'], ['hour', t('wd.hourAgo'), '🕐'], ['pick', t('wd.pickTime'), '📅']]} value={fixed} onPick={(v) => { setFixed(v); if (v !== 'pick') next() }} />
        {fixed === 'pick' && <><input type="datetime-local" className="fl-input" value={fixedIso} max={new Date(Date.now() + 19800_000).toISOString().slice(0, 16)} onChange={(e) => setFixedIso(e.target.value)} />
          <div className="fl-actions"><button className="fl-btn primary fl-tall fl-grow" disabled={!fixedIso} onClick={next}>{t('btn.next')}</button></div></>}</>}
      {step === 4 && <><div className="fl-h">{t('wd.checks')}</div><div className="fl-note">{t('wd.checkHelp')}</div>
        {checklist.map((c) => (
          <div key={c} className="fl-check"><div className="fl-check-text">{c}</div>
            <div className="fl-yn"><button className={checks[c] === true ? 'on yes' : ''} onClick={() => setChecks({ ...checks, [c]: true })}>✓ {t('btn.yes')}</button>
              <button className={checks[c] === false ? 'on no' : ''} onClick={() => setChecks({ ...checks, [c]: false })}>✗ {t('btn.no')}</button></div></div>))}
        <div className="fl-actions"><button className="fl-btn primary fl-tall fl-grow" disabled={checklist.some((c) => checks[c] === undefined)} onClick={next}>{t('btn.next')}</button></div></>}
      {step === 5 && <>
        {rule === 'Bill' && <CameraCapture label={t('wd.photoBill')} shot={bill} onShot={setBill} />}
        {rule === 'Certificate' && <><CameraCapture label={t('wd.photoCert')} shot={cert} onShot={setCert} />
          <div className="fl-label" style={{ marginTop: 12 }}>{t('wd.certUntil')}</div>
          <input type="date" className="fl-input" value={certUntil} onChange={(e) => setCertUntil(e.target.value)} /></>}
        <div style={{ marginTop: 12 }}><CameraCapture label={t('wd.photoWork')} shot={photo} onShot={setPhoto} /></div>
        <div className="fl-actions"><button className="fl-btn primary fl-tall fl-grow" onClick={next}>{t('btn.next')}</button></div></>}
      {step === 6 && <><div className="fl-h">{t('wd.voice')}</div><VoiceNote value={voice} onChange={setVoice} />
        <div className="fl-actions"><button className="fl-btn primary fl-tall fl-grow" onClick={next}>{voice ? t('btn.next') : t('btn.skip')}</button></div></>}
      {step === 7 && (
        <>
          <div className="fl-h">{t('sum.title')}</div>
          <dl className="fl-sum">
            <dt>{t('sum.machine')}</dt><dd><CatIcon id={job.asset?.cat_id ?? ''} size={18} /> {job.asset?.name}</dd>
            <dt>{t('sum.work')}</dt><dd>{job.kind === 'breakdown' ? `${job.task} – repaired` : plainTask(job.task)}</dd>
            <dt>{t('sum.who')}</dt><dd>{isOutside ? job.vendor ?? t('wd.outsideCo') : me.person || me.name}</dd>
            <dt>{t('sum.cost')}</dt><dd>{cost ? `₹ ${cost.toLocaleString('en-IN')}` : t('sum.noCost')}</dd>
            {breakdown && <><dt>{t('sum.fixed')}</dt><dd>{timeIST(fixedTs)}</dd></>}
            {rule === 'Photo+Checklist' && <><dt>{t('sum.checks')}</dt><dd>{checklist.map((c) => <div key={c}>{checks[c] ? '✓' : '✗'} {c}</div>)}</dd></>}
            <dt>{t('sum.photos')}</dt><dd className="fl-thumbs">{[photo, bill, cert].filter(Boolean).map((s, i) => <img key={i} src={s!.preview} alt="" className="fl-thumb" />)}{![photo, bill, cert].some(Boolean) && '—'}</dd>
            <dt>{t('sum.voice')}</dt><dd>{voice ? <audio controls src={voice.url} /> : '—'}</dd>
          </dl>
          {missing.length > 0 && <div className="fl-missing"><b>{t('sum.missing')}:</b>{missing.map((x) => <div key={x}>• {x}</div>)}</div>}
          {err && <div className="fl-error">{err}</div>}
          <div className="fl-actions">
            <button className="fl-btn fl-tall" onClick={back}>{t('btn.back')}</button>
            <button className="fl-btn primary fl-tall fl-grow" disabled={busy || missing.length > 0} onClick={send}>{busy ? t('btn.sending') : `➤ ${t('btn.sendApproval')}`}</button>
          </div>
        </>
      )}
    </Shell>
  )
}

// ------------------------------------------------------------------ approvals on the phone
function Approvals() {
  useLang()
  const a = usePoll<Any>('/api/v1/approvals', 20000)
  return (
    <Shell title={t('ap.title')} help="ap" active="home">
      {(a.data?.items ?? []).map((w: Any) => (
        <a key={w.id} className="fl-card" href={`${F}/approval/${w.id}`}><div className="fl-ico"><CatIcon id={w.asset.cat_id ?? ''} size={26} /></div>
          <div style={{ flex: 1 }}><div className="fl-card-title">{w.asset.name}</div><div className="fl-card-sub">{w.task ?? w.problem}</div></div>
          <StatusChip kind="waiting" text={t('ap.waiting', { h: w.waiting_h })} /></a>))}
      {a.data && !a.data.items.length && <div className="fl-note">{t('home.noApprovals')}</div>}
    </Shell>
  )
}

function ApprovalScreen({ id }: { id: string }) {
  useLang()
  const a = usePoll<Any>('/api/v1/approvals', 30000)
  const w = a.data?.items.find((x: Any) => x.id === id)
  return (
    <Shell title={t('ap.title')} help="ap" active="home" onBack={() => history.back()}>
      {!a.data ? <div className="fl-note">{t('loading')}</div> : w ? <ApprovalView w={w} reasons={a.data.reasons} onDone={() => go(`${F}/home`)} />
        : <div className="fl-done"><ICheckCircle size={60} /><div className="fl-h">{t('ap.done')}</div><a className="fl-btn primary full" href={`${F}/home`}>{t('btn.home')}</a></div>}
    </Shell>
  )
}

// ------------------------------------------------------------------ add machine (types allowed for this outlet's format)
function AddMachine({ me }: { me: Me }) {
  useLang()
  const allowed = usePoll<Any>('/api/v1/master/allowed-types', 600000).data
  const bays = usePoll<Any[]>('/api/v1/bays', 600000).data
  const [step, setStep] = useState(0)
  const [type, setType] = useState<Any>(null)
  const [bay, setBay] = useState('')
  const [make, setMake] = useState('')
  const [imp, setImp] = useState<'' | 'Normal' | 'Very important'>('')
  const [tag, setTag] = useState('')
  const [scan, setScan] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState<Any>(null)
  const makes = ['ATS ELGi', 'Launch', 'Manatec', 'Ingersoll Rand', 'Exide', 'Tushaco', 'Other']
  const save = async () => {
    setBusy(true); setErr('')
    try {
      setSaved(await postJSON('/api/v1/equipment', { type_code: type.type_code, bay_id: bay, make: make === 'Other' ? '' : make,
        criticality: imp || type.default_importance, asset_tag: tag || undefined }))
      notifyChanged()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const onCode = useCallback((c: string) => { setTag(c.replace(/^.*\//, '').slice(0, 40)); setScan(false); setStep(5) }, [])
  if (saved) {
    return <Shell title={t('add.title')} help="home" active="scan"><div className="fl-done"><ICheckCircle size={72} /><div className="fl-h">{t('add.saved')}</div>
      <div className="fl-card-sub">{saved.name} · {saved.asset_tag}</div><div className="fl-note">{t('add.later')}</div>
      <a className="fl-btn primary full fl-tall" href={`${F}/machine/${saved.id}`}>{t('machine.title')}</a></div></Shell>
  }
  return (
    <Shell title={t('add.title')} help="home" active="scan" onBack={() => (step ? setStep(step - 1) : history.back())}>
      <Steps n={step + 1} of={6} />
      {step === 0 && <><div className="fl-h">{t('add.kind')}</div>
        <div className="fl-tiles">{(allowed?.types ?? []).map((ty: Any) => (
          <button key={ty.type_code} className={type?.type_code === ty.type_code ? 'on' : ''} onClick={() => { setType(ty); setStep(1) }}>
            <CatIcon id={ty.icon} size={30} /><span>{ty.name}</span></button>))}</div>
        {me.perms.includes('machine.request_type') && <a className="fl-btn full" href="#/equipment?ask=1" style={{ marginTop: 12 }}>{t('add.askType')}</a>}</>}
      {step === 1 && <><div className="fl-h">{t('add.bay')}</div>
        <Choices options={(bays ?? []).map((b) => [b.id, b.label] as [string, string])} value={bay} onPick={(v) => { setBay(v); setStep(2) }} /></>}
      {step === 2 && <><div className="fl-h">{t('add.make')}</div>
        <Choices options={makes.map((m) => [m, m === 'Other' ? t('add.otherMake') : m] as [string, string])} value={make} onPick={(v) => { setMake(v); setStep(3) }} /></>}
      {step === 3 && <><div className="fl-h">{t('add.important')}</div>
        <Choices options={[['Normal', t('add.normal'), '●'], ['Very important', t('add.very'), '★']]} value={imp} onPick={(v) => { setImp(v); setStep(4) }} /></>}
      {step === 4 && <><div className="fl-h">{t('add.sticker')}</div>
        {scan ? <QrScanner onCode={onCode} /> : <button className="fl-btn primary full fl-tall" onClick={() => setScan(true)}><IQr size={24} /> {t('scan.title')}</button>}
        <div className="fl-actions"><button className="fl-btn fl-tall fl-grow" onClick={() => { setTag(''); setStep(5) }}>{t('add.stickerSkip')}</button></div></>}
      {step === 5 && type && <>
        <div className="fl-h">{t('sum.title')}</div>
        <dl className="fl-sum">
          <dt>{t('sum.machine')}</dt><dd><CatIcon id={type.icon} size={18} /> {type.name}</dd>
          <dt>{t('machine.bay')}</dt><dd>{bays?.find((b) => b.id === bay)?.label}</dd>
          <dt>{t('add.make')}</dt><dd>{make === 'Other' ? '—' : make}</dd>
          <dt>{t('add.important')}</dt><dd>{imp === 'Very important' ? t('add.very') : t('add.normal')}</dd>
          <dt>QR</dt><dd>{tag || '—'}</dd>
        </dl>
        <div className="fl-note">{t('add.later')}</div>
        {err && <div className="fl-error">{err}</div>}
        <div className="fl-actions"><button className="fl-btn fl-tall" onClick={() => setStep(4)}>{t('btn.back')}</button>
          <button className="fl-btn primary fl-tall fl-grow" disabled={busy} onClick={save}>{t('btn.save')}</button></div></>}
    </Shell>
  )
}

// ------------------------------------------------------------------ router
export default function FloorApp({ parts }: { parts: string[] }) {
  const me = useSession()
  useEffect(() => { initLang(me?.id, me?.lang) }, [me?.id, me?.lang])
  useLang()
  if (!me) return null
  const q = new URLSearchParams(window.location.hash.split('?')[1] || '')
  const screen = parts[1] || 'home'
  if (screen === 'scan') return <Scan me={me} />
  if (screen === 'machine' && parts[2]) return <Machine key={parts[2]} id={parts[2]} />
  if (screen === 'broken') return <Broken key={q.get('machine') || 'none'} me={me} machineId={q.get('machine') || ''} />
  if (screen === 'work') return <WorkDone key={q.get('job') || 'pick'} me={me} jobRef={q.get('job') || ''} />
  if (screen === 'jobs') return <Jobs />
  if (screen === 'approvals') return <Approvals />
  if (screen === 'approval' && parts[2]) return <ApprovalScreen id={parts[2]} />
  if (screen === 'add') return <AddMachine me={me} />
  return <Home me={me} />
}
