import { useEffect, useMemo, useRef, useState } from 'react'
import { getJSON, postJSON, usePoll, type Any } from '../../api'
import { apiUrl } from '../../config'
import { CATEGORIES, EVERY_DAYS, GROUPS, LIFT_OPTIONS, CAT_BY_ID, remindFor } from '../../data/master'
import { notifyChanged } from '../../flow'
import { dateTimeIST, dateYIST } from '../../format'
import { CatIcon, IAlert, ICamera, ICheckCircle, IClipboard, IFile, IGrid, IHome, IPlus, IQr, IUpload, IX } from '../../icons'
import { ACCEPT, DocIcon, isoToTs, MAX_FILE, MAX_FILES, readB64, todayISO } from '../../serviceUi'

// Technician tablet app (landscape, e.g. a 10" Android tablet at the workshop). Rendered inside a device frame.
// Home, Equipment, Log work and Documents use the same platform data as the dashboard; the register wizard is a walkthrough.

const BLUE = '#3b6fe0'
const C = {
  frame: { width: 1280, height: 800, background: '#f3f5f9', borderRadius: 26, overflow: 'hidden', display: 'flex', boxShadow: '0 0 0 14px #1b1e24, 0 0 0 16px #3a3f4a, 0 30px 80px rgba(0,0,0,.35)' } as React.CSSProperties,
  rail: { width: 92, background: '#16181d', color: '#cfd5df', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '18px 0', gap: 6 } as React.CSSProperties,
  lbl: { fontSize: 12, fontWeight: 700, color: '#8a93a3', letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: 8 } as React.CSSProperties,
  ico: (bg = '#eef1f6', fg = '#3c4452', size = 40): React.CSSProperties => ({ width: size, height: size, borderRadius: 10, background: bg, color: fg, display: 'grid', placeItems: 'center', flexShrink: 0 }),
}

const NAV: [string, (p: { size?: number }) => React.ReactNode, string][] = [
  ['home', IHome, 'Home'], ['equipment', IGrid, 'Equipment'], ['register', IPlus, 'Register'], ['log', IClipboard, 'Log work'],
  ['documents', IUpload, 'Documents'], ['breakdown', IAlert, 'Breakdown'],
]

const DOC_TYPES: [string, string, string][] = [   // kind, label, reference-number label
  ['challan', 'Delivery challan', 'Challan no.'], ['po', 'Purchase order', 'PO no.'], ['invoice', 'Invoice', 'Invoice no.'],
  ['service_report', 'Service report', 'Report no.'], ['other', 'Other document', 'Reference no.'],
]

