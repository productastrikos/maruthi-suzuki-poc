// Roles and where each one lands. The permissions themselves come from the server (user.perms) and are enforced there.
import type { Me, RoleKey } from './auth'

export const ROLE_LABEL: Record<RoleKey, string> = {
  network_admin: 'Network Admin (ND / NDNC)', ho_viewer: 'HO, DPM', regional_viewer: 'RO, RSM', dealer_admin: 'Dealer Admin',
  workshop_manager: 'Workshop Manager', supervisor: 'Supervisor', technician: 'Technician',
}

export const FLOOR_ROLES: RoleKey[] = ['technician', 'supervisor']
export const VIEWER_ROLES: RoleKey[] = ['network_admin', 'ho_viewer', 'regional_viewer', 'dealer_admin']

/** Where a user lands after signing in. */
export function homeFor(u: Me, phone = false): string {
  if (FLOOR_ROLES.includes(u.role) || (u.role === 'workshop_manager' && phone)) return '#/floor/home'
  if (u.role === 'workshop_manager') return '#/equipment'
  return '#/landing'
}

export const isViewer = (u: Me | null) => !!u && VIEWER_ROLES.includes(u.role)

/** A real phone: a touch screen and a narrow window (a narrow desktop window still gets the dashboard). */
export const isPhone = () => window.innerWidth < 480 && window.matchMedia('(pointer: coarse)').matches
