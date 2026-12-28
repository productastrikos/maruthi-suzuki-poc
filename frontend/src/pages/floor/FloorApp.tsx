// Shop-floor app for technicians and supervisors (and the workshop manager on a phone): Home with four big choices,
// never more than two taps deep, scan first and type last, a summary before sending, help on every screen.
// Job cards show the machine name and a two-word job name (task.* key from the server); the long task text only on the
// job (Work done) and machine screens. "Work done" and "Machine not working" are exactly four steps each.
import { useCallback, useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { getJSON, postJSON, usePoll, type Any } from '../../api'
import { clearSession, getToken, useSession, type Me } from '../../auth'
import { apiUrl } from '../../config'
import { notifyChanged } from '../../flow'
import { dueWords, initLang, locale, plainTask, t, localDateTime, tEnglish, tk, useLang, approvalAge, type Key } from '../../i18n'
import en from '../../i18n/en'
import { CatIcon, IAlert, ICalendar, ICheckCircle, IClock, IGrid, IHome, IList, ILogout, IPlus, IQr, IWrench, IX } from '../../icons'
import { StatusChip, machineStatus, type StatusKind } from '../../status'
import { ApprovalView } from './ApprovalView'
import {
  BackIcon, BottomBar, CameraCapture, Choices, CompanyIcon, CrossIcon, F, FloorHeader, HeaderTools, IssueIcon, NextBar, NextIcon,
  NumberPad, PersonIcon, QrScanner, SendIcon, StopIcon, Steps, TaskIcon, TickIcon, UsageBar, UseIcon, VoiceNote, go,
  type HelpTopic, type Shot, type Voice,
} from './kit'
import { DASHBOARD_PATH } from '../../roles'

// ------------------------------------------------------------------ shared helpers
const isBoss = (me: Me) => me.role === 'workshop_manager' || me.role === 'supervisor'
const words = () => ({ ok: t('st.ok'), late: t('st.late'), down: t('st.notWorking'), partly: t('st.partly'), stopped: t('st.stopped'), due: dueWords })
const roleName = (me: Me) => tk(`role.${me.role}`, me.role_label)
const catOf = (j: Any) => j.asset?.cat_id ?? (String(j.asset_id).startsWith('GF-L') ? 'lift-2p' : '')
/** Two-word job name in the worker's language ("Grease screws"); English from the server when the key is unknown. */
const jobName = (j: Any) => tk(j.short_key, j.short || (j.kind === 'breakdown' ? t('job.breakdown') : plainTask(j.task ?? '')))
const problemName = (key: string | null | undefined, text: string | null | undefined) => tk(key, tEnglish(text))
/** "Bay 02 · Tech" with the bay type in the worker's language. */
function bayLabel(m: Any): string {
  const num = String(m.bay_number ?? '').replace(/^[A-Z]+-/, '')
  if (m.bay_type_key && num) return `${t('bay.n', { n: num })} · ${tk(m.bay_type_key, '')}`
  return tEnglish(m.bay_short || m.bay)
}
const BAY_KEY: Record<string, Key> = { ELEC: 'bay.elec', TWO_TECH: 'bay.twoTech', EXP: 'bay.express', TECH: 'bay.tech', DIAG: 'bay.diag', BODY: 'bay.body', ALIGN: 'bay.align', WASH: 'bay.wash', PARK: 'bay.park' }

/** Technicians see only their own jobs: other people's and outside-company repairs never appear. */
const mineToDo = (me: Me, j: Any) => me.role !== 'technician' || j.kind !== 'breakdown' || (j.mine && !j.outside)

/** One status chip per job, with the same words as everywhere: a repair shows how the machine is (Not working,
 *  Working a little, Stop using); planned work shows Late / Due in n days. */
function jobStatus(j: Any): [StatusKind, string] {
  if (j.state === 'waiting_approval') return ['waiting', t('st.waiting')]
  if (j.state === 'sent_back') return ['sentBack', t('st.sentBack')]
  if (j.kind === 'breakdown') {
    if (j.stop_use) return ['stopped', t('st.stopped')]
    if (j.impact === 'limited') return ['partly', t('st.partly')]
    if (j.impact === 'running') return ['ok', t('st.ok')]
    return ['down', t('st.notWorking')]
  }
  return [j.days_left < 0 ? 'late' : 'due', dueWords(j.days_left)]
}

type Group = 'today' | 'week' | 'later' | 'waiting'
function groupOf(j: Any): Group {
  if (j.state === 'waiting_approval') return 'waiting'
  if (j.kind === 'breakdown' || j.state === 'sent_back' || (j.days_left ?? 0) <= 0) return 'today'
  return j.days_left <= 7 ? 'week' : 'later'
}
const GROUPS: [Group, Key][] = [['today', 'jobs.today'], ['week', 'jobs.week'], ['later', 'jobs.later'], ['waiting', 'jobs.waiting']]

const isoIST = (ms: number) => new Date(ms + 19800_000).toISOString().slice(0, 10)
function addMonthsIso(n: number): string {
  const d = new Date(Date.now() + 19800_000)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 10)
}
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00+05:30`).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

// ------------------------------------------------------------------ desktop frame: side panel with a QR code to open the app on a phone
let qrCache: { url: string; svg: string } | null = null
function useAppQr(): string {
  const url = `${window.location.origin}${window.location.pathname}`
  const [svg, setSvg] = useState(qrCache?.url === url ? qrCache.svg : '')
  useEffect(() => {
    if (qrCache?.url === url) return
    let live = true
    QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      .then((s) => { qrCache = { url, svg: s }; if (live) setSvg(s) })
      .catch(() => undefined)
    return () => { live = false }
  }, [url])
  return svg
}

function SidePanel() {
  const me = useSession()
  const qr = useAppQr()
  useLang()
  if (!me) return null
  return (
    <aside className="fl-side">
      <img src="/astrikos-logo.png" alt="Astrikos" className="fl-side-logo" />
      <div className="fl-side-kicker">{t('side.kicker')}</div>
      <h2>{t('login.title')}</h2>
      <div className="fl-side-qrbox">
        <div className="fl-side-qr" role="img" aria-label={t('side.scan')} dangerouslySetInnerHTML={{ __html: qr }} />
        <div className="fl-side-scan"><IQr size={18} /> {t('side.scan')}</div>
      </div>
      <div className="fl-side-user"><b>{me.person || me.name}</b><span>{roleName(me)}</span></div>
      {isBoss(me) && <a className="fl-side-btn primary" href={`${DASHBOARD_PATH}#/equipment`}><IGrid size={18} /> {t('btn.dashboard')}</a>}
      <a className="fl-side-btn" href="#/login"><ILogout size={18} /> {t('btn.switchAccount')}</a>
      <div className="fl-side-note">{t('side.install')}</div>
    </aside>
  )
}

