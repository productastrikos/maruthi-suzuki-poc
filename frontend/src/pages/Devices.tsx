import { useState } from 'react'
import { usePoll, type Any } from '../api'
import { num } from '../format'
import { IAlert, ICode, ICpu, IWifi } from '../icons'
import { KpiCard } from '../components'
import { apiUrl } from '../config'

const SAMPLE: Record<string, object> = {
  energy_meter: {
    gateway_id: 'GW-GF-L01', device_id: 'EM-GF-L01', lift_id: 'GF-L01', ts: '2026-12-02T11:42:07.204+05:30', seq: 48211,
    model: 'Selec MFM384-C-CE', modbus: { slave_id: 1, baud: 9600 },
    readings: { v_r: 236.4, v_y: 235.9, v_b: 237.1, i_r: 3.18, i_y: 3.12, i_b: 3.21, kw: 1.792, pf: 0.79, hz: 50.02, kwh_import: 31.4821 },
  },
  hydraulic_pressure: {
    gateway_id: 'GW-GF-L01', device_id: 'PT-GF-L01', lift_id: 'GF-L01', ts: '2026-12-02T11:42:07.204+05:30', seq: 48207,
    readings: { ma: 8.661, bar: 72.8 },
  },
  column_height: {
    gateway_id: 'GW-GF-L01', device_id: 'US-GF-L01', lift_id: 'GF-L01', ts: '2026-12-02T11:42:07.204+05:30', seq: 48209,
    readings: { left_mm: 1412, right_mm: 1406, left_ma: 15.296, right_ma: 15.248 },
  },
  oil_health: {
    gateway_id: 'GW-GF-L01', device_id: 'OIL-GF-L01', lift_id: 'GF-L01', ts: '2026-12-02T11:42:00.118+05:30', seq: 1604,
    readings: { level_ok: true, temp_c: 38.6, pt100_ohm: 115.0, probe_fault: null },
  },
  lock_status: {
    gateway_id: 'GW-GF-L01', device_id: 'LK-GF-L01', lift_id: 'GF-L01', ts: '2026-12-02T11:41:12.530+05:30', seq: 3990,
    readings: { left_locked: true, right_locked: true },
  },
  phase_monitor: {
    gateway_id: 'GW-GF-L01', device_id: 'PM-GF-L01', lift_id: 'GF-L01', ts: '2026-12-02T11:42:00.118+05:30', seq: 3207,
    readings: { relay: 'HEALTHY', fault: null },
  },
}

