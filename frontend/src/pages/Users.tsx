// Users: everyone has a personal login. Network Admin invites any role, Dealer Admin invites workshop managers,
// the workshop manager invites supervisors and technicians.
import { useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { useSession, type RoleKey } from '../auth'
import { ROLE_LABEL } from '../roles'

export default function Users() {
  const me = useSession()
  const users = usePoll<Any[]>('/api/v1/users', 60000)
  const [f, setF] = useState({ role: me?.invites[0] ?? '', name: '', phone: '', email: '' })
  const [msg, setMsg] = useState('')
  const msil = ['network_admin', 'ho_viewer', 'regional_viewer'].includes(f.role)
  const invite = async () => {
    setMsg('')
    try { const u = await postJSON('/api/v1/users', f); setMsg(`Invited ${u.name}. They sign in with ${msil ? 'their email' : 'their mobile number and an OTP'}.`); setF({ ...f, name: '', phone: '', email: '' }); users.reload() } catch (e) { setMsg((e as Error).message) }
  }
  return (
    <>
      <div className="page-head"><div><h2>Users</h2><div className="sub">Personal logins only: no shared accounts · outlet staff sign in with mobile number + OTP, MSIL users with email</div></div></div>
      <div className="card" style={{ padding: 16, marginBottom: 14 }}>
        <div className="card-title">Invite a user</div>
        <div className="upload-row" style={{ marginTop: 10 }}>
          <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{me?.invites.map((r) => <option key={r} value={r}>{ROLE_LABEL[r as RoleKey]}</option>)}</select>
          <input placeholder="Full name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          {msil ? <input placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            : <input placeholder="Mobile number (10 digits)" inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}
          <button className="btn btn-primary" disabled={!f.name || !f.role} onClick={invite}>Invite</button>
        </div>
        {msg && <div className="hint" style={{ marginTop: 8 }}>{msg}</div>}
      </div>
      <div className="card"><table className="t">
        <thead><tr><th>Name</th><th>Role</th><th>Scope</th></tr></thead>
        <tbody>{(users.data ?? []).map((u) => <tr key={u.id}><td><b>{u.person || u.name}</b><div className="card-sub">{u.name}</div></td><td>{u.role_label}</td>
          <td>{u.scope_type === 'all' ? 'All India' : `${u.scope_type}: ${u.scope_ref}`}</td></tr>)}</tbody>
      </table></div>
    </>
  )
}