function Rail({ active }: { active: string }) {
  return (
    <div style={C.rail}>
      <img src="./favicon.png" alt="" style={{ width: 34, marginBottom: 14 }} />
      {NAV.map(([id, Icon, label]) => (
        <a key={id} href={`#/tablet/${id}${id === 'register' ? '/1' : ''}`} aria-current={active === id ? 'page' : undefined} style={{
          width: 72, padding: '10px 0', borderRadius: 12, textAlign: 'center', textDecoration: 'none',
          background: active === id ? BLUE : 'transparent', color: active === id ? '#fff' : '#cfd5df', fontSize: 11, fontWeight: 600,
        }}><div style={{ display: 'grid', placeItems: 'center', marginBottom: 4 }}><Icon size={22} /></div>{label}</a>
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
      <div style={{ textAlign: 'right', fontSize: 12.5 }}>
        <div style={{ fontWeight: 700 }}>Pilot workshop</div>
        <div className="card-sub">Maintenance lead · Technician</div>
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
  const names = ['Category', 'Type', 'Details', 'Maintenance plan']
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

function Footer({ back, next, nextLabel = 'Next', onNext, disabled }: { back?: string; next?: string; nextLabel?: string; onNext?: () => void; disabled?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '14px 26px', borderTop: '1px solid var(--border)', background: '#fff' }}>
      {back ? <a className="btn" style={{ padding: '12px 22px', fontSize: 15 }} href={back}>Back</a> : <span />}
      {onNext ? <button className="btn btn-primary" style={{ padding: '12px 26px', fontSize: 15 }} disabled={disabled} onClick={onNext}>{nextLabel}</button>
        : next && <a className="btn btn-primary" style={{ padding: '12px 26px', fontSize: 15 }} href={next}>{nextLabel}</a>}
    </div>
  )
}

const longDate = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })
const shortDate = (days: number) => new Date(Date.now() + days * 86400_000)
  .toLocaleDateString('en-IN', { day: '2-digit', month: 'short', ...(days > 300 ? { year: 'numeric' } : {}), timeZone: 'Asia/Kolkata' })

function dueText(p: Any) {
  if (p.state === 'overdue') return `${-p.days_left} d overdue`
  return p.days_left === 0 ? 'Due today' : `Due in ${p.days_left} d`
}

// ------------------------------------------------------------------ screens
function Home() {
  const sum = usePoll<Any>('/api/v1/flow/summary', 30000)
  const work = usePoll<Any>('/api/v1/service/awaiting', 30000)
  const f = sum.data
  const tasks: Any[] = (work.data?.planned ?? []).slice(0, 6)
  const kpis: [string, React.ReactNode, string][] = [
    ['Overdue', f?.planning.overdue ?? '–', '#e0453a'], ['Due soon', f?.planning.due_soon ?? '–', '#e08a00'],
    ['Under repair', f?.register.down ?? '–', '#e0453a'], ['Done · 30 days', f?.completion.completed_30d ?? '–', '#17a05d'],
  ]
  return (
    <>
      <Header title="Today" sub={`${longDate()} · maintenance due and open work`} />
      <div style={{ padding: 22, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
        {kpis.map(([l, v, c]) => (
          <div key={l} className="card" style={{ padding: 16 }}><div style={{ ...C.lbl, marginBottom: 0 }}>{l}</div>
            <div style={{ fontSize: 34, fontWeight: 800, color: v === 0 ? '#3c4452' : c }}>{v}</div></div>))}
      </div>
      <div style={{ padding: '0 22px', display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 14, flex: 1, minHeight: 0 }}>
        <div className="card" style={{ overflow: 'auto' }}>
          <div className="card-head"><div className="card-title" style={{ fontSize: 15 }}>My maintenance tasks</div></div>
          <div className="list" style={{ marginTop: 6 }}>
            {tasks.map((p) => (
              <div className="list-item" key={p.id} style={{ alignItems: 'center' }}>
                <div style={C.ico()}><CatIcon id={p.asset.cat_id} size={20} /></div>
                <div className="li-main"><div className="li-title" style={{ fontSize: 14 }}>{p.asset.name}</div><div className="li-detail">{p.task}</div></div>
                {p.state === 'overdue' ? <span className="badge b-red">{dueText(p).toUpperCase()}</span> : <span className="badge b-amber">{dueText(p).toUpperCase()}</span>}
                <a className="btn btn-sm" href={`#/tablet/log?plan=${p.id}`}>Log</a>
              </div>))}
            {work.data && !tasks.length && <div className="empty">Nothing due. All maintenance is on schedule.</div>}
          </div>
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          {([[IPlus, 'Register equipment', 'Add a machine to the workshop register', '#/tablet/register/1'],
            [IQr, 'Scan QR tag', 'Open a machine or report a breakdown', '#/tablet/equipment'],
            [IClipboard, 'Log maintenance', 'Record work done, attach the invoice', '#/tablet/log'],
            [IUpload, 'Upload documents', 'Delivery challan, purchase order or invoice', '#/tablet/documents'],
            [IAlert, 'Report breakdown', 'Mark a machine as under repair', '#/tablet/breakdown']] as const).map(([Icon, t, s, h]) => (
            <a key={t} href={h} className="card" style={{ padding: 14, display: 'flex', gap: 14, alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
              <div style={C.ico('#eaf0fd', BLUE, 44)}><Icon size={22} /></div>
              <div><div style={{ fontWeight: 700, fontSize: 15 }}>{t}</div><div className="card-sub" style={{ fontSize: 12.5 }}>{s}</div></div>
            </a>))}
        </div>
      </div>
      <div style={{ height: 22 }} />
    </>
  )
}

function status(i: Any): [string, string] {
  if (i.status === 'down') return ['UNDER REPAIR', 'b-red']
  if (i.plan.overdue) return ['OVERDUE', 'b-red']
  if (i.status === 'limited') return ['LIMITED USE', 'b-amber']
  if (i.plan.due_soon) return ['DUE', 'b-amber']
  return ['OK', 'b-green']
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
  const next = (n: Any) => (n ? <><div style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.task}</div><div className="card-sub">{dateYIST(n.due)} · {dueText(n)}</div></> : '—')
  return (
    <>
      <Header title="Equipment" sub={eq.data ? `${items.length} items · ${units} units registered` : 'Loading…'} />
      <div style={{ padding: '16px 22px', overflow: 'auto', flex: 1 }}>
        <div className="card">
          <table className="t" style={{ fontSize: 13.5 }}>
            <thead><tr><th></th><th>Equipment</th><th>Make</th><th className="num">Qty</th><th>Next maintenance</th><th>Status</th></tr></thead>
            <tbody>
              {lifts.length > 0 && (
                <tr><td><div style={C.ico(undefined, undefined, 34)}><CatIcon id="lift-2p" /></div></td>
                  <td><b>Two-post lifts</b><div className="card-sub">Vehicle lifts · {lifts.map((i) => `Bay ${String(i.bay ?? '').padStart(2, '0')}`).join(', ')}</div></td>
                  <td>{[...new Set(lifts.map((i) => i.make))].join(' / ')}</td><td className="num">{lifts.length}</td>
                  <td>{liftNext ? <><div>{liftOver ? `${liftOver} overdue` : 'On schedule'}</div><div className="card-sub">next {dateYIST(liftNext.due)}</div></> : '—'}</td>
                  <td>{liftDown ? <span className="badge b-red">{liftDown} UNDER REPAIR</span> : liftOver ? <span className="badge b-red">OVERDUE</span> : <span className="badge b-green">OK</span>}</td></tr>
              )}
              {rest.map((i) => {
                const [txt, tone] = status(i)
                return (
                  <tr key={i.id}><td><div style={C.ico(undefined, undefined, 34)}><CatIcon id={i.cat_id} /></div></td>
                    <td><b>{i.name}</b><div className="card-sub">{i.category}</div></td>
                    <td>{i.make}<div className="card-sub">{i.model}</div></td><td className="num">{i.qty}</td>
                    <td>{next(i.plan.next)}</td><td><span className={`badge ${tone}`}>{txt}</span></td></tr>
                )
              })}
            </tbody>
          </table>
          {eq.data && !items.length && <div className="empty">No equipment registered.</div>}
        </div>
      </div>
    </>
  )
}

function Step1() {
  return (
    <>
      <Header title="Register equipment" sub="Choose the equipment category" />
      <Steps step={1} />
      <div style={{ padding: '16px 26px', flex: 1, overflow: 'auto' }}>
        {GROUPS.map((g) => (
          <div key={g} style={{ marginBottom: 14 }}>
            <div style={C.lbl}>{g}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
              {CATEGORIES.filter((c) => c.group === g).map((c) => (
                <a key={c.id} href="#/tablet/register/2" style={{ ...tile(c.id === 'lift-2p'), textDecoration: 'none', display: 'block' }}>
                  <div style={C.ico(c.id === 'lift-2p' ? '#fff' : undefined, c.id === 'lift-2p' ? BLUE : undefined, 38)}><CatIcon id={c.id} size={20} /></div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginTop: 8 }}>{c.name}</div>
                </a>))}
            </div>
          </div>))}
      </div>
      <Footer next="#/tablet/register/2" />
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
  const row = (t: string, children: React.ReactNode, cols = 3) => (
    <div style={{ marginBottom: 14 }}>
      <div style={C.lbl}>{t}</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 10 }}>{children}</div>
    </div>
  )
  return (
    <>
      <Header title="Two-post lift · choose the type" sub="These options set the right maintenance checklist" />
      <Steps step={2} />
      <div style={{ padding: '16px 26px', flex: 1, overflow: 'auto' }}>
        {row('Lifting mechanism', LIFT_OPTIONS.drive.map((o) => <div key={o.id} onClick={() => setDrive(o.id)}><Opt label={o.label} note={o.note} on={drive === o.id} /></div>))}
        {row('Frame', LIFT_OPTIONS.frame.map((o) => <div key={o.id} onClick={() => setFrame(o.id)}><Opt label={o.label} note={o.note} on={frame === o.id} /></div>), 2)}
        {row('Arms', LIFT_OPTIONS.arms.map((o) => <div key={o.id} onClick={() => setArms(o.id)}><Opt label={o.label} note={o.note} on={arms === o.id} /></div>), 2)}
        {row('Rated capacity', LIFT_OPTIONS.capacity.map((c) => <div key={c} onClick={() => setCap(c)}><Opt label={c} on={cap === c} /></div>), 4)}
      </div>
      <Footer back="#/tablet/register/1" next="#/tablet/register/3" />
    </>
  )
}

const scanBtn = <span className="btn" style={{ whiteSpace: 'nowrap', padding: '10px 12px', display: 'inline-flex', gap: 6, alignItems: 'center' }}><ICamera size={15} /> Scan</span>

function Step3() {
  const f = (l: string, v: string, extra?: React.ReactNode) => (
    <div className="field"><label style={{ fontSize: 11.5 }}>{l}</label><div style={{ display: 'flex', gap: 8 }}><input defaultValue={v} style={{ fontSize: 15, padding: '11px 12px' }} />{extra}</div></div>
  )
  return (
    <>
      <Header title="Two-post lift · details" sub="Electro-mechanical screw drive · clear-floor · symmetric · 4.0 t" />
      <Steps step={3} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 18 }}>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12, alignContent: 'start' }}>
          <div className="field"><label style={{ fontSize: 11.5 }}>Make</label>
            <select defaultValue={LIFT_OPTIONS.makes[0]} style={{ fontSize: 15, padding: '11px 12px' }}>{LIFT_OPTIONS.makes.map((m) => <option key={m}>{m}</option>)}</select></div>
          {f('Model', 'Two-post 4.0 t')}
          {f('Serial number', 'ATE-2PL-26-0003', scanBtn)}
          {f('Year of installation', '2026')}
          {f('Bay number', 'Bay 03')}
          {f('Floor / area', 'Ground floor · mechanical')}
          <div className="field"><label style={{ fontSize: 11.5 }}>Lock release</label>
            <select defaultValue="Manual" style={{ fontSize: 15, padding: '11px 12px' }}>{LIFT_OPTIONS.lockRelease.map((m) => <option key={m}>{m}</option>)}</select></div>
          {f('Warranty valid till', '31 Dec 2027')}
          {f('AMC', 'None')}
          {f('QR asset tag', 'PWA-2PL-003', scanBtn)}
        </div>
        <div className="card" style={{ padding: 16, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>Photos</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
            {['Name plate', 'Lift in bay', 'Motor & drive', 'Add photo'].map((p, i) => (
              <div key={p} style={{ height: 112, borderRadius: 12, border: i === 3 ? '2px dashed #c4cad4' : '1px solid var(--border)',
                background: i === 3 ? '#fff' : 'linear-gradient(135deg, #e9eef6, #d4dceb)', display: 'grid', placeItems: 'center', color: '#5d6573', fontWeight: 600, fontSize: 13 }}>
                <span style={{ display: 'grid', placeItems: 'center', gap: 6 }}>{i === 3 ? <IPlus size={20} /> : <ICamera size={20} />}{p}</span>
              </div>))}
          </div>
          <div className="hint" style={{ marginTop: 10 }}>The name-plate photo is used to check the make, model and serial number.</div>
        </div>
      </div>
      <Footer back="#/tablet/register/2" next="#/tablet/register/4" />
    </>
  )
}

