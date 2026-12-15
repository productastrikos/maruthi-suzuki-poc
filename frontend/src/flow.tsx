import { createContext, useContext } from 'react'
import type { Any } from './api'

/** Counts for each step of the workshop maintenance flow (polled once in App, read by the flow bar and sidebar). */
export const FlowCtx = createContext<Any>(null)

/** Call after anything that changes dues, alerts or completions so the sidebar and flow bar refresh at once. */
export const notifyChanged = () => window.dispatchEvent(new Event('iems:changed'))

const STEPS = [
  { n: 1, href: '#/equipment', title: 'Register equipment', hint: 'Add new · update existing' },
  { n: 2, href: '#/planning', title: 'Service dues & planning', hint: 'What is due, when, by whom' },
  { n: 3, href: '#/alerts', title: 'Alerts & reminders', hint: '90/60/30-day and due-date reminders' },
  { n: 4, href: '#/service', title: 'Service completion & proof', hint: 'Close the loop with invoices' },
  { n: 5, href: '#/', title: 'Equipment drill-down', hint: 'Two-post lifts (IoT) for now' },
]

export function FlowBar({ step }: { step: number }) {
  const f = useContext(FlowCtx)
  const note = (n: number): React.ReactNode => {
    if (!f) return null
    if (n === 1) return <span className="flow-note">{f.register.items} items · {f.register.units} units</span>
    if (n === 2) return f.planning.overdue ? <span className="flow-note bad">{f.planning.overdue} overdue</span>
      : <span className="flow-note">{f.planning.due_soon} due soon</span>
    if (n === 3) return f.alerts.critical ? <span className="flow-note bad">{f.alerts.critical} critical</span> : <span className="flow-note">{f.alerts.warning} to watch</span>
    if (n === 4) return <span className="flow-note">{f.completion.breakdowns + f.completion.planned} awaiting</span>
    return <span className="flow-note">{f.register.iot} lifts live</span>
  }
  return (
    <nav className="flowbar" aria-label="Maintenance flow">
      {STEPS.map((s) => (
        <a key={s.n} href={s.href} className={`flow-step ${s.n === step ? 'on' : ''}`} aria-current={s.n === step ? 'step' : undefined}>
          <span className="flow-n">{s.n}</span>
          <span className="flow-txt"><b>{s.title}</b><small>{s.hint}</small></span>
          {note(s.n)}
        </a>
      ))}
    </nav>
  )
}