function Shell({ title, help, active, children, onBack, hero }: { title: string; help: HelpTopic; active: string; children: React.ReactNode; onBack?: () => void; hero?: React.ReactNode }) {
  const lang = useLang()
  return (
    <div className="fl-app" lang={lang}>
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

// ------------------------------------------------------------------ job card: machine name + icon + two-word job name
function JobCard({ j, onSeen, detail }: { j: Any; onSeen?: () => void; detail?: boolean }) {
  const [kind, text] = jobStatus(j)
  const [busy, setBusy] = useState(false)
  const seen = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setBusy(true)
    try {
      await postJSON(`/api/v1/reminders/${encodeURIComponent(j.alert_id)}/seen`)
      onSeen?.()
    } catch { /* stays visible: tap again */ } finally { setBusy(false) }
  }
  const href = j.state === 'waiting_approval' ? undefined : `${F}/work?job=${j.kind}:${j.id}`
  return (
    <a className={`fl-card fl-job fl-job-${kind}`} href={href} aria-disabled={!href}>
      <div className={`fl-ico fl-ico-${kind}`}><CatIcon id={catOf(j)} size={26} /></div>
      <div className="fl-main">
        <div className="fl-card-title fl-one">{tEnglish(j.asset?.name)}</div>
        <div className="fl-task"><TaskIcon k={j.short_key} size={18} /><span>{jobName(j)}</span></div>
        {detail && <div className="fl-longtask">{j.kind === 'breakdown' ? problemName(j.problem_key, j.task) : plainTask(j.task ?? '')}</div>}
        {j.usage && <UsageBar u={j.usage} />}
        <div className="fl-chips">
          <StatusChip kind={kind} text={text} />
          {j.outside && (j.vendor || j.assignee) && <span className="fl-card-sub fl-one">{t('job.outside', { name: j.vendor ?? j.assignee })}</span>}
        </div>
        {j.state === 'sent_back' && j.sent_back_reason && <div className="fl-warn">{t('job.reason', { reason: tEnglish(j.sent_back_reason) })}</div>}
        {j.state === 'todo' && !j.seen && j.alert_id && (
          <button className="fl-btn fl-small fl-accept" onClick={seen} disabled={busy}><TickIcon size={18} /> {t('btn.okWillDo')}</button>)}
      </div>
      {href && <span className="fl-chev" aria-hidden="true">›</span>}
    </a>
  )
}

// ------------------------------------------------------------------ Home: four big choices, then my jobs
function Home({ me }: { me: Me }) {
  useLang()
  const home = usePoll<Any>('/api/v1/floor/home', 20000)
  const d = home.data
  const boss = isBoss(me)
  const mine: Any[] = (d?.jobs ?? []).filter((j: Any) => mineToDo(me, j))
  const open = mine.filter((j) => j.state !== 'waiting_approval')
  const soon = open.filter((j) => groupOf(j) === 'today' || groupOf(j) === 'week')
  const initials = (me.person || me.name).split(' ').map((w) => w[0]).slice(0, 2).join('')
  const today = new Date().toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
  const hero = (
    <header className="fl-hero">
      <div className="fl-hero-bar">
        <span className="fl-hero-brand">{t('login.title')}</span>
        <HeaderTools help="home" />
      </div>
      <div className="fl-hero-top">
        <div className="fl-avatar">{initials}</div>
        <div className="fl-main">
          <div className="fl-hero-name fl-one">{me.person || me.name}</div>
          <div className="fl-hero-sub">{roleName(me)} · {today}</div>
        </div>
        <a className="fl-hero-switch" href="#/login" title={t('btn.switchAccount')}><ILogout size={15} /><span>{t('btn.switch')}</span></a>
      </div>
    </header>
  )
  return (
    <Shell title={t('home.title')} help="home" active="home" hero={hero}>
      {boss && <a className="fl-btn full primary-outline fl-dash-btn" href={`${DASHBOARD_PATH}#/equipment`} style={{ marginBottom: 14 }}><IGrid size={20} /> {t('btn.dashboard')}</a>}
      {boss && d && (
        <section style={{ marginBottom: 16 }}>
          <div className="fl-label">{t('home.approvalsFirst')} <b className="fl-count">{d.counts.approvals}</b></div>
          {d.approvals.length ? d.approvals.map((w: Any) => (
            <a key={w.id} className="fl-card" href={`${F}/approval/${w.id}`}>
              <div className="fl-ico"><CatIcon id={w.asset.cat_id ?? ''} size={26} /></div>
              <div className="fl-main">
                <div className="fl-card-title fl-one">{tEnglish(w.asset.name)}</div>
                <div className="fl-card-sub fl-one">{w.problem ? tEnglish(w.problem) : plainTask(w.task ?? '')}</div>
                <div className="fl-card-sub fl-one">{t('ap.by', { name: w.submitted_by_name })}</div>
                <div style={{ marginTop: 4 }}><StatusChip kind="waiting" text={approvalAge(w.waiting_h ?? 0)} /></div>
              </div>
              <span className="fl-chev" aria-hidden="true">›</span>
            </a>)) : <div className="fl-note">{t('home.noApprovals')}</div>}
        </section>
      )}
      <div className="fl-big">
        <a className="fl-bigbtn fl-red" href={`${F}/broken`}><i><IAlert size={34} /></i><span>{t('home.broken')}</span></a>
        <a className="fl-bigbtn fl-green" href={`${F}/work`}><i><IWrench size={34} /></i><span>{t('home.work')}</span></a>
        <a className="fl-bigbtn fl-blue" href={`${F}/jobs`}><i><IList size={34} /></i><span>{t('home.jobs')}</span>{open.length > 0 && <em>{open.length}</em>}</a>
        <a className="fl-bigbtn fl-dark" href={`${F}/scan`}><i><IQr size={34} /></i><span>{t('home.scan')}</span></a>
      </div>
      {boss && d && d.machines_not_working.length > 0 && (
        <section style={{ marginTop: 16 }}>
          <div className="fl-label">{t('home.notWorkingNow')}</div>
          {d.machines_not_working.map((m: Any) => {
            const [k, tx] = machineStatus(m.status, false, null, words())
            return (
              <a key={m.id} className="fl-card" href={`${F}/machine/${m.id}`}><div className="fl-ico fl-ico-down"><CatIcon id={m.cat_id ?? ''} size={26} /></div>
                <div className="fl-main">
                  <div className="fl-card-title fl-one">{tEnglish(m.name)}</div>
                  {m.open_problem && <div className="fl-card-sub fl-one">{problemName(m.open_problem_key, m.open_problem)}</div>}
                  <div style={{ marginTop: 4 }}><StatusChip kind={k} text={tx} /></div>
                </div>
                <span className="fl-chev" aria-hidden="true">›</span></a>)
          })}
        </section>
      )}
      <section style={{ marginTop: 18 }}>
        <div className="fl-label">{t('home.today')}</div>
        {!d ? <div className="fl-note">{t('loading')}</div> : soon.length ? soon.slice(0, 5).map((j) => <JobCard key={`${j.kind}${j.id}`} j={j} onSeen={home.reload} />)
          : <div className="fl-note">{t('home.none')}</div>}
        {d && mine.length > Math.min(5, soon.length) && <a className="fl-btn full" href={`${F}/jobs`}><IList size={20} /> {t('home.more', { n: mine.length })}</a>}
      </section>
      <div className="fl-who">{t('signedInAs', { name: me.person || me.name })} · <button className="fl-link" onClick={() => { clearSession(); go('#/login') }}><ILogout size={15} /> {t('signOut')}</button></div>
    </Shell>
  )
}

// ------------------------------------------------------------------ My jobs: Today, This week, Later
function Jobs({ me }: { me: Me }) {
  useLang()
  const jobs = usePoll<Any[]>('/api/v1/floor/jobs', 20000)
  const list = (jobs.data ?? []).filter((j) => mineToDo(me, j))
  return (
    <Shell title={t('jobs.title')} help="jobs" active="jobs">
      {!jobs.data ? <div className="fl-note">{t('loading')}</div> : list.length ? GROUPS.map(([g, k]) => {
        const js = list.filter((j) => groupOf(j) === g)
        return js.length ? (
          <section key={g} className="fl-group">
            <div className="fl-label">{t(k)} <b className="fl-count">{js.length}</b></div>
            {js.map((j) => <JobCard key={`${j.kind}${j.id}`} j={j} onSeen={jobs.reload} />)}
          </section>) : null
      }) : <div className="fl-note">{t('jobs.none')}</div>}
    </Shell>
  )
}

// ------------------------------------------------------------------ machines: scan or pick
function MachineList({ onPick, me, showLabel = true }: { showLabel?: boolean; onPick: (id: string) => void; me: Me }) {
  useLang()
  const list = usePoll<Any[]>('/api/v1/floor/machines', 60000)
  return (
    <div>
      {showLabel && <div className="fl-label">{t('scan.pick')}</div>}
      {!list.data && <div className="fl-note">{t('loading')}</div>}
      {(list.data ?? []).map((m) => {
        const [k, tx] = machineStatus(m.status, m.late > 0, m.next?.days_left ?? null, words())
        return (
          <button key={m.id} className="fl-card fl-pick" onClick={() => onPick(m.id)}>
            <div className="fl-ico"><CatIcon id={m.cat_id ?? ''} size={26} /></div>
            <div className="fl-main" style={{ textAlign: 'left' }}>
              <div className="fl-card-title fl-one">{tEnglish(m.name)}</div>
              <div className="fl-card-sub fl-one">{bayLabel(m)}{m.qty > 1 ? ` · ×${m.qty}` : ''}</div>
              <div style={{ marginTop: 4 }}><StatusChip kind={k} text={tx} /></div>
            </div>
            <span className="fl-chev" aria-hidden="true">›</span>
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

function Machine({ id, me }: { id: string; me: Me }) {
  useLang()
  const m = usePoll<Any>(`/api/v1/floor/machine/${id}`, 30000).data
  if (!m) return <Shell title={t('machine.title')} help="scan" active="scan" onBack={() => history.back()}><div className="fl-note">{t('loading')}</div></Shell>
  const [k, tx] = machineStatus(m.status, m.late > 0, m.next?.days_left ?? null, words())
  const jobs: Any[] = (m.jobs ?? []).filter((j: Any) => mineToDo(me, j))
  const firstOpen = jobs.find((j) => j.state !== 'waiting_approval')
  const nextJob = m.next ? jobs.find((j) => j.kind === 'planned' && j.id === m.next.id) : null
  return (
    <Shell title={tEnglish(m.name)} help="scan" active="scan" onBack={() => history.back()}>
      <div className="fl-card" style={{ alignItems: 'flex-start' }}>
        <div className="fl-ico"><CatIcon id={m.cat_id ?? ''} size={30} /></div>
        <div className="fl-main">
          <div className="fl-card-sub">{bayLabel(m)}{m.asset_tag ? ` · ${t('machine.tag')} ${m.asset_tag}` : ''}</div>
          <div style={{ marginTop: 8 }}><StatusChip kind={k} text={tx} big /></div>
          {m.open_problem && <div className="fl-warn">{t('machine.problem', { text: problemName(m.open_problem_key, m.open_problem) })}</div>}
          {m.next && !nextJob && <div className="fl-card-sub" style={{ marginTop: 6 }}>{t('machine.next', { task: plainTask(m.next.task) })} · {dueWords(m.next.days_left)}</div>}
        </div>
      </div>
      <div className="fl-big" style={{ marginTop: 12 }}>
        <a className="fl-bigbtn fl-red" href={`${F}/broken?machine=${m.id}`}><i><IAlert size={34} /></i><span>{t('home.broken')}</span></a>
        <a className="fl-bigbtn fl-green" href={firstOpen ? `${F}/work?job=${firstOpen.kind}:${firstOpen.id}` : `${F}/work`}><i><IWrench size={34} /></i><span>{t('home.work')}</span></a>
      </div>
      {jobs.length > 0 && <div className="fl-label" style={{ marginTop: 16 }}>{t('machine.jobs')}</div>}
      {jobs.map((j) => <JobCard key={`${j.kind}${j.id}`} j={j} detail />)}
      {m.recent.length > 0 && <><div className="fl-label" style={{ marginTop: 14 }}>{t('machine.recent')}</div>
        {m.recent.map((r: Any) => <div key={r.ts} className="fl-card fl-plain"><div className="fl-main"><div className="fl-card-title" style={{ fontSize: 15 }}>{tEnglish(r.summary)}</div>
          <div className="fl-card-sub">{localDateTime(r.ts)} · {r.by}</div></div></div>)}</>}
    </Shell>
  )
}

function MachineLine({ cat, name, children }: { cat: string; name: string; children?: React.ReactNode }) {
  return (
    <div className="fl-machine-line">
      <CatIcon id={cat} size={22} /><span className="fl-one">{name}</span>{children}
    </div>
  )
}

// ------------------------------------------------------------------ Machine not working: machine -> problem -> can it be used -> photo / voice + send
const LIFT_ISSUES: Key[] = ['issue.notLifting', 'issue.notLowering', 'issue.lockStuck', 'issue.noise', 'issue.noPower', 'issue.other']
const ISSUES: Record<string, Key[]> = {
  gas: ['issue.wrongReadings', 'issue.calDue', 'issue.notStarting', 'issue.other'],
  align: ['issue.wrongReadings', 'issue.calDue', 'issue.notStarting', 'issue.other'],
  balance: ['issue.wrongReadings', 'issue.calDue', 'issue.noise', 'issue.other'],
  wrench: ['issue.calDue', 'issue.notStarting', 'issue.leak', 'issue.broken', 'issue.other'],
  oil: ['issue.wrongReadings', 'issue.calDue', 'issue.leak', 'issue.other'],
  batt: ['issue.noPower', 'issue.wrongReadings', 'issue.broken', 'issue.other'],
}
const DEFAULT_ISSUES: Key[] = ['issue.notStarting', 'issue.noPower', 'issue.leak', 'issue.noise', 'issue.broken', 'issue.other']
const issuesFor = (cat: string) => (cat.startsWith('lift') ? LIFT_ISSUES : ISSUES[cat] ?? DEFAULT_ISSUES)
/** On a lift these always mean Stop using + P1 on the server, whatever "Can it be used?" says (backend LIFT_STOP_PROBLEMS). */
const LIFT_STOP: Key[] = ['issue.lockStuck', 'issue.notLowering', 'issue.noise']
const stopsLift = (m: Any, issue: Key | '') => !!m && m.kind === 'lift' && !!issue && LIFT_STOP.includes(issue)

function StopNotice() {
  return <div className="fl-stop" role="alert"><StopIcon size={34} /><div>{t('bd.stopUse')}<small>{t('bd.stopUseHelp')}</small></div></div>
}

/** POST /tickets without throwing on 409 (the machine already has an open ticket: the answer names it). */
async function postTicket(body: Any): Promise<{ status: number; data: Any }> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  const tok = getToken()
  if (tok) h.Authorization = `Bearer ${tok}`
  const r = await fetch(apiUrl('/api/v1/tickets'), { method: 'POST', headers: h, body: JSON.stringify(body) })
  if (r.status === 401 && tok) clearSession()
  let data: Any = null
  try { data = await r.json() } catch { /* not JSON */ }
  return { status: r.status, data }
}

type Impact = 'down' | 'limited' | 'running'

function Broken({ me, machineId }: { me: Me; machineId: string }) {
  useLang()
  const machinesPoll = usePoll<Any[]>('/api/v1/floor/machines', 60000)
  const machines = machinesPoll.data
  const [mid, setMid] = useState(machineId)
  const [step, setStep] = useState(machineId ? 2 : 1)
  const [scanning, setScanning] = useState(false)
  const [scanErr, setScanErr] = useState('')
  const [issue, setIssue] = useState<Key | ''>('')
  const [impact, setImpact] = useState<Impact | ''>('')
  const [shot, setShot] = useState<Shot | null>(null)
  const [voice, setVoice] = useState<Voice | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [conflict, setConflict] = useState<{ id: string; title: string } | null>(null)
  const [done, setDone] = useState<{ id: string; added: boolean } | null>(null)
  const m = machines?.find((x) => x.id === mid)
  const stop = stopsLift(m, issue)
  const openT = conflict ?? (m?.open_ticket ? { id: m.open_ticket as string, title: (m.open_problem ?? '') as string } : null)
  const openText = openT ? (conflict ? tEnglish(openT.title) : problemName(m?.open_problem_key, openT.title)) : ''
  const onCode = useCallback(async (code: string) => {
    setScanning(false)
    try {
      const r = await getJSON(`/api/v1/floor/scan?code=${encodeURIComponent(code)}`)
      setMid(r.id); setConflict(null); setScanErr(''); setStep(2)
    } catch { setScanErr(t('scan.notFound')) }
  }, [])
  const pickIssue = (v: Key) => {
    setIssue(v)
    if (stopsLift(m, v)) { setImpact('down'); setStep(4) } else setStep(3)
  }
  const back = () => {
    if (scanning) setScanning(false)
    else if (step === 4) setStep(stop ? 2 : 3)
    else if (step === 3) setStep(2)
    else if (step === 2 && !machineId) setStep(1)
    else history.back()
  }
  const send = async (mode: 'auto' | 'add' | 'new') => {
    if (!m || !issue) return
    setBusy(true); setErr('')
    const title = en[issue]
    const imp: Impact = stop ? 'down' : impact || 'down'
    const proofs = [
      ...(shot ? [{ kind: 'photo', filename: shot.filename, mime: shot.mime, data: shot.data, captured_in_app: shot.in_app, captured_at: shot.captured_at }] : []),
      ...(voice ? [{ kind: 'voice_note', filename: 'voice-note.webm', mime: voice.mime, data: voice.data }] : [])]
    const finish = (id: string, added: boolean) => { notifyChanged(); machinesPoll.reload(); setDone({ id, added }) }
    try {
      if (mode === 'add' && openT) {
        const r = await postJSON(`/api/v1/tickets/${encodeURIComponent(openT.id)}/report`, { title, impact: imp, note: 'Reported on the shop-floor app', proofs })
        finish(r?.id ?? openT.id, true)
        return
      }
      const { status, data } = await postTicket({
        asset_id: m.id, title, impact: imp, source: 'QR scan',
        category: issue === 'issue.calDue' || issue === 'issue.wrongReadings' ? 'Calibration' : issue === 'issue.noPower' ? 'Electrical' : 'Mechanical',
        description: `${title}. Reported on the shop-floor app.`, proofs, ...(mode === 'new' ? { new_ticket: true } : {}),
      })
      if (status === 409 && data?.open_ticket) { setConflict({ id: data.open_ticket.id, title: data.open_ticket.title ?? '' }); return }
      if (status < 200 || status >= 300) throw new Error(typeof data?.detail === 'string' ? data.detail : t('error.generic'))
      finish(data.id, false)
    } catch (e) { setErr(tEnglish((e as Error).message) || t('error.generic')) } finally { setBusy(false) }
  }
  if (done) {
    return (
      <Shell title={t('bd.title')} help="bd" active="broken">
        <div className="fl-done"><ICheckCircle size={72} /><div className="fl-h">{done.added ? t('bd.added') : t('bd.sent')}</div>
          <div className="fl-card-sub">{t('bd.sentJob', { id: done.id })}</div>
          {stop && <StopNotice />}
          <a className="fl-btn primary full fl-tall" href={`${F}/home`}><IHome size={22} /> {t('btn.home')}</a></div>
      </Shell>)
  }
  const useChip: [StatusKind, string] = stop ? ['stopped', t('st.stopped')] : impact === 'limited' ? ['partly', t('st.partly')]
    : impact === 'running' ? ['ok', t('st.ok')] : ['down', t('st.notWorking')]
  return (
    <Shell title={t('bd.title')} help="bd" active="broken" onBack={back}>
      <Steps n={step} of={4} />
      {step > 1 && m && <MachineLine cat={m.cat_id ?? ''} name={tEnglish(m.name)} />}
      {step === 1 && <>
        <div className="fl-h">{t('bd.pickMachine')}</div>
        {scanning ? <>
          <QrScanner onCode={onCode} />
          <button className="fl-btn full" onClick={() => setScanning(false)}><IX size={20} /> {t('btn.cancel')}</button>
        </> : <button className="fl-btn primary full fl-xl" onClick={() => { setScanErr(''); setScanning(true) }}><IQr size={30} /> {t('bd.scan')}</button>}
        {scanErr && <div className="fl-error">{scanErr}</div>}
        <div style={{ marginTop: 18 }}><MachineList me={me} showLabel={false} onPick={(id) => { setMid(id); setConflict(null); setStep(2) }} /></div>
      </>}
      {step > 1 && !m && <div className="fl-note">{t('loading')}</div>}
      {step === 2 && m && <>
        {m.open_ticket && <div className="fl-warn" style={{ marginTop: 0, marginBottom: 10 }}>{t('machine.open', { text: openText })}</div>}
        <div className="fl-h">{t('bd.what')}</div>
        <Choices options={issuesFor(m.cat_id ?? '').map((k) => [k, t(k), <IssueIcon k={k} />] as [Key, string, React.ReactNode])} value={issue} onPick={pickIssue}
          tone={(v) => (m.kind === 'lift' && LIFT_STOP.includes(v) ? 'fl-tone-red' : undefined)} />
      </>}
      {step === 3 && m && <>
        <div className="fl-h">{t('bd.canUse')}</div>
        <Choices options={[['down', t('bd.stopped'), <UseIcon v="down" />], ['limited', t('bd.little'), <UseIcon v="limited" />], ['running', t('bd.yes'), <UseIcon v="running" />]]}
          value={impact} onPick={(v) => { setImpact(v); setStep(4) }}
          tone={(v) => (v === 'down' ? 'fl-tone-red' : v === 'limited' ? 'fl-tone-amber' : 'fl-tone-green')} />
      </>}
      {step === 4 && m && issue && <>
        {stop && <StopNotice />}
        <div className="fl-h">{t('bd.addProof')}</div>
        <div className="fl-note" style={{ marginTop: -8 }}>{t('bd.photoOptional')}</div>
        <CameraCapture label={t('bd.photo')} shot={shot} onShot={setShot} />
        <div className="fl-camera" style={{ marginTop: 12 }}><div className="fl-label">{t('sum.voice')}</div><VoiceNote value={voice} onChange={setVoice} /></div>
        <dl className="fl-sum" style={{ marginTop: 12 }}>
          <dt>{t('sum.problem')}</dt><dd><span className="fl-inline"><IssueIcon k={issue} size={18} /> {t(issue)}</span></dd>
          <dt>{t('sum.canUse')}</dt><dd><span><StatusChip kind={useChip[0]} text={useChip[1]} /></span></dd>
        </dl>
        {err && <div className="fl-error">{err}</div>}
        {openT ? (
          <div className="fl-openq">
            <div className="fl-h" style={{ margin: 0 }}>{t('bd.openQ')}</div>
            <div className="fl-card-sub">{t('bd.openHelp', { text: openText, id: openT.id })}</div>
            <NextBar still>
              <button className="fl-btn primary fl-tall full" disabled={busy} onClick={() => send('add')}><IPlus size={22} /> {busy ? t('btn.sending') : t('btn.addToOpen')}</button>
              <button className="fl-btn fl-tall full" disabled={busy} onClick={() => send('new')}><IAlert size={22} /> {t('btn.newTicket')}</button>
            </NextBar>
          </div>
        ) : (
          <NextBar still>
            <button className="fl-btn fl-tall" onClick={back}><BackIcon /> {t('btn.back')}</button>
            <button className="fl-btn primary fl-tall fl-grow" disabled={busy} onClick={() => send('auto')}><SendIcon /> {busy ? t('btn.sending') : t('btn.send')}</button>
          </NextBar>
        )}
      </>}
    </Shell>
  )
}

// ------------------------------------------------------------------ Work done -> send for approval: checks -> photos -> voice -> summary
type Rule = 'Bill' | 'Certificate' | 'Photo+Checklist'
/** Same rule as the server (masters.evidence_for): certificate for calibration / inspection certificates, a bill for
 *  outside-company work, otherwise a photo taken in the app + the checklist. */
function needsFor(job: Any, outside: boolean): Rule {
  if (job?.evidence === 'Certificate' || (job?.task_type === 'Calibration' && outside)) return 'Certificate'
  return outside ? 'Bill' : 'Photo+Checklist'
}
interface Doer { id: string; name: string; outside: boolean }
interface CheckItem { key: string; item: string }

function JobHead({ job }: { job: Any }) {
  const [kind, text] = jobStatus(job)
  return (
    <div className="fl-jobhead">
      <div className="fl-jobhead-top">
        <div className={`fl-ico fl-ico-${kind}`}><CatIcon id={catOf(job)} size={24} /></div>
        <div className="fl-main">
          <div className="fl-card-title fl-one">{tEnglish(job.asset?.name)}</div>
          <div className="fl-task"><TaskIcon k={job.short_key} size={18} /><span>{jobName(job)}</span></div>
        </div>
      </div>
      <div className="fl-longtask"><b>{t('job.whatToDo')}:</b> {job.kind === 'breakdown' ? problemName(job.problem_key, job.task) : plainTask(job.task ?? '')}</div>
      {job.usage && <UsageBar u={job.usage} />}
      <div className="fl-chips"><StatusChip kind={kind} text={text} />
        {job.outside && (job.vendor || job.assignee) && <span className="fl-card-sub fl-one">{t('job.outside', { name: job.vendor ?? job.assignee })}</span>}</div>
      {job.state === 'sent_back' && job.sent_back_reason && <div className="fl-warn">{t('job.reason', { reason: tEnglish(job.sent_back_reason) })}</div>}
    </div>
  )
}

function WorkDone({ me, jobRef }: { me: Me; jobRef: string }) {
  useLang()
  const jobs = usePoll<Any[]>('/api/v1/floor/jobs', 60000).data
  const job = useMemo(() => jobs?.find((j) => `${j.kind}:${j.id}` === jobRef), [jobs, jobRef])
  const [step, setStep] = useState(1)
  const [checks, setChecks] = useState<Record<string, boolean>>({})
  const [who, setWho] = useState<Doer | null>(null)
  const [pickWho, setPickWho] = useState(false)
  const people = usePoll<Any[]>(pickWho ? '/api/v1/assignees' : null, 600000).data
  const [amount, setAmount] = useState('')
  const [photo, setPhoto] = useState<Shot | null>(null)
  const [bill, setBill] = useState<Shot | null>(null)
  const [cert, setCert] = useState<Shot | null>(null)
  const [certPick, setCertPick] = useState<'' | '3' | '6' | '12' | 'other'>('')
  const [certUntil, setCertUntil] = useState('')
  const [voice, setVoice] = useState<Voice | null>(null)
  const [agoH, setAgoH] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState<Any>(null)

  if (done) {
    return (
      <Shell title={t('wd.title')} help="wd" active="work">
        <div className="fl-done"><ICheckCircle size={72} /><div className="fl-h">{t('wd.sent')}</div>
          <div className="fl-card-sub">{t('wd.sentHelp', { who: done.approver_role === 'supervisor' ? t('wd.supervisor') : t('wd.manager') })}</div>
          <StatusChip kind="waiting" text={t('st.waiting')} big />
          <a className="fl-btn primary full fl-tall" href={`${F}/home`}><IHome size={22} /> {t('btn.home')}</a></div>
      </Shell>)
  }
  if (!job) {
    // which job? jobs due within 7 days (or sent back) plus my in-house repairs; outside-company repairs only for the manager / supervisor
    const open = (jobs ?? []).filter((j) => j.state !== 'waiting_approval' && (j.kind === 'breakdown'
      ? (j.mine && !j.outside) || (isBoss(me) && j.outside)
      : j.days_left <= 7 || j.state === 'sent_back'))
    return (
      <Shell title={t('wd.title')} help="wd" active="work" onBack={jobRef ? () => history.back() : undefined}>
        <div className="fl-h" style={{ marginBottom: 4 }}>{t('wd.pickJob')}</div>
        <div className="fl-note" style={{ marginBottom: 8 }}>{t('wd.pickHelp')}</div>
        {!jobs ? <div className="fl-note">{t('loading')}</div> : open.length ? open.map((j) => <JobCard key={`${j.kind}${j.id}`} j={j} />)
          : <div className="fl-note">{t('wd.noJobs')}</div>}
      </Shell>)
  }

  const breakdown = job.kind === 'breakdown'
  const meDoer: Doer = { id: me.tech_id || '', name: me.person || me.name, outside: false }
  const vendorDoer: Doer | null = job.vendor_id ? { id: job.vendor_id, name: job.vendor || job.assignee || t('wd.outsideCo'), outside: true } : null
  const doer = who ?? (job.outside && vendorDoer ? vendorDoer : meDoer)
  const outside = doer.outside
  const rule = needsFor(job, outside)
  const cost = outside ? Number(amount || 0) : 0
  const items: CheckItem[] = job.checklist_items?.length ? job.checklist_items : (job.checklist ?? []).map((c: string) => ({ key: '', item: c }))
  const ck = (c: CheckItem) => c.key || c.item
  const unanswered = items.filter((c) => checks[ck(c)] === undefined).length
  const okCount = items.filter((c) => checks[ck(c)] === true).length
  const photoMissing: string[] = []
  if (rule === 'Certificate') {
    if (!cert) photoMissing.push(t('wd.needCert'))
    if (!certUntil) photoMissing.push(t('wd.needCertDate'))
  }
  if (rule === 'Bill' && !bill) photoMissing.push(t('wd.needBill'))
  if (!outside && !photo) photoMissing.push(t('wd.needPhoto'))     // in-house work: always a photo taken in the app
  const missing = [...(unanswered ? [t('wd.needChecks')] : []), ...photoMissing]
  const nowS = Date.now() / 1000
  const agoOptions = [0, 1, 3].filter((h) => h === 0 || !job.not_working_since || nowS - h * 3600 > job.not_working_since)
  const back = () => (step > 1 ? setStep(step - 1) : history.back())
  const keyOf = (d: Doer) => d.id || 'me'
  const people2: Doer[] = [
    meDoer, ...(vendorDoer ? [vendorDoer] : []),
    ...(people ?? []).filter((p) => p.type === 'in_house' && p.id !== me.tech_id).map((p) => ({ id: p.id, name: p.name, outside: false })),
    ...(isBoss(me) ? (people ?? []).filter((p) => p.type === 'vendor' && p.id !== job.vendor_id).map((p) => ({ id: p.id, name: p.name, outside: true })) : []),
  ]
  const shotProof = (s: Shot, kind: string) => ({ kind, filename: s.filename, mime: s.mime, data: s.data, captured_in_app: s.in_app, captured_at: s.captured_at })
  const send = async () => {
    setBusy(true); setErr('')
    try {
      const now = Date.now() / 1000
      const fixedAt = Math.min(now, Math.max(now - agoH * 3600, (job.not_working_since ?? 0) + 1))
      const proofs = [
        ...(photo ? [shotProof(photo, 'photo')] : []), ...(bill ? [shotProof(bill, 'invoice')] : []), ...(cert ? [shotProof(cert, 'certificate')] : []),
        ...(voice ? [{ kind: 'voice_note', filename: 'voice-note.webm', mime: voice.mime, data: voice.data }] : [])]
      const w = await postJSON('/api/v1/work/submit', {
        kind: job.kind, plan_id: breakdown ? undefined : job.id, ticket_id: breakdown ? job.id : undefined,
        done_by_id: doer.id, cost, fixed_at: breakdown ? fixedAt : undefined,
        checklist: items.map((c) => ({ item: c.item, ok: checks[ck(c)] })),
        cert_valid_until: certUntil ? Date.parse(`${certUntil}T12:00:00+05:30`) / 1000 : undefined, proofs,
      })
      notifyChanged()
      setDone(w)
    } catch (e) { setErr(tEnglish((e as Error).message)) } finally { setBusy(false) }
  }
  const backBtn = <button className="fl-btn fl-tall" onClick={back}><BackIcon /> {t('btn.back')}</button>
  return (
    <Shell title={t('wd.title')} help="wd" active="work" onBack={back}>
      <Steps n={step} of={4} />
      {step === 1 ? <JobHead job={job} /> : (
        <MachineLine cat={catOf(job)} name={tEnglish(job.asset?.name)}><span className="fl-machine-task"><TaskIcon k={job.short_key} size={16} /> {jobName(job)}</span></MachineLine>)}

      {step === 1 && <>
        <div className="fl-doneby">
          <PersonIcon size={20} /><span>{t('wd.doneBy')}: <b>{doer.name}</b>{outside ? ` · ${t('wd.outsideCo')}` : ''}</span>
          {!pickWho && <button className="fl-link" onClick={() => setPickWho(true)}>{t('btn.someoneElse')}</button>}
        </div>
        {pickWho && (
          <div className="fl-whopick">
            <div className="fl-label">{t('wd.who')}</div>
            <Choices options={people2.map((d) => [keyOf(d), d.outside ? `${d.name} · ${t('wd.outsideCo')}` : d.name, d.outside ? <CompanyIcon /> : <PersonIcon />] as [string, string, React.ReactNode])}
              value={keyOf(doer)} onPick={(v) => { setWho(people2.find((d) => keyOf(d) === v) ?? null); setPickWho(false) }} />
            {!people && <div className="fl-note">{t('loading')}</div>}
            <button className="fl-link" onClick={() => setPickWho(false)}><IX size={15} /> {t('btn.cancel')}</button>
          </div>)}
        <div className="fl-h">{t('wd.checks')}</div>
        <div className="fl-note" style={{ marginTop: -8 }}>{t('wd.checkHelp')}</div>
        {items.map((c) => {
          const k = ck(c)
          const v = checks[k]
          return (
            <div key={k} className={`fl-check ${v === true ? 'is-ok' : v === false ? 'is-no' : ''}`}>
              <div className="fl-check-text">{tk(c.key, c.item)}</div>
              <div className="fl-yn">
                <button className={v === true ? 'on yes' : ''} aria-pressed={v === true} onClick={() => setChecks({ ...checks, [k]: true })}><TickIcon size={22} /> {t('wd.ok')}</button>
                <button className={v === false ? 'on no' : ''} aria-pressed={v === false} onClick={() => setChecks({ ...checks, [k]: false })}><CrossIcon size={22} /> {t('wd.notOk')}</button>
              </div>
            </div>)
        })}
        <NextBar why={unanswered ? `${t('wd.needChecks')} (${unanswered})` : undefined}>
          <button className="fl-btn primary fl-tall fl-grow" disabled={unanswered > 0} onClick={() => setStep(2)}>{t('btn.next')} <NextIcon /></button>
        </NextBar>
      </>}

      {step === 2 && <>
        <div className="fl-h">{t('wd.photos')}</div>
        {rule === 'Certificate' && <>
          <CameraCapture label={t('wd.photoCert')} shot={cert} onShot={setCert} need />
          <div className="fl-camera" style={{ marginTop: 12 }}>
            <div className="fl-label fl-cam-label"><span>{t('wd.certUntil')}</span><em className={certUntil ? '' : 'need'}>{certUntil ? '✓' : t('wd.needed')}</em></div>
            <Choices options={[['3', t('wd.certMonths', { n: 3 }), <ICalendar size={22} />], ['6', t('wd.certMonths', { n: 6 }), <ICalendar size={22} />],
              ['12', t('wd.certYear'), <ICalendar size={22} />], ['other', t('wd.certOther'), <ICalendar size={22} />]] as ['3' | '6' | '12' | 'other', string, React.ReactNode][]}
              value={certPick} onPick={(v) => { setCertPick(v); setCertUntil(v === 'other' ? '' : addMonthsIso(Number(v))) }} />
            {certPick === 'other' && <input type="date" className="fl-input" value={certUntil} min={isoIST(Date.now())} onChange={(e) => setCertUntil(e.target.value)} aria-label={t('wd.certUntil')} />}
            {certUntil && <div className="fl-note"><ICalendar size={16} /> <b>{fmtDate(certUntil)}</b></div>}
          </div>
        </>}
        {outside && <div style={{ marginTop: rule === 'Certificate' ? 12 : 0 }}>
          <CameraCapture label={t('wd.photoBill')} shot={bill} onShot={setBill} need={rule === 'Bill'} />
          <div className="fl-camera" style={{ marginTop: 12 }}><div className="fl-label">{t('wd.billAmount')}</div><NumberPad value={amount} onChange={setAmount} /></div>
        </div>}
        <div style={{ marginTop: rule === 'Certificate' || outside ? 12 : 0 }}><CameraCapture label={t('wd.photoWork')} shot={photo} onShot={setPhoto} need={!outside} /></div>
        <NextBar why={photoMissing[0]}>
          {backBtn}
          <button className="fl-btn primary fl-tall fl-grow" disabled={photoMissing.length > 0} onClick={() => setStep(3)}>{t('btn.next')} <NextIcon /></button>
        </NextBar>
      </>}

      {step === 3 && <>
        <div className="fl-h">{t('wd.voice')}</div>
        <VoiceNote value={voice} onChange={setVoice} />
        <NextBar>
          {backBtn}
          <button className="fl-btn primary fl-tall fl-grow" onClick={() => setStep(4)}>{voice ? t('btn.next') : t('btn.skip')} <NextIcon /></button>
        </NextBar>
      </>}

      {step === 4 && <>
        <div className="fl-h">{t('sum.title')}</div>
        <dl className="fl-sum">
          <dt>{t('sum.machine')}</dt><dd><span className="fl-inline"><CatIcon id={catOf(job)} size={18} /> {tEnglish(job.asset?.name)}</span></dd>
          <dt>{t('sum.work')}</dt><dd><span className="fl-inline"><TaskIcon k={job.short_key} size={18} /> {jobName(job)}</span>
            {breakdown && <span className="fl-card-sub">{problemName(job.problem_key, job.task)}</span>}</dd>
          <dt>{t('sum.who')}</dt><dd>{doer.name}{outside ? ` · ${t('wd.outsideCo')}` : ''}</dd>
          {outside && <><dt>{t('sum.cost')}</dt><dd>{cost ? `₹ ${cost.toLocaleString(locale())}` : t('sum.noCost')}</dd></>}
          <dt>{t('sum.checks')}</dt><dd><span>{t('wd.checksOk', { ok: okCount, n: items.length })}</span>
            {items.filter((c) => checks[ck(c)] === false).map((c) => <span key={ck(c)} className="fl-bad"><CrossIcon size={14} /> {tk(c.key, c.item)}</span>)}</dd>
          {breakdown && <><dt>{t('sum.fixed')}</dt><dd><div className="fl-seg">{agoOptions.map((h) => (
            <button key={h} className={agoH === h ? 'on' : ''} aria-pressed={agoH === h} onClick={() => setAgoH(h)}>
              <IClock size={16} /> {h === 0 ? t('wd.justNow') : h === 1 ? t('wd.hourAgo') : t('wd.hoursAgo', { n: h })}</button>))}</div></dd></>}
          {rule === 'Certificate' && certUntil && <><dt>{t('wd.certUntil')}</dt><dd>{fmtDate(certUntil)}</dd></>}
          <dt>{t('sum.photos')}</dt><dd className="fl-thumbs">{[photo, bill, cert].filter((s): s is Shot => !!s).map((s, i) => <img key={i} src={s.preview} alt="" className="fl-thumb" />)}
            {![photo, bill, cert].some(Boolean) && '—'}</dd>
          <dt>{t('sum.voice')}</dt><dd>{voice ? <audio controls src={voice.url} /> : '—'}</dd>
        </dl>
        {missing.length > 0 && <div className="fl-missing"><b>{t('sum.missing')}:</b>{missing.map((x) => <div key={x}>• {x}</div>)}</div>}
        {err && <div className="fl-error">{err}</div>}
        <NextBar still why={missing[0]}>
          {backBtn}
          <button className="fl-btn primary fl-tall fl-grow" disabled={busy || missing.length > 0} onClick={send}><SendIcon /> {busy ? t('btn.sending') : t('btn.sendApproval')}</button>
        </NextBar>
      </>}
    </Shell>
  )
}

// ------------------------------------------------------------------ approvals on the phone
function Approvals() {
  useLang()
  const a = usePoll<Any>('/api/v1/approvals', 20000)
  return (
    <Shell title={t('ap.title')} help="ap" active="home" onBack={() => history.back()}>
      {!a.data && <div className="fl-note">{t('loading')}</div>}
      {(a.data?.items ?? []).map((w: Any) => (
        <a key={w.id} className="fl-card" href={`${F}/approval/${w.id}`}><div className="fl-ico"><CatIcon id={w.asset.cat_id ?? ''} size={26} /></div>
          <div className="fl-main">
            <div className="fl-card-title fl-one">{tEnglish(w.asset.name)}</div>
            <div className="fl-card-sub fl-one">{w.problem ? tEnglish(w.problem) : plainTask(w.task ?? '')}</div>
            <div style={{ marginTop: 4 }}><StatusChip kind="waiting" text={approvalAge(w.waiting_h ?? 0)} /></div>
          </div>
          <span className="fl-chev" aria-hidden="true">›</span></a>))}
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
        : <div className="fl-done"><ICheckCircle size={60} /><div className="fl-h">{t('ap.done')}</div><a className="fl-btn primary full" href={`${F}/home`}><IHome size={20} /> {t('btn.home')}</a></div>}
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
  const bayLine = (b: Any) => `${t('bay.n', { n: b.number })} · ${BAY_KEY[b.bay_type] ? t(BAY_KEY[b.bay_type]) : b.type_name}`
  const save = async () => {
    setBusy(true); setErr('')
    try {
      setSaved(await postJSON('/api/v1/equipment', { type_code: type.type_code, bay_id: bay, make: make === 'Other' ? '' : make,
        criticality: imp || type.default_importance, asset_tag: tag || undefined }))
      notifyChanged()
    } catch (e) { setErr(tEnglish((e as Error).message)) } finally { setBusy(false) }
  }
  const onCode = useCallback((c: string) => { setTag(c.replace(/^.*\//, '').slice(0, 40)); setScan(false); setStep(5) }, [])
  if (saved) {
    return <Shell title={t('add.title')} help="home" active="scan"><div className="fl-done"><ICheckCircle size={72} /><div className="fl-h">{t('add.saved')}</div>
      <div className="fl-card-sub">{tEnglish(saved.name)} · {saved.asset_tag}</div><div className="fl-note">{t('add.later')}</div>
      <a className="fl-btn primary full fl-tall" href={`${F}/machine/${saved.id}`}><NextIcon /> {t('machine.title')}</a></div></Shell>
  }
  return (
    <Shell title={t('add.title')} help="home" active="scan" onBack={() => (step ? setStep(step - 1) : history.back())}>
      <Steps n={step + 1} of={6} />
      {step === 0 && <><div className="fl-h">{t('add.kind')}</div>
        <div className="fl-tiles">{(allowed?.types ?? []).map((ty: Any) => (
          <button key={ty.type_code} className={type?.type_code === ty.type_code ? 'on' : ''} onClick={() => { setType(ty); setStep(1) }}>
            <CatIcon id={ty.icon} size={30} /><span>{tEnglish(ty.name)}</span></button>))}</div>
        {me.perms.includes('machine.request_type') && <a className="fl-btn full" href={`${DASHBOARD_PATH}#/equipment?ask=1`} style={{ marginTop: 12 }}><IPlus size={20} /> {t('add.askType')}</a>}</>}
      {step === 1 && <><div className="fl-h">{t('add.bay')}</div>
        <Choices options={(bays ?? []).map((b) => [b.id, bayLine(b)] as [string, string])} value={bay} onPick={(v) => { setBay(v); setStep(2) }} /></>}
      {step === 2 && <><div className="fl-h">{t('add.make')}</div>
        <Choices options={makes.map((m) => [m, m === 'Other' ? t('add.otherMake') : m] as [string, string])} value={make} onPick={(v) => { setMake(v); setStep(3) }} /></>}
      {step === 3 && <><div className="fl-h">{t('add.important')}</div>
        <Choices options={[['Normal', t('add.normal'), '●'], ['Very important', t('add.very'), '★']]} value={imp} onPick={(v) => { setImp(v); setStep(4) }} /></>}
      {step === 4 && <><div className="fl-h">{t('add.sticker')}</div>
        {scan ? <QrScanner onCode={onCode} /> : <button className="fl-btn primary full fl-xl" onClick={() => setScan(true)}><IQr size={28} /> {t('scan.title')}</button>}
        <NextBar><button className="fl-btn fl-tall fl-grow" onClick={() => { setTag(''); setStep(5) }}><NextIcon /> {t('add.stickerSkip')}</button></NextBar></>}
      {step === 5 && type && <>
        <div className="fl-h">{t('sum.title')}</div>
        <dl className="fl-sum">
          <dt>{t('sum.machine')}</dt><dd><span className="fl-inline"><CatIcon id={type.icon} size={18} /> {tEnglish(type.name)}</span></dd>
          <dt>{t('machine.bay')}</dt><dd>{(() => { const b = bays?.find((x) => x.id === bay); return b ? bayLine(b) : '—' })()}</dd>
          <dt>{t('add.make')}</dt><dd>{make === 'Other' ? '—' : make}</dd>
          <dt>{t('add.important')}</dt><dd>{imp === 'Very important' ? t('add.very') : t('add.normal')}</dd>
          <dt>QR</dt><dd>{tag || '—'}</dd>
        </dl>
        <div className="fl-note">{t('add.later')}</div>
        {err && <div className="fl-error">{err}</div>}
        <NextBar still><button className="fl-btn fl-tall" onClick={() => setStep(4)}><BackIcon /> {t('btn.back')}</button>
          <button className="fl-btn primary fl-tall fl-grow" disabled={busy} onClick={save}><ICheckCircle size={22} /> {t('btn.save')}</button></NextBar></>}
    </Shell>
  )
}

// ------------------------------------------------------------------ router
export default function FloorApp({ parts }: { parts: string[] }) {
  const me = useSession()
  useEffect(() => { initLang(me?.id, me?.lang) }, [me?.id, me?.lang])
  const lang = useLang()
  useEffect(() => { document.documentElement.lang = lang }, [lang])     // this page is the phone app only (/app)
  if (!me) return null
  const q = new URLSearchParams(window.location.hash.split('?')[1] || '')
  const screen = parts[1] || 'home'
  if (screen === 'scan') return <Scan me={me} />
  if (screen === 'machine' && parts[2]) return <Machine key={parts[2]} id={parts[2]} me={me} />
  if (screen === 'broken') return <Broken key={q.get('machine') || 'none'} me={me} machineId={q.get('machine') || ''} />
  if (screen === 'work') return <WorkDone key={q.get('job') || 'pick'} me={me} jobRef={q.get('job') || ''} />
  if (screen === 'jobs') return <Jobs me={me} />
  if (screen === 'approvals') return <Approvals />
  if (screen === 'approval' && parts[2]) return <ApprovalScreen id={parts[2]} />
  if (screen === 'add') return <AddMachine me={me} />
  return <Home me={me} />
}
