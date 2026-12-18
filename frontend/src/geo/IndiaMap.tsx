// GIS map of India drawn only from the official outline file (public/maps/india_official.geojson: India's boundary as per
// the Survey of India, with Jammu & Kashmir and Ladakh in full, see public/maps/README.md). Plain SVG: no tile layer,
// no world boundary data, no foreign-language labels. Zoom with the wheel or the buttons, drag to pan, click a state to
// zoom to it. If the file is missing, a region grid is shown instead.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Any } from '../api'

const MAP_URL = './maps/india_official.geojson'
export const onTimeColor = (p: number) => (p >= 90 ? '#16a34a' : p >= 75 ? '#f59e0b' : '#e11d48')

type Feature = { geometry: { type: string; coordinates: Any }; properties?: Any }
type Geo = { type: string; features: Feature[]; metadata?: Any }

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

function RegionGrid({ outlets, region, onRegion, height }: { outlets: Any[]; region?: string; onRegion?: (r: string) => void; height: number }) {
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
        <span>The map is drawn only from the official outline. Until the file is in place, outlets are shown by region. Click a region to filter.</span>
      </div>
      <div className="region-grid">
        {by.map((x) => (
          <button key={x.r} className={`region-tile r-${x.r.toLowerCase()} ${region === x.r ? 'on' : ''}`} onClick={() => onRegion?.(region === x.r ? '' : x.r)}>
            <span className="region-name">{x.r}</span><span className="region-n">{x.n} outlets</span>
            {x.onTime !== null && <span className="region-pct" style={{ color: onTimeColor(x.onTime) }}>{x.onTime}% on time</span>}
            {x.pilot && <span className="badge b-blue">PILOT</span>}
          </button>))}
      </div>
      
    </div>
  )
}

