// GIS map of India drawn only from the official outline file (public/maps/india_official.geojson: India's boundary as per
// the Survey of India, with Jammu & Kashmir and Ladakh in full, see public/maps/README.md). Plain SVG: no tile layer,
// no world boundary data, no foreign-language labels. Zoom with the wheel or the buttons, drag to pan, click a state to
// zoom to it. If the file is missing, a region grid is shown instead.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Any } from '../api'

const MAP_URL = '/maps/india_official.geojson'
/** Deepest zoom: far enough that outlets a street apart in one city show as separate dots. */
const MAXK = 64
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
  const [listing, setListing] = useState<Any[] | null>(null)      // a bubble that cannot be split further: its outlets as a list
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
        const k = Math.min(MAXK, Math.max(1, v.k * (e.deltaY < 0 ? 1.2 : 1 / 1.2)))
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
    const minSpan = focusOutlet || pts.length === 1 ? 30 : 24          // keep some context around a single outlet
    let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    if (x1 - x0 < minSpan) { const c = (x0 + x1) / 2; x0 = c - minSpan / 2; x1 = c + minSpan / 2 }
    if (y1 - y0 < minSpan) { const c = (y0 + y1) / 2; y0 = c - minSpan / 2; y1 = c + minSpan / 2 }
    const bw = x1 - x0, bh = y1 - y0
    const k = Math.min(MAXK, Math.max(1, 0.8 * Math.min(W / bw, H / bh)))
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
    const k = Math.min(MAXK, Math.max(1, v.k * f))
    const cx = W / 2, cy = H / 2
    return { k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) }
  })
  const fit = (box: number[]) => {
    const bw = box[2] - box[0], bh = box[3] - box[1]
    const k = Math.min(MAXK, Math.max(1, 0.85 * Math.min(W / Math.max(bw, 0.2), H / Math.max(bh, 0.2))))
    setView({ k, x: W / 2 - k * (box[0] + bw / 2), y: H / 2 - k * (box[1] + bh / 2) })
  }
  const inState = (name: string) => outlets.filter((o) => (o.state || '').toLowerCase() === name.toLowerCase()).length
  const maxM = Math.max(...outlets.map((o) => o.machines), 1)
  // outlets with no usable location (e.g. a master upload without coordinates) are listed under the map instead of drawn off it
  const located = outlets.filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lng) && o.lat >= 6 && o.lat <= 38 && o.lng >= 68 && o.lng <= 98)
  const unlocated = outlets.length - located.length
  // outlets closer than a dot's width at this zoom are drawn as one numbered bubble, so none hides under another; the pilot
  // outlet and the one picked are always drawn on their own
  const clusters = (() => {
    const R = 13 / view.k
    const out: { x: number; y: number; members: Any[] }[] = []
    const solo: Any[] = []
    for (const o of [...located].sort((a, b) => b.machines - a.machines)) {
      if (o.pilot || picked?.code === o.code || focusOutlet?.code === o.code) { solo.push(o); continue }
      const [x, y] = p(o.lng, o.lat)
      const c = out.find((q) => Math.hypot(q.x - x, q.y - y) < R)
      if (c) c.members.push(o)
      else out.push({ x, y, members: [o] })
    }
    return { groups: out, solo }
  })()
  const zoomTo = (members: Any[]) => {
    if (view.k >= MAXK * 0.98) { setListing(members); return }       // already as close as it goes: pick from a list
    const pts = members.map((o) => p(o.lng, o.lat))
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1])
    const pad = 0.3
    fit([Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad])
  }
  // dots keep the same size on screen at every zoom (like a web map), so zooming in separates outlets instead of growing them
  const px = 1 / view.k
  const dot = (o: Any) => {
    const [x, y] = p(o.lng, o.lat)
    const r = (o.pilot ? 7 : 2.8 + 3.6 * Math.sqrt(o.machines / maxM)) * px
    return (
      <g key={o.code} className="gis-dot" onClick={(e) => { e.stopPropagation(); if (!drag.current?.moved) onPick(o) }}
        onMouseMove={(e) => tip(e, o.name, `${o.format_name ?? ''} · ${o.on_time_pct}% on time · ${o.machines} machines`)} onMouseLeave={() => setHover(null)}>
        <circle cx={x} cy={y} r={r + 1.2 * px} fill="#fff" />
        <circle cx={x} cy={y} r={r} fill={onTimeColor(o.on_time_pct)} stroke={o.pilot ? '#1e4fb8' : picked?.code === o.code ? '#0f172a' : 'none'}
          strokeWidth={(o.pilot ? 2.6 : 1.6) * px} />
      </g>)
  }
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
          {layers.outlets && clusters.groups.map((c) => {
            if (c.members.length === 1) return dot(c.members[0])
            const m = c.members.reduce((s, o) => s + (o.machines || 1), 0)
            const pct = Math.round(c.members.reduce((s, o) => s + o.on_time_pct * (o.machines || 1), 0) / m)
            const r = (7 + Math.min(5, Math.sqrt(c.members.length) * 1.4)) * px
            return (
              <g key={`c-${c.members[0].code}`} className="gis-dot gis-cluster" onClick={(e) => { e.stopPropagation(); if (!drag.current?.moved) zoomTo(c.members) }}
                onMouseMove={(e) => tip(e, `${c.members.length} outlets here`, `${pct}% on time (by machines) · click to zoom in`)} onMouseLeave={() => setHover(null)}>
                <circle cx={c.x} cy={c.y} r={r + 1.6 * px} fill="#fff" />
                <circle cx={c.x} cy={c.y} r={r} fill={onTimeColor(pct)} />
                <text x={c.x} y={c.y} className="gis-cluster-n" style={{ fontSize: 9.5 * px }}>{c.members.length}</text>
              </g>)
          })}
          {layers.outlets && clusters.solo.map(dot)}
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
      {listing && (
        <div className="gis-list">
          <div className="gis-list-head"><b>{listing.length} outlets at this spot</b><button onClick={() => setListing(null)} aria-label="Close">✕</button></div>
          {listing.map((o) => (
            <button key={o.code} onClick={() => { onPick(o); setListing(null) }}>
              <i style={{ background: onTimeColor(o.on_time_pct) }} /><span>{o.name}</span><b>{o.on_time_pct}%</b></button>))}
        </div>)}
      {unlocated > 0 && <div className="gis-unlocated">{unlocated} outlet{unlocated > 1 ? 's' : ''} without a location in the master list (not on the map)</div>}
      <div className="gis-source" title={proj.meta?.note}>Boundary: official outline of India (Survey of India, via DataMeet) · simplified for display</div>
    </div>
  )
}
