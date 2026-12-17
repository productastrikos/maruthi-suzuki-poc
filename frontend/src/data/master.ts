// Equipment category master (proposed: a default list owned by MSIL; workshops add or remove from it).
// The equipment itself comes from the platform (/api/v1/equipment); all figures there are illustrative.

export interface Category {
  id: string; name: string; group: string; iot?: boolean
  plan: { task: string; every: string }[]
}

export const GROUPS = ['Vehicle lifts', 'Workshop machinery']

const LIFT_PLAN = [
  { task: 'Pre-use check: arms, arm locks and safety latches', every: 'Daily' },
  { task: 'Clean lead screws and carriage slides', every: 'Weekly' },
  { task: 'Grease lead screws; check arm locks and limit switches', every: 'Monthly' },
  { task: 'Lifting-nut wear, drive belt tension, anchor bolts, electrical check', every: 'Quarterly' },
  { task: 'Load test and safety certificate', every: 'Yearly' },
]

export const CATEGORIES: Category[] = [
  { id: 'lift-2p', name: 'Two-post lift', group: 'Vehicle lifts', iot: true, plan: LIFT_PLAN },
  { id: 'lift-4p', name: 'Four-post lift', group: 'Vehicle lifts', plan: LIFT_PLAN },
  { id: 'lift-sc', name: 'Scissor lift', group: 'Vehicle lifts', plan: LIFT_PLAN },
  { id: 'comp', name: 'Air compressor', group: 'Workshop machinery', plan: [
    { task: 'Drain receiver, check oil level', every: 'Daily' }, { task: 'Clean air filter', every: 'Weekly' },
    { task: 'Oil, oil filter and separator change', every: 'Quarterly' }, { task: 'Safety valve test', every: 'Yearly' }] },
  { id: 'gas', name: 'Exhaust gas analyser (PUC)', group: 'Workshop machinery', plan: [
    { task: 'Annual NABL calibration certificate', every: 'Yearly' }, { task: 'Check visit: leak test, HC residue and zero check', every: 'Half-yearly' }] },
  { id: 'align', name: 'Wheel aligner', group: 'Workshop machinery', plan: [
    { task: 'Clean cameras and targets', every: 'Weekly' }, { task: 'Field calibration check', every: 'Quarterly' }] },
  { id: 'balance', name: 'Wheel balancer', group: 'Workshop machinery', plan: [
    { task: 'Self-calibration with test weight', every: 'Monthly' }, { task: 'Shaft and flange cleaning and lubrication', every: 'Half-yearly' }] },
  { id: 'tyre', name: 'Tyre changer', group: 'Workshop machinery', plan: [
    { task: 'Lubricate mount head and clamps', every: 'Weekly' }, { task: 'Pneumatic check', every: 'Quarterly' }] },
  { id: 'n2', name: 'Nitrogen tyre inflator', group: 'Workshop machinery', plan: [
    { task: 'Membrane and filter check', every: 'Quarterly' }] },
  { id: 'batt', name: 'Battery charger / tester', group: 'Workshop machinery', plan: [
    { task: 'Lead and clamp inspection', every: 'Monthly' }] },
  { id: 'wrench', name: 'Power / impact wrench', group: 'Workshop machinery', plan: [
    { task: 'Torque calibration', every: 'Half-yearly' }] },
  { id: 'oil', name: 'Engine oil dispenser', group: 'Workshop machinery', plan: [
    { task: 'Meter accuracy check', every: 'Quarterly' }] },
]
export const CAT_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]))

// Frequencies offered when planning maintenance (days). Daily / weekly operator checks stay on the shop floor and are not
// tracked as dues, so a new equipment starts with the monthly-and-longer tasks of its category.
export const FREQUENCIES: [string, number][] = [['Weekly', 7], ['Monthly', 30], ['Quarterly', 91], ['Half-yearly', 182], ['Yearly', 365]]
export const EVERY_DAYS: Record<string, number> = { Daily: 1, Weekly: 7, Monthly: 30, Quarterly: 91, 'Half-yearly': 182, Yearly: 365 }
export const remindFor = (days: number) => (days <= 7 ? 1 : days <= 30 ? 3 : days <= 91 ? 7 : days <= 182 ? 14 : 30)
export const everyLabel = (days: number) => FREQUENCIES.find(([, d]) => d === days)?.[0] ?? `Every ${days} days`

// Two-post lift configuration options shown on the shop-floor screens
export const LIFT_OPTIONS = {
  drive: [
    { id: 'em2', label: 'Electro-mechanical · twin motor', note: 'Motor-driven screw in each column' },
    { id: 'em1', label: 'Electro-mechanical · single motor', note: 'Both screws driven by one motor through a belt' },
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
  makes: ['ATS ELGi', 'Launch', 'Manatec', 'Other'],
}
