// Equipment master (default list owned by MSIL; workshops add/remove from it) and
// the pilot workshop's equipment taken from the Kalyani Motors site survey.

export interface Category {
  id: string; name: string; group: string; icon: string; iot?: boolean
  plan: { task: string; every: string }[]
}

export const GROUPS = ['Vehicle lifts', 'Workshop machinery', 'Paint & body', 'Power & utilities']

const LIFT_PLAN = [
  { task: 'Pre-use check: arms, locks, oil leaks', every: 'Daily' },
  { task: 'Clean and lubricate carriage slides', every: 'Weekly' },
  { task: 'Hydraulic oil level, hoses and lock action', every: 'Monthly' },
  { task: 'Cylinder seals, anchor-bolt torque, electrical check', every: 'Quarterly' },
  { task: 'Load test and safety certificate', every: 'Yearly' },
]

export const CATEGORIES: Category[] = [
  { id: 'lift-2p', name: 'Two-post lift', group: 'Vehicle lifts', icon: '🚗', iot: true, plan: LIFT_PLAN },
  { id: 'lift-4p', name: 'Four-post lift', group: 'Vehicle lifts', icon: '🚙', plan: LIFT_PLAN },
  { id: 'lift-sc', name: 'Scissor lift', group: 'Vehicle lifts', icon: '↕️', plan: LIFT_PLAN },
  { id: 'comp', name: 'Air compressor', group: 'Workshop machinery', icon: '🌀', plan: [
    { task: 'Drain receiver, check oil level', every: 'Daily' }, { task: 'Clean air filter', every: 'Weekly' },
    { task: 'Oil, oil filter and separator service', every: 'Quarterly' }, { task: 'Safety valve test', every: 'Yearly' }] },
  { id: 'gas', name: 'Exhaust gas analyser (PUC)', group: 'Workshop machinery', icon: '💨', plan: [
    { task: 'Annual NABL calibration certificate', every: 'Yearly' }, { task: 'Check visit: leak test, HC residue and zero check', every: 'Half-yearly' }] },
  { id: 'align', name: 'Wheel aligner', group: 'Workshop machinery', icon: '🎯', plan: [
    { task: 'Clean cameras and targets', every: 'Weekly' }, { task: 'Field calibration check', every: 'Quarterly' }] },
  { id: 'balance', name: 'Wheel balancer', group: 'Workshop machinery', icon: '⚖️', plan: [
    { task: 'Self-calibration with test weight', every: 'Monthly' }, { task: 'Shaft and flange service', every: 'Half-yearly' }] },
  { id: 'tyre', name: 'Tyre changer', group: 'Workshop machinery', icon: '🛞', plan: [
    { task: 'Lubricate mount head and clamps', every: 'Weekly' }, { task: 'Pneumatic check', every: 'Quarterly' }] },
  { id: 'n2', name: 'Nitrogen tyre inflator', group: 'Workshop machinery', icon: '🎈', plan: [
    { task: 'Membrane and filter check', every: 'Quarterly' }] },
  { id: 'acm', name: 'AC gas recovery / recharge', group: 'Workshop machinery', icon: '❄️', plan: [
    { task: 'Vacuum pump oil change', every: 'Quarterly' }, { task: 'Scale calibration, hose leak test', every: 'Half-yearly' }] },
  { id: 'batt', name: 'Battery charger / tester', group: 'Workshop machinery', icon: '🔋', plan: [
    { task: 'Lead and clamp inspection', every: 'Monthly' }] },
  { id: 'wrench', name: 'Power / impact wrench', group: 'Workshop machinery', icon: '🔧', plan: [
    { task: 'Torque calibration', every: 'Half-yearly' }] },
  { id: 'oil', name: 'Engine oil dispenser', group: 'Workshop machinery', icon: '🛢️', plan: [
    { task: 'Meter accuracy check', every: 'Quarterly' }] },
  { id: 'booth', name: 'Paint booth', group: 'Paint & body', icon: '🎨', plan: [
    { task: 'Replace intake and exhaust filters', every: 'Monthly' }, { task: 'Burner and blower service', every: 'Yearly' }] },
  { id: 'mixer', name: 'Paint mixing machine', group: 'Paint & body', icon: '🧪', plan: [
    { task: 'Lid and stirrer cleaning', every: 'Weekly' }] },
  { id: 'dg', name: 'DG set', group: 'Power & utilities', icon: '⚡', plan: [
    { task: 'Run test, fuel and coolant check', every: 'Weekly' }, { task: 'Oil and filter service (250 h)', every: 'Quarterly' }] },
  { id: 'ups', name: 'UPS', group: 'Power & utilities', icon: '🔌', plan: [
    { task: 'Battery health test', every: 'Quarterly' }] },
  { id: 'hvac', name: 'Air conditioner (split / cassette)', group: 'Power & utilities', icon: '🌬️', plan: [
    { task: 'Filter cleaning', every: 'Monthly' }, { task: 'Wet service', every: 'Quarterly' }] },
  { id: 'earth', name: 'Earth pit', group: 'Power & utilities', icon: '🌍', plan: [
    { task: 'Earth resistance test (< 5 Ω)', every: 'Monthly' }] },
  { id: 'pump', name: 'Water / motor pump', group: 'Power & utilities', icon: '💧', plan: [
    { task: 'Seal and bearing check', every: 'Quarterly' }] },
  { id: 'etp', name: 'Effluent treatment plant (ETP)', group: 'Power & utilities', icon: '♻️', plan: [
    { task: 'Sludge removal, dosing check', every: 'Monthly' }] },
]
export const CAT_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]))

