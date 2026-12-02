const IST = 'Asia/Kolkata'

export const inr = (n: number | null | undefined) =>
  n == null ? '–' : '₹' + Math.round(n).toLocaleString('en-IN')

export function inrShort(n: number | null | undefined) {
  if (n == null) return '–'
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`
  if (n >= 1e3) return `₹${(n / 1e3).toFixed(1)} K`
  return `₹${Math.round(n)}`
}

export const num = (n: number | null | undefined, d = 0) =>
  n == null ? '–' : n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })

export const timeIST = (ts: number, sec = false) =>
  new Date(ts * 1000).toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', second: sec ? '2-digit' : undefined })

export const dateIST = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString('en-GB', { timeZone: IST, day: '2-digit', month: 'short' })

export const dateYIST = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString('en-GB', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric' })

export const dateTimeIST = (ts: number) => `${dateIST(ts)}, ${timeIST(ts)}`

export const nowBanner = () =>
  new Date().toLocaleString('en-GB', { timeZone: IST, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' IST'

export function ago(ts: number | null | undefined) {
  if (!ts) return '–'
  const s = Math.max(0, Date.now() / 1000 - ts)
  if (s < 60) return `${Math.round(s)} s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min ago`
  return `${Math.round(s / 86400)} d ago`
}

export function duration(sec: number) {
  sec = Math.max(0, Math.round(sec))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h >= 48) return `${Math.floor(h / 24)} d ${h % 24} h`
  if (h > 0) return `${h} h ${m.toString().padStart(2, '0')} min`
  const s = sec % 60
  return m > 0 ? `${m} min ${s.toString().padStart(2, '0')} s` : `${s} s`
}

export const clock = (sec: number) => {
  sec = Math.max(0, Math.round(sec))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

export const STATUS_LABEL: Record<string, string> = {
  in_use: 'In use',
  raising: 'Raising',
  lowering: 'Lowering',
  idle: 'Idle',
  down: 'Down',
  offline: 'Offline',
}

export const healthTone = (h: number) => (h >= 80 ? 'good' : h >= 60 ? 'warn' : 'bad')
