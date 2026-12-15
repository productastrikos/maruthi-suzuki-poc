import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl } from './config'

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Any = any

export async function getJSON<T = Any>(url: string): Promise<T> {
  const r = await fetch(apiUrl(url))
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.json()
}

async function failure(r: Response, url: string): Promise<Error> {
  // the platform explains rejected requests in `detail` (e.g. "Attach the invoice for the Rs 1,000 spent")
  try {
    const d = (await r.json())?.detail
    if (typeof d === 'string' && d) return new Error(d)
  } catch { /* not JSON */ }
  return new Error(`${r.status} ${url}`)
}

async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(apiUrl(url), { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!r.ok) throw await failure(r, url)
  return r.json()
}

export const postJSON = <T = Any>(url: string, body: unknown = {}) => send<T>('POST', url, body)
export const patchJSON = <T = Any>(url: string, body: unknown = {}) => send<T>('PATCH', url, body)
export const deleteJSON = <T = Any>(url: string) => send<T>('DELETE', url)

export function usePoll<T = Any>(url: string | null, intervalMs: number) {
  const [data, setData] = useState<T | null>(null)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const urlRef = useRef(url)
  urlRef.current = url

  const load = useCallback(async () => {
    const u = urlRef.current
    if (!u) return
    try {
      const d = await getJSON<T>(u)
      if (urlRef.current === u) {
        setData(d)
        setUpdatedAt(Date.now())
        setError(null)
      }
    } catch (e) {
      setError(String(e))
    }
  }, [])

  useEffect(() => {
    setData(null)
    if (!url) return
    load()
    const id = setInterval(load, intervalMs)
    return () => clearInterval(id)
  }, [url, intervalMs, load])

  return { data, updatedAt, error, reload: load }
}
