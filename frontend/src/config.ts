// All backend URLs come from the build environment (.env / .env.production) – never hardcoded.
export const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/+$/, '')
export const SOCKET_URL = ((import.meta.env.VITE_SOCKET_URL as string | undefined) || API_BASE).replace(/\/+$/, '')

/** Prefix an API path ("/api/v1/...") with the configured backend origin. */
export const apiUrl = (path: string) => (/^https?:\/\//.test(path) ? path : `${API_BASE}${path}`)
