// Users: everyone has a personal login. Network Admin invites any role, Dealer Admin invites workshop managers, the workshop
// manager invites supervisors and technicians. Outlet staff are invited with a mobile number (OTP sign-in), MSIL and dealer
// users with an email. Scope is shown in words; logins are deactivated (never deleted), demo accounts are protected.
import { useMemo, useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { useSession, type RoleKey } from '../auth'
import { ago, dateTimeIST, dateYIST } from '../format'
import { ICheckCircle, IMail, IPhone, IPlus, IShield, IUsers, IX, IXCircle } from '../icons'
import { ROLE_LABEL, ROLE_ORDER } from '../roles'
import { StatusChip, type StatusKind } from '../status'

const OUTLET_ROLES = ['workshop_manager', 'supervisor', 'technician']
const ROLE_NOTE: Record<RoleKey, string> = {
  network_admin: 'Master lists, audit log and users, all India', ho_viewer: 'Network dashboard, read-only, all India',
  regional_viewer: 'Network dashboard for one regional office', dealer_admin: "The dealer's outlets and escalations",
  workshop_manager: 'Runs one outlet: approvals, plans, settings', supervisor: 'Approves routine jobs at one outlet',
  technician: 'Does the jobs on the phone app',
}
const STATUS: Record<string, [StatusKind, string]> = { Active: ['ok', 'Active'], Invited: ['waiting', 'Invited'], Deactivated: ['stopped', 'Deactivated'] }
const initials = (n: string) => n.split(/[\s,]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
const blank = { role: '', name: '', phone: '', email: '', ro: 'RO-BLR', dealer: 'S01' }

export default function Users() {
  const me = useSession()
  const users = usePoll<Any[]>('/api/v1/users', 60000)
  const invites = (me?.invites ?? []) as RoleKey[]
  const needsMaster = invites.includes('regional_viewer') || invites.includes('dealer_admin')
  const master = usePoll<Any>(needsMaster ? '/api/v1/master' : null, 600000).data
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ ...blank, role: invites[0] ?? '' })
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [role, setRole] = useState('')
  const [q, setQ] = useState('')
  const [confirm, setConfirm] = useState<Any>(null)
  const all = useMemo(() => users.data ?? [], [users.data])
  const count = (s: string) => all.filter((u) => u.status === s).length
  const shown = all.filter((u) => (!status || u.status === status) && (!role || u.role === role)
    && (!q || `${u.person} ${u.name} ${u.login} ${u.scope_label} ${u.role_label}`.toLowerCase().includes(q.toLowerCase())))
  const outletRole = OUTLET_ROLES.includes(f.role)
  const digits = f.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
  const valid = !!f.role && f.name.trim().length > 1 && (outletRole ? digits.length === 10 : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()))
  const scopeWords = f.role === 'regional_viewer' || f.role === 'dealer_admin' ? null
    : outletRole ? me?.site_name ?? 'Pilot workshop' : 'All India'

  const start = () => { setF({ ...blank, role: invites[0] ?? '' }); setErr(''); setOpen(true) }
  const invite = async () => {
    setErr(''); setBusy(true)
    try {
      const body: Record<string, string> = { role: f.role, name: f.name.trim() }
      if (outletRole) body.phone = digits
      else body.email = f.email.trim()
      if (f.role === 'regional_viewer') body.ro = f.ro
      if (f.role === 'dealer_admin') body.dealer = f.dealer
      const u = await postJSON('/api/v1/users', body)
      setMsg(`Invited ${u.person || u.name} as ${ROLE_LABEL[u.role as RoleKey]}. ${outletRole ? 'They sign in on the phone app with their mobile number and a one-time code.' : 'They sign in with their email.'}`)
      setOpen(false); users.reload()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const deactivate = async () => {
    setBusy(true)
    try { await postJSON(`/api/v1/users/${confirm.id}/deactivate`); setMsg(`${confirm.person || confirm.name} can no longer sign in. Their history stays in the audit log.`); setConfirm(null); users.reload() }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const roles = ROLE_ORDER.filter((r) => all.some((u) => u.role === r))
  return (
    <div className="adm">
      <div className="adm-head">
        <div><h2>Users</h2>
          <div className="sub">Personal logins only, no shared accounts. Outlet staff sign in with their mobile number and a one-time code; MSIL and dealer users with their email.</div></div>
        {invites.length > 0 && <div className="adm-actions"><button className="btn btn-primary btn-ico" onClick={start}><IPlus size={15} /> Invite a user</button></div>}
      </div>
      {msg && <div className="adm-alert good"><ICheckCircle size={16} /><span>{msg}</span><button className="adm-x" aria-label="Close" onClick={() => setMsg('')}><IX size={14} /></button></div>}
      {err && !open && !confirm && <div className="adm-alert bad"><IXCircle size={16} /><span>{err}</span><button className="adm-x" aria-label="Close" onClick={() => setErr('')}><IX size={14} /></button></div>}
      <div className="adm-stats">
        <button className={`adm-stat ${status === '' ? 'sel' : ''}`} onClick={() => setStatus('')}><span>Everyone</span><b>{all.length}</b><em>you can see</em></button>
        <button className={`adm-stat ${status === 'Active' ? 'sel' : ''}`} onClick={() => setStatus('Active')}><span>Active</span><b>{count('Active')}</b><em>signed in at least once</em></button>
        <button className={`adm-stat ${status === 'Invited' ? 'sel' : ''}`} onClick={() => setStatus('Invited')}><span>Invited</span><b>{count('Invited')}</b><em>not signed in yet</em></button>
        <button className={`adm-stat ${status === 'Deactivated' ? 'sel' : ''}`} onClick={() => setStatus('Deactivated')}><span>Deactivated</span><b>{count('Deactivated')}</b><em>cannot sign in</em></button>
      </div>
      <div className="card">
        <div className="adm-filter">
          <div className="field" style={{ minWidth: 220 }}><label>Role</label>
            <select value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>
              {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></div>
          <div className="field adm-grow"><label>Search</label>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email, scope…" /></div>
        </div>
        {!users.data ? <div className="loading">Loading users…</div> : (
          <div className="table-wrap"><table className="t adm-t">
            <thead><tr><th>Person</th><th>Role</th><th>Scope</th><th>Status</th><th>Last sign-in</th><th>Invited by</th><th /></tr></thead>
            <tbody>{shown.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'row-muted'}>
                <td><span className="adm-who"><span className="adm-avatar">{initials(u.person || u.name)}</span>
                  <span><b>{u.person || u.name}</b>{u.is_self && <span className="adm-chip must" style={{ marginLeft: 6 }}>You</span>}<br />
                    <span className="adm-hint adm-login">{u.login_kind === 'mobile' ? <IPhone size={11} /> : <IMail size={11} />} {u.login || 'No login recorded'}</span></span></span></td>
                <td><span className="adm-chip opt">{ROLE_LABEL[u.role as RoleKey] ?? u.role_label}</span></td>
                <td>{u.scope_label}</td>
                <td><StatusChip kind={(STATUS[u.status] ?? STATUS.Active)[0]} text={(STATUS[u.status] ?? STATUS.Active)[1]} /></td>
                <td>{u.last_sign_in ? <span title={dateTimeIST(u.last_sign_in)}>{ago(u.last_sign_in)}</span> : <span className="adm-hint">Never</span>}</td>
                <td>{u.invited_by ?? '—'}{u.invited_at && u.invited_by !== 'Seed' && <><br /><span className="adm-hint">{dateYIST(u.invited_at)}</span></>}</td>
                <td className="adm-row-act">{u.can_deactivate
                  ? <button className="btn btn-sm btn-ico adm-danger" onClick={() => { setErr(''); setConfirm(u) }}><IXCircle size={13} /> Deactivate</button>
                  : u.protected ? <span className="adm-chip na" title={u.protected_reason}><IShield size={12} /> Demo account, protected</span>
                    : u.is_self ? <span className="adm-hint">Your account</span> : null}</td>
              </tr>))}</tbody>
          </table>{!shown.length && <div className="empty"><IUsers size={16} /> Nobody matches this filter.</div>}</div>)}
      </div>

      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal adm-modal" role="dialog" aria-modal="true" aria-labelledby="inv-title" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div><div className="card-title" id="inv-title">Invite a user</div>
              <div className="card-sub">They get their own login; nothing is shared.</div></div>
              <button className="adm-x" aria-label="Close" onClick={() => setOpen(false)}><IX size={16} /></button></div>
            <div className="modal-body">
              <div className="field"><label>Role</label>
                <div className="adm-roles">{invites.map((r) => (
                  <button key={r} type="button" className={`adm-role ${f.role === r ? 'on' : ''}`} onClick={() => setF({ ...f, role: r })}>
                    <b>{ROLE_LABEL[r]}</b><span>{ROLE_NOTE[r]}</span></button>))}</div></div>
              <div className="field"><label>Full name</label><input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="For example Ravi Prakash" /></div>
              {outletRole ? (
                <div className="field"><label>Mobile number</label>
                  <div className="adm-prefix"><span>+91</span><input inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="10-digit mobile number" /></div>
                  <div className="hint">They sign in on the phone app with this number and a one-time code.</div></div>
              ) : (
                <div className="field"><label>Email</label><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@company.com" />
                  <div className="hint">They sign in with this email.</div></div>
              )}
              {f.role === 'regional_viewer' && (
                <div className="field"><label>Regional office</label>
                  <select value={f.ro} onChange={(e) => setF({ ...f, ro: e.target.value })}>
                    {(master?.ros ?? [{ code: 'RO-BLR', name: 'Bengaluru', region: 'South' }]).map((r: Any) => <option key={r.code} value={r.code}>RO {r.name} ({r.region})</option>)}</select></div>)}
              {f.role === 'dealer_admin' && (
                <div className="field"><label>Dealer</label>
                  <select value={f.dealer} onChange={(e) => setF({ ...f, dealer: e.target.value })}>
                    {(master?.dealers ?? [{ code: 'S01', name: 'Kalyani Motors', city: 'Bengaluru' }]).map((d: Any) => <option key={d.code} value={d.code}>{d.name} · {d.city}</option>)}</select></div>)}
              {scopeWords && (
                <div className="field"><label>Scope</label><div className="adm-readonly">{scopeWords}</div>
                  {outletRole && <div className="hint">Machine records exist for the pilot workshop only in this pilot.</div>}</div>)}
              {err && <div className="adm-alert bad"><IXCircle size={16} /><span>{err}</span></div>}
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn btn-primary btn-ico" disabled={!valid || busy} onClick={invite}>{outletRole ? <IPhone size={14} /> : <IMail size={14} />} {busy ? 'Inviting…' : 'Send invite'}</button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <div className="modal-back" onClick={() => setConfirm(null)}>
          <div className="modal adm-modal sm" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div className="card-title">Deactivate {confirm.person || confirm.name}?</div></div>
            <div className="modal-body">
              <div>{ROLE_LABEL[confirm.role as RoleKey]} · {confirm.scope_label}</div>
              <div className="adm-hint">They are signed out at once and can no longer sign in. Nothing is deleted: their work and history stay in the audit log.</div>
              {err && <div className="adm-alert bad"><IXCircle size={16} /><span>{err}</span></div>}
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
              <button className="btn btn-primary btn-ico adm-danger-solid" disabled={busy} onClick={deactivate}><IXCircle size={14} /> Deactivate</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
