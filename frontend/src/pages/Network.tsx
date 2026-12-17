import { useMemo, useState } from 'react'
import { DataBadge, KpiCard } from '../components'
import { complianceColor, DEALERS, PILOT_DEALER_ID, REGIONS, ROS, RO_BY_ID, summarise, WORKSHOPS, type Region } from '../data/network'
import GeoMap from '../geo/GeoMap'
import { IActivity, IAlert, IGauge, ILift, IWrench, IGrid } from '../icons'
import { num } from '../format'

const BANDS = [
  { id: '', label: 'All' }, { id: 'good', label: '≥ 90% (on track)' }, { id: 'watch', label: '75–89% (watch)' }, { id: 'risk', label: '< 75% (at risk)' },
]

export default function Network({ initialRegion, initialDealer, roleLabel }: { initialRegion?: string; initialDealer?: string; roleLabel: string }) {
  const [region, setRegion] = useState<string>(initialRegion || '')
  const [ro, setRo] = useState('')
  const [dealer, setDealer] = useState<string>(initialDealer || '')
  const [band, setBand] = useState('')
  const [iot, setIot] = useState('')
  const lockedRegion = roleLabel === 'ro'

  const rows = useMemo(() => WORKSHOPS.filter((w) =>
    (!region || w.region === region) && (!ro || w.ro === ro) && (!dealer || w.dealerId === dealer) &&
    (!band || (band === 'good' ? w.compliance >= 90 : band === 'watch' ? w.compliance >= 75 && w.compliance < 90 : w.compliance < 75)) &&
    (!iot || w.iot === 'pilot')), [region, ro, dealer, band, iot])
  const s = summarise(rows)
  const roOptions = ROS.filter((r) => !region || r.region === region)
  const dealerOptions = DEALERS.filter((d) => (!region || d.region === region) && (!ro || d.ro === ro))

  // breakdown: by region (national) or by RO (inside a region)
  const groupKey = region ? 'ro' : 'region'
  const groups = (region ? ROS.filter((r) => r.region === region).map((r) => r.id) : REGIONS).map((g) => {
    const ws = rows.filter((w) => (groupKey === 'ro' ? w.ro === g : w.region === g))
    return { id: g, label: groupKey === 'ro' ? RO_BY_ID[g].name : g, ...summarise(ws) }
  }).filter((g) => g.workshops > 0)

  const dealerRows = Object.values(rows.reduce((acc: Record<string, typeof rows>, w) => {
    (acc[w.dealerId] ||= []).push(w)
    return acc
  }, {})).map((ws) => ({ d: DEALERS.find((x) => x.id === ws[0].dealerId)!, ws, ...summarise(ws) }))
    .sort((a, b) => (a.d.id === PILOT_DEALER_ID ? -1 : b.d.id === PILOT_DEALER_ID ? 1 : a.compliance - b.compliance))

  const title = dealer ? `${DEALERS.find((d) => d.id === dealer)?.name}` : region ? `${region} Region` : 'All India'
  const reset = () => { if (!lockedRegion) setRegion(''); setRo(''); setDealer(''); setBand(''); setIot('') }

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Dealer Network · {title}</h2>
          <div className="sub">Equipment maintenance across dealer workshops · click a marker for details · filter by region, RO, dealer or compliance</div>
        </div>
        <DataBadge label="Demo network: illustrative data" />
        <span className="pill-count">{s.workshops} WORKSHOPS · {s.dealers} {s.dealers === 1 ? "DEALER" : "DEALERS"}</span>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="filters">
          <div className="field"><label>Region</label>
            <select value={region} disabled={lockedRegion} onChange={(e) => { setRegion(e.target.value); setRo(''); setDealer('') }}>
              <option value="">All regions</option>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></div>
          <div className="field"><label>Regional office</label>
            <select value={ro} onChange={(e) => { setRo(e.target.value); setDealer('') }}>
              <option value="">All ROs</option>{roOptions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
          <div className="field" style={{ minWidth: 230 }}><label>Dealer</label>
            <select value={dealer} onChange={(e) => setDealer(e.target.value)}>
              <option value="">All dealers</option>{dealerOptions.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.city}</option>)}</select></div>
          <div className="field"><label>Maintenance compliance</label>
            <select value={band} onChange={(e) => setBand(e.target.value)}>{BANDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>
          <div className="field"><label>Pilot</label>
            <select value={iot} onChange={(e) => setIot(e.target.value)}><option value="">All workshops</option><option value="pilot">Pilot workshop only</option></select></div>
          <button className="btn" onClick={reset} style={{ marginLeft: 'auto' }}>Reset filters</button>
        </div>
      </div>

      <div className="grid kpis">
        <KpiCard icon={<IGrid />} title="Workshops" value={num(s.workshops)} subs={[{ lbl: 'Dealers', val: s.dealers }, { lbl: 'Below 75%', val: s.below75 }]}
          status={{ text: 'IN SELECTION', tone: 'muted' }} />
        <KpiCard icon={<ILift />} title="Equipment Registered" value={num(s.equipment)} subs={[{ lbl: 'Two-post lifts', val: num(s.lifts) }]}
          status={{ text: 'FROM MASTER LIST', tone: 'muted' }} />
        <KpiCard icon={<IActivity />} title="Maintenance Compliance" value={s.compliance} unit="%"
          subs={[{ lbl: 'Done on time', val: 'last 90 d' }]}
          status={s.compliance >= 90 ? { text: 'ON TRACK', tone: 'good' } : s.compliance >= 75 ? { text: 'WATCH', tone: 'warn' } : { text: 'AT RISK', tone: 'bad' }} />
        <KpiCard icon={<IGauge />} title="Equipment Availability" value={s.availability} unit="%"
          subs={[{ lbl: 'Under repair', val: s.underRepair }]} status={{ text: 'TODAY', tone: 'muted' }} />
        <KpiCard icon={<IAlert />} title="Overdue Maintenance" value={num(s.overdue)}
          subs={[{ lbl: 'Due in 7 days', val: num(s.dueSoon) }]} status={s.overdue ? { text: 'FOLLOW UP', tone: 'warn' } : { text: 'NONE', tone: 'good' }} />
        <KpiCard icon={<IWrench />} title="Under Repair" value={num(s.underRepair)}
          subs={[{ lbl: 'Workshops affected', val: rows.filter((w) => w.underRepair).length }]} status={s.underRepair ? { text: 'BEING REPAIRED', tone: 'muted' } : { text: 'NONE', tone: 'good' }} />
      </div>

      <div className="grid row-main">
        <div className="card">
          <div className="card-head" style={{ paddingBottom: 10 }}>
            <div><div className="card-title">India map · dealer workshops</div><div className="card-sub">Marker colour = maintenance compliance · size = equipment count · blue ring = pilot workshop</div></div>
            <div className="map-legend">
              <span><i style={{ background: '#17a05d' }} />≥ 90%</span><span><i style={{ background: '#e08a00' }} />75–89%</span>
              <span><i style={{ background: '#e0453a' }} />&lt; 75%</span><span><i style={{ background: '#fff', border: '3px solid #3b6fe0' }} />Pilot workshop</span>
            </div>
          </div>
          <GeoMap workshops={rows} height={560} focusKey={`${region}|${ro}|${dealer}|${band}|${iot}`} />
        </div>
        <div className="grid">
          <div className="card">
            <div className="card-head"><div><div className="card-title">Compliance by {groupKey === 'ro' ? 'regional office' : 'region'}</div><div className="card-sub">Weighted by equipment count</div></div><DataBadge /></div>
            <div style={{ padding: '10px 0 12px' }}>
              {groups.map((g) => (
                <div className="bar-row" key={g.id}>
                  <span>{g.label} <span className="card-sub">({g.workshops})</span></span>
                  <span className="bar-track"><i style={{ width: `${g.compliance}%`, background: complianceColor(g.compliance) }} /></span>
                  <b style={{ textAlign: 'right' }}>{g.compliance}%</b>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="card-head"><div><div className="card-title">Workshops needing attention</div><div className="card-sub">Lowest compliance in the selection</div></div><DataBadge /></div>
            <div className="list" style={{ marginTop: 6 }}>
              {[...rows].sort((a, b) => a.compliance - b.compliance).slice(0, 6).map((w) => (
                <div className="list-item" key={w.id}>
                  <div className="li-main">
                    <div className="li-title">{w.name}</div>
                    <div className="li-detail">{w.city} · {w.overdue} overdue · {w.underRepair} under repair</div>
                  </div>
                  <b style={{ color: complianceColor(w.compliance) }}>{w.compliance}%</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head"><div><div className="card-title">Dealers in selection</div><div className="card-sub">Click a dealer to open its view</div></div><DataBadge /></div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Dealer</th><th>Region / RO</th><th className="num">Workshops</th><th className="num">Equipment</th><th className="num">Two-post lifts</th><th>Compliance</th><th className="num">Availability</th><th className="num">Overdue</th><th className="num">Under repair</th><th>Pilot</th></tr></thead>
            <tbody>
              {dealerRows.slice(0, 14).map((r) => (
                <tr key={r.d.id} className="click" onClick={() => { window.location.hash = `#/dealer/${r.d.id}` }}>
                  <td><b>{r.d.name}</b><div className="card-sub">{r.d.city}</div></td>
                  <td>{r.d.region} · {RO_BY_ID[r.d.ro].name}</td>
                  <td className="num">{r.workshops}</td><td className="num">{num(r.equipment)}</td><td className="num">{r.lifts}</td>
                  <td style={{ minWidth: 160 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="bar-track" style={{ flex: 1 }}><i style={{ width: `${r.compliance}%`, background: complianceColor(r.compliance) }} /></span>
                    <b style={{ color: complianceColor(r.compliance) }}>{r.compliance}%</b></div></td>
                  <td className="num">{r.availability}%</td><td className="num">{r.overdue}</td><td className="num">{r.underRepair}</td>
                  <td>{r.ws.some((w) => w.iot === 'pilot') ? <span className="badge b-blue">PILOT</span> : <span className="tone-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {dealerRows.length > 14 && <div className="card-sub" style={{ padding: '8px 16px 12px' }}>+ {dealerRows.length - 14} more dealers · narrow the filters or export the list</div>}
        </div>
      </div>
    </>
  )
}

export type { Region }
