// India map drawn only from the official outline file the team supplies (Survey of India), as plain SVG.
// No tile layer, no world boundary data, no foreign-language labels. Until /maps/india_official.geojson exists the map
// shows a neutral "file pending" panel with a clickable region grid instead (see public/maps/README.md).
import { useEffect, useMemo, useState } from 'react'
import type { Any } from '../api'
import { DataBadge } from '../components'

const MAP_URL = './maps/india_official.geojson'
export const onTimeColor = (p: number) => (p >= 90 ? '#17a05d' : p >= 75 ? '#e08a00' : '#e0453a')

type Geo = { type: string; features: { geometry: { type: string; coordinates: Any }; properties?: Any }[] }

function useOfficialMap() {
  const [geo, setGeo] = useState<Geo | null | undefined>(undefined)
  useEffect(() => {
    let off = false
    fetch(MAP_URL, { cache: 'no-cache' }).then(async (r) => {
      const type = r.headers.get('content-type') || ''
      if (!r.ok || type.includes('text/html')) throw new Error('missing')
      const j = await r.json()
      if (!off) setGeo(j?.features ? j : null)
    }).catch(() => { if (!off) setGeo(null) })
    return () => { off = true }
  }, [])
  return geo
}

function rings(g: { type: string; coordinates: Any }): number[][][] {
  if (g.type === 'Polygon') return g.coordinates
  if (g.type === 'MultiPolygon') return g.coordinates.flat()
  return []
}

export default function IndiaMap({ outlets, onPick, picked, onRegion, region, height = 520 }: {
  outlets: Any[]; onPick: (o: Any) => void; picked?: Any; onRegion?: (r: string) => void; region?: string; height?: number
}) {
  const geo = useOfficialMap()
  const proj = useMemo(() => {
    if (!geo) return null
    let minX = 180, maxX = -180, minY = 90, maxY = -90
    for (const f of geo.features) for (const ring of rings(f.geometry)) for (const [x, y] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
    }
    const W = 800, k = Math.cos(((minY + maxY) / 2) * Math.PI / 180)
    const sx = W / ((maxX - minX) * k)
    const H = (maxY - minY) * sx
    const p = (x: number, y: number) => [(x - minX) * k * sx, (maxY - y) * sx]
    const paths = geo.features.map((f) => rings(f.geometry).map((ring) => ring.map(([x, y], i) => `${i ? 'L' : 'M'}${p(x, y).map((v) => v.toFixed(1)).join(',')}`).join('') + 'Z').join(''))
    return { W, H, p, paths }
  }, [geo])

  if (geo === undefined) return <div className="map-pending" style={{ minHeight: height }}>Loading map…</div>
  if (!proj) {
    const regions = ['North', 'West', 'Central', 'East', 'South']
    const by = regions.map((r) => {
      const os = outlets.filter((o) => o.region === r)
      const m = os.reduce((s, o) => s + o.machines, 0) || 1
      return { r, n: os.length, onTime: os.length ? Math.round(os.reduce((s, o) => s + o.on_time_pct * o.machines, 0) / m) : null, pilot: os.some((o) => o.pilot) }
    })
    return (
      <div className="map-pending" style={{ minHeight: height }}>
        <div className="map-pending-note">
          <b>Official India map file pending (Survey of India outline)</b>
          <span>The map is drawn only from the official outline the team supplies. Until then, outlets are shown by region. Click a region to filter.</span>
        </div>
        <div className="region-grid">
          {by.map((x) => (
            <button key={x.r} className={`region-tile r-${x.r.toLowerCase()} ${region === x.r ? 'on' : ''}`} onClick={() => onRegion?.(region === x.r ? '' : x.r)}>
              <span className="region-name">{x.r}</span>
              <span className="region-n">{x.n} outlets</span>
              {x.onTime !== null && <span className="region-pct" style={{ color: onTimeColor(x.onTime) }}>{x.onTime}% on time</span>}
              {x.pilot && <span className="badge b-blue">PILOT</span>}
            </button>))}
        </div>
        <DataBadge label="Demo network" />
      </div>
    )
  }
  const { W, H, p, paths } = proj
  const maxM = Math.max(...outlets.map((o) => o.machines), 1)
  return (
    <div className="map-wrap" style={{ height }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="india-svg" role="img" aria-label="Outlets on the map of India (official outline)">
        {paths.map((d, i) => <path key={i} d={d} className="india-state" />)}
        {[...outlets].sort((a, b) => Number(a.pilot) - Number(b.pilot)).map((o) => {
          const [x, y] = p(o.lng, o.lat)
          const r = o.pilot ? 9 : 3 + 5 * Math.sqrt(o.machines / maxM)
          return (
            <g key={o.code} onClick={() => onPick(o)} className="india-dot" role="button" aria-label={`${o.name}: ${o.on_time_pct}% on time`}>
              <circle cx={x} cy={y} r={r + 2} fill="#fff" />
              <circle cx={x} cy={y} r={r} fill={onTimeColor(o.on_time_pct)} stroke={o.pilot ? '#3b6fe0' : picked?.code === o.code ? '#1b1e24' : 'none'} strokeWidth={o.pilot ? 3 : 2} />
            </g>)
        })}
      </svg>
      <DataBadge label="Demo network" />
    </div>
  )
}
