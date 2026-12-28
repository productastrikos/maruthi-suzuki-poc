import { useState } from 'react'
import { postJSON, type Any } from './api'
import { ago, clock, healthTone, inr, STATUS_LABEL } from './format'
import { IAlert, IInfo, IShield, ISpark, IWrench } from './icons'

export function KpiCard(props: {
  icon: React.ReactNode; title: string; value: React.ReactNode; unit?: string
  delta?: React.ReactNode; subs: { lbl: string; val: React.ReactNode }[]
  status: { text: string; tone: 'good' | 'warn' | 'bad' | 'muted' }; link?: string
}) {
  // the headline (title, number, status) stays in view; the breakdown opens on click
  return (
    <div className="card kpi">
      <div className="kpi-top"><span className="ico">{props.icon}</span>{props.title}<span className="delta">{props.delta}</span></div>
      <div className="kpi-value">{props.value}{props.unit && <small>{props.unit}</small>}</div>
      {props.link && <a className="metric-link" href={props.link} aria-label={'View ' + props.title}>↗</a>}
      {props.subs.length > 0 && (
        <details className="kpi-more">
          <summary>{props.status.tone === 'bad' || props.status.tone === 'warn'
            ? <span className={'tone-' + props.status.tone}>{props.status.text.toLowerCase()}</span>
            : 'Details'}</summary>
          <div className="kpi-subs">
            {props.status.tone === 'good' && <span className="tone-good">{props.status.text}</span>}
            {props.subs.map((s) => (
              <div key={s.lbl}><div className="lbl">{s.lbl}</div><div className="val">{s.val}</div></div>
            ))}
          </div>
        </details>)}
    </div>
  )
}

/** Row toggle: the main facts stay on the row, the rest opens underneath it. */
export function useOpenRow() {
  const [open, setOpen] = useState<string | null>(null)
  return [open, (id: string) => setOpen((o) => (o === id ? null : id))] as const
}

export function MoreBtn({ open, onClick, label = 'More' }: { open: boolean; onClick: () => void; label?: string }) {
  return <button type="button" className={`more-btn ${open ? 'on' : ''}`} aria-expanded={open} onClick={onClick}>{open ? 'Less' : label}<span className="more-caret">▾</span></button>
}

/** The details of one table row, shown under it when "More" is clicked. */
export function DetailRow({ cols, items, children }: { cols: number; items: [string, React.ReactNode][]; children?: React.ReactNode }) {
  return (
    <tr className="detail-row"><td colSpan={cols}>
      <div className="detail-kv">{items.filter(([, v]) => v != null && v !== '' && v !== false).map(([k, v]) => <div key={k}><span className="k">{k}</span><span>{v}</span></div>)}</div>
      {children && <div className="row-actions" style={{ marginTop: 10 }}>{children}</div>}
    </td></tr>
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
  'Lift check': ['LIFT CHECK', 'b-red'],
  'Predictive alert': ['PREDICTIVE', 'b-purple'],
  'Edge rule': ['EDGE RULE', 'b-red'],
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
              {showLift && <a href="#/monitoring">2-Post Lift {a.lift_id}</a>}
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

/** tone: the lift's status colour (its worst part); without it the colour follows the number. */
export function HealthRing({ value, tone: given }: { value: number; tone?: string }) {
  const tone = given ?? healthTone(value)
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
