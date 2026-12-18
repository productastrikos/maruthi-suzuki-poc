// The workshop manager's (and supervisor's) home: what needs them today. Approvals first, then late and due jobs with their
// owners, machines not working, one line per lift, and anything escalated.
import { usePoll, type Any } from '../api'
import { useSession } from '../auth'
import { dateIST } from '../format'
import { CatIcon, IAlert, ICheckCircle, IClock, IFile, IImage, ILift, IXCircle } from '../icons'
import { StatusChip } from '../status'

function Tile({ n, label, tone, href }: { n: number | string; label: string; tone: 'good' | 'warn' | 'bad' | 'muted'; href: string }) {
  return (
    <a className={`today-tile t-${tone}`} href={href}>
      <b>{n}</b><span>{label}</span>
    </a>
  )
}

function Verdict({ tone, text }: { tone: string; text: string }) {
  const Icon = tone === 'good' ? ICheckCircle : tone === 'warn' ? IAlert : IXCircle
  return <span className={`status-chip ${tone === 'good' ? 'sc-ok' : tone === 'warn' ? 'sc-due' : 'sc-down'}`}><Icon size={13} />{text}</span>
}

const dueText = (d: number) => (d < 0 ? `Late by ${-d} day${d === -1 ? '' : 's'}` : d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : `Due in ${d} days`)

