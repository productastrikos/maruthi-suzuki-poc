// Short labels are only used in overviews. Keep descriptions intact on forms and records.
const labels = new Map([
  ['Pre-use check: arms, pads, safety latches and limit switches', 'Pre-use safety check'],
  ['Grease lead screws and nuts; check safety latches and limit switches', 'Greasing & safety check'],
  ['Lifting-nut wear, anchor-bolt torque and electrical check', 'Mechanical & electrical check'],
  ['Annual load test and safety certificate', 'Annual load test'],
  ['Quarterly PM visit: cameras, targets, turntables and field calibration (AMC)', 'Quarterly service & calibration'],
  ['Camera lens and target cleaning', 'Camera cleaning'],
  ['Half-yearly PM: shaft and flange cleaning and lubrication, self-calibration (AMC)', 'Six-month service & calibration'],
  ['Self-calibration with test weight', 'Weight calibration'],
  ['Annual NABL calibration certificate (AMC)', 'Annual calibration'],
  ['Check visit: leak test, HC residue and zero check', 'Leak & emissions check'],
  ['Lubricate mount head and clamps', 'Lubrication'],
  ['Lead and clamp inspection', 'Cable & clamp check'],
  ['Motor overload trip – lift stopped mid-rise', 'Motor overload · lift stopped'],
  ['Inconsistent balance readings – Shaft flange cleaned, recalibrated with test weight.', 'Shaft cleaning & recalibration'],
  ['Bead breaker cylinder leaking air', 'Bead breaker air leak'],
  ['Membrane and filter check', 'Filter & membrane check'],
  ['Meter accuracy check', 'Meter check'],
])

export function shortTask(text?: string | null) {
  if (!text) return ''
  const label = text.replace(/^Waiting for approval:\s*/i, '').replace(/:\s*(?:late by \d+ days?|due today|due in \d+ days?)$/i, '')
  return labels.get(label) ?? label
}

export const shortName = (name: string) => (name || 'Equipment').replace(/^2-Post Lift (\w+-L\d+)$/i, 'Lift $1')
export function elapsed(hours: number) {
  if (hours < 1) return '< 1 hr'
  if (hours < 24) return `${Math.floor(hours)} hr`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'}`
}
export const dueLabel = (days: number) => days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue` :
  days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`
