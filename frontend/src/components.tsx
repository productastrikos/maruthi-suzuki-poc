import { useState } from 'react'
import { postJSON, type Any } from './api'
import { ago, clock, healthTone, inr, STATUS_LABEL } from './format'
import { IAlert, IInfo, IShield, ISpark, IWrench } from './icons'

// ------------------------------------------------------------------ where a number comes from
// Every KPI card, chart and map says whether its data is demo (seeded or simulated), replayed (recorded, played back)
// or live. Everything in this PoC is demo data today.
export type DataSource = 'demo' | 'replayed' | 'live'
const SOURCE: Record<DataSource, [string, string]> = {
  demo: ['Demo data', 'Seeded or simulated for this proof of concept: not from a real workshop'],
  replayed: ['Replayed', 'Recorded data played back: not happening now'],
  live: ['Live', 'Coming from the workshop now'],
}

export function DataBadge({ source = 'demo', label }: { source?: DataSource; label?: string }) {
  const [text, title] = SOURCE[source]
  return <span className={`src-badge src-${source}`} title={title}>{label ?? text}</span>
}

export function KpiCard(props: {
  icon: React.ReactNode; title: string; value: React.ReactNode; unit?: string
  delta?: React.ReactNode; subs: { lbl: string; val: React.ReactNode }[]
  status: { text: string; tone: 'good' | 'warn' | 'bad' | 'muted' }; link?: string; source?: DataSource
}) {
  return (
    <div className="card kpi">
      <div className="kpi-top"><span className="ico">{props.icon}</span>{props.title}<span className="delta">{props.delta}</span><DataBadge source={props.source} /></div>
      <div className="kpi-value">{props.value}{props.unit && <small>{props.unit}</small>}</div>
      <div className="kpi-subs">
        {props.subs.map((s) => (
          <div key={s.lbl}><div className="lbl">{s.lbl}</div><div className="val">{s.val}</div></div>
        ))}
      </div>
      <div className="kpi-foot">
        <span className={`tone-${props.status.tone}`}>● {props.status.text}</span>
        {props.link && <a href={props.link}>VIEW DETAILS</a>}
      </div>
    </div>
  )
}

export function StatusPill({ status }: { status: string }) {
  const cls = status === 'down' ? 'b-red' : status === 'in_use' ? 'b-green' : status === 'raising' || status === 'lowering'
    ? 'b-blue' : 'b-slate'
  return <span className={`badge ${cls}`}>{(STATUS_LABEL[status] || status).toUpperCase()}</span>
}

export function SevBadge({ sev }: { sev: string }) {
  const cls = sev === 'critical' ? 'b-red' : sev === 'warning' ? 'b-amber' : 'b-slate'
  return <span className={`badge ${cls}`}>{sev.toUpperCase()}</span>
}

const SOURCE_TAG: Record<string, [string, string]> = {
  'IoT rule': ['IOT AUTO-ALERT', 'b-red'],
  'AI baseline': ['PREDICTIVE', 'b-purple'],
  'Safety rule': ['SAFETY', 'b-red'],
  'QR report': ['QR REPORT', 'b-blue'],
  'Device health': ['DEVICE HEALTH', 'b-slate'],
}

export function SourceTag({ source }: { source: string }) {
  const [t, c] = SOURCE_TAG[source] || [source.toUpperCase(), 'b-slate']
  return <span className={`badge ${c}`}>{t}</span>
}

function sevIcon(a: Any) {
  if (a.type === 'LOCK_NOT_ENGAGED') return <IShield color="var(--red)" />
  if (a.source === 'AI baseline') return <ISpark color="var(--purple)" />
  if (a.severity === 'critical') return <IWrench color="var(--red)" />
  if (a.severity === 'warning') return <IAlert color="var(--amber)" />
  return <IInfo color="var(--muted)" />
}

const sevBg = (a: Any) =>
  a.type === 'LOCK_NOT_ENGAGED' || a.severity === 'critical' ? 'var(--red-soft)'
    : a.source === 'AI baseline' ? 'var(--purple-soft)' : a.severity === 'warning' ? 'var(--amber-soft)' : 'var(--slate-soft)'

export function AlertList({ alerts, onChange, showLift = true }: { alerts: Any[]; onChange?: () => void; showLift?: boolean }) {
  const [busy, setBusy] = useState<number | null>(null)
  if (!alerts?.length) return <div className="empty">No active alerts</div>
  const ack = async (id: number) => {
    setBusy(id)
    try { await postJSON(`/api/v1/alerts/${id}/ack`) } finally { setBusy(null); onChange?.() }
  }
  return (
    <div className="list">
      {alerts.map((a) => (
        <div className="list-item" key={a.id}>
          <div className="li-ico" style={{ background: sevBg(a) }}>{sevIcon(a)}</div>
          <div className="li-main">
            <div className="li-title">
              {showLift && <a href={`#/lift/${a.lift_id}`}>2-Post Lift {a.lift_id}</a>}
              {showLift && ' · '}{a.title}
            </div>
            {a.detail && <div className="li-detail">{a.detail}</div>}
            <div className="li-meta">
              <SourceTag source={a.source} />
              {a.status === 'acknowledged' && <span className="badge b-slate">ACKNOWLEDGED</span>}
              {a.status === 'resolved' && <span className="badge b-green">RESOLVED</span>}
              {a.ticket_id && <span className="badge b-slate">{a.ticket_id}</span>}
              {a.status === 'open' && (
                <button className="btn btn-sm" disabled={busy === a.id} onClick={() => ack(a.id)}>Acknowledge</button>
              )}
            </div>
          </div>
          <div className="li-time">{ago(a.ts)}</div>
        </div>
      ))}
    </div>
  )
}

export function DownCard({ t }: { t: Any }) {
  const since = Date.now() / 1000 - t.opened_at
  return (
    <a className="down-card" href={`#/ticket/${t.id}`} style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
      <div className="down-top">
        <b>{t.asset.name}</b>
        {t.impact === 'down' ? <span className="badge b-red">● DOWN</span> : <span className="badge b-amber">LIMITED USE</span>}
      </div>
      <div style={{ marginTop: 4, fontWeight: 600 }}>{t.title}</div>
      <div className="li-detail">{t.id} · {t.status_label} · {t.sla.assignee ? t.sla.assignee.name : 'Unassigned'}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 12 }}>
        <span>{t.impact === 'down' ? 'Downtime' : 'Open for'} <span className={t.impact === 'down' ? 'down-clock' : ''} style={{ fontWeight: 700 }}>{clock(since)}</span></span>
        {t.downtime_cost ? <span>Lost bay time <b className="tone-bad">{inr(t.downtime_cost)}</b></span> : <span className="card-sub">{t.asset.location}</span>}
      </div>
    </a>
  )
}

export function HealthRing({ value }: { value: number }) {
  const tone = healthTone(value)
  const color = tone === 'good' ? 'var(--green)' : tone === 'warn' ? 'var(--amber)' : 'var(--red)'
  const r = 26
  const c = 2 * Math.PI * r
  return (
    <div className="health-ring">
      <svg width="62" height="62">
        <circle cx="31" cy="31" r={r} stroke="#edf0f5" strokeWidth="6" fill="none" />
        <circle cx="31" cy="31" r={r} stroke={color} strokeWidth="6" fill="none" strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)} strokeLinecap="round" />
      </svg>
      <div className="v" style={{ color }}>{value}</div>
    </div>
  )
}
