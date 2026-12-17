// One status chip for every screen: colour + icon + word together, never colour alone.
//   green tick "OK" · orange clock "Due" · red clock "Late" · red cross "Not working" · grey stop "Stopped (do not use)"
import { ICheckCircle, IClock, IHourglass, IStop, IUndo, IXCircle } from './icons'

export type StatusKind = 'ok' | 'due' | 'late' | 'down' | 'partly' | 'stopped' | 'waiting' | 'sentBack'

const LOOK: Record<StatusKind, { cls: string; Icon: (p: { size?: number }) => React.ReactNode }> = {
  ok: { cls: 'sc-ok', Icon: ICheckCircle },
  due: { cls: 'sc-due', Icon: IClock },
  late: { cls: 'sc-late', Icon: IClock },
  down: { cls: 'sc-down', Icon: IXCircle },
  partly: { cls: 'sc-due', Icon: IXCircle },
  stopped: { cls: 'sc-stopped', Icon: IStop },
  waiting: { cls: 'sc-waiting', Icon: IHourglass },
  sentBack: { cls: 'sc-due', Icon: IUndo },
}

export function StatusChip({ kind, text, big }: { kind: StatusKind; text: string; big?: boolean }) {
  const { cls, Icon } = LOOK[kind]
  return <span className={`status-chip ${cls} ${big ? 'sc-big' : ''}`}><Icon size={big ? 18 : 13} />{text}</span>
}

/** Machine status from the register ('running' | 'limited' | 'down' | 'stopped') plus late / due work. */
export function machineStatus(status: string, late: boolean, dueDays: number | null, words: {
  ok: string; late: string; down: string; partly: string; stopped: string; due: (d: number) => string
}): [StatusKind, string] {
  if (status === 'stopped') return ['stopped', words.stopped]
  if (status === 'down') return ['down', words.down]
  if (late) return ['late', words.late]
  if (status === 'limited') return ['partly', words.partly]
  if (dueDays !== null && dueDays <= 7) return ['due', words.due(dueDays)]
  return ['ok', words.ok]
}

export const DESK_WORDS = {
  ok: 'OK', late: 'Late', down: 'Not working', partly: 'Limited use', stopped: 'Stopped (do not use)',
  due: (d: number) => (d <= 0 ? 'Due today' : d === 1 ? 'Due in 1 day' : `Due in ${d} days`),
}
