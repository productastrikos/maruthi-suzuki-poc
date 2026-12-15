// Role-based access: each hierarchy level gets its own landing page and navigation.
export type RoleId = 'ho' | 'ro' | 'dealer' | 'workshop' | 'tech'

export interface Role { id: RoleId; label: string; who: string; home: string; scope: string }

export const ROLES: Role[] = [
  { id: 'ho', label: 'MSIL Head Office', who: 'Service Head · All India', home: '#/network', scope: 'All regions, dealers and workshops' },
  { id: 'ro', label: 'MSIL Regional Office', who: 'RO Bengaluru · South', home: '#/network/South', scope: 'Dealers and workshops mapped to the RO' },
  { id: 'dealer', label: 'Parent Dealer', who: 'Dealer Group S-01', home: '#/dealer/S01', scope: 'Own workshops only' },
  { id: 'workshop', label: 'Workshop', who: 'Pilot workshop', home: '#/equipment', scope: 'Own equipment, schedules and tickets' },
  { id: 'tech', label: 'Technician', who: 'Tablet app · pilot workshop', home: '#/tablet', scope: 'Register equipment, log maintenance, upload documents' },
]
export const ROLE_BY_ID = Object.fromEntries(ROLES.map((r) => [r.id, r])) as Record<RoleId, Role>

const KEY = 'iems.role'
export function loadRole(): RoleId {
  try {
    const v = localStorage.getItem(KEY) as RoleId | null
    if (v && ROLE_BY_ID[v]) return v
  } catch { /* storage blocked */ }
  return 'workshop'
}
export function saveRole(r: RoleId) {
  try { localStorage.setItem(KEY, r) } catch { /* storage blocked */ }
}

// What each role can open (RBAC matrix used for navigation)
export const ACCESS: Record<string, RoleId[]> = {
  network: ['ho', 'ro'],
  dealer: ['ho', 'ro', 'dealer'],
  workshop: ['ho', 'ro', 'dealer', 'workshop'],
  tickets: ['ho', 'ro', 'dealer', 'workshop'],
  assets: ['ho', 'ro', 'dealer', 'workshop'],
  vendors: ['ho', 'ro', 'dealer', 'workshop'],
  onboarding: ['ho', 'ro', 'dealer'],
  devices: ['ho', 'workshop'],
  tablet: ['workshop', 'tech'],
}
export const can = (role: RoleId, area: string) => (ACCESS[area] || []).includes(role)