const rssiTone = (r: number | null) => (r == null ? '' : r > -75 ? 'tone-good' : r > -85 ? 'tone-warn' : 'tone-bad')
const lastPacket = (s: number | null) => (s == null ? '–' : s < 120 ? `${s} s ago` : s < 7200 ? `${Math.round(s / 60)} min ago` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min ago`)

export default function Devices() {
  const d = usePoll<Any>('/api/v1/devices', 5000)
  const [sample, setSample] = useState('energy_meter')
  if (!d.data) return <div className="loading">Loading devices…</div>
  const types: Any[] = d.data.sensor_types
  const gws: Any[] = d.data.gateways
  const sel = types.find((t) => t.key === sample)
  const sm = d.data.summary

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Sensors, Gateways &amp; APIs</h2>
          <div className="sub">Each lift has 9 sensors on one 4G edge gateway (RS485 Modbus / 4-20 mA → HTTPS). Each sensor type posts to its own API. Field issues are shown as they are.</div>
        </div>
        <a className="btn" href={apiUrl('/docs')} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><ICode size={14} /> Open API reference</a>
      </div>
      <div className="advisory" style={{ marginBottom: 14 }}><span className="tag">PROPOSED</span>
        Sensor kit, gateways and device APIs are proposed for a later phase. Device status and readings on this page are illustrative, not from installed hardware.</div>

      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <KpiCard icon={<IWifi />} title="Gateways Online" value={<>{sm.gateways_online}<small>/ {sm.gateways_total}</small></>}
          subs={[{ lbl: 'Offline', val: sm.gateways_total - sm.gateways_online }, { lbl: 'Delayed', val: sm.gateways_delayed }]}
          status={sm.gateways_online < sm.gateways_total ? { text: 'TICKET RAISED', tone: 'warn' } : { text: 'ALL ONLINE', tone: 'good' }} />
        <KpiCard icon={<ICpu />} title="Sensors Reporting" value={<>{sm.sensors_reporting}<small>/ {sm.sensors_total}</small></>}
          subs={[{ lbl: 'Commissioned', val: sm.sensors_commissioned }, { lbl: 'Faulty', val: sm.sensors_faulty }]}
          status={{ text: `${sm.sensors_total - sm.sensors_commissioned} AWAITING INSTALL`, tone: 'muted' }} />
        <KpiCard icon={<ICode />} title="Data Completeness · 24 h" value={num(sm.completeness_pct, 1)} unit="%"
          subs={[{ lbl: 'Target', val: '98%' }]}
          status={(sm.completeness_pct ?? 0) >= 98 ? { text: 'ON TARGET', tone: 'good' } : { text: 'BELOW TARGET', tone: 'warn' }} />
        <KpiCard icon={<IAlert />} title="Device Issues" value={gws.reduce((n: number, g: Any) => n + g.issues.length, 0)}
          subs={[{ lbl: 'Gateways affected', val: gws.filter((g: Any) => g.issues.length).length }]}
          status={{ text: 'SEE TABLE BELOW', tone: 'muted' }} />
      </div>

      <div className="grid row-main" style={{ marginBottom: 14, gridTemplateColumns: 'minmax(0, 1.8fr) minmax(0, 1fr)' }}>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Sensor Kit per Lift</div><div className="card-sub">Clip-on / bolt-on, brand-agnostic · click a row to see its payload</div></div></div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Sensor</th><th>Model</th><th>Protocol</th><th>API endpoint</th><th>Interval</th></tr></thead>
              <tbody>
                {types.map((t) => (
                  <tr key={t.key} className="click" onClick={() => setSample(t.key)} style={t.key === sample ? { background: '#f4f7ff' } : undefined}>
                    <td><b>{t.name}</b>{t.count > 1 && <span className="card-sub"> ×{t.count}</span>}<div className="card-sub">{t.measures}</div></td>
                    <td>{t.model}</td>
                    <td>{t.protocol}</td>
                    <td><span className="endpoint"><span className="method">POST</span><code>{t.endpoint}</code></span></td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.interval}</td>
                  </tr>
                ))}
                <tr>
                  <td><b>Edge gateway</b><div className="card-sub">Heartbeat, signal, buffer</div></td>
                  <td>WittelB WIN-GW-4G+RS485</td><td>4G LTE, HTTPS</td>
                  <td><span className="endpoint"><span className="method">POST</span><code>/api/v1/devices/gateway/heartbeat</code></span></td>
                  <td>30 s</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Payload · {sel?.name}</div>
              <div className="card-sub"><span className="method">POST</span> <code>{sel?.endpoint}</code> · header <code>X-Device-Key</code></div>
            </div>
          </div>
          <div style={{ padding: 16 }}>
            <pre className="payload">{JSON.stringify(SAMPLE[sample], null, 2)}</pre>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div><div className="card-title">Gateways &amp; Data Quality</div><div className="card-sub">{sm.gateways_online}/{sm.gateways_total} online · one 4G gateway per lift · completeness = readings received ÷ readings expected (24 h)</div></div>
          <IWifi color="var(--faint)" />
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="t">
            <thead><tr><th>Gateway</th><th>Lift</th><th>Link</th><th className="num">Signal</th><th>Firmware</th><th className="num">Last packet</th><th className="num">Completeness</th><th className="num">Sensors</th><th>Issues</th></tr></thead>
            <tbody>
              {gws.map((g) => (
                <tr key={g.gateway_id} className="click" onClick={() => { window.location.hash = `#/lift/${g.lift_id}` }}>
                  <td className="mono">{g.gateway_id}</td>
                  <td><b>{g.lift_id}</b></td>
                  <td>{g.state === 'ok' ? <span className="badge b-green">ONLINE</span> : g.state === 'delayed' ? <span className="badge b-amber">DELAYED</span> : <span className="badge b-red">OFFLINE</span>}</td>
                  <td className={`num ${rssiTone(g.rssi_dbm)}`}>{g.rssi_dbm ?? '–'} dBm</td>
                  <td>{g.fw ?? '–'}</td>
                  <td className="num">{lastPacket(g.last_packet_s)}</td>
                  <td className={`num ${g.completeness_pct == null ? '' : g.completeness_pct >= 99 ? 'tone-good' : g.completeness_pct >= 95 ? 'tone-warn' : 'tone-bad'}`}>{g.completeness_pct != null ? `${g.completeness_pct}%` : '–'}</td>
                  <td className={`num ${g.sensors_online < g.sensors_commissioned ? 'tone-warn' : ''}`}>{num(g.sensors_online)}/{g.sensors_commissioned}{g.sensors_commissioned < g.sensors_total ? <span className="card-sub"> of {g.sensors_total}</span> : null}</td>
                  <td style={{ fontSize: 11.5, color: 'var(--muted)', maxWidth: 380 }}>{g.issues.length ? g.issues.map((i: string) => <div key={i}>• {i}</div>) : <span className="tone-good">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
