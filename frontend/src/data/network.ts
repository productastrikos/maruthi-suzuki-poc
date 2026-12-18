// Dealer network used by the HO / RO / dealer views.
// Dealer network used by the HO / RO / dealer views. Every dealer group is an anonymised placeholder; the pilot
// dealer's outlets sit at Bengaluru-area localities.

export type Region = 'North' | 'South' | 'East' | 'West' | 'Central'

export interface RO { id: string; name: string; state: string; region: Region; lat: number; lon: number }
export interface Dealer { id: string; name: string; region: Region; ro: string; city: string }
export interface Workshop {
  id: string; code: string; name: string; dealerId: string; dealer: string; city: string; state: string
  region: Region; ro: string; lat: number; lon: number
  lifts: number; equipment: number; compliance: number; availability: number
  overdue: number; underRepair: number; dueSoon: number; iot: 'pilot' | 'planned' | 'none'; lastSync: string
}

export const REGIONS: Region[] = ['North', 'South', 'East', 'West', 'Central']

export const ROS: RO[] = [
  { id: 'RO-DEL', name: 'Delhi', state: 'Delhi', region: 'North', lat: 28.61, lon: 77.21 },
  { id: 'RO-CHD', name: 'Chandigarh', state: 'Chandigarh', region: 'North', lat: 30.73, lon: 76.78 },
  { id: 'RO-JAI', name: 'Jaipur', state: 'Rajasthan', region: 'North', lat: 26.91, lon: 75.79 },
  { id: 'RO-LKO', name: 'Lucknow', state: 'Uttar Pradesh', region: 'North', lat: 26.85, lon: 80.95 },
  { id: 'RO-DDN', name: 'Dehradun', state: 'Uttarakhand', region: 'North', lat: 30.32, lon: 78.03 },
  { id: 'RO-BLR', name: 'Bengaluru', state: 'Karnataka', region: 'South', lat: 12.97, lon: 77.59 },
  { id: 'RO-MAA', name: 'Chennai', state: 'Tamil Nadu', region: 'South', lat: 13.08, lon: 80.27 },
  { id: 'RO-HYD', name: 'Hyderabad', state: 'Telangana', region: 'South', lat: 17.39, lon: 78.49 },
  { id: 'RO-COK', name: 'Kochi', state: 'Kerala', region: 'South', lat: 9.93, lon: 76.27 },
  { id: 'RO-VGA', name: 'Vijayawada', state: 'Andhra Pradesh', region: 'South', lat: 16.51, lon: 80.65 },
  { id: 'RO-CCU', name: 'Kolkata', state: 'West Bengal', region: 'East', lat: 22.57, lon: 88.36 },
  { id: 'RO-BBI', name: 'Bhubaneswar', state: 'Odisha', region: 'East', lat: 20.3, lon: 85.82 },
  { id: 'RO-GAU', name: 'Guwahati', state: 'Assam', region: 'East', lat: 26.14, lon: 91.74 },
  { id: 'RO-PAT', name: 'Patna', state: 'Bihar', region: 'East', lat: 25.59, lon: 85.14 },
  { id: 'RO-BOM', name: 'Mumbai', state: 'Maharashtra', region: 'West', lat: 19.08, lon: 72.88 },
  { id: 'RO-PNQ', name: 'Pune', state: 'Maharashtra', region: 'West', lat: 18.52, lon: 73.86 },
  { id: 'RO-AMD', name: 'Ahmedabad', state: 'Gujarat', region: 'West', lat: 23.02, lon: 72.57 },
  { id: 'RO-IDR', name: 'Indore', state: 'Madhya Pradesh', region: 'Central', lat: 22.72, lon: 75.86 },
  { id: 'RO-NAG', name: 'Nagpur', state: 'Maharashtra', region: 'Central', lat: 21.15, lon: 79.09 },
]
export const RO_BY_ID = Object.fromEntries(ROS.map((r) => [r.id, r]))

// deterministic pseudo-random
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export const PILOT_DEALER_ID = 'S01'
export const PILOT_DEALER_NAME = 'Kalyani Motors'
const PILOT_LOCALITY = 'Bannerghatta Road'

const PILOT_OUTLETS: [string, number, number][] = [
  [PILOT_LOCALITY, 12.8896, 77.597], ['Hebbal', 13.035, 77.597], ['Yeshwanthpur', 13.028, 77.54], ['Peenya', 13.03, 77.515],
  ['Whitefield', 12.969, 77.75], ['Electronic City', 12.845, 77.66], ['JP Nagar', 12.906, 77.585], ['Kanakapura Road', 12.878, 77.556],
  ['Mysore Road', 12.95, 77.5], ['KR Puram', 13.007, 77.696], ['Yelahanka', 13.1, 77.596], ['Bommanahalli', 12.9, 77.625],
  ['Rajajinagar', 12.99, 77.553], ['Mysuru', 12.3, 76.64], ['Tumakuru', 13.34, 77.1],
]