function Step4() {
  const plan = CAT_BY_ID['lift-2p'].plan
  return (
    <>
      <Header title="Two-post lift · maintenance plan" sub="Default schedule for this category – the workshop can adjust dates" />
      <Steps step={4} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 18 }}>
        <div className="card">
          <table className="t" style={{ fontSize: 14 }}>
            <thead><tr><th>Task</th><th>Frequency</th><th>First due</th><th>Reminder</th></tr></thead>
            <tbody>{plan.map((p) => {
              const d = EVERY_DAYS[p.every] ?? 30
              const r = d > 1 ? remindFor(d) : 0
              return (
                <tr key={p.task}><td><b>{p.task}</b></td><td>{p.every}</td>
                  <td>{d === 1 ? 'Tomorrow' : shortDate(d)}</td>
                  <td>{r ? `${r} day${r > 1 ? 's' : ''} before` : '—'}</td></tr>
              )
            })}</tbody>
          </table>
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>Summary</div>
          <div className="kv" style={{ padding: '10px 0 0', gridTemplateColumns: '120px 1fr', fontSize: 13.5 }}>
            <span className="k">Equipment</span><span>Two-post lift · Bay 03</span>
            <span className="k">Type</span><span>Electro-mechanical screw drive · clear-floor · symmetric · 4.0 t</span>
            <span className="k">Make / serial</span><span>{LIFT_OPTIONS.makes[0]} · ATE-2PL-26-0003</span>
            <span className="k">QR tag</span><span className="mono">PWA-2PL-003</span>
            <span className="k">Reminders</span><span>In the app (email / WhatsApp proposed)</span>
          </div>
        </div>
      </div>
      <Footer back="#/tablet/register/3" next="#/tablet/register/5" nextLabel="Save equipment" />
    </>
  )
}

