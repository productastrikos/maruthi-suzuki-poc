// Shop-floor building blocks: big buttons, header with language switch and help, bottom bar, in-app camera, QR scanner,
// hold-to-record voice notes and a number pad. Every button has an icon and a word; sizes follow the 48 px / 16 px rule.
import { useEffect, useRef, useState } from 'react'
import { patchJSON } from '../../api'
import { getUser, updateUser, type Me } from '../../auth'
import { LANGS, setLang, t, useLang, type Key, type Lang } from '../../i18n'
import { IAlert, ICamera, IHelp, IHome, IList, IMic, IQr, IWrench, IX } from '../../icons'

export const F = '#/floor'
export const go = (h: string) => { window.location.hash = h }

// ------------------------------------------------------------------ header: title, language, help (same top-right spot)
/** Language switch + help button: the same top-right spot on every shop-floor screen. */
export function HeaderTools({ help, compact }: { help: HelpTopic; compact?: boolean }) {
  const lang = useLang()
  const me = getUser()
  const [open, setOpen] = useState(false)
  const pick = async (l: Lang) => {
    setLang(l, me?.id)
    if (me) {
      try { updateUser(await patchJSON<Me>('/api/v1/auth/me', { lang: l })) } catch { /* offline: kept in this browser */ }
    }
  }
  return (
    <div className="fl-tools">
      {compact ? (
        <div className="fl-lang-pop">
          <button className="fl-lang-cur" onClick={() => setOpen(!open)} aria-haspopup="true" aria-expanded={open} aria-label={t('lang')}>
            🌐 {LANGS.find(([l]) => l === lang)?.[1]}</button>
          {open && <div className="fl-lang-menu" role="menu">{LANGS.map(([l, label]) => (
            <button key={l} role="menuitem" className={lang === l ? 'on' : ''} onClick={() => { pick(l); setOpen(false) }}>{label}</button>))}</div>}
        </div>
      ) : (
        <div className="fl-lang" role="group" aria-label={t('lang')}>
          {LANGS.map(([l, label]) => <button key={l} className={lang === l ? 'on' : ''} onClick={() => pick(l)}>{label}</button>)}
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
      <div className="fl-title">{title}</div>
      <HeaderTools help={help} compact />
    </header>
  )
}

// ------------------------------------------------------------------ bottom bar (no side menu for technicians)
export function BottomBar({ active }: { active: string }) {
  useLang()
  const items: [string, (p: { size?: number }) => React.ReactNode, Key][] = [
    ['home', IHome, 'nav.home'], ['work', IWrench, 'nav.workDone'], ['scan', IQr, 'nav.scan'], ['broken', IAlert, 'nav.broken'], ['jobs', IList, 'nav.jobs']]
  return (
    <nav className="fl-bar">
      {items.map(([id, Icon, k]) => (
        <a key={id} href={`${F}/${id}`} className={`${active === id ? 'on' : ''} ${id === 'scan' ? 'fl-scan-btn' : ''}`} aria-current={active === id ? 'page' : undefined}>
          <i><Icon size={id === 'scan' ? 28 : 23} /></i><span>{t(k)}</span>
        </a>))}
    </nav>
  )
}

// ------------------------------------------------------------------ help: placeholder video + read-aloud + three steps
export type HelpTopic = 'home' | 'bd' | 'wd' | 'scan' | 'jobs' | 'ap'
export function HelpButton({ topic }: { topic: HelpTopic }) {
  const [open, setOpen] = useState(false)
  useLang()
  const steps = [1, 2, 3].map((n) => t(`help.${topic}.${n}` as Key))
  const speak = () => {
    try {
      const u = new SpeechSynthesisUtterance(steps.join('. '))
      u.lang = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' }[getUser()?.lang ?? 'en'] ?? 'en-IN'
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
            <div className="fl-video">▶ {t('help.video')}</div>
            <button className="fl-btn full" onClick={speak}>🔊 {t('help.audio')}</button>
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

export function CameraCapture({ label, shot, onShot }: { label: string; shot: Shot | null; onShot: (s: Shot | null) => void }) {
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
    if (!fresh) { setErr('Use the camera: old photos from the gallery are not accepted.'); return }
    const img = new Image()
    img.onload = () => {
      const url = toJpeg(img, img.naturalWidth, img.naturalHeight)
      onShot({ data: url.split(',')[1], mime: 'image/jpeg', preview: url, captured_at: Date.now() / 1000, in_app: true, filename: `photo-${Date.now()}.jpg` })
      URL.revokeObjectURL(img.src)
    }
    img.src = URL.createObjectURL(f)
  }
  return (
    <div className="fl-camera">
      <div className="fl-label">{label}</div>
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
          <button key={k} onClick={() => onChange(k === '⌫' ? value.slice(0, -1) : (value + k).replace(/^0+/, '').slice(0, 8))}>{k}</button>))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ a choice list of big buttons
export function Choices<V extends string>({ options, value, onPick }: { options: [V, string, React.ReactNode?][]; value: V | ''; onPick: (v: V) => void }) {
  return (
    <div className="fl-choice">
      {options.map(([v, label, icon]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onPick(v)} aria-pressed={value === v}>
          {icon}<span>{label}</span>{value === v && <span className="fl-tick">✓</span>}
        </button>))}
    </div>
  )
}

export const signedLang = (u: Me | null) => (u?.lang ?? 'en') as Lang
