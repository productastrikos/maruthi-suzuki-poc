import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl } from './config'

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Any = any

export async function getJSON<T = Any>(url: string): Promise<T> {
  const r = await fetch(apiUrl(url))
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.json()
}

export async function postJSON<T = Any>(url: string, body: unknown = {}): Promise<T> {
  const r = await fetch(apiUrl(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.json()
}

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
