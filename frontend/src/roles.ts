// Roles and where each one lands. The permissions themselves come from the server (user.perms) and are enforced there.
import type { Me, RoleKey } from './auth'

/** REQ031 role names. The same name is the role's username on the sign-in page (password Astrikos2026 in the demo). */
export const ROLE_LABEL: Record<RoleKey, string> = {
  network_admin: 'Network Admin', ho_viewer: 'HO Viewer', regional_viewer: 'Regional Viewer', dealer_admin: 'Dealer Admin',
  workshop_manager: 'Workshop Manager', supervisor: 'Supervisor', technician: 'Technician',
}
export const ROLE_ORDER: RoleKey[] = ['network_admin', 'ho_viewer', 'regional_viewer', 'dealer_admin', 'workshop_manager', 'supervisor', 'technician']

/** Who uses the phone app at /app (outlet staff). */
export const FLOOR_ROLES: RoleKey[] = ['workshop_manager', 'supervisor', 'technician']
export const VIEWER_ROLES: RoleKey[] = ['network_admin', 'ho_viewer', 'regional_viewer', 'dealer_admin']

/** Each role's home on the dashboard: HO / RO / admin / dealer see the network; the manager and supervisor start on "Today". */
export function homeFor(u: Me): string {
  if (VIEWER_ROLES.includes(u.role)) return '#/landing'
  if (u.role === 'workshop_manager' || u.role === 'supervisor') return '#/today'
  return '#/equipment'                    // technician on the dashboard: read-only
}

/** Where signing in (or switching role) takes a user: technicians go to the phone app at /app by default. */
export function startFor(u: Me): string {
  return u.role === 'technician' ? `${APP_PATH}#/home` : homeFor(u)
}

/** Navigate to a hash route on this page or to another page (/app). */
export function go(to: string) {
  if (to.startsWith('#')) window.location.hash = to
  else window.location.href = to
}

export const isViewer = (u: Me | null) => !!u && VIEWER_ROLES.includes(u.role)

/** Path of the phone app, relative to the dashboard page. */
export const APP_PATH = './app/'
/** Path of the dashboard, relative to the phone app page. */
export const DASHBOARD_PATH = '../'
