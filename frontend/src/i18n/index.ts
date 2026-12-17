// Shop-floor text in the worker's own language. English is complete; Hindi and Kannada fall back to English
// for any key they do not have yet. The language switch on every shop-floor screen comes with the phone layout.
import en, { type Key } from './en'
import hi from './hi'
import kn from './kn'

export type Lang = 'en' | 'hi' | 'kn'
export type { Key }

const PACKS: Record<Lang, Partial<Record<Key, string>>> = { en, hi, kn }
const STORE = 'iems.lang'

export function getLang(): Lang {
  try {
    const v = localStorage.getItem(STORE) as Lang | null
    if (v && v in PACKS) return v
  } catch { /* storage blocked */ }
  return 'en'
}

export function setLang(l: Lang) {
  try { localStorage.setItem(STORE, l) } catch { /* storage blocked */ }
}

/** Text for a key in the current language, with {name} placeholders filled from vars. */
export function t(key: Key, vars?: Record<string, string | number>): string {
  const s = PACKS[getLang()][key] ?? en[key]
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : s
}

/** Job names from the maintenance plan, in shop-floor words: "calibration" always says what it means. */
export function plainTask(task: string): string {
  return task.replace(/calibration(?!\s*\(accuracy check\))/i, (m) => `${m} (${t('word.accuracyCheck')})`)
}

/** "Due today", "Due in 3 days", "Late by 2 days": always the number of days, never "due soon" or "overdue". */
export function dueWords(daysLeft: number): string {
  if (daysLeft < 0) return daysLeft === -1 ? t('late.byDay') : t('late.byDays', { n: -daysLeft })
  if (daysLeft === 0) return t('due.today')
  return daysLeft === 1 ? t('due.inDay') : t('due.inDays', { n: daysLeft })
}
