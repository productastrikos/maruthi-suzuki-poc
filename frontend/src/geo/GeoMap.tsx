import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { complianceColor, type Workshop } from '../data/network'
import { DataBadge } from '../components'

const TILE_URL = import.meta.env.VITE_MAP_TILES as string | undefined
  || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTR = '&copy; OpenStreetMap contributors'

function popupHtml(w: Workshop) {
  const pilot = w.iot === 'pilot'
  return `<div style="font:12px Inter,system-ui,sans-serif;min-width:220px">
    <div style="font-weight:700;font-size:13px">${w.name}</div>
    <div style="color:#5d6573;margin:2px 0 8px">${w.code} · ${w.city}, ${w.state}</div>
    <table style="width:100%;border-collapse:collapse">
      <tr><td style="color:#5d6573">Maintenance compliance</td><td style="text-align:right;font-weight:700;color:${complianceColor(w.compliance)}">${w.compliance}%</td></tr>
      <tr><td style="color:#5d6573">Equipment availability</td><td style="text-align:right;font-weight:600">${w.availability}%</td></tr>
      <tr><td style="color:#5d6573">Equipment / two-post lifts</td><td style="text-align:right">${w.equipment} / ${w.lifts}</td></tr>
      <tr><td style="color:#5d6573">Overdue · under repair</td><td style="text-align:right">${w.overdue} · ${w.underRepair}</td></tr>
    </table>
    ${pilot ? '<div style="margin-top:8px;color:#3b6fe0;font-weight:700">Pilot workshop</div>' : ''}
    <div style="margin-top:8px;display:flex;gap:10px">
      <a href="#/dealer/${w.dealerId}">Dealer view →</a>${pilot ? '<a href="#/equipment">Equipment register →</a>' : ''}
    </div></div>`
}

export default function GeoMap({ workshops, height = 520, focusKey }: { workshops: Workshop[]; height?: number; focusKey: string }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!el.current || map.current) return
    map.current = L.map(el.current, { zoomControl: true, scrollWheelZoom: true, attributionControl: true })
      .setView([22.5, 80.5], 5)
    L.tileLayer(TILE_URL, { attribution: TILE_ATTR, maxZoom: 18 }).addTo(map.current)
    layer.current = L.layerGroup().addTo(map.current)
    return () => { map.current?.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const m = map.current
    const lg = layer.current
    if (!m || !lg) return
    lg.clearLayers()
    const sorted = [...workshops].sort((a, b) => (a.iot === 'pilot' ? 1 : 0) - (b.iot === 'pilot' ? 1 : 0))
    for (const w of sorted) {
      const live = w.iot === 'pilot'
      const mk = L.circleMarker([w.lat, w.lon], {
        radius: live ? 11 : 5 + Math.min(5, w.equipment / 14),
        color: live ? '#3b6fe0' : '#ffffff', weight: live ? 3 : 1.2,
        fillColor: complianceColor(w.compliance), fillOpacity: 0.9,
      }).bindPopup(popupHtml(w))
      if (live) mk.bindTooltip('Pilot workshop', { permanent: true, direction: 'right', offset: [10, 0], className: 'pilot-tip' })
      lg.addLayer(mk)
    }
    if (workshops.length) {
      const b = L.latLngBounds(workshops.map((w) => [w.lat, w.lon] as [number, number]))
      m.fitBounds(b.pad(workshops.length > 40 ? 0.04 : 0.25), { maxZoom: 12 })
    }
    setTimeout(() => m.invalidateSize(), 50)
  }, [workshops, focusKey])

  return (
    <div className="map-wrap">
      <div ref={el} style={{ height, width: '100%', borderRadius: '0 0 12px 12px' }} />
      <DataBadge label="Demo network" />
    </div>
  )
}