function build() {
  const dealers: Dealer[] = []
  const workshops: Workshop[] = []
  const r = rng(20261203)
  const kpi = (bias = 0) => {
    const compliance = Math.round(Math.min(99, Math.max(80, 92 + bias / 2 + (r() - 0.5) * 14)))
    const lifts = 4 + Math.floor(r() * 11)
    const equipment = 22 + Math.floor(r() * 26) + lifts
    const availability = Math.round((Math.min(100, 90 + compliance / 12 + (r() - 0.6) * 6)) * 10) / 10
    const overdue = Math.max(0, Math.round((100 - compliance) / 8 + (r() - 0.5) * 2))
    const underRepair = r() < 0.15 ? 1 : 0
    const dueSoon = 1 + Math.floor(r() * 5)
    const mins = 2 + Math.floor(r() * 300)
    return { compliance, lifts, equipment, availability, overdue, underRepair, dueSoon, lastSync: mins < 60 ? `${mins} min ago` : `${Math.floor(mins / 60)} h ago` }
  }

  // the pilot dealer group
  dealers.push({ id: PILOT_DEALER_ID, name: PILOT_DEALER_NAME, region: 'South', ro: 'RO-BLR', city: 'Bengaluru' })
  PILOT_OUTLETS.forEach(([loc, lat, lon], i) => {
    const k = kpi(2)
    const pilot = loc === PILOT_LOCALITY
    workshops.push({
      id: `${PILOT_DEALER_ID}-${String(i + 1).padStart(2, '0')}`, code: `KA-BLR-${410 + i}`, name: `${PILOT_DEALER_NAME} – ${loc}`,
      dealerId: PILOT_DEALER_ID, dealer: PILOT_DEALER_NAME,
      city: loc === 'Mysuru' || loc === 'Tumakuru' ? loc : 'Bengaluru', state: 'Karnataka', region: 'South', ro: 'RO-BLR', lat, lon,
      ...k,
      ...(pilot ? { lifts: 2, equipment: 18, compliance: 97, availability: 99.4, overdue: 0, underRepair: 0, dueSoon: 2, lastSync: 'today' } : {}),
      iot: pilot ? 'pilot' : 'none',
    })
  })

  // anonymised dealer groups around every RO
  let dn = 1
  for (const ro of ROS) {
    const groups = ro.id === 'RO-BLR' ? 2 : 2 + Math.floor(r() * 2)
    for (let g = 0; g < groups; g++) {
      const id = `D${String(dn).padStart(3, '0')}`
      const name = `Dealer Group ${ro.region[0]}-${String(dn).padStart(2, '0')}`
      dealers.push({ id, name, region: ro.region, ro: ro.id, city: ro.name })
      const outlets = 2 + Math.floor(r() * 5)
      const bias = ro.region === 'South' ? 1 : ro.region === 'East' ? -7 : ro.region === 'Central' ? -4 : 0
      for (let o = 0; o < outlets; o++) {
        const ang = r() * Math.PI * 2
        const dist = 0.04 + r() * (o === 0 ? 0.08 : 0.9)
        const k = kpi(bias)
        workshops.push({
          id: `${id}-${o + 1}`, code: `${ro.state.slice(0, 2).toUpperCase()}-${ro.name.slice(0, 3).toUpperCase()}-${100 + dn * 7 + o}`,
          name: `${name} – ${ro.name} ${o === 0 ? 'Central' : `Outlet ${o + 1}`}`, dealerId: id, dealer: name,
          city: ro.name, state: ro.state, region: ro.region, ro: ro.id,
          lat: ro.lat + Math.sin(ang) * dist, lon: ro.lon + Math.cos(ang) * dist * 1.1, ...k, iot: 'none',
        })
      }
      dn++
    }
  }
  return { dealers, workshops }
}

export const { dealers: DEALERS, workshops: WORKSHOPS } = build()
export const DEALER_BY_ID = Object.fromEntries(DEALERS.map((d) => [d.id, d]))
export const PILOT_WORKSHOP_ID = `${PILOT_DEALER_ID}-01`

export function summarise(ws: Workshop[]) {
  const n = ws.length || 1
  const eq = ws.reduce((s, w) => s + w.equipment, 0)
  return {
    workshops: ws.length,
    dealers: new Set(ws.map((w) => w.dealerId)).size,
    equipment: eq,
    lifts: ws.reduce((s, w) => s + w.lifts, 0),
    compliance: Math.round(ws.reduce((s, w) => s + w.compliance * w.equipment, 0) / (eq || 1)),
    availability: Math.round((ws.reduce((s, w) => s + w.availability, 0) / n) * 10) / 10,
    overdue: ws.reduce((s, w) => s + w.overdue, 0),
    underRepair: ws.reduce((s, w) => s + w.underRepair, 0),
    dueSoon: ws.reduce((s, w) => s + w.dueSoon, 0),
    below75: ws.filter((w) => w.compliance < 75).length,
  }
}

export const complianceColor = (c: number) => (c >= 90 ? '#17a05d' : c >= 75 ? '#e08a00' : '#e0453a')
