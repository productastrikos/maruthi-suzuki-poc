import { useEffect, useMemo, useRef, useState } from 'react'
import { getJSON, postJSON, usePoll, type Any } from '../../api'
import { apiUrl } from '../../config'
import { CATEGORIES, EVERY_DAYS, GROUPS, LIFT_OPTIONS, CAT_BY_ID, remindFor } from '../../data/master'
import { notifyChanged } from '../../flow'
import { dateTimeIST, dateYIST } from '../../format'
import { CatIcon, IAlert, ICamera, ICheckCircle, IClipboard, IFile, IGrid, IHome, IPlus, IQr, IUpload, IX } from '../../icons'
import { ACCEPT, DocIcon, isoToTs, MAX_FILE, MAX_FILES, readB64, todayISO } from '../../serviceUi'
import { dueWords, plainTask, t, type Key } from '../../i18n'
import { DataBadge } from '../../components'

// Shop-floor screens for technicians (plain words from i18n/en.ts). Shown in a device frame until the phone layout replaces it.
// Home, Machines, Work done and Documents use the same platform data as the dashboard; the add-machine steps are a walkthrough.

export const FLOOR = '#/floor'

const BLUE = '#3b6fe0'
const C = {
  frame: { width: 1280, height: 800, background: '#f3f5f9', borderRadius: 26, overflow: 'hidden', display: 'flex', boxShadow: '0 0 0 14px #1b1e24, 0 0 0 16px #3a3f4a, 0 30px 80px rgba(0,0,0,.35)' } as React.CSSProperties,
  rail: { width: 92, background: '#16181d', color: '#cfd5df', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '18px 0', gap: 6 } as React.CSSProperties,
  lbl: { fontSize: 12, fontWeight: 700, color: '#8a93a3', letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: 8 } as React.CSSProperties,
  ico: (bg = '#eef1f6', fg = '#3c4452', size = 40): React.CSSProperties => ({ width: size, height: size, borderRadius: 10, background: bg, color: fg, display: 'grid', placeItems: 'center', flexShrink: 0 }),
}

const NAV: [string, (p: { size?: number }) => React.ReactNode, Key][] = [
  ['home', IHome, 'nav.home'], ['equipment', IGrid, 'nav.machines'], ['register', IPlus, 'nav.add'], ['log', IClipboard, 'nav.workDone'],
  ['documents', IUpload, 'nav.documents'], ['breakdown', IAlert, 'nav.breakdown'],
]

const DOC_TYPES: [string, Key, Key][] = [   // kind, label, reference-number label
  ['challan', 'doc.challan', 'doc.no.challan'], ['po', 'doc.po', 'doc.no.po'], ['invoice', 'doc.bill', 'doc.no.bill'],
  ['service_report', 'doc.report', 'doc.no.report'], ['other', 'doc.other', 'doc.no.other'],
]
const DOC_KEY: Record<string, Key> = { ...Object.fromEntries(DOC_TYPES.map(([k, l]) => [k, l])), photo: 'doc.photo', certificate: 'doc.certificate' }
const docLabel = (kind: string, fallback = '') => (DOC_KEY[kind] ? t(DOC_KEY[kind]) : fallback)

function Rail({ active }: { active: string }) {
  return (
    <div style={C.rail}>
      <img src="./favicon.png" alt="" style={{ width: 34, marginBottom: 14 }} />
      {NAV.map(([id, Icon, label]) => (
        <a key={id} href={`${FLOOR}/${id}${id === 'register' ? '/1' : ''}`} aria-current={active === id ? 'page' : undefined} style={{
          width: 72, padding: '10px 0', borderRadius: 12, textAlign: 'center', textDecoration: 'none',
          background: active === id ? BLUE : 'transparent', color: active === id ? '#fff' : '#cfd5df', fontSize: 11, fontWeight: 600,
        }}><div style={{ display: 'grid', placeItems: 'center', marginBottom: 4 }}><Icon size={22} /></div>{t(label)}</a>
      ))}
    </div>
  )
}

function Header({ title, sub }: { title: string; sub?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', padding: '16px 26px', background: '#fff', borderBottom: '1px solid var(--border)' }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{title}</div>
        {sub && <div className="card-sub" style={{ fontSize: 13 }}>{sub}</div>}
      </div>
      <DataBadge />
      <div style={{ textAlign: 'right', fontSize: 12.5, marginLeft: 14 }}>
        <div style={{ fontWeight: 700 }}>{t('who.workshop')}</div>
        <div className="card-sub">{t('who.role')}</div>
        <a href="#/login" className="demo-switch">{t('demo.switcher')}</a>
      </div>
      <div className="avatar" style={{ marginLeft: 12, background: BLUE }}>ML</div>
    </div>
  )
}