function Done() {
  return (
    <>
      <Header title="Equipment registered" />
      <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="tone-good" style={{ display: 'grid', placeItems: 'center' }}><ICheckCircle size={64} /></div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 10 }}>Two-post lift · Bay 03 saved</div>
          <div className="card-sub" style={{ fontSize: 14, marginTop: 6 }}>Added to the workshop register · maintenance schedule created · visible to the dealer, RO and HO</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18 }}>
            <a className="btn" style={{ padding: '12px 20px' }} href="#/tablet/register/1">Register another</a>
            <a className="btn btn-primary" style={{ padding: '12px 20px' }} href="#/tablet/equipment">View equipment</a>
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
        <button type="button" className="btn" style={big} onClick={() => cam.current?.click()}><ICamera size={18} /> Take photo</button>
        <button type="button" className="btn" style={big} onClick={() => pick.current?.click()}><IFile size={18} /> Choose file</button>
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
        <Header title="Maintenance logged" />
        <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
          <div style={{ textAlign: 'center' }}>
            <div className="tone-good" style={{ display: 'grid', placeItems: 'center' }}><ICheckCircle size={60} /></div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 10 }}>{saved.asset} · {saved.task}</div>
            <div className="card-sub" style={{ fontSize: 14, marginTop: 6 }}>
              {saved.plan ? <>Next due {dateYIST(saved.plan.due)} · </> : null}{saved.record?.proofs?.length ? `${saved.record.proofs.length} document(s) attached` : 'No documents attached'}</div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18 }}>
              <button className="btn" style={{ padding: '12px 20px' }} onClick={() => { setSaved(null); setSummary(''); setCost(''); setFiles([]); setPlanId(''); setInitFor(''); work.reload() }}>Log another</button>
              <a className="btn btn-primary" style={{ padding: '12px 20px' }} href="#/tablet/home">Back to home</a>
            </div>
          </div>
        </div>
      </>
    )
  }
  const inp = { fontSize: 15, padding: '11px 12px' }
  return (
    <>
      <Header title="Log maintenance" sub={cur ? `${cur.asset.name} · ${cur.task} · ${dueText(cur).toLowerCase()}` : 'Record work done on a due task'} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 18, overflow: 'auto', alignContent: 'start' }}>
        <div className="card" style={{ padding: 18 }}>
          <div className="card-title" style={{ fontSize: 15 }}>Work done</div>
          {work.data && !planned.length ? <div className="empty">Nothing is due right now.</div> : (
            <div className="grid" style={{ gap: 12, marginTop: 10 }}>
              <div className="field"><label>Task</label>
                <select value={planId} style={inp} onChange={(e) => { const p = planned.find((x) => x.id === e.target.value); setPlanId(e.target.value); setInitFor(e.target.value); setSummary(p?.task ?? ''); setBy(p?.vendor_id || 'T-01') }}>
                  {planned.map((p) => <option key={p.id} value={p.id}>{p.asset.name} · {p.task} · {dueText(p)}</option>)}
                </select></div>
              <div className="field"><label>What was done</label><textarea value={summary} style={{ fontSize: 14 }} onChange={(e) => setSummary(e.target.value)} /></div>
              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field"><label>Done by</label>
                  <select value={by} style={inp} onChange={(e) => setBy(e.target.value)}>
                    {who.map((o) => <option key={o.id} value={o.id}>{o.name}{o.type === 'vendor' ? ' (vendor)' : ''}</option>)}
                  </select></div>
                <div className="field"><label>Date</label><input type="date" value={doneOn} max={todayISO()} style={inp} onChange={(e) => setDoneOn(e.target.value)} /></div>
                <div className="field"><label>Cost (₹)</label><input type="number" min="0" placeholder="0" value={cost} style={inp} onChange={(e) => setCost(e.target.value)} /></div>
                <div className="field"><label>Next due</label><input readOnly value="Set automatically" style={{ ...inp, color: '#8a93a3' }} /></div>
              </div>
            </div>
          )}
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>Documents (optional)</div>
          <div className="card-sub" style={{ marginBottom: 10 }}>Invoice, delivery challan, PO or service report</div>
          <div className="field" style={{ marginBottom: 10 }}><label>Document type</label>
            <select value={docKind} style={inp} onChange={(e) => setDocKind(e.target.value)}>
              {DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="photo">Photo</option></select></div>
          <FilePick files={files} setFiles={setFiles} />
          {err && <div className="tone-bad" style={{ fontWeight: 600, marginTop: 10 }}>{err}</div>}
        </div>
      </div>
      <Footer back="#/tablet/home" onNext={save} nextLabel={busy ? 'Saving…' : 'Save'} disabled={busy || !cur} />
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
  const refLabel = DOC_TYPES.find(([k]) => k === kind)?.[2] ?? 'Reference no.'
  const upload = async () => {
    setBusy(true); setErr(''); setOk('')
    try {
      const r = await postJSON<Any[]>(`/api/v1/equipment/${asset}/documents`, {
        kind, ref_no: refNo.trim(), note: note.trim(), doc_date: isoToTs(docDate), uploaded_by: 'Maintenance lead (tablet)',
        files: files.map((f) => ({ filename: f.filename, mime: f.mime, data: f.data })),
      })
      setOk(`${r.length} file${r.length > 1 ? 's' : ''} uploaded · ${r[0]?.label}${refNo ? ` ${refNo}` : ''} · ${r[0]?.asset.name}`)
      setFiles([]); setRefNo(''); setNote('')
      recent.reload()
      notifyChanged()
    } catch (e) { setErr(String((e as Error).message)) } finally { setBusy(false) }
  }
  const inp = { fontSize: 15, padding: '11px 12px' }
  return (
    <>
      <Header title="Upload documents" sub="Delivery challans, purchase orders, invoices and service reports · filed against the equipment" />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 18, overflow: 'auto', alignContent: 'start' }}>
        <div className="card" style={{ padding: 18 }}>
          <div style={C.lbl}>Document type</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
            {DOC_TYPES.map(([k, l]) => (
              <button key={k} type="button" onClick={() => setKind(k)} style={{ ...tile(kind === k), padding: '10px 8px', textAlign: 'center' }} aria-pressed={kind === k}>
                <div style={{ display: 'grid', placeItems: 'center', color: kind === k ? BLUE : '#5d6573' }}><IFile size={22} /></div>
                <div style={{ fontWeight: 700, fontSize: 12.5, marginTop: 6 }}>{l}</div>
              </button>))}
          </div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label>Equipment</label>
              <select value={asset} style={inp} onChange={(e) => setAsset(e.target.value)}>
                <option value="">Choose the equipment…</option>
                {GROUPS.map((g) => {
                  const list = items.filter((i) => i.group === g)
                  return list.length ? <optgroup key={g} label={g}>{list.map((i) => <option key={i.id} value={i.id}>{i.name} · {i.asset_tag}</option>)}</optgroup> : null
                })}
              </select></div>
            <div className="field"><label>{refLabel}</label><input value={refNo} maxLength={60} placeholder="Optional" style={inp} onChange={(e) => setRefNo(e.target.value)} /></div>
            <div className="field"><label>Document date</label><input type="date" value={docDate} max={todayISO()} style={inp} onChange={(e) => setDocDate(e.target.value)} /></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label>Note</label><input value={note} maxLength={300} placeholder="e.g. seal kit delivered by the vendor" style={inp} onChange={(e) => setNote(e.target.value)} /></div>
          </div>
          <div style={{ ...C.lbl, marginTop: 14 }}>File</div>
          <FilePick files={files} setFiles={setFiles} />
          {err && <div className="tone-bad" style={{ fontWeight: 600, marginTop: 10 }}>{err}</div>}
          {ok && <div className="tone-good" style={{ fontWeight: 600, marginTop: 10, display: 'flex', gap: 6, alignItems: 'center' }}><ICheckCircle size={16} /> {ok}</div>}
        </div>
        <div className="card" style={{ alignSelf: 'start' }}>
          <div className="card-head"><div><div className="card-title" style={{ fontSize: 15 }}>Recently uploaded</div><div className="card-sub">Also listed on the dashboard under Service completion → Documents</div></div></div>
          <div className="list" style={{ marginTop: 6 }}>
            {(recent.data ?? []).map((d) => (
              <a key={d.id} className="list-item" href={apiUrl(d.url)} target="_blank" rel="noreferrer" style={{ alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
                <div style={C.ico()}><DocIcon mime={d.mime} size={18} /></div>
                <div className="li-main"><div className="li-title" style={{ fontSize: 13.5 }}>{d.label}{d.ref_no ? ` · ${d.ref_no}` : ''}</div>
                  <div className="li-detail">{d.asset.name} · {dateTimeIST(d.uploaded_at)}</div></div>
              </a>))}
            {recent.data && !recent.data.length && <div className="empty">No documents yet.</div>}
          </div>
        </div>
      </div>
      <Footer back="#/tablet/home" onNext={upload} nextLabel={busy ? 'Uploading…' : 'Upload'} disabled={busy || !asset || !files.length} />
    </>
  )
}

