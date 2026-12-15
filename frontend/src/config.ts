// All backend URLs come from the build environment (.env / .env.production) – never hardcoded.
export const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/+$/, '')
export const SOCKET_URL = ((import.meta.env.VITE_SOCKET_URL as string | undefined) || API_BASE).replace(/\/+$/, '')

/** Prefix an API path ("/api/v1/...") with the configured backend origin. */
export const apiUrl = (path: string) => (/^https?:\/\//.test(path) ? path : `${API_BASE}${path}`)

/**
 * Two-post lift drill-down, lift sensor alerts and other IoT (sensor) views. IoT monitoring is proposed for a later
 * phase, so these screens are hidden for now; set VITE_SHOW_IOT=1 at build time to bring them back.
 */
export const SHOW_IOT = (import.meta.env.VITE_SHOW_IOT as string | undefined) === '1'