const tile = (on = false): React.CSSProperties => ({
  border: `2px solid ${on ? BLUE : 'var(--border)'}`, background: on ? '#eaf0fd' : '#fff', borderRadius: 14, padding: '14px 16px',
  cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: 'var(--text)',
})

function Steps({ step }: { step: number }) {
  const names = [t('add.step.kind'), t('add.step.type'), t('add.step.details'), t('add.step.plan')]
  return (
    <div style={{ display: 'flex', gap: 8, padding: '14px 26px 0' }}>
      {names.map((n, i) => (
        <div key={n} style={{ flex: 1 }}>
          <div style={{ height: 5, borderRadius: 5, background: i < step ? BLUE : '#dfe3ea' }} />
          <div style={{ fontSize: 12, marginTop: 6, fontWeight: i + 1 === step ? 700 : 500, color: i + 1 === step ? BLUE : '#8a93a3' }}>{i + 1}. {n}</div>
        </div>
      ))}
    </div>
  )
}

function Footer({ back, next, nextLabel = t('btn.next'), onNext, disabled }: { back?: string; next?: string; nextLabel?: string; onNext?: () => void; disabled?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '14px 26px', borderTop: '1px solid var(--border)', background: '#fff' }}>
      {back ? <a className="btn" style={{ padding: '12px 22px', fontSize: 15 }} href={back}>{t('btn.back')}</a> : <span />}
      {onNext ? <button className="btn btn-primary" style={{ padding: '12px 26px', fontSize: 15 }} disabled={disabled} onClick={onNext}>{nextLabel}</button>
        : next && <a className="btn btn-primary" style={{ padding: '12px 26px', fontSize: 15 }} href={next}>{nextLabel}</a>}
    </div>
  )
}

const longDate = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })
const shortDate = (days: number) => new Date(Date.now() + days * 86400_000)
  .toLocaleDateString('en-IN', { day: '2-digit', month: 'short', ...(days > 300 ? { year: 'numeric' } : {}), timeZone: 'Asia/Kolkata' })

const dueText = (p: Any) => dueWords(p.days_left)

