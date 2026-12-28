// Shop-floor building blocks: big buttons, header with language switch and help, bottom bar, in-app camera, QR scanner,
// hold-to-record voice notes, a number pad, step bar, "Next" bar that says why it is disabled, and small line icons for
// job names and problems. Every button has an icon and a word; sizes follow the 48 px / 16 px rule.
import { useEffect, useRef, useState } from 'react'
import { patchJSON } from '../../api'
import { getUser, updateUser, type Me } from '../../auth'
import { LANGS, getLang, setLang, t, useLang, type Key, type Lang } from '../../i18n'
import { IAlert, ICamera, IClipboard, IDroplet, IGauge, IHelp, IHome, IInfo, IList, IMic, IQr, ISettings, IWrench, IX } from '../../icons'

/** Hash routes of the phone app (served at /app: …/app/#/home, …/app/#/work?job=…). */
export const F = '#'
export const go = (h: string) => { window.location.hash = h }

// ------------------------------------------------------------------ small line icons (job names, problems)
type IP = { size?: number }
const svg = (size: number, children: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const IUp = ({ size = 24 }: IP) => svg(size, <path d="M12 19V5M6 11l6-6 6 6M5 21h14" />)
const IDown = ({ size = 24 }: IP) => svg(size, <path d="M5 3h14M12 7v14M6 15l6 6 6-6" />)
const ILock = ({ size = 24 }: IP) => svg(size, <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4M12 15v2" /></>)
const ISound = ({ size = 24 }: IP) => svg(size, <><path d="M4 9h3l5-4v14l-5-4H4z" /><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" /></>)
const IPlug = ({ size = 24 }: IP) => svg(size, <path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5" />)
const IPower = ({ size = 24 }: IP) => svg(size, <><path d="M12 2.5v9" /><path d="M18.4 6.6a9 9 0 1 1-12.8 0" /></>)
const IBroken = ({ size = 24 }: IP) => svg(size, <path d="M3 4h8l-2 5 3 3-2 8H3zM14 4h7v16h-7l2-6-3-3z" />)
const ITarget = ({ size = 24 }: IP) => svg(size, <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>)
const IDots = ({ size = 24 }: IP) => svg(size, <><circle cx="12" cy="12" r="9.5" /><path d="M7.5 12h.01M12 12h.01M16.5 12h.01" strokeWidth={3} /></>)
const INut = ({ size = 24 }: IP) => svg(size, <><path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9z" /><circle cx="12" cy="12" r="3.5" /></>)
const IWeight = ({ size = 24 }: IP) => svg(size, <><path d="M6.5 8h11l3 13h-17z" /><circle cx="12" cy="5" r="2.5" /></>)
const ISparkle = ({ size = 24 }: IP) => svg(size, <path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />)
const IOilCan = ({ size = 24 }: IP) => svg(size, <><path d="M3 11h11l4-3h3v3l-4 3v5H5a2 2 0 0 1-2-2z" /><path d="M7 11V8h4v3" /></>)
const IWind = ({ size = 24 }: IP) => svg(size, <path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7" />)
const IFunnel = ({ size = 24 }: IP) => svg(size, <path d="M3 4h18l-7 8.5V20l-4-2v-5.5z" />)
const IBuilding = ({ size = 24 }: IP) => svg(size, <path d="M4 21V7l8-4 8 4v14M9 21v-5h6v5M8.5 10h.01M12 10h.01M15.5 10h.01" />)
const IStopHand = ({ size = 24 }: IP) => svg(size, <><path d="M8 2.5h8l5.5 5.5v8L16 21.5H8L2.5 16V8z" /><path d="M8 12h8" /></>)
const ITick = ({ size = 24 }: IP) => svg(size, <path d="M20 6 9 17l-5-5" />)
const ICross = ({ size = 24 }: IP) => svg(size, <path d="M18 6 6 18M6 6l12 12" />)
const IHalf = ({ size = 24 }: IP) => svg(size, <><circle cx="12" cy="12" r="9.5" /><path d="M12 2.5v19" /><path d="M12 2.5a9.5 9.5 0 0 1 0 19z" fill="currentColor" /></>)
const IUser = ({ size = 24 }: IP) => svg(size, <><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></>)

/** Line icon for a two-word job name (task.* key from the server). */
export function TaskIcon({ k, size = 20 }: { k?: string | null; size?: number }) {
  switch (k) {
    case 'task.grease': return <IDroplet size={size} />
    case 'task.dailyCheck': return <IClipboard size={size} />
    case 'task.nutCheck': return <INut size={size} />
    case 'task.loadTest': return <IWeight size={size} />
    case 'task.clean': return <ISparkle size={size} />
    case 'task.calibrate': return <ITarget size={size} />
    case 'task.lubricate': return <IOilCan size={size} />
    case 'task.airCheck': return <IWind size={size} />
    case 'task.filter': return <IFunnel size={size} />
    case 'task.leads': return <IPlug size={size} />
    case 'task.meter': return <IGauge size={size} />
    case 'task.visit': return <IBuilding size={size} />
    case 'task.repair': return <IWrench size={size} />
    default: return <ISettings size={size} />
  }
}

/** Line icon for a problem (issue.* key): up arrow Not lifting, down arrow Not lowering, lock, sound waves, plug ... */
export function IssueIcon({ k, size = 26 }: { k?: string | null; size?: number }) {
  switch (k) {
    case 'issue.notLifting': return <IUp size={size} />
    case 'issue.notLowering': return <IDown size={size} />
    case 'issue.lockStuck': return <ILock size={size} />
    case 'issue.noise': return <ISound size={size} />
    case 'issue.noPower': return <IPlug size={size} />
    case 'issue.wrongReadings': return <IGauge size={size} />
    case 'issue.notStarting': return <IPower size={size} />
    case 'issue.leak': return <IDroplet size={size} />
    case 'issue.broken': return <IBroken size={size} />
    case 'issue.calDue': return <ITarget size={size} />
    default: return <IDots size={size} />
  }
}

/** Icons for "Can it still be used?" and for OK / Not OK ticks. */
export const UseIcon = ({ v, size = 26 }: { v: 'down' | 'limited' | 'running'; size?: number }) =>
  v === 'down' ? <IStopHand size={size} /> : v === 'limited' ? <IHalf size={size} /> : <ITick size={size} />
export const TickIcon = ITick
export const CrossIcon = ICross
export const PersonIcon = IUser
export const StopIcon = IStopHand
export const CompanyIcon = IBuilding
export const NextIcon = ({ size = 22 }: IP) => svg(size, <path d="m9 18 6-6-6-6" />)
export const BackIcon = ({ size = 22 }: IP) => svg(size, <path d="m15 18-6-6 6-6" />)
export const SendIcon = ({ size = 22 }: IP) => svg(size, <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />)

// ------------------------------------------------------------------ header: title, language, help (same top-right spot)
/** Language switch + help button: the same top-right spot on every shop-floor screen. */
export function HeaderTools({ help, compact }: { help: HelpTopic; compact?: boolean }) {
  const lang = useLang()
  const me = getUser()
  const [open, setOpen] = useState(false)
  const pick = async (l: Lang) => {
    setLang(l, me?.id)
    if (me) {
      try {
        const updated = await patchJSON<Me>('/api/v1/auth/me', { lang: l })
        if (getUser()?.id === me.id && getLang() === l) updateUser(updated)
      } catch { /* offline: kept in this browser */ }
    }
  }
  return (
    <div className="fl-tools">
      {compact ? (
        <div className="fl-lang-pop">
          <button className="fl-lang-cur" onClick={() => setOpen(!open)} aria-haspopup="true" aria-expanded={open} aria-label={t('lang')}>
            {LANGS.find(([l]) => l === lang)?.[1]}</button>
          {open && <div className="fl-lang-menu" role="menu">{LANGS.map(([l, label]) => (
            <button key={l} role="menuitem" className={lang === l ? 'on' : ''} onClick={() => { pick(l); setOpen(false) }}>{label}</button>))}</div>}
        </div>
      ) : (
        <div className="fl-lang" role="group" aria-label={t('lang')}>
          {LANGS.map(([l, label]) => <button key={l} className={lang === l ? 'on' : ''} aria-pressed={lang === l} onClick={() => pick(l)}>{label}</button>)}
        </div>
      )}
      <HelpButton topic={help} />
    </div>
  )
}

export function FloorHeader({ title, help, onBack }: { title: string; help: HelpTopic; onBack?: () => void }) {
  return (
    <header className="fl-head">
      {onBack && <button className="fl-iconbtn" onClick={onBack} aria-label={t('btn.back')}>‹</button>}
      <h1 className="fl-title">{title}</h1>
      <HeaderTools help={help} compact />
    </header>
  )
}

// ------------------------------------------------------------------ bottom bar (no side menu for technicians)
/** Five tabs, one short word each; the raised Scan button keeps its word fully visible below it. */
export function BottomBar({ active }: { active: string }) {
  useLang()
  const items: [string, (p: { size?: number }) => React.ReactNode, Key, Key][] = [
    ['home', IHome, 'bar.home', 'nav.home'], ['work', IWrench, 'bar.done', 'nav.workDone'], ['scan', IQr, 'bar.scan', 'nav.scan'],
    ['broken', IAlert, 'bar.broken', 'home.broken'], ['jobs', IList, 'bar.jobs', 'nav.jobs']]
  return (
    <nav className="fl-bar">
      {items.map(([id, Icon, k, long]) => (
        <a key={id} href={`${F}/${id}`} className={`${active === id ? 'on' : ''} ${id === 'scan' ? 'fl-scan-btn' : ''}`}
          aria-current={active === id ? 'page' : undefined} aria-label={t(long)} title={t(long)}>
          <i><Icon size={id === 'scan' ? 28 : 23} /></i><span>{t(k)}</span>
        </a>))}
    </nav>
  )
}

// ------------------------------------------------------------------ steps and the Next bar
/** Step bar: "2 / 4" with filled segments. */
export function Steps({ n, of }: { n: number; of: number }) {
  return (
    <div className="fl-steps-row">
      <div className="fl-steps-bar" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</div>
      <span className="fl-steps-n">{n} / {of}</span>
    </div>
  )
}

/** Buttons at the bottom of a step; when the main button is disabled, `why` says what is still needed, right next to it. */
export function NextBar({ why, children, still }: { why?: string; children: React.ReactNode; still?: boolean }) {
  return (
    <div className={`fl-actions ${still ? 'fl-still' : ''}`}>
      {why && <div className="fl-why" role="status"><IInfo size={18} /> <span>{why}</span></div>}
      {children}
    </div>
  )
}

/** Lift greasing by use: "304 / 500 lift cycles" with a bar. */
export function UsageBar({ u }: { u: { used: number; every: number } }) {
  const pct = Math.min(100, Math.round((u.used / Math.max(1, u.every)) * 100))
  return (
    <div className="fl-usage">
      <span>{t('job.usage', { used: u.used, every: u.every })}</span>
      <div className="fl-usage-bar"><i className={pct >= 90 ? 'hot' : ''} style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

// ------------------------------------------------------------------ help: read-aloud + three steps
export type HelpTopic = 'home' | 'bd' | 'wd' | 'scan' | 'jobs' | 'ap'
export function HelpButton({ topic }: { topic: HelpTopic }) {
  const [open, setOpen] = useState(false)
  useLang()
  const steps = [1, 2, 3].map((n) => t(`help.${topic}.${n}` as Key))
  const speak = () => {
    try {
      const u = new SpeechSynthesisUtterance(steps.join('. '))
      u.lang = { en: 'en-IN', hi: 'hi-IN' }[getLang()]
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(u)
    } catch { /* no speech in this browser */ }
  }
  return (
    <>
      <button className="fl-help" onClick={() => setOpen(true)}><IHelp size={20} /><span>{t('help')}</span></button>
      {open && (
        <div className="fl-modal" role="dialog" aria-modal="true" aria-label={t('help.title')} onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
          <div className="fl-modal-box">
            <div className="fl-h" style={{ margin: 0 }}>{t('help.title')}</div>
            <button className="fl-btn full" onClick={speak}><ISound size={20} /> {t('help.audio')}</button>
            <ol className="fl-steps">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
            <button className="fl-btn primary full" onClick={() => setOpen(false)}><IX size={18} /> {t('btn.close')}</button>
          </div>
        </div>
      )}
    </>
  )
}

// ------------------------------------------------------------------ in-app camera (gallery photos are not accepted)
export interface Shot { data: string; mime: string; preview: string; captured_at: number; in_app: boolean; filename: string }

function toJpeg(src: CanvasImageSource, w: number, h: number): string {
  const scale = Math.min(1, 1280 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * scale)
  c.height = Math.round(h * scale)
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.8)
}

/** In-app camera. `need` marks the photo as required ("Needed") or optional; omitted shows no tag. */
export function CameraCapture({ label, shot, onShot, need }: { label: string; shot: Shot | null; onShot: (s: Shot | null) => void; need?: boolean }) {
  useLang()
  const video = useRef<HTMLVideoElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => () => stream?.getTracks().forEach((tr) => tr.stop()), [stream])
  const open = async () => {
    setErr('')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      setStream(s)
      setTimeout(() => { if (video.current) { video.current.srcObject = s; video.current.play().catch(() => undefined) } }, 0)
    } catch {
      input.current?.click()        // no camera access here: the phone's camera app via capture (still no gallery)
    }
  }
  const snap = () => {
    const v = video.current
    if (!v) return
    const url = toJpeg(v, v.videoWidth, v.videoHeight)
    stream?.getTracks().forEach((tr) => tr.stop())
    setStream(null)
    onShot({ data: url.split(',')[1], mime: 'image/jpeg', preview: url, captured_at: Date.now() / 1000, in_app: true, filename: `photo-${Date.now()}.jpg` })
  }
  const fromCapture = (f: File) => {
    const fresh = Date.now() - f.lastModified < 3 * 60_000     // just taken with the camera, not an old gallery picture
    if (!fresh) { setErr(t('cam.noGallery')); return }
    const img = new Image()
    img.onload = () => {
      const url = toJpeg(img, img.naturalWidth, img.naturalHeight)
      onShot({ data: url.split(',')[1], mime: 'image/jpeg', preview: url, captured_at: Date.now() / 1000, in_app: true, filename: `photo-${Date.now()}.jpg` })
      URL.revokeObjectURL(img.src)
    }
    img.src = URL.createObjectURL(f)
  }
  return (
    <div className={`fl-camera ${need && !shot ? 'fl-need' : ''}`}>
      <div className="fl-label fl-cam-label">
        <span>{label}</span>
        {need !== undefined && <em className={need ? 'need' : ''}>{shot ? '✓' : need ? t('wd.needed') : t('wd.optional')}</em>}
      </div>
      {shot ? (
        <>
          <img src={shot.preview} alt={label} className="fl-shot" />
          <button className="fl-btn full" onClick={() => onShot(null)}><ICamera size={20} /> {t('btn.retake')}</button>
        </>
      ) : stream ? (
        <>
          <video ref={video} playsInline muted className="fl-shot" />
          <button className="fl-btn primary full" onClick={snap}><ICamera size={22} /> {t('btn.takePhoto')}</button>
        </>
      ) : (
        <button className="fl-btn primary full fl-tall" onClick={open}><ICamera size={26} /> {t('btn.takePhoto')}</button>
      )}
      <input ref={input} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) fromCapture(f); e.target.value = '' }} />
      {err && <div className="fl-error">{err}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ QR scanner (BarcodeDetector) with a pick-list fallback
export function QrScanner({ onCode }: { onCode: (code: string) => void }) {
  useLang()
  const video = useRef<HTMLVideoElement>(null)
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => {
    let stream: MediaStream | null = null
    let timer = 0
    let stopped = false
    const BD = (window as unknown as { BarcodeDetector?: new (o: object) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector
    if (!BD || !navigator.mediaDevices?.getUserMedia) { setOk(false); return }
    const det = new BD({ formats: ['qr_code'] })
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      if (stopped) { s.getTracks().forEach((tr) => tr.stop()); return }
      stream = s
      setOk(true)
      if (video.current) { video.current.srcObject = s; video.current.play().catch(() => undefined) }
      timer = window.setInterval(async () => {
        if (!video.current || video.current.readyState < 2) return
        try {
          const r = await det.detect(video.current)
          if (r[0]?.rawValue) { window.clearInterval(timer); onCode(r[0].rawValue) }
        } catch { /* keep trying */ }
      }, 400)
    }).catch(() => setOk(false))
    return () => { stopped = true; window.clearInterval(timer); stream?.getTracks().forEach((tr) => tr.stop()) }
  }, [onCode])
  if (ok === false) return <div className="fl-note">{t('scan.noCamera')}</div>
  return (
    <div className="fl-scan">
      <video ref={video} playsInline muted />
      <div className="fl-scan-frame" />
      <div className="fl-note" style={{ marginTop: 8 }}>{t('scan.point')}</div>
    </div>
  )
}

// ------------------------------------------------------------------ voice note: hold to record, play back
export interface Voice { data: string; mime: string; url: string }

export function VoiceNote({ value, onChange }: { value: Voice | null; onChange: (v: Voice | null) => void }) {
  useLang()
  const rec = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const [on, setOn] = useState(false)
  const supported = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia
  const start = async () => {
    if (on) return
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : ''
      const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined)
      chunks.current = []
      r.ondataavailable = (e) => chunks.current.push(e.data)
      r.onstop = async () => {
        s.getTracks().forEach((tr) => tr.stop())
        const blob = new Blob(chunks.current, { type: r.mimeType || mime || 'audio/webm' })
        const buf = new Uint8Array(await blob.arrayBuffer())
        let bin = ''
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
        onChange({ data: btoa(bin), mime: (r.mimeType || mime || 'audio/webm').split(';')[0], url: URL.createObjectURL(blob) })
      }
      rec.current = r
      r.start()
      setOn(true)
    } catch { setOn(false) }
  }
  const stop = () => { if (rec.current && rec.current.state !== 'inactive') rec.current.stop(); setOn(false) }
  if (!supported) return <div className="fl-note">{t('voice.none')}</div>
  return (
    <div>
      <button className={`fl-btn full fl-tall ${on ? 'fl-rec' : ''}`} onPointerDown={start} onPointerUp={stop} onPointerLeave={() => on && stop()}
        onContextMenu={(e) => e.preventDefault()}>
        <IMic size={26} /> {on ? t('voice.recording') : value ? t('voice.again') : t('voice.hold')}
      </button>
      {value && <audio controls src={value.url} style={{ width: '100%', marginTop: 10 }} />}
    </div>
  )
}

// ------------------------------------------------------------------ number pad (no keyboard needed)
export function NumberPad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫']
  return (
    <div>
      <div className="fl-amount">₹ {value ? Number(value).toLocaleString('en-IN') : '0'}</div>
      <div className="fl-numpad">
        {keys.map((k) => (
          <button key={k} aria-label={k === '⌫' ? t('btn.back') : k}
            onClick={() => onChange(k === '⌫' ? value.slice(0, -1) : (value + k).replace(/^0+/, '').slice(0, 8))}>{k}</button>))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ a choice list of big buttons
export function Choices<V extends string>({ options, value, onPick, tone }: {
  options: [V, string, React.ReactNode?][]; value: V | ''; onPick: (v: V) => void; tone?: (v: V) => string | undefined
}) {
  return (
    <div className="fl-choice">
      {options.map(([v, label, icon]) => (
        <button key={v} className={`${value === v ? 'on' : ''} ${tone?.(v) ?? ''}`} onClick={() => onPick(v)} aria-pressed={value === v}>
          {icon !== undefined && <span className="fl-cico">{icon}</span>}<span className="fl-clabel">{label}</span>{value === v && <span className="fl-tick">✓</span>}
        </button>))}
    </div>
  )
}

export const signedLang = (u: Me | null) => (u?.lang ?? 'en') as Lang
