import { createContext } from 'react'
import type { Any } from './api'

/** Counts for the sidebar badges and page headers: dues, alerts, open work, documents (polled once in App). */
export const FlowCtx = createContext<Any>(null)

/** Call after anything that changes dues, alerts, completions or documents so the sidebar counts refresh at once. */
export const notifyChanged = () => window.dispatchEvent(new Event('iems:changed'))