// ------------------------------------------------------------------ screens
function Home() {
  const sum = usePoll<Any>('/api/v1/flow/summary', 30000)
  const work = usePoll<Any>('/api/v1/service/awaiting', 30000)
  const f = sum.data
  const planned: Any[] = work.data?.planned ?? []
  const tasks = planned.slice(0, 6)
  const kpis: [string, React.ReactNode, string][] = [
    [t('home.late'), work.data ? planned.filter((p) => p.days_left < 0).length : '–', '#e0453a'],
    [t('home.dueWeek'), work.data ? planned.filter((p) => p.days_left >= 0 && p.days_left <= 7).length : '–', '#e08a00'],
    [t('home.notWorking'), f?.register.units_down ?? '–', '#e0453a'], [t('home.done30'), f?.completion.completed_30d ?? '–', '#17a05d'],
  ]
  return (
    <>
      <Header title={t('home.title')} sub={t('home.sub', { date: longDate() })} />
      <div style={{ padding: 22, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
        {kpis.map(([l, v, c]) => (
          <div key={l} className="card" style={{ padding: 16 }}><div style={{ ...C.lbl, marginBottom: 0 }}>{l}</div>
            <div style={{ fontSize: 34, fontWeight: 800, color: v === 0 ? '#3c4452' : c }}>{v}</div></div>))}
      </div>
      <div style={{ padding: '0 22px', display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 14, flex: 1, minHeight: 0 }}>
        <div className="card" style={{ overflow: 'auto' }}>
          <div className="card-head"><div className="card-title" style={{ fontSize: 15 }}>{t('home.myJobs')}</div></div>
          <div className="list" style={{ marginTop: 6 }}>
            {tasks.map((p) => (
              <div className="list-item" key={p.id} style={{ alignItems: 'center' }}>
                <div style={C.ico()}><CatIcon id={p.asset.cat_id} size={20} /></div>
                <div className="li-main"><div className="li-title" style={{ fontSize: 14 }}>{p.asset.name}</div><div className="li-detail">{plainTask(p.task)}</div></div>
                {p.days_left < 0 ? <span className="badge b-red">{dueText(p).toUpperCase()}</span> : <span className="badge b-amber">{dueText(p).toUpperCase()}</span>}
                <a className="btn btn-sm" href={`${FLOOR}/log?plan=${p.id}`}>{t('nav.workDone')}</a>
              </div>))}
            {work.data && !tasks.length && <div className="empty">{t('home.nothingDue')}</div>}
          </div>
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          {([[IPlus, t('home.act.add'), t('home.act.addSub'), `${FLOOR}/register/1`],
            [IQr, t('home.act.scan'), t('home.act.scanSub'), `${FLOOR}/equipment`],
            [IClipboard, t('home.act.work'), t('home.act.workSub'), `${FLOOR}/log`],
            [IUpload, t('home.act.docs'), t('home.act.docsSub'), `${FLOOR}/documents`],
            [IAlert, t('home.act.broken'), t('home.act.brokenSub'), `${FLOOR}/breakdown`]] as const).map(([Icon, title, s, h]) => (
            <a key={title} href={h} className="card" style={{ padding: 14, display: 'flex', gap: 14, alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
              <div style={C.ico('#eaf0fd', BLUE, 44)}><Icon size={22} /></div>
              <div><div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div><div className="card-sub" style={{ fontSize: 12.5 }}>{s}</div></div>
            </a>))}
        </div>
      </div>
      <div style={{ height: 22 }} />
    </>
  )
}

function status(i: Any): [string, string] {
  if (i.status === 'down') return [t('status.notWorking'), 'b-red']
  if (i.plan.overdue) return [t('status.late'), 'b-red']
  if (i.status === 'limited') return [t('status.partly'), 'b-amber']
  if (i.plan.due_soon && i.plan.next) return [dueWords(i.plan.next.days_left), 'b-amber']
  return [t('status.ok'), 'b-green']
}

function Equipment() {
  const eq = usePoll<Any>('/api/v1/equipment', 30000)
  const items: Any[] = eq.data?.items ?? []
  const lifts = items.filter((i) => i.kind === 'lift')
  const rest = items.filter((i) => i.kind !== 'lift')
  const liftDown = lifts.filter((i) => i.status === 'down').length
  const liftOver = lifts.reduce((s, i) => s + i.plan.overdue, 0)
  const liftNext = lifts.map((i) => i.plan.next).filter(Boolean).sort((a: Any, b: Any) => a.due - b.due)[0]
  const units = items.reduce((s, i) => s + (i.qty || 1), 0)
  const next = (n: Any) => (n ? <><div style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{plainTask(n.task)}</div><div className="card-sub">{dateYIST(n.due)} · {dueText(n)}</div></> : '—')
  return (
    <>
      <Header title={t('machines.title')} sub={eq.data ? t('machines.sub', { types: items.length, units }) : t('loading')} />
      <div style={{ padding: '16px 22px', overflow: 'auto', flex: 1 }}>
        <div className="card">
          <table className="t" style={{ fontSize: 13.5 }}>
            <thead><tr><th></th><th>{t('machines.col.machine')}</th><th>{t('machines.col.make')}</th><th className="num">{t('machines.col.qty')}</th><th>{t('machines.col.next')}</th><th>{t('machines.col.status')}</th></tr></thead>
            <tbody>
              {lifts.length > 0 && (
                <tr><td><div style={C.ico(undefined, undefined, 34)}><CatIcon id="lift-2p" /></div></td>
                  <td><b>{t('machines.lifts')}</b><div className="card-sub">{t('machines.liftsSub', { bays: lifts.map((i) => `Bay ${String(i.bay ?? '').padStart(2, '0')}`).join(', ') })}</div></td>
                  <td>{[...new Set(lifts.map((i) => i.make))].join(' / ')}</td><td className="num">{lifts.length}</td>
                  <td>{liftNext ? <><div>{liftOver ? t('late.count', { n: liftOver }) : t('onTime')}</div><div className="card-sub">{t('nextOn', { date: dateYIST(liftNext.due) })}</div></> : '—'}</td>
                  <td>{liftDown ? <span className="badge b-red">{t('status.notWorkingN', { n: liftDown }).toUpperCase()}</span> : liftOver ? <span className="badge b-red">{t('status.late').toUpperCase()}</span> : <span className="badge b-green">{t('status.ok')}</span>}</td></tr>
              )}
              {rest.map((i) => {
                const [txt, tone] = status(i)
                return (
                  <tr key={i.id}><td><div style={C.ico(undefined, undefined, 34)}><CatIcon id={i.cat_id} /></div></td>
                    <td><b>{i.name}</b><div className="card-sub">{i.category}</div></td>
                    <td>{i.make}<div className="card-sub">{i.model}</div></td><td className="num">{i.qty}</td>
                    <td>{next(i.plan.next)}</td><td><span className={`badge ${tone}`}>{txt.toUpperCase()}</span></td></tr>
                )
              })}
            </tbody>
          </table>
          {eq.data && !items.length && <div className="empty">{t('machines.none')}</div>}
        </div>
      </div>
    </>
  )
}

function Step1() {
  return (
    <>
      <Header title={t('add.title')} sub={t('add.pickKind')} />
      <Steps step={1} />
      <div style={{ padding: '16px 26px', flex: 1, overflow: 'auto' }}>
        {GROUPS.map((g) => (
          <div key={g} style={{ marginBottom: 14 }}>
            <div style={C.lbl}>{g}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
              {CATEGORIES.filter((c) => c.group === g).map((c) => (
                <a key={c.id} href={`${FLOOR}/register/2`} style={{ ...tile(c.id === 'lift-2p'), textDecoration: 'none', display: 'block' }}>
                  <div style={C.ico(c.id === 'lift-2p' ? '#fff' : undefined, c.id === 'lift-2p' ? BLUE : undefined, 38)}><CatIcon id={c.id} size={20} /></div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginTop: 8 }}>{c.name}</div>
                </a>))}
            </div>
          </div>))}
      </div>
      <Footer next={`${FLOOR}/register/2`} />
    </>
  )
}

function Opt({ label, note, on }: { label: string; note?: string; on: boolean }) {
  return (
    <div style={tile(on)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ fontSize: 14 }}>{label}</b>
        <span style={{ width: 20, height: 20, borderRadius: '50%', border: `2px solid ${on ? BLUE : '#c4cad4'}`, background: on ? `radial-gradient(${BLUE} 45%, #fff 50%)` : '#fff' }} />
      </div>
      {note && <div className="card-sub" style={{ marginTop: 4, fontSize: 12.5 }}>{note}</div>}
    </div>
  )
}

function Step2() {
  const [drive, setDrive] = useState('em2')
  const [frame, setFrame] = useState('clear')
  const [arms, setArms] = useState('sym')
  const [cap, setCap] = useState('4.0 t')
  const row = (title: string, children: React.ReactNode, cols = 3) => (
    <div style={{ marginBottom: 14 }}>
      <div style={C.lbl}>{title}</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 10 }}>{children}</div>
    </div>
  )
  return (
    <>
      <Header title={t('add.lift.typeTitle')} sub={t('add.lift.typeSub')} />
      <Steps step={2} />
      <div style={{ padding: '16px 26px', flex: 1, overflow: 'auto' }}>
        {row(t('add.lift.mech'), LIFT_OPTIONS.drive.map((o) => <div key={o.id} onClick={() => setDrive(o.id)}><Opt label={o.label} note={o.note} on={drive === o.id} /></div>))}
        {row(t('add.lift.frame'), LIFT_OPTIONS.frame.map((o) => <div key={o.id} onClick={() => setFrame(o.id)}><Opt label={o.label} note={o.note} on={frame === o.id} /></div>), 2)}
        {row(t('add.lift.arms'), LIFT_OPTIONS.arms.map((o) => <div key={o.id} onClick={() => setArms(o.id)}><Opt label={o.label} note={o.note} on={arms === o.id} /></div>), 2)}
        {row(t('add.lift.capacity'), LIFT_OPTIONS.capacity.map((c) => <div key={c} onClick={() => setCap(c)}><Opt label={c} on={cap === c} /></div>), 4)}
      </div>
      <Footer back={`${FLOOR}/register/1`} next={`${FLOOR}/register/3`} />
    </>
  )
}