export default function Today() {
  const me = useSession()
  const ap = usePoll<Any>('/api/v1/approvals', 15000)
  const pl = usePoll<Any>('/api/v1/planning', 30000)
  const eq = usePoll<Any>('/api/v1/equipment', 30000)
  const lifts = usePoll<Any>('/api/v1/monitoring/lifts', 20000)
  const esc = usePoll<Any>('/api/v1/escalations', 30000)
  if (!me) return null
  const approvals: Any[] = (ap.data?.items ?? []).filter((w: Any) => w.can_decide)
  const pendingPlans = new Set((ap.data?.items ?? []).map((w: Any) => w.plan_id).filter(Boolean))
  const jobs: Any[] = (pl.data?.items ?? []).filter((p: Any) => p.days_left <= 7).sort((a: Any, b: Any) => a.days_left - b.days_left)
  const late = jobs.filter((p) => p.days_left < 0)
  const down: Any[] = (eq.data?.items ?? []).filter((i: Any) => ['down', 'stopped', 'limited'].includes(i.status))
  const escalated: Any[] = esc.data?.items ?? []
  const hour = Number(new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }))
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <>
      <div className="page-head">
        <div>
          <h2>{hello}, {me.person || me.name}</h2>
          <div className="sub">{me.site_name} · {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })}</div>
        </div>
      </div>

      <div className="today-tiles">
        <Tile n={ap.data ? approvals.length : '–'} label="Waiting for your approval" tone={approvals.length ? 'warn' : 'good'} href="#/approvals" />
        <Tile n={pl.data ? late.length : '–'} label="Late jobs" tone={late.length ? 'bad' : 'good'} href="#/planning" />
        <Tile n={pl.data ? jobs.length - late.length : '–'} label="Due this week" tone="muted" href="#/planning" />
        <Tile n={eq.data ? down.length : '–'} label="Machines not working" tone={down.length ? 'bad' : 'good'} href="#/tickets" />
        <Tile n={esc.data ? escalated.length : '–'} label="Escalated" tone={escalated.length ? 'warn' : 'good'} href="#/alerts" />
      </div>

      <div className="today-grid">
        <div className="card">
          <div className="card-head"><div><div className="card-title">Waiting for your approval</div>
            <div className="card-sub">Nothing closes until a second person checks the evidence</div></div>
            <a className="btn btn-sm" href="#/approvals">Open approvals</a></div>
          {!ap.data ? <div className="loading">Loading…</div> : !approvals.length ? <div className="empty">Nothing is waiting for you.</div> : (
            <div className="today-list">
              {approvals.map((w) => (
                <a key={w.id} className="today-row" href={`#/approvals?id=${w.id}`}>
                  <span className="today-ico"><CatIcon id={w.asset.cat_id ?? ''} size={18} /></span>
                  <span className="today-main"><b>{w.asset.name}</b><span>{w.task ?? w.problem} · by {w.submitted_by_name}</span></span>
                  <span className="today-ev">{(w.proofs ?? []).some((p: Any) => p.kind === 'photo') && <IImage size={15} />}
                    {(w.proofs ?? []).some((p: Any) => p.kind !== 'photo' && p.kind !== 'voice') && <IFile size={15} />}</span>
                  <StatusChip kind={w.waiting_h >= (ap.data.wait_limit_h ?? 24) ? 'late' : 'waiting'} text={`Waiting ${w.waiting_h} h`} />
                </a>))}
            </div>)}
        </div>

        <div className="card">
          <div className="card-head"><div><div className="card-title">Lifts</div><div className="card-sub">Details on Lift monitoring</div></div>
            <a className="btn btn-sm" href="#/monitoring"><ILift size={14} /> Lift monitoring</a></div>
          {!lifts.data ? <div className="loading">Loading…</div> : (
            <div className="today-list">
              {lifts.data.lifts.map((l: Any) => (
                <a key={l.id} className="today-row" href={l.summary?.href || '#/monitoring'}>
                  <span className="today-ico"><CatIcon id="lift-2p" size={18} /></span>
                  <span className="today-main"><b>{l.id} · {l.summary?.issue}</b><span>{l.summary?.action || 'No action needed'}</span></span>
                  <Verdict tone={l.health.tone} text={`${l.health.score} ${l.health.status}`} />
                </a>))}
            </div>)}
        </div>

        <div className="card">
          <div className="card-head"><div><div className="card-title">Late and due this week</div><div className="card-sub">Each job has a named owner</div></div>
            <a className="btn btn-sm" href="#/planning">Planning</a></div>
          {!pl.data ? <div className="loading">Loading…</div> : !jobs.length ? <div className="empty">Nothing due this week.</div> : (
            <div className="today-list">
              {jobs.slice(0, 8).map((p) => (
                <div key={p.id} className="today-row">
                  <span className="today-ico"><CatIcon id={p.asset.cat_id ?? ''} size={18} /></span>
                  <span className="today-main"><b>{p.asset.name}</b>
                    <span>{p.task}{p.usage ? ` · ${p.usage.used} / ${p.usage.every} ${p.usage.unit}` : ''} · {p.owner?.name}</span></span>
                  {pendingPlans.has(p.id) ? <StatusChip kind="waiting" text="Waiting for approval" />
                    : <StatusChip kind={p.days_left < 0 ? 'late' : 'due'} text={dueText(p.days_left)} />}
                </div>))}
            </div>)}
        </div>

        <div className="card">
          <div className="card-head"><div><div className="card-title">Not working now</div><div className="card-sub">Open breakdowns and machines in limited use</div></div>
            <a className="btn btn-sm" href="#/tickets">Breakdown tickets</a></div>
          {!eq.data ? <div className="loading">Loading…</div> : !down.length ? <div className="empty">Every machine is working.</div> : (
            <div className="today-list">
              {down.map((i) => {
                const t = i.open_tickets?.[0]
                return (
                  <a key={i.id} className="today-row" href={t ? `#/ticket/${t.id}` : `#/machine/${i.id}`}>
                    <span className="today-ico"><CatIcon id={i.cat_id ?? (i.kind === 'lift' ? 'lift-2p' : '')} size={18} /></span>
                    <span className="today-main"><b>{i.name}</b><span>{t ? `${t.id} · ${t.title}` : 'Limited use'}{t?.status === 'waiting_approval' ? ' · waiting for approval' : ''}</span></span>
                    <StatusChip kind={i.status === 'stopped' ? 'stopped' : i.status === 'limited' ? 'partly' : 'down'}
                      text={i.status === 'stopped' ? 'Stop using' : i.status === 'limited' ? 'Working a little' : 'Not working'} />
                  </a>)
              })}
            </div>)}
          {escalated.length > 0 && <>
            <div className="mon-group-lbl">Escalated</div>
            <div className="today-list">
              {escalated.map((a) => (
                <div key={a.id} className="today-row">
                  <span className="today-ico"><IClock size={18} /></span>
                  <span className="today-main"><b>{a.title}</b><span>{a.next_step}</span></span>
                  <span className="card-sub">{a.days_left != null ? dateIST(Date.now() / 1000 + a.days_left * 86400) : ''}</span>
                </div>))}
            </div></>}
        </div>
      </div>
    </>
  )
}
