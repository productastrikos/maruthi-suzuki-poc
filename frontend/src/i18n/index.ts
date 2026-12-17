// Shop-floor text in the worker's own language. English is complete; Hindi and Kannada fall back to English for any key
// they do not have yet. The choice is remembered per user (on the server and in this browser).
import { useSyncExternalStore } from 'react'
import en, { type Key } from './en'
import hi from './hi'
import kn from './kn'

export type Lang = 'en' | 'hi' | 'kn'
export type { Key }
export const LANGS: [Lang, string][] = [['en', 'EN'], ['hi', 'हिं'], ['kn', 'ಕನ್ನಡ']]

const PACKS: Record<Lang, Partial<Record<Key, string>>> = { en, hi, kn }
let current: Lang = 'en'
const subs = new Set<() => void>()

function storeKey(userId?: string) { return `iems.lang.${userId || 'guest'}` }

export function initLang(userId?: string, fallback?: string) {
  let v: string | null = null
  try { v = localStorage.getItem(storeKey(userId)) } catch { /* storage blocked */ }
  const l = (v || fallback || 'en') as Lang
  current = l in PACKS ? l : 'en'
  subs.forEach((f) => f())
}

export function getLang(): Lang { return current }

export function setLang(l: Lang, userId?: string) {
  current = l
  try { localStorage.setItem(storeKey(userId), l) } catch { /* storage blocked */ }
  subs.forEach((f) => f())
}

/** Re-render when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => current)
}

/** Text for a key in the current language, with {name} placeholders filled from vars. */
export function t(key: Key, vars?: Record<string, string | number>): string {
  const s = PACKS[current][key] ?? en[key]
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : s
}

/** "Due today", "Due in 3 days", "Late by 2 days": always the number of days. */
export function dueWords(daysLeft: number): string {
  if (daysLeft < 0) return daysLeft === -1 ? t('st.late1') : t('st.lateBy', { n: -daysLeft })
  if (daysLeft === 0) return t('st.dueToday')
  return daysLeft === 1 ? t('st.dueIn1') : t('st.dueIn', { n: daysLeft })
}

/** Job names from the maintenance plan in shop-floor words: "calibration" always says what it means. */
export function plainTask(task: string): string {
  return task.replace(/calibration(?!\s*\(accuracy check\))/i, (m) => `${m} (accuracy check)`)
}
