// Audit log (Network Admin): who changed what and when, grouped by day, in words (role names, readable actions, item names).
// Sign-ins are hidden unless "Show sign-ins" is on (the server leaves them out by default).
import { useMemo, useState } from 'react'
import { usePoll, type Any } from '../api'
import type { RoleKey } from '../auth'
import { dateYIST, timeIST } from '../format'
import { IFile, ISettings } from '../icons'
import { ROLE_LABEL } from '../roles'

const IDownload = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></svg>)

// entity filter: the word on the screen and the audit entities behind it
const GROUPS: [string, string, string[]][] = [
  ['', 'Everything', []], ['machine', 'Equipment', ['machine']], ['plan', 'Plans', ['plan', 'plan_request']],
  ['work_order', 'Work orders', ['work_order', 'alert']], ['master', 'Master lists', ['master', 'master_upload', 'type_request']],
  ['user', 'Users', ['user']], ['lift', 'Lifts', ['lift']], ['ticket', 'Tickets', ['ticket']], ['other', 'Settings & bays', ['settings', 'bay']],
]
const ENTITY: Record<string, string> = {
  machine: 'Equipment', plan: 'Maintenance plan', plan_request: 'Date change request', work_order: 'Work order', master: 'Master lists',
  master_upload: 'Master file', type_request: 'Equipment type request', user: 'User', lift: 'Lift', ticket: 'Breakdown ticket', alert: 'Alert',
  settings: 'Setting', bay: 'Bay', session: 'Sign-in',
}
const FIELD: Record<string, string> = {
  due: 'due date', due_on: 'due date', retired: 'deactivated', every_days: 'every (days)', remind_days: 'reminder (days before)', active: 'active',
  purchase_cost: 'purchase cost', purchase_date: 'purchase date', bay_id: 'bay', asset_tag: 'QR sticker', warranty_end: 'warranty until',
  outlet_format: 'outlet format', late_escalate_days: 'late work goes to the manager after (days)', approval_wait_h: 'approval wait (hours)',
  useful_life_years: 'useful life (years)', residual_pct: 'residual value (%)', typical_amc_price: 'typical AMC price',
  depreciation_method: 'depreciation method', renewal_days: 'renewal reminders (days)', warranty_days: 'warranty reminders (days)',
}
const STATE: Record<string, string> = { awaiting_approval: 'Waiting for approval', sent_back: 'Changes requested', approved: 'Approved', pending: 'Pending',
  ready: 'Ready to publish', invalid: 'Has problems', published: 'Published', rejected: 'Rejected', approve: 'Approved', reject: 'Rejected' }