export default function IndiaMap({ outlets, onPick, picked, onRegion, region, height = 540, focus = '', focusOutlet = null }: {
  outlets: Any[]; onPick: (o: Any) => void; picked?: Any; onRegion?: (r: string) => void; region?: string; height?: number
  /** Changes whenever the filters change: the map then zooms to the outlets shown (all of India when empty). */
  focus?: string
  /** A single workshop to zoom right into. */
  focusOutlet?: Any
}) {
  const geo = useOfficialMap()
  const svgRef = useRef<SVGSVGElement>(null)
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const [layers, setLayers] = useState({ states: true, outlets: true, names: false })
  const [hover, setHover] = useState<{ x: number; y: number; text: string; sub?: string } | null>(null)
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)

  const proj = useMemo(() => {
    if (!geo) return null
    let minX = 180, maxX = -180, minY = 90, maxY = -90
    const outline = geo.features.filter((f) => f.properties?.kind !== 'state')
    for (const f of outline) for (const ring of rings(f.geometry)) for (const [x, y] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
    }
    const W = 800, kx = Math.cos(((minY + maxY) / 2) * Math.PI / 180)
    const s = W / ((maxX - minX) * kx)
    const H = (maxY - minY) * s
    const p = (x: number, y: number): [number, number] => [(x - minX) * kx * s, (maxY - y) * s]
    const path = (f: Feature) => rings(f.geometry).map((ring) => ring.map(([x, y], i) => `${i ? 'L' : 'M'}${p(x, y).map((v) => v.toFixed(1)).join(',')}`).join('') + 'Z').join('')
    const states = geo.features.filter((f) => f.properties?.kind === 'state').map((f) => {
      const pts = rings(f.geometry).flat().map(([x, y]) => p(x, y))
      const big = rings(f.geometry).reduce((a, b) => (b.length > a.length ? b : a), [] as number[][])
      const c = big.reduce((acc, [x, y]) => { const q = p(x, y); return [acc[0] + q[0] / big.length, acc[1] + q[1] / big.length] }, [0, 0])
      const bx = pts.map((q) => q[0]), by = pts.map((q) => q[1])
      return { name: f.properties?.name as string, d: path(f), c, box: [Math.min(...bx), Math.min(...by), Math.max(...bx), Math.max(...by)] }
    })
    return { W, H, p, outline: outline.map(path), states, meta: geo.metadata }
  }, [geo])

  // wheel zoom around the cursor (non-passive listener so the page does not scroll)
  useEffect(() => {
    const el = svgRef.current
    if (!el || !proj) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const pt = el.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY
      const m = el.getScreenCTM()?.inverse()
      if (!m) return
      const { x: sx, y: sy } = pt.matrixTransform(m)
      setView((v) => {
        const k = Math.min(12, Math.max(1, v.k * (e.deltaY < 0 ? 1.2 : 1 / 1.2)))
        return { k, x: sx - (sx - v.x) * (k / v.k), y: sy - (sy - v.y) * (k / v.k) }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [proj])

  // zoom to the selection: region / RO / dealer / format filters, or one workshop
  const focusId = `${focus}|${focusOutlet?.code ?? ''}|${outlets.length}`
  useEffect(() => {
    if (!proj) return
    const { W, H, p } = proj
    const pts = (focusOutlet ? [focusOutlet] : focus ? outlets : []).filter((o) => o.lat && o.lng).map((o) => p(o.lng, o.lat))
    if (!pts.length) { setView({ k: 1, x: 0, y: 0 }); return }
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1])
    const minSpan = focusOutlet || pts.length === 1 ? 40 : 70          // keep some context around a single outlet
    let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    if (x1 - x0 < minSpan) { const c = (x0 + x1) / 2; x0 = c - minSpan / 2; x1 = c + minSpan / 2 }
    if (y1 - y0 < minSpan) { const c = (y0 + y1) / 2; y0 = c - minSpan / 2; y1 = c + minSpan / 2 }
    const bw = x1 - x0, bh = y1 - y0
    const k = Math.min(12, Math.max(1, 0.8 * Math.min(W / bw, H / bh)))
    setView({ k, x: W / 2 - k * (x0 + bw / 2), y: H / 2 - k * (y0 + bh / 2) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proj, focusId])

  if (geo === undefined) return <div className="map-pending" style={{ minHeight: height }}>Loading map…</div>
  if (!proj) return <RegionGrid outlets={outlets} region={region} onRegion={onRegion} height={height} />
  const { W, H, p } = proj
  const toSvg = (cx: number, cy: number) => {
    const el = svgRef.current
    const pt = el!.createSVGPoint(); pt.x = cx; pt.y = cy
    return pt.matrixTransform(el!.getScreenCTM()!.inverse())
  }
  const zoomBy = (f: number) => setView((v) => {
    const k = Math.min(12, Math.max(1, v.k * f))
    const cx = W / 2, cy = H / 2
    return { k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) }
  })
  const fit = (box: number[]) => {
    const bw = box[2] - box[0], bh = box[3] - box[1]
    const k = Math.min(12, Math.max(1, 0.85 * Math.min(W / Math.max(bw, 1), H / Math.max(bh, 1))))
    setView({ k, x: W / 2 - k * (box[0] + bw / 2), y: H / 2 - k * (box[1] + bh / 2) })
  }
  const inState = (name: string) => outlets.filter((o) => (o.state || '').toLowerCase() === name.toLowerCase()).length
  const maxM = Math.max(...outlets.map((o) => o.machines), 1)
  const tip = (e: React.MouseEvent, text: string, sub?: string) => {
    const r = (e.currentTarget as Element).closest('.gis')!.getBoundingClientRect()
    setHover({ x: e.clientX - r.left + 12, y: e.clientY - r.top + 12, text, sub })
  }
  return (
    <div className="gis" style={{ height }}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="gis-svg" role="img" aria-label="Map of India (official outline) with outlets"
        onPointerDown={(e) => { const s = toSvg(e.clientX, e.clientY); drag.current = { x: s.x, y: s.y, vx: view.x, vy: view.y, moved: false } }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || e.buttons !== 1) return
          const s = toSvg(e.clientX, e.clientY)
          const dx = s.x - d.x, dy = s.y - d.y
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true
          setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }))
        }}
        onPointerUp={() => { setTimeout(() => { drag.current = null }, 0) }}
        onMouseLeave={() => setHover(null)}>
        <defs>
          <filter id="gis-shadow" x="-5%" y="-5%" width="110%" height="110%"><feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#0f2350" floodOpacity=".18" /></filter>
        </defs>
        <g className="gis-zoom" transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {proj.outline.map((d, i) => <path key={`o${i}`} d={d} className="gis-land" filter="url(#gis-shadow)" vectorEffect="non-scaling-stroke" />)}
          {layers.states && proj.states.map((s) => (
            <path key={s.name} d={s.d} className="gis-state" vectorEffect="non-scaling-stroke"
              onMouseMove={(e) => tip(e, s.name, `${inState(s.name)} outlets`)} onMouseLeave={() => setHover(null)}
              onClick={() => { if (!drag.current?.moved) fit(s.box) }} />))}
          {proj.outline.map((d, i) => <path key={`b${i}`} d={d} className="gis-border" vectorEffect="non-scaling-stroke" />)}
          {layers.names && proj.states.map((s) => (
            <text key={`t${s.name}`} x={s.c[0]} y={s.c[1]} className="gis-label" style={{ fontSize: 9 / view.k }}>{s.name}</text>))}
          {layers.outlets && [...outlets].sort((a, b) => Number(a.pilot) - Number(b.pilot)).map((o) => {
            const [x, y] = p(o.lng, o.lat)
            const r = (o.pilot ? 7 : 2.6 + 3.6 * Math.sqrt(o.machines / maxM)) / Math.sqrt(view.k)
            return (
              <g key={o.code} className="gis-dot" onClick={(e) => { e.stopPropagation(); if (!drag.current?.moved) onPick(o) }}
                onMouseMove={(e) => tip(e, o.name, `${o.format_name ?? ''} · ${o.on_time_pct}% on time · ${o.machines} machines`)} onMouseLeave={() => setHover(null)}>
                <circle cx={x} cy={y} r={r + 1.2 / Math.sqrt(view.k)} fill="#fff" />
                <circle cx={x} cy={y} r={r} fill={onTimeColor(o.on_time_pct)} stroke={o.pilot ? '#1e4fb8' : picked?.code === o.code ? '#0f172a' : 'none'}
                  strokeWidth={(o.pilot ? 2.6 : 1.6) / Math.sqrt(view.k)} />
              </g>)
          })}
        </g>
      </svg>
      <div className="gis-tools">
        <button onClick={() => zoomBy(1.4)} aria-label="Zoom in">+</button>
        <button onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out">−</button>
        <button onClick={() => setView({ k: 1, x: 0, y: 0 })} aria-label="Show all of India" title="Show all of India">⌂</button>
      </div>
      <div className="gis-layers">
        <b>Layers</b>
        {([['states', 'States & UTs'], ['outlets', 'Outlets'], ['names', 'State names']] as [keyof typeof layers, string][]).map(([k, l]) => (
          <label key={k}><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} /> {l}</label>))}
      </div>
      
      {hover && <div className="gis-tip" style={{ left: hover.x, top: hover.y }}><b>{hover.text}</b>{hover.sub && <span>{hover.sub}</span>}</div>}
      <div className="gis-source" title={proj.meta?.note}>Boundary: official outline of India (Survey of India, via DataMeet) · simplified for display</div>
    </div>
  )
}