// Frequencies offered when planning maintenance (days). Daily / weekly operator checks stay on the shop floor and are not
// tracked as dues, so a new equipment starts with the monthly-and-longer tasks of its category.
export const FREQUENCIES: [string, number][] = [['Weekly', 7], ['Monthly', 30], ['Quarterly', 91], ['Half-yearly', 182], ['Yearly', 365]]
export const EVERY_DAYS: Record<string, number> = { Daily: 1, Weekly: 7, Monthly: 30, Quarterly: 91, 'Half-yearly': 182, Yearly: 365 }
export const remindFor = (days: number) => (days <= 7 ? 1 : days <= 30 ? 3 : days <= 91 ? 7 : days <= 182 ? 14 : 30)
export const everyLabel = (days: number) => FREQUENCIES.find(([, d]) => d === days)?.[0] ?? `Every ${days} days`

// Two-post lift configuration options shown in the tablet app
export const LIFT_OPTIONS = {
  drive: [
    { id: 'eh2', label: 'Electro-hydraulic · twin cylinder', note: 'Cylinder in each column, no cables' },
    { id: 'eh1', label: 'Electro-hydraulic · single cylinder', note: 'Equaliser cables between columns' },
    { id: 'em', label: 'Electro-mechanical · screw', note: 'Motor-driven screw in each column' },
  ],
  frame: [
    { id: 'clear', label: 'Clear-floor', note: 'Overhead beam, no floor plate' },
    { id: 'base', label: 'Base-plate', note: 'Floor plate between columns' },
  ],
  arms: [
    { id: 'sym', label: 'Symmetric arms', note: 'Vehicle centred between columns' },
    { id: 'asym', label: 'Asymmetric arms', note: 'Short front / long rear arms' },
  ],
  capacity: ['3.0 t', '3.5 t', '4.0 t', '5.0 t'],
  lockRelease: ['Manual', 'Electric (solenoid)', 'Pneumatic'],
  makes: ['ELGi', 'Manatec', 'Rotary', 'Ravaglioli', 'Other'],
}

// Pilot workshop equipment (site survey, Kalyani Motors – Chilkanagar). No AMC on any equipment.
export interface PilotItem { cat: string; label: string; make: string; qty: number; status: 'ok' | 'due' | 'overdue' | 'repair'; next: string; iot?: boolean }
export const PILOT_EQUIPMENT: PilotItem[] = [
  { cat: 'lift-2p', label: 'Two-post lifts', make: 'ELGi', qty: 10, status: 'repair', next: '2 under repair', iot: true },
  { cat: 'comp', label: 'Air compressors', make: 'ELGi', qty: 2, status: 'due', next: 'Oil service due in 4 days' },
  { cat: 'balance', label: 'Wheel balancer', make: 'John Bean', qty: 1, status: 'ok', next: 'Calibration on 18 Dec' },
  { cat: 'align', label: 'Wheel aligner', make: 'John Bean', qty: 1, status: 'overdue', next: 'Calibration 6 days overdue' },
  { cat: 'tyre', label: 'Tyre changer', make: 'John Bean', qty: 1, status: 'ok', next: 'Lubrication on 08 Dec' },
  { cat: 'wrench', label: 'Power wrench', make: 'Mechanical', qty: 1, status: 'ok', next: 'Torque check in Jan' },
  { cat: 'n2', label: 'Nitrogen tyre inflator', make: 'CE', qty: 1, status: 'ok', next: 'Filter check on 22 Dec' },
  { cat: 'acm', label: 'AC gas recovery / recharge', make: 'Robinair', qty: 1, status: 'due', next: 'Vacuum pump oil in 2 days' },
  { cat: 'batt', label: 'Battery charger', make: 'Electromen', qty: 1, status: 'ok', next: 'Inspection on 15 Dec' },
  { cat: 'booth', label: 'Paint booth (blower + exhaust)', make: '—', qty: 1, status: 'overdue', next: 'Filter change 3 days overdue' },
  { cat: 'booth', label: 'Compact paint booth', make: '—', qty: 1, status: 'ok', next: 'Filter change on 20 Dec' },
  { cat: 'mixer', label: 'Paint mixing machine', make: 'Axalta', qty: 1, status: 'ok', next: 'Cleaning on 06 Dec' },
  { cat: 'oil', label: 'Engine oil dispensers', make: 'Semi-automatic', qty: 4, status: 'ok', next: 'Meter check in Jan' },
  { cat: 'dg', label: 'DG set 125 kVA', make: 'Mahindra Powerol', qty: 1, status: 'due', next: '250 h service due in 5 days' },
  { cat: 'ups', label: 'UPS 7.5 kVA (16 batteries)', make: '—', qty: 1, status: 'ok', next: 'Battery test on 10 Dec' },
  { cat: 'hvac', label: 'Air conditioners (11 split + 1 cassette)', make: '—', qty: 12, status: 'due', next: '3 filter cleanings due' },
  { cat: 'earth', label: 'Earth pits', make: '—', qty: 4, status: 'ok', next: 'Last test 3.1 Ω' },
  { cat: 'pump', label: 'Motor pumps', make: '—', qty: 4, status: 'ok', next: 'Seal check in Jan' },
  { cat: 'etp', label: 'Effluent treatment plant', make: '—', qty: 1, status: 'ok', next: 'Sludge removal on 12 Dec' },
]
