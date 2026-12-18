// Sign-in session: one module, so the sign-in method can be swapped for MSIL's production "app sign-in mode" later.
// The server checks every request (role + scope); the screens only hide what a role cannot do.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { apiUrl } from './config'

export interface Me {
  id: string; name: string; person?: string; role: RoleKey; role_label: string; scope_type: string; scope_ref: string | null
  outlet: string | null; tech_id?: string | null; lang: 'en' | 'hi' | 'kn'; perms: string[]; invites: string[]; site_name: string
}
export type RoleKey = 'network_admin' | 'ho_viewer' | 'regional_viewer' | 'dealer_admin' | 'workshop_manager' | 'supervisor' | 'technician'

const TOKEN = 'iems.token'
const USER = 'iems.user'
let token: string | null = null
let user: Me | null = null
try {
  token = localStorage.getItem(TOKEN)
  user = token ? JSON.parse(localStorage.getItem(USER) || 'null') : null
} catch { /* storage blocked */ }
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export const getToken = () => token
export const getUser = () => user

export function setSession(t: string, u: Me) {
  token = t
  user = u
  try { localStorage.setItem(TOKEN, t); localStorage.setItem(USER, JSON.stringify(u)) } catch { /* storage blocked */ }
  emit()
}

export function updateUser(u: Me) {
  user = u
  try { localStorage.setItem(USER, JSON.stringify(u)) } catch { /* storage blocked */ }
  emit()
}

export function clearSession() {
  token = null
  user = null
  try { localStorage.removeItem(TOKEN); localStorage.removeItem(USER) } catch { /* storage blocked */ }
  emit()
}

export function useSession() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => user)
}

export const can = (u: Me | null, perm: string) => !!u && u.perms.includes(perm)

// ---- document and report links: a short-lived signed token in the link (a download cannot send the header)
let dl: { token: string; expires_at: number } | null = null
async function refreshDl() {
  if (!token) return
  try {
    const r = await fetch(apiUrl('/api/v1/auth/download-token'), { headers: { Authorization: `Bearer ${token}` } })
    if (r.ok) { dl = await r.json(); emitDl() }
  } catch { /* offline */ }
}
const dlSubs = new Set<() => void>()
const emitDl = () => dlSubs.forEach((f) => f())

/** Returns a function that turns an API file path into a link the browser can open. */
export function useFileUrl() {
  const [, force] = useState(0)
  useEffect(() => {
    const f = () => force((n) => n + 1)
    dlSubs.add(f)
    if (!dl || dl.expires_at - Date.now() / 1000 < 120) refreshDl()
    const id = setInterval(refreshDl, 7 * 60_000)
    return () => { dlSubs.delete(f); clearInterval(id) }
  }, [])
  return (path: string) => `${apiUrl(path)}${path.includes('?') ? '&' : '?'}dl=${encodeURIComponent(dl?.token ?? '')}`
}