function Breakdown() {
  return (
    <>
      <Header title="Report breakdown" sub="Scan the QR tag or pick the machine" />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
        <div className="card" style={{ padding: 18 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <div style={C.ico()}><CatIcon id="lift-2p" size={20} /></div>
            <div><div className="card-title" style={{ fontSize: 15 }}>Two-post lift · GF-L02</div><div className="card-sub">ATS ELGi · PWA-2PL-002 · Ground floor · Bay 02</div></div>
          </div>
          <div style={{ ...C.lbl, margin: '16px 0 8px' }}>What is wrong?</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {['Not lifting', 'Not lowering', 'Lock not releasing', 'Columns uneven', 'Noise / jerky', 'Other'].map((o, i) => <div key={o}><Opt label={o} on={i === 4} /></div>)}
          </div>
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div style={{ ...C.lbl, marginBottom: 8 }}>Can it still be used?</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            {['No – stop', 'Partly', 'Yes'].map((o, i) => <div key={o}><Opt label={o} on={i === 0} /></div>)}
          </div>
          <div className="field" style={{ marginTop: 14 }}><label>Note</label><textarea defaultValue="Grinding noise from the right column while lifting; lift stopped and isolated." style={{ fontSize: 14 }} /></div>
          <div className="hint" style={{ marginTop: 8 }}>Marks the lift as under repair, starts the downtime count and notifies the workshop manager.</div>
        </div>
      </div>
      <Footer back="#/tablet/home" next="#/tablet/home" nextLabel="Report breakdown" />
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