const scanBtn = <span className="btn" style={{ whiteSpace: 'nowrap', padding: '10px 12px', display: 'inline-flex', gap: 6, alignItems: 'center' }}><ICamera size={15} /> {t('btn.scan')}</span>

function Step3() {
  const f = (l: string, v: string, extra?: React.ReactNode) => (
    <div className="field"><label style={{ fontSize: 11.5 }}>{l}</label><div style={{ display: 'flex', gap: 8 }}><input defaultValue={v} style={{ fontSize: 15, padding: '11px 12px' }} />{extra}</div></div>
  )
  return (
    <>
      <Header title={t('add.lift.detailsTitle')} sub="Electro-mechanical screw drive · clear-floor · symmetric · 4.0 t" />
      <Steps step={3} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 18 }}>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12, alignContent: 'start' }}>
          <div className="field"><label style={{ fontSize: 11.5 }}>{t('add.f.make')}</label>
            <select defaultValue={LIFT_OPTIONS.makes[0]} style={{ fontSize: 15, padding: '11px 12px' }}>{LIFT_OPTIONS.makes.map((m) => <option key={m}>{m}</option>)}</select></div>
          {f(t('add.f.model'), 'Two-post 4.0 t')}
          {f(t('add.f.serial'), 'ATE-2PL-26-0003', scanBtn)}
          {f(t('add.f.year'), '2026')}
          {f(t('add.f.bay'), 'Bay 03')}
          {f(t('add.f.floor'), 'Ground floor · mechanical')}
          <div className="field"><label style={{ fontSize: 11.5 }}>{t('add.f.lockRelease')}</label>
            <select defaultValue="Manual" style={{ fontSize: 15, padding: '11px 12px' }}>{LIFT_OPTIONS.lockRelease.map((m) => <option key={m}>{m}</option>)}</select></div>
          {f(t('add.f.warranty'), '31 Dec 2027')}
          {f(t('add.f.qr'), 'PWA-2PL-003', scanBtn)}
        </div>
        <div className="card" style={{ padding: 16, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>{t('add.photos')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
            {[t('add.photo.plate'), t('add.photo.bay'), t('add.photo.motor'), t('add.photo.add')].map((p, i) => (
              <div key={p} style={{ height: 112, borderRadius: 12, border: i === 3 ? '2px dashed #c4cad4' : '1px solid var(--border)',
                background: i === 3 ? '#fff' : 'linear-gradient(135deg, #e9eef6, #d4dceb)', display: 'grid', placeItems: 'center', color: '#5d6573', fontWeight: 600, fontSize: 13 }}>
                <span style={{ display: 'grid', placeItems: 'center', gap: 6 }}>{i === 3 ? <IPlus size={20} /> : <ICamera size={20} />}{p}</span>
              </div>))}
          </div>
          <div className="hint" style={{ marginTop: 10 }}>{t('add.photoHint')}</div>
        </div>
      </div>
      <Footer back={`${FLOOR}/register/2`} next={`${FLOOR}/register/4`} />
    </>
  )
}

function Step4() {
  const plan = CAT_BY_ID['lift-2p'].plan
  return (
    <>
      <Header title={t('add.planTitle')} sub={t('add.planSub')} />
      <Steps step={4} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 18 }}>
        <div className="card">
          <table className="t" style={{ fontSize: 14 }}>
            <thead><tr><th>{t('add.col.task')}</th><th>{t('add.col.every')}</th><th>{t('add.col.first')}</th><th>{t('add.col.remind')}</th></tr></thead>
            <tbody>{plan.map((p) => {
              const d = EVERY_DAYS[p.every] ?? 30
              const r = d > 1 ? remindFor(d) : 0
              return (
                <tr key={p.task}><td><b>{p.task}</b></td><td>{p.every}</td>
                  <td>{d === 1 ? t('add.tomorrow') : shortDate(d)}</td>
                  <td>{r ? (r > 1 ? t('add.daysBefore', { n: r }) : t('add.dayBefore')) : '—'}</td></tr>
              )
            })}</tbody>
          </table>
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>{t('add.summary')}</div>
          <div className="kv" style={{ padding: '10px 0 0', gridTemplateColumns: '120px 1fr', fontSize: 13.5 }}>
            <span className="k">{t('add.s.machine')}</span><span>Two-post lift · Bay 03</span>
            <span className="k">{t('add.s.type')}</span><span>Electro-mechanical screw drive · clear-floor · symmetric · 4.0 t</span>
            <span className="k">{t('add.s.makeSerial')}</span><span>{LIFT_OPTIONS.makes[0]} · ATE-2PL-26-0003</span>
            <span className="k">{t('add.s.qr')}</span><span className="mono">PWA-2PL-003</span>
            <span className="k">{t('add.s.reminders')}</span><span>{t('add.s.remindersVal')}</span>
          </div>
        </div>
      </div>
      <Footer back={`${FLOOR}/register/3`} next={`${FLOOR}/register/5`} nextLabel={t('add.save')} />
    </>
  )
}

