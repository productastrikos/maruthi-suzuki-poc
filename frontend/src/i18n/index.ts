import { useSyncExternalStore } from 'react'
import en, { type Key } from './en'
import hi from './hi'
import { workshopHindi } from './workshop'

export type Lang = 'en' | 'hi'
export type { Key }
export const LANGS: [Lang, string][] = [['en', 'English'], ['hi', 'हिन्दी']]

const PACKS: Record<Lang, Partial<Record<Key, string>>> = { en, hi }
let current: Lang = 'en'
const subs = new Set<() => void>()

function storeKey(userId?: string) { return `iems.lang.${userId || 'guest'}` }

export function initLang(userId?: string, fallback?: string) {
  let v: string | null = null
  try { v = localStorage.getItem(storeKey(userId)) } catch { /* storage blocked */ }
  const l = (v || fallback || 'en') as Lang
  current = l === 'hi' || l === 'en' ? l : 'en'
  subs.forEach((f) => f())
}

export function showDashboardEnglish() {
  current = 'en'
  subs.forEach((f) => f())
}

export function getLang(): Lang { return current }

/** Locale for dates and numbers in the current language. */
export function locale(): string { return { en: 'en-IN', hi: 'hi-IN' }[current] }

export function setLang(l: Lang, userId?: string) {
  current = l
  try { localStorage.setItem(storeKey(userId), l); localStorage.setItem(storeKey(), l) } catch { /* storage blocked */ }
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

/** Text for a key sent by the server (task.*, chk.*, issue.*, bay.*, role.*); the English fallback when the key is unknown. */
export function tk(key: string | null | undefined, fallback = ''): string {
  return key && Object.prototype.hasOwnProperty.call(en, key) ? t(key as Key) : tEnglish(fallback)
}

export function approvalAge(hours: number) {
  if (hours < 1) return current === 'hi' ? 'एक घंटे से कम समय से मंज़ूरी बाकी है' : 'Pending for less than an hour'
  if (hours < 24) return t('ap.waiting', { h: Math.floor(hours) })
  const days = Math.floor(hours / 24)
  return current === 'hi' ? days + ' दिन से मंज़ूरी बाकी है' : 'Pending for ' + days + (days === 1 ? ' day' : ' days')
}

let reverse: Map<string, Key> | null = null
/** A stored English text (problem, checklist line, job name) in the current language when it is a known phrase. */
export function tEnglish(text: string | null | undefined): string {
  if (!text) return ''
  if (current === 'hi' && text.endsWith(' – repaired')) return tEnglish(text.slice(0, -' – repaired'.length)) + ' · मरम्मत पूरी हुई'
  if (!reverse) {
    reverse = new Map<string, Key>([
      ['Wrong machine', 'why.wrongMachine'], ['Cost looks wrong', 'why.cost'],
      ['Machine tested after the work', 'chk.testRun'],
      ['Machine tested after the repair', 'chk.repairTest'],
    ])
    for (const [k, v] of Object.entries(en)) if (/^(issue|chk|task|bay|why)\./.test(k) && !reverse.has(v)) reverse.set(v, k as Key)
  }
  const k = reverse.get(text.trim())
  if (k) return t(k)
  return current === 'hi' ? workshopHindi(text) : text
}

/** "Due today", "Due in 3 days", "Late by 2 days": always the number of days. */
export function dueWords(daysLeft: number): string {
  if (daysLeft < 0) return daysLeft === -1 ? t('st.late1') : t('st.lateBy', { n: -daysLeft })
  if (daysLeft === 0) return t('st.dueToday')
  return daysLeft === 1 ? t('st.dueIn1') : t('st.dueIn', { n: daysLeft })
}

export const plainTask = tEnglish

export function localDateTime(ts: number) {
  return new Date(ts * 1000).toLocaleString(locale(), {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}
