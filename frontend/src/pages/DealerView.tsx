import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { KpiCard } from '../components'
import { complianceColor, DEALER_BY_ID, RO_BY_ID, summarise, WORKSHOPS } from '../data/network'
import GeoMap from '../geo/GeoMap'
import { IActivity, IAlert, IGauge, ILift, IWrench, IGrid, IBack } from '../icons'
import { num } from '../format'

export default function DealerView({ dealerId, showBack }: { dealerId: string; showBack: boolean }) {
  const d = DEALER_BY_ID[dealerId]
  if (!d) return <div className="empty">Unknown dealer</div>
  const ws = WORKSHOPS.filter((w) => w.dealerId === dealerId)
  const s = summarise(ws)
  const chart = [...ws].sort((a, b) => a.compliance - b.compliance)
    .map((w) => ({ name: w.name.replace(`${d.name} – `, '').replace(/^Dealer Group .* – /, ''), compliance: w.compliance }))

  return (
    <>
      {showBack && <div style={{ marginBottom: 10 }}><a href="#/network" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><IBack size={14} /> Dealer Network</a></div>}
      <div className="page-head">
        <div>
          <h2>{d.name}</h2>
          <div className="sub">Parent dealer · {d.region} region · RO {RO_BY_ID[d.ro].name} · {ws.length} workshops · equipment maintenance across all outlets</div>
        </div>
        <span className="pill-count">DEALER VIEW</span>
      </div>

      <div className="grid kpis">
        <KpiCard icon={<IGrid />} title="Workshops" value={ws.length} subs={[{ lbl: 'IoT pilot', val: ws.filter((w) => w.iot === 'live').length }, { lbl: 'Below 75%', val: s.below75 }]}
          status={{ text: 'OWN OUTLETS', tone: 'muted' }} />
        <KpiCard icon={<ILift />} title="Equipment" value={num(s.equipment)} subs={[{ lbl: 'Two-post lifts', val: s.lifts }]} status={{ text: 'REGISTERED', tone: 'muted' }} />
        <KpiCard icon={<IActivity />} title="Maintenance Compliance" value={s.compliance} unit="%" subs={[{ lbl: 'Target', val: '95%' }]}
          status={s.compliance >= 90 ? { text: 'ON TRACK', tone: 'good' } : { text: 'BELOW TARGET', tone: 'warn' }} />
        <KpiCard icon={<IGauge />} title="Equipment Availability" value={s.availability} unit="%" subs={[{ lbl: 'Under repair', val: s.underRepair }]} status={{ text: 'TODAY', tone: 'muted' }} />
        <KpiCard icon={<IAlert />} title="Overdue Maintenance" value={s.overdue} subs={[{ lbl: 'Due in 7 days', val: s.dueSoon }]}
          status={s.overdue ? { text: 'ACTION NEEDED', tone: 'bad' } : { text: 'NONE', tone: 'good' }} />
        <KpiCard icon={<IWrench />} title="Under Repair" value={s.underRepair} subs={[{ lbl: 'Outlets affected', val: ws.filter((w) => w.underRepair).length }]}
          status={{ text: 'EQUIPMENT DOWN', tone: s.underRepair ? 'warn' : 'good' }} />
      </div>

      <div className="grid row-charts" style={{ marginTop: 0, marginBottom: 14 }}>
        <div className="card">
          <div className="card-head" style={{ paddingBottom: 10 }}><div><div className="card-title">Outlets on map</div><div className="card-sub">Colour = maintenance compliance · blue ring = IoT lift pilot</div></div></div>
          <GeoMap workshops={ws} height={430} focusKey={dealerId} />
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Maintenance compliance by outlet</div><div className="card-sub">Tasks done on or before the due date · last 90 days</div></div></div>
          <div style={{ height: 430, padding: '8px 12px 8px 4px' }}>
            <ResponsiveContainer>
              <BarChart data={chart} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid stroke="#eef1f5" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#8a93a3' }} unit="%" />
                <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: '#5d6573' }} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="compliance" radius={[0, 4, 4, 0]} barSize={14}>
                  {chart.map((c, i) => <Cell key={i} fill={complianceColor(c.compliance)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div><div className="card-title">Workshops</div><div className="card-sub">Open the pilot workshop for live two-post lift data</div></div></div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Workshop</th><th>Code</th><th>City</th><th className="num">Equipment</th><th className="num">Two-post lifts</th><th>Compliance</th><th className="num">Availability</th><th className="num">Overdue</th><th className="num">Due 7 d</th><th className="num">Under repair</th><th>Data</th></tr></thead>
            <tbody>
              {ws.map((w) => (
                <tr key={w.id} className={w.iot === 'live' ? 'click' : ''} onClick={() => { if (w.iot === 'live') window.location.hash = '#/' }}>
                  <td><b>{w.name.replace(`${d.name} – `, '')}</b>{w.iot === 'live' && <span className="badge b-blue" style={{ marginLeft: 6 }}>IOT PILOT</span>}</td>
                  <td className="mono">{w.code}</td><td>{w.city}</td>
                  <td className="num">{w.equipment}</td><td className="num">{w.lifts}</td>
                  <td style={{ minWidth: 150 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="bar-track" style={{ flex: 1 }}><i style={{ width: `${w.compliance}%`, background: complianceColor(w.compliance) }} /></span>
                    <b style={{ color: complianceColor(w.compliance) }}>{w.compliance}%</b></div></td>
                  <td className="num">{w.availability}%</td><td className="num">{w.overdue}</td><td className="num">{w.dueSoon}</td><td className="num">{w.underRepair}</td>
                  <td>{w.iot === 'live' ? <span className="tone-good">● live sensors</span> : <span className="card-sub">app · {w.lastSync}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