const IST = 'Asia/Kolkata'

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const dayKey = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: IST })
function dayLabel(ts: number) {
  const k = dayKey(ts)
  if (k === dayKey(Date.now() / 1000)) return 'Today'
  if (k === dayKey(Date.now() / 1000 - 86400)) return 'Yesterday'
  return new Date(ts * 1000).toLocaleDateString('en-GB', { timeZone: IST, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}
const initials = (n: string) => n.split(/[\s,]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

/** A stored value in words: role names, states, dates, Yes / No, short JSON summaries. */
function value(v: string | null | undefined, field?: string | null): string {
  if (v == null || v === '') return '—'
  const own = (o: object) => Object.prototype.hasOwnProperty.call(o, v)
  if (own(ROLE_LABEL)) return ROLE_LABEL[v as RoleKey]
  if (own(STATE)) return STATE[v]
  if (v === 'true' || v === 'True') return 'Yes'
  if (v === 'false' || v === 'False') return 'No'
  const n = Number(v)
  if (!Number.isNaN(n) && n > 1e9 && n < 4e9 && /due|ts|date|_at$/.test(field ?? 'due')) return dateYIST(n)
  if (v.startsWith('{') || v.startsWith('[')) {
    try {
      const o = JSON.parse(v)
      if (Array.isArray(o)) return o.join(', ')
      return Object.entries(o).filter(([, x]) => x !== null && x !== '' && x !== false)
        .map(([k, x]) => `${FIELD[k] ?? k.replace(/_/g, ' ')}: ${typeof x === 'number' && x > 1e9 && x < 4e9 ? dateYIST(x) : x === true ? 'yes' : String(x)}`).join(' · ')
    } catch { /* not JSON */ }
  }
  return v
}

export default function Audit() {
  const [sessions, setSessions] = useState(false)
  const [group, setGroup] = useState('')
  const [who, setWho] = useState('')
  const [q, setQ] = useState('')
  const rows = usePoll<Any[]>(`/api/v1/audit?limit=2000${sessions ? '&sessions=true' : ''}`, 30000)
  const users = usePoll<Any[]>('/api/v1/users', 300000).data
  const eq = usePoll<Any>('/api/v1/equipment?include_retired=true', 300000).data
  const userName = useMemo(() => Object.fromEntries((users ?? []).map((u) => [u.id, u.person || u.name])) as Record<string, string>, [users])
  const machineName = useMemo(() => Object.fromEntries((eq?.items ?? []).map((i: Any) => [i.id, i.name])) as Record<string, string>, [eq])
  const people = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of rows.data ?? []) if (r.user_name && !m.has(r.user_name)) m.set(r.user_name, r.role_label || '')
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [rows.data])

  /** What item the row is about, in words, plus the code as a hint. */
  const item = (r: Any): [string, string] => {
    const id: string = r.entity_id ?? ''
    const mach = (x: string) => machineName[x] ?? (x.startsWith('GF-L') ? `2-Post Lift ${x}` : '')
    switch (r.entity) {
      case 'machine': case 'lift': return [mach(id) || 'Equipment', id]
      case 'user': case 'session': return [userName[id] ?? 'User', '']
      case 'master': return [/^v\d+$/.test(id) ? `Version ${id.slice(1)}` : 'Master lists', '']
      case 'plan': case 'plan_request': case 'alert': {
        const m = /(?:plan:)?PL-(.+)-\d+$/.exec(id)
        return [m && mach(m[1]) ? `Plan for ${mach(m[1])}` : ENTITY[r.entity], id]
      }
      case 'settings': return [cap(FIELD[id] ?? id.replace(/_/g, ' ')), '']
      case 'bay': return [`Bay ${id.replace(/^B-/, '')}`, '']
      default: return [ENTITY[r.entity] ?? cap(String(r.entity).replace(/_/g, ' ')), id]
    }
  }
  /** The action as a short sentence. */
  const action = (r: Any): string => {
    const a: string = r.action ?? ''
    const up = /^uploaded \((\d+) errors?\)$/.exec(a)
    if (up) return Number(up[1]) ? `Uploaded a master file with ${up[1]} problem${up[1] === '1' ? '' : 's'}` : 'Uploaded a master file: no problems'
    if (r.entity === 'master' && a === 'published') return 'Published the master lists'
    if (r.entity === 'master' && a === 'format saved') return 'Saved an outlet format'
    if (r.entity === 'user' && a === 'invited') return `Invited a ${value(r.new_value)}`
    if (r.entity === 'user' && a === 'deactivated') return 'Deactivated a login'
    if (r.entity === 'type_request' && a === 'requested') return 'Asked for a new equipment type'
    if (r.entity === 'type_request' && (a === 'approved' || a === 'rejected')) return `${cap(a)} an equipment type request`
    if (a === 'edited' && r.field) return `Changed the ${FIELD[r.field] ?? r.field.replace(/_/g, ' ')}`
    return cap(a || 'changed').replace(/approved\s*[:(]?\s*OK, close it\)?/i, 'Approved and closed')
      .replace(/OK, I will do it/i, 'Acknowledged').replace(/sent back/i, 'Changes requested')
      .replace(/machines?\b/gi, 'equipment')
  }
  const change = (r: Any) => {
    if (r.entity === 'session' || (r.entity === 'user' && r.action === 'invited')) return null
    if (r.old_value == null && r.new_value == null) return null
    const f = r.field ? (FIELD[r.field] ?? r.field.replace(/_/g, ' ')) : ''
    const nv = value(r.new_value, r.field)
    if (r.old_value == null) return <span className="adm-change">{f && <span className="adm-hint">{cap(f)}: </span>}{nv}</span>
    return <span className="adm-change">{f && <span className="adm-hint">{cap(f)}: </span>}<s>{value(r.old_value, r.field)}</s> → <b>{nv}</b></span>
  }

  const ents = GROUPS.find((g) => g[0] === group)?.[2] ?? []
  const shown = (rows.data ?? []).filter((r) => (!ents.length || ents.includes(r.entity)) && (!who || r.user_name === who)
    && (!q || `${r.user_name} ${r.role_label} ${r.action} ${r.entity_id} ${r.field} ${r.old_value} ${r.new_value} ${item(r)[0]}`.toLowerCase().includes(q.toLowerCase())))
  const days: [string, Any[]][] = []
  for (const r of shown) {
    const k = dayKey(r.ts)
    if (!days.length || days[days.length - 1][0] !== k) days.push([k, []])
    days[days.length - 1][1].push(r)
  }
  const exportCsv = () => {
    const esc = (s: unknown) => `"${String(s ?? '').replace(/"/g, '""')}"`
    const lines = [['Date', 'Time', 'Person', 'Role', 'What', 'Item', 'Action', 'Field', 'Old value', 'New value'].map(esc).join(',')]
    for (const r of shown) lines.push([dateYIST(r.ts), timeIST(r.ts), r.user_name, r.role_label, ENTITY[r.entity] ?? r.entity, item(r)[0], action(r),
      r.field ? FIELD[r.field] ?? r.field : '', value(r.old_value, r.field), value(r.new_value, r.field)].map(esc).join(','))
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `audit-log-${dayKey(Date.now() / 1000)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <div className="adm">
      <div className="adm-head">
        <div><h2>Audit log</h2></div>
        <div className="adm-actions"><button className="btn btn-primary btn-ico" disabled={!shown.length} onClick={exportCsv}><IDownload /> Download as CSV</button></div>
      </div>
      <div className="card">
        <div className="adm-filter">
          <div className="field adm-grow"><label>Show changes to</label>
            <div className="tabs adm-seg" role="tablist">{GROUPS.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={group === k} className={`tab ${group === k ? 'active' : ''}`} onClick={() => setGroup(k)}>{l}</button>))}</div></div>
        </div>
        <div className="adm-filter adm-filter-2">
          <div className="field" style={{ minWidth: 240 }}><label>Person</label>
            <select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>
              {people.map(([n, role]) => <option key={n} value={n}>{n}{role ? ` · ${role}` : ''}</option>)}</select></div>
          <div className="field adm-grow"><label>Search</label>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Equipment, value, action…" /></div>
          <label className="adm-switch" title="Sign-ins are left out unless this is on">
            <input type="checkbox" checked={sessions} onChange={(e) => setSessions(e.target.checked)} /> Show sign-ins</label>
        </div>
        {!rows.data ? <div className="loading">Loading the audit log…</div> : !shown.length ? <div className="empty">Nothing recorded for this filter.</div> : (
          <div className="table-wrap"><table className="t adm-t adm-audit">
            <thead><tr><th style={{ width: 70 }}>Time</th><th style={{ width: 230 }}>Who</th><th>What happened</th><th>Change</th></tr></thead>
            <tbody>{days.map(([k, list]) => [
              <tr key={k} className="adm-group"><td colSpan={4}>{dayLabel(list[0].ts)}<span className="adm-hint"> · {list.length} change{list.length === 1 ? '' : 's'}</span></td></tr>,
              ...list.map((r) => {
                const [name, code] = item(r)
                const sys = r.role === 'system' || !r.role
                return (
                  <tr key={r.id}>
                    <td className="adm-time">{timeIST(r.ts)}</td>
                    <td><span className="adm-who"><span className={`adm-avatar ${sys ? 'sys' : ''}`}>{sys ? <ISettings size={13} /> : initials(r.user_name || '?')}</span>
                      <span><b>{r.user_name}</b><br /><span className="adm-hint">{r.role_label || 'System'}</span></span></span></td>
                    <td><div>{action(r)}</div><div className="adm-hint"><IFile size={11} /> {ENTITY[r.entity] ?? r.entity}: <span className="adm-item">{name}</span>
                      {code && code !== name && <span className="adm-code" title="Record id"> {code}</span>}</div></td>
                    <td className="adm-change-cell">{change(r) ?? <span className="adm-hint">—</span>}</td>
                  </tr>)
              }),
            ])}</tbody>
          </table></div>)}
        {rows.data && <div className="foot-note"><span>Showing {shown.length.toLocaleString('en-IN')} of the latest {rows.data.length.toLocaleString('en-IN')} entries{sessions ? ' (sign-ins included)' : ''}</span></div>}
      </div>
    </div>
  )
}