function Done() {
  return (
    <>
      <Header title={t('add.doneTitle')} />
      <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="tone-good" style={{ display: 'grid', placeItems: 'center' }}><ICheckCircle size={64} /></div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 10 }}>{t('add.doneSaved', { name: 'Two-post lift · Bay 03' })}</div>
          <div className="card-sub" style={{ fontSize: 14, marginTop: 6 }}>{t('add.doneSub')}</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18 }}>
            <a className="btn" style={{ padding: '12px 20px' }} href={`${FLOOR}/register/1`}>{t('add.another')}</a>
            <a className="btn btn-primary" style={{ padding: '12px 20px' }} href={`${FLOOR}/equipment`}>{t('add.see')}</a>
          </div>
        </div>
      </div>
    </>
  )
}

// ------------------------------------------------------------------ file picking (camera or file) shared by Log work and Documents
interface Picked { filename: string; mime: string; data: string; size: number }

function FilePick({ files, setFiles }: { files: Picked[]; setFiles: (f: Picked[]) => void }) {
  const cam = useRef<HTMLInputElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState('')
  const add = async (list: FileList) => {
    setErr('')
    const next = [...files]
    for (const f of Array.from(list)) {
      if (next.length >= MAX_FILES) { setErr(`At most ${MAX_FILES} files.`); break }
      if (!ACCEPT.split(',').includes(f.type)) { setErr(`${f.name}: use a PDF, JPG, PNG or WebP file.`); continue }
      if (f.size > MAX_FILE) { setErr(`${f.name} is larger than 6 MB.`); continue }
      next.push({ filename: f.name, mime: f.type, data: await readB64(f), size: f.size })
    }
    setFiles(next)
  }
  const big = { padding: '12px 16px', fontSize: 14, display: 'inline-flex', gap: 8, alignItems: 'center' }
  return (
    <div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="btn" style={big} onClick={() => cam.current?.click()}><ICamera size={18} /> {t('btn.takePhoto')}</button>
        <button type="button" className="btn" style={big} onClick={() => pick.current?.click()}><IFile size={18} /> {t('btn.chooseFile')}</button>
        <input ref={cam} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
        <input ref={pick} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
      </div>
      {files.map((f, i) => (
        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px', marginTop: 8, fontSize: 13.5, background: '#fff' }}>
          <span className="doc-ico"><DocIcon mime={f.mime} size={18} /></span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.filename}</div>
            <div className="card-sub">{(f.size / 1024).toFixed(0)} KB</div></div>
          <button type="button" className="btn btn-sm" aria-label={`Remove ${f.filename}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><IX size={14} /></button>
        </div>))}
      {err && <div className="hint tone-bad" style={{ marginTop: 6, fontWeight: 600 }}>{err}</div>}
    </div>
  )
}

function Log() {
  const work = usePoll<Any>('/api/v1/service/awaiting', 60000)
  const planned: Any[] = useMemo(() => work.data?.planned ?? [], [work.data])
  const wanted = new URLSearchParams(window.location.hash.split('?')[1] || '').get('plan') || ''
  const [planId, setPlanId] = useState(wanted)
  const [summary, setSummary] = useState('')
  const [by, setBy] = useState('T-01')
  const [who, setWho] = useState<Any[]>([])
  const [doneOn, setDoneOn] = useState(todayISO())
  const [cost, setCost] = useState('')
  const [docKind, setDocKind] = useState('invoice')
  const [files, setFiles] = useState<Picked[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState<Any>(null)
  useEffect(() => { getJSON('/api/v1/assignees').then(setWho).catch(() => setWho([])) }, [])
  const [initFor, setInitFor] = useState('')     // fill task text / vendor once per chosen task, not on every refresh
  useEffect(() => {
    if (!planned.length) return
    const p = planned.find((x) => x.id === planId) ?? planned[0]
    if (p.id !== planId) { setPlanId(p.id); return }
    if (initFor === p.id) return
    setInitFor(p.id)
    setSummary((s) => s || p.task)
    if (p.vendor_id) setBy(p.vendor_id)
  }, [planned, planId, initFor])
  const cur = planned.find((x) => x.id === planId)

  const save = async () => {
    if (!cur) return
    setBusy(true); setErr('')
    try {
      const r = await postJSON('/api/v1/service/complete', {
        plan_id: cur.id, summary: summary.trim() || cur.task, done_on: isoToTs(doneOn), cost: Number(cost) || 0, done_by_id: by,
        proofs: files.map((f) => ({ kind: docKind, filename: f.filename, mime: f.mime, data: f.data })),
      })
      setSaved({ ...r, asset: cur.asset.name, task: cur.task })
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }

  if (saved) {
    return (
      <>
        <Header title={t('work.savedTitle')} />
        <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
          <div style={{ textAlign: 'center' }}>
            <div className="tone-good" style={{ display: 'grid', placeItems: 'center' }}><ICheckCircle size={60} /></div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 10 }}>{saved.asset} · {plainTask(saved.task)}</div>
            <div className="card-sub" style={{ fontSize: 14, marginTop: 6 }}>
              {saved.plan ? <>{t('work.nextDue', { date: dateYIST(saved.plan.due) })} · </> : null}{saved.record?.proofs?.length ? t('work.nDocs', { n: saved.record.proofs.length }) : t('work.noDocs')}</div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18 }}>
              <button className="btn" style={{ padding: '12px 20px' }} onClick={() => { setSaved(null); setSummary(''); setCost(''); setFiles([]); setPlanId(''); setInitFor(''); work.reload() }}>{t('work.another')}</button>
              <a className="btn btn-primary" style={{ padding: '12px 20px' }} href={`${FLOOR}/home`}>{t('btn.home')}</a>
            </div>
          </div>
        </div>
      </>
    )
  }
  const inp = { fontSize: 15, padding: '11px 12px' }
  return (
    <>
      <Header title={t('work.title')} sub={cur ? `${cur.asset.name} · ${plainTask(cur.task)} · ${dueText(cur).toLowerCase()}` : t('work.sub')} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 18, overflow: 'auto', alignContent: 'start' }}>
        <div className="card" style={{ padding: 18 }}>
          <div className="card-title" style={{ fontSize: 15 }}>{t('work.card')}</div>
          {work.data && !planned.length ? <div className="empty">{t('work.nothing')}</div> : (
            <div className="grid" style={{ gap: 12, marginTop: 10 }}>
              <div className="field"><label>{t('work.f.job')}</label>
                <select value={planId} style={inp} onChange={(e) => { const p = planned.find((x) => x.id === e.target.value); setPlanId(e.target.value); setInitFor(e.target.value); setSummary(p?.task ?? ''); setBy(p?.vendor_id || 'T-01') }}>
                  {planned.map((p) => <option key={p.id} value={p.id}>{p.asset.name} · {plainTask(p.task)} · {dueText(p)}</option>)}
                </select></div>
              <div className="field"><label>{t('work.f.what')}</label><textarea value={summary} style={{ fontSize: 14 }} onChange={(e) => setSummary(e.target.value)} /></div>
              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field"><label>{t('work.f.by')}</label>
                  <select value={by} style={inp} onChange={(e) => setBy(e.target.value)}>
                    {who.map((o) => <option key={o.id} value={o.id}>{o.name}{o.type === 'vendor' ? ` ${t('work.outside')}` : ''}</option>)}
                  </select></div>
                <div className="field"><label>{t('work.f.date')}</label><input type="date" value={doneOn} max={todayISO()} style={inp} onChange={(e) => setDoneOn(e.target.value)} /></div>
                <div className="field"><label>{t('work.f.cost')}</label><input type="number" min="0" placeholder="0" value={cost} style={inp} onChange={(e) => setCost(e.target.value)} /></div>
                <div className="field"><label>{t('work.f.nextDue')}</label><input readOnly value={t('work.f.nextAuto')} style={{ ...inp, color: '#8a93a3' }} /></div>
              </div>
            </div>
          )}
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>{t('work.docs')}</div>
          <div className="card-sub" style={{ marginBottom: 10 }}>{t('work.docsSub')}</div>
          <div className="field" style={{ marginBottom: 10 }}><label>{t('work.docType')}</label>
            <select value={docKind} style={inp} onChange={(e) => setDocKind(e.target.value)}>
              {DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}<option value="photo">{t('doc.photo')}</option></select></div>
          <FilePick files={files} setFiles={setFiles} />
          {err && <div className="tone-bad" style={{ fontWeight: 600, marginTop: 10 }}>{err}</div>}
        </div>
      </div>
      <Footer back={`${FLOOR}/home`} onNext={save} nextLabel={busy ? t('btn.saving') : t('btn.save')} disabled={busy || !cur} />
    </>
  )
}

function Documents() {
  const eq = usePoll<Any>('/api/v1/equipment', 60000)
  const recent = usePoll<Any[]>('/api/v1/documents?limit=8', 30000)
  const items: Any[] = useMemo(() => (eq.data?.items ?? []).filter((i: Any) => !i.retired), [eq.data])
  const [kind, setKind] = useState('challan')
  const [asset, setAsset] = useState('')
  const [refNo, setRefNo] = useState('')
  const [docDate, setDocDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const [files, setFiles] = useState<Picked[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const refLabel = t(DOC_TYPES.find(([k]) => k === kind)?.[2] ?? 'doc.no.other')
  const upload = async () => {
    setBusy(true); setErr(''); setOk('')
    try {
      const r = await postJSON<Any[]>(`/api/v1/equipment/${asset}/documents`, {
        kind, ref_no: refNo.trim(), note: note.trim(), doc_date: isoToTs(docDate), uploaded_by: 'Maintenance lead (shop floor)',
        files: files.map((f) => ({ filename: f.filename, mime: f.mime, data: f.data })),
      })
      setOk(t('docs.uploaded', { n: r.length, label: `${docLabel(kind, r[0]?.label)}${refNo ? ` ${refNo}` : ''}`, machine: r[0]?.asset.name ?? '' }))
      setFiles([]); setRefNo(''); setNote('')
      recent.reload()
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  const inp = { fontSize: 15, padding: '11px 12px' }
  return (
    <>
      <Header title={t('docs.title')} sub={t('docs.sub')} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 18, overflow: 'auto', alignContent: 'start' }}>
        <div className="card" style={{ padding: 18 }}>
          <div style={C.lbl}>{t('docs.type')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
            {DOC_TYPES.map(([k, l]) => (
              <button key={k} type="button" onClick={() => setKind(k)} style={{ ...tile(kind === k), padding: '10px 8px', textAlign: 'center' }} aria-pressed={kind === k}>
                <div style={{ display: 'grid', placeItems: 'center', color: kind === k ? BLUE : '#5d6573' }}><IFile size={22} /></div>
                <div style={{ fontWeight: 700, fontSize: 12.5, marginTop: 6 }}>{t(l)}</div>
              </button>))}
          </div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label>{t('docs.machine')}</label>
              <select value={asset} style={inp} onChange={(e) => setAsset(e.target.value)}>
                <option value="">{t('docs.pickMachine')}</option>
                {GROUPS.map((g) => {
                  const list = items.filter((i) => i.group === g)
                  return list.length ? <optgroup key={g} label={g}>{list.map((i) => <option key={i.id} value={i.id}>{i.name} · {i.asset_tag}</option>)}</optgroup> : null
                })}
              </select></div>
            <div className="field"><label>{refLabel}</label><input value={refNo} maxLength={60} placeholder={t('docs.optional')} style={inp} onChange={(e) => setRefNo(e.target.value)} /></div>
            <div className="field"><label>{t('docs.date')}</label><input type="date" value={docDate} max={todayISO()} style={inp} onChange={(e) => setDocDate(e.target.value)} /></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label>{t('docs.note')}</label><input value={note} maxLength={300} placeholder={t('docs.notePh')} style={inp} onChange={(e) => setNote(e.target.value)} /></div>
          </div>
          <div style={{ ...C.lbl, marginTop: 14 }}>{t('docs.file')}</div>
          <FilePick files={files} setFiles={setFiles} />
          {err && <div className="tone-bad" style={{ fontWeight: 600, marginTop: 10 }}>{err}</div>}
          {ok && <div className="tone-good" style={{ fontWeight: 600, marginTop: 10, display: 'flex', gap: 6, alignItems: 'center' }}><ICheckCircle size={16} /> {ok}</div>}
        </div>
        <div className="card" style={{ alignSelf: 'start' }}>
          <div className="card-head"><div><div className="card-title" style={{ fontSize: 15 }}>{t('docs.recent')}</div><div className="card-sub">{t('docs.recentSub')}</div></div></div>
          <div className="list" style={{ marginTop: 6 }}>
            {(recent.data ?? []).map((d) => (
              <a key={d.id} className="list-item" href={apiUrl(d.url)} target="_blank" rel="noreferrer" style={{ alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
                <div style={C.ico()}><DocIcon mime={d.mime} size={18} /></div>
                <div className="li-main"><div className="li-title" style={{ fontSize: 13.5 }}>{docLabel(d.kind, d.label)}{d.ref_no ? ` · ${d.ref_no}` : ''}</div>
                  <div className="li-detail">{d.asset.name} · {dateTimeIST(d.uploaded_at)}</div></div>
              </a>))}
            {recent.data && !recent.data.length && <div className="empty">{t('docs.none')}</div>}
          </div>
        </div>
      </div>
      <Footer back={`${FLOOR}/home`} onNext={upload} nextLabel={busy ? t('docs.uploading') : t('docs.upload')} disabled={busy || !asset || !files.length} />
    </>
  )
}

function Breakdown() {
  return (
    <>
      <Header title={t('bd.title')} sub={t('bd.sub')} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
        <div className="card" style={{ padding: 18 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <div style={C.ico()}><CatIcon id="lift-2p" size={20} /></div>
            <div><div className="card-title" style={{ fontSize: 15 }}>Two-post lift · GF-L02</div><div className="card-sub">ATS ELGi · PWA-2PL-002 · Ground floor · Bay 02</div></div>
          </div>
          <div style={{ ...C.lbl, margin: '16px 0 8px' }}>{t('bd.what')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {(['issue.notLifting', 'issue.notLowering', 'issue.lockStuck', 'issue.uneven', 'issue.noise', 'issue.other'] as Key[]).map((k) => t(k)).map((o, i) => <div key={o}><Opt label={o} on={i === 4} /></div>)}
          </div>
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div style={{ ...C.lbl, marginBottom: 8 }}>{t('bd.canUse')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            {[t('bd.no'), t('bd.partly'), t('bd.yes')].map((o, i) => <div key={o}><Opt label={o} on={i === 0} /></div>)}
          </div>
          <div className="field" style={{ marginTop: 14 }}><label>{t('bd.note')}</label><textarea defaultValue="Grinding noise from the right column while lifting; lift stopped and isolated." style={{ fontSize: 14 }} /></div>
          <div className="hint" style={{ marginTop: 8 }}>{t('bd.hint')}</div>
        </div>
      </div>
      <Footer back={`${FLOOR}/home`} next={`${FLOOR}/home`} nextLabel={t('btn.send')} />
    </>
  )
}

export default function Tablet({ screen, step }: { screen: string; step: number }) {
  let body: React.ReactNode
  let active = screen
  if (screen === 'register') {
    body = [<Step1 />, <Step2 />, <Step3 />, <Step4 />, <Done />][Math.min(5, Math.max(1, step)) - 1]
  } else if (screen === 'equipment') body = <Equipment />
  else if (screen === 'log') body = <Log key={window.location.hash} />
  else if (screen === 'documents') body = <Documents />
  else if (screen === 'breakdown') body = <Breakdown />
  else { body = <Home />; active = 'home' }
  return (
    <div style={{ minHeight: '100vh', background: 'radial-gradient(circle at 50% 30%, #e9edf3, #cfd6e0)', display: 'grid', placeItems: 'center', padding: 40 }}>
      <div style={C.frame}>
        <Rail active={active} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>{body}</div>
      </div>
    </div>
  )
}
