import { useState } from 'react'
import { usePoll, type Any } from '../../api'
import { CATEGORIES, CAT_BY_ID, GROUPS, LIFT_OPTIONS, PILOT_EQUIPMENT } from '../../data/master'

// Technician tablet app (landscape, e.g. Lenovo Tab at the workshop). Rendered inside a device frame.

const C = {
  frame: { width: 1280, height: 800, background: '#f3f5f9', borderRadius: 26, overflow: 'hidden', display: 'flex', boxShadow: '0 0 0 14px #1b1e24, 0 0 0 16px #3a3f4a, 0 30px 80px rgba(0,0,0,.35)' } as React.CSSProperties,
  rail: { width: 92, background: '#16181d', color: '#cfd5df', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '18px 0', gap: 6 } as React.CSSProperties,
}

const NAV = [
  ['home', '🏠', 'Home'], ['equipment', '🧰', 'Equipment'], ['register', '➕', 'Register'], ['log', '✅', 'Log work'], ['breakdown', '⚠️', 'Breakdown'],
]

function Rail({ active }: { active: string }) {
  return (
    <div style={C.rail}>
      <img src="./favicon.png" alt="" style={{ width: 34, marginBottom: 14 }} />
      {NAV.map(([id, ic, label]) => (
        <a key={id} href={`#/tablet/${id}${id === 'register' ? '/1' : ''}`} style={{
          width: 72, padding: '10px 0', borderRadius: 12, textAlign: 'center', textDecoration: 'none',
          background: active === id ? '#3b6fe0' : 'transparent', color: active === id ? '#fff' : '#cfd5df', fontSize: 11, fontWeight: 600,
        }}><div style={{ fontSize: 22, marginBottom: 2 }}>{ic}</div>{label}</a>
      ))}
    </div>
  )
}

function Header({ title, sub }: { title: string; sub?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', padding: '16px 26px', background: '#fff', borderBottom: '1px solid var(--border)' }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{title}</div>
        {sub && <div className="card-sub" style={{ fontSize: 13 }}>{sub}</div>}
      </div>
      <div style={{ textAlign: 'right', fontSize: 12.5 }}>
        <div style={{ fontWeight: 700 }}>Kalyani Motors – Chilkanagar</div>
        <div className="card-sub">Maintenance lead · Technician</div>
      </div>
      <div className="avatar" style={{ marginLeft: 12, background: '#3b6fe0' }}>ML</div>
    </div>
  )
}

const tile = (on = false): React.CSSProperties => ({
  border: `2px solid ${on ? '#3b6fe0' : 'var(--border)'}`, background: on ? '#eaf0fd' : '#fff', borderRadius: 14, padding: '14px 16px',
  cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: 'var(--text)',
})

function Steps({ step }: { step: number }) {
  const names = ['Category', 'Type', 'Details', 'IoT sensors', 'Maintenance plan']
  return (
    <div style={{ display: 'flex', gap: 8, padding: '14px 26px 0' }}>
      {names.map((n, i) => (
        <div key={n} style={{ flex: 1 }}>
          <div style={{ height: 5, borderRadius: 5, background: i < step ? '#3b6fe0' : '#dfe3ea' }} />
          <div style={{ fontSize: 12, marginTop: 6, fontWeight: i + 1 === step ? 700 : 500, color: i + 1 === step ? '#3b6fe0' : '#8a93a3' }}>{i + 1}. {n}</div>
        </div>
      ))}
    </div>
  )
}

function Footer({ back, next, nextLabel = 'Next' }: { back?: string; next?: string; nextLabel?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '14px 26px', borderTop: '1px solid var(--border)', background: '#fff' }}>
      {back ? <a className="btn" style={{ padding: '12px 22px', fontSize: 15 }} href={back}>Back</a> : <span />}
      {next && <a className="btn btn-primary" style={{ padding: '12px 26px', fontSize: 15 }} href={next}>{nextLabel}</a>}
    </div>
  )
}

// ------------------------------------------------------------------ screens
function Home() {
  const due = PILOT_EQUIPMENT.filter((e) => e.status === 'due' || e.status === 'overdue')
  return (
    <>
      <Header title="Good morning" sub="Wednesday · tasks for today" />
      <div style={{ padding: 22, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
        {[['Overdue', '2', '#e0453a'], ['Due this week', '5', '#e08a00'], ['Under repair', '2', '#e0453a'], ['Done this month', '31', '#17a05d']].map(([l, v, c]) => (
          <div key={l} className="card" style={{ padding: 16 }}><div className="lbl" style={{ fontSize: 12, fontWeight: 700, color: '#8a93a3', textTransform: 'uppercase' }}>{l}</div>
            <div style={{ fontSize: 34, fontWeight: 800, color: c }}>{v}</div></div>))}
      </div>
      <div style={{ padding: '0 22px', display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 14 }}>
        <div className="card">
          <div className="card-head"><div className="card-title" style={{ fontSize: 15 }}>My maintenance tasks</div></div>
          <div className="list" style={{ marginTop: 6 }}>
            {due.map((e) => (
              <div className="list-item" key={e.label} style={{ alignItems: 'center' }}>
                <div style={{ fontSize: 24 }}>{CAT_BY_ID[e.cat].icon}</div>
                <div className="li-main"><div className="li-title" style={{ fontSize: 14 }}>{e.label}</div><div className="li-detail">{e.next}</div></div>
                {e.status === 'overdue' ? <span className="badge b-red">OVERDUE</span> : <span className="badge b-amber">DUE</span>}
                <a className="btn btn-sm" href="#/tablet/log">Log</a>
              </div>))}
          </div>
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          {[['➕', 'Register equipment', 'Add a machine from the MSIL master list', '#/tablet/register/1'],
            ['📷', 'Scan QR tag', 'Open a machine or report a breakdown', '#/tablet/equipment'],
            ['✅', 'Log maintenance', 'Record work done and upload the invoice', '#/tablet/log'],
            ['⚠️', 'Report breakdown', 'Mark a machine as under repair', '#/tablet/breakdown']].map(([ic, t, s, h]) => (
            <a key={t} href={h} className="card" style={{ padding: 16, display: 'flex', gap: 14, alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
              <div style={{ fontSize: 28 }}>{ic}</div><div><div style={{ fontWeight: 700, fontSize: 15 }}>{t}</div><div className="card-sub" style={{ fontSize: 12.5 }}>{s}</div></div>
            </a>))}
        </div>
      </div>
    </>
  )
}

function Equipment() {
  const tone = (s: string) => (s === 'overdue' || s === 'repair' ? 'b-red' : s === 'due' ? 'b-amber' : 'b-green')
  const txt = (s: string) => ({ ok: 'OK', due: 'DUE', overdue: 'OVERDUE', repair: 'UNDER REPAIR' } as Record<string, string>)[s]
  return (
    <>
      <Header title="Equipment" sub={`${PILOT_EQUIPMENT.reduce((s, e) => s + e.qty, 0)} machines registered · from the site survey`} />
      <div style={{ padding: '16px 22px', overflow: 'auto' }}>
        <div className="card">
          <table className="t" style={{ fontSize: 13.5 }}>
            <thead><tr><th></th><th>Equipment</th><th>Make</th><th className="num">Qty</th><th>Next maintenance</th><th>Status</th></tr></thead>
            <tbody>{PILOT_EQUIPMENT.slice(0, 12).map((e) => (
              <tr key={e.label}><td style={{ fontSize: 20 }}>{CAT_BY_ID[e.cat].icon}</td>
                <td><b>{e.label}</b>{e.iot && <span className="badge b-blue" style={{ marginLeft: 6 }}>IOT</span>}<div className="card-sub">{CAT_BY_ID[e.cat].name}</div></td>
                <td>{e.make}</td><td className="num">{e.qty}</td><td>{e.next}</td><td><span className={`badge ${tone(e.status)}`}>{txt(e.status)}</span></td></tr>))}</tbody>
          </table>
        </div>
      </div>
    </>
  )
}

function Step1() {
  return (
    <>
      <Header title="Register equipment" sub="Choose the equipment category from the MSIL master list" />
      <Steps step={1} />
      <div style={{ padding: '16px 26px', flex: 1, overflow: 'auto' }}>
        {GROUPS.map((g) => (
          <div key={g} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#8a93a3', letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: 8 }}>{g}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
              {CATEGORIES.filter((c) => c.group === g).map((c) => (
                <a key={c.id} href="#/tablet/register/2" style={{ ...tile(c.id === 'lift-2p'), textDecoration: 'none', display: 'block' }}>
                  <div style={{ fontSize: 26 }}>{c.icon}</div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>{c.name}</div>
                  {c.iot && <span className="badge b-blue" style={{ marginTop: 6 }}>IOT KIT AVAILABLE</span>}
                </a>))}
            </div>
          </div>))}
      </div>
      <Footer next="#/tablet/register/2" />
    </>
  )
}

function Opt({ label, note, on }: { label: string; note?: string; on: boolean }) {
  return (
    <div style={tile(on)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ fontSize: 14 }}>{label}</b>
        <span style={{ width: 20, height: 20, borderRadius: '50%', border: `2px solid ${on ? '#3b6fe0' : '#c4cad4'}`, background: on ? 'radial-gradient(#3b6fe0 45%, #fff 50%)' : '#fff' }} />
      </div>
      {note && <div className="card-sub" style={{ marginTop: 4, fontSize: 12.5 }}>{note}</div>}
    </div>
  )
}

function Step2() {
  const [drive, setDrive] = useState('eh2')
  const [frame, setFrame] = useState('clear')
  const [arms, setArms] = useState('sym')
  const [cap, setCap] = useState('4.0 t')
  const row = (t: string, children: React.ReactNode, cols = 3) => (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: '#8a93a3', letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: 8 }}>{t}</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 10 }}>{children}</div>
    </div>
  )
  return (
    <>
      <Header title="Two-post lift · choose the type" sub="These options set the right maintenance checklist and sensor kit" />
      <Steps step={2} />
      <div style={{ padding: '16px 26px', flex: 1, overflow: 'auto' }}>
        {row('Lifting mechanism', LIFT_OPTIONS.drive.map((o) => <div key={o.id} onClick={() => setDrive(o.id)}><Opt label={o.label} note={o.note} on={drive === o.id} /></div>))}
        {row('Frame', LIFT_OPTIONS.frame.map((o) => <div key={o.id} onClick={() => setFrame(o.id)}><Opt label={o.label} note={o.note} on={frame === o.id} /></div>), 2)}
        {row('Arms', LIFT_OPTIONS.arms.map((o) => <div key={o.id} onClick={() => setArms(o.id)}><Opt label={o.label} note={o.note} on={arms === o.id} /></div>), 2)}
        {row('Rated capacity', LIFT_OPTIONS.capacity.map((c) => <div key={c} onClick={() => setCap(c)}><Opt label={c} on={cap === c} /></div>), 4)}
      </div>
      <Footer back="#/tablet/register/1" next="#/tablet/register/3" />
    </>
  )
}

function Step3() {
  const f = (l: string, v: string, extra?: React.ReactNode) => (
    <div className="field"><label style={{ fontSize: 11.5 }}>{l}</label><div style={{ display: 'flex', gap: 8 }}><input defaultValue={v} style={{ fontSize: 15, padding: '11px 12px' }} />{extra}</div></div>
  )
  return (
    <>
      <Header title="Two-post lift · details" sub="Electro-hydraulic twin cylinder · clear-floor · symmetric · 4.0 t" />
      <Steps step={3} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 18 }}>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12, alignContent: 'start' }}>
          <div className="field"><label style={{ fontSize: 11.5 }}>Make</label>
            <select defaultValue="ELGi" style={{ fontSize: 15, padding: '11px 12px' }}>{LIFT_OPTIONS.makes.map((m) => <option key={m}>{m}</option>)}</select></div>
          {f('Model', 'Two-post 4.0 t')}
          {f('Serial number', 'ELG-2PL-23-0418', <span className="btn" style={{ whiteSpace: 'nowrap', padding: '10px 12px' }}>📷 Scan</span>)}
          {f('Year of installation', '2023')}
          {f('Bay number', 'Bay 10')}
          {f('Floor / area', 'Ground floor · mechanical')}
          <div className="field"><label style={{ fontSize: 11.5 }}>Lock release</label>
            <select defaultValue="Manual" style={{ fontSize: 15, padding: '11px 12px' }}>{LIFT_OPTIONS.lockRelease.map((m) => <option key={m}>{m}</option>)}</select></div>
          {f('Warranty valid till', '31 Mar 2025 (expired)')}
          {f('AMC', 'None')}
          {f('QR asset tag', 'KA-BLR-410-LFT-10', <span className="btn" style={{ whiteSpace: 'nowrap', padding: '10px 12px' }}>📷 Scan</span>)}
        </div>
        <div className="card" style={{ padding: 16, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>Photos</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
            {['Name plate', 'Lift in bay', 'Power pack', '+ Add photo'].map((p, i) => (
              <div key={p} style={{ height: 112, borderRadius: 12, border: i === 3 ? '2px dashed #c4cad4' : '1px solid var(--border)',
                background: i === 3 ? '#fff' : `linear-gradient(135deg, #dfe6f1, #c9d3e3)`, display: 'grid', placeItems: 'center', color: '#5d6573', fontWeight: 600, fontSize: 13 }}>
                {i === 3 ? p : <span>📷 {p}</span>}
              </div>))}
          </div>
          <div className="hint" style={{ marginTop: 10 }}>Name-plate photo is used by the HO team to validate the record (BRD decision 2: evidence control).</div>
        </div>
      </div>
      <Footer back="#/tablet/register/2" next="#/tablet/register/4" />
    </>
  )
}

function Step4() {
  const lift = usePoll<Any>('/api/v1/lifts/GF-L01', 2000)
  const L = lift.data?.live
  const checks = [
    ['Energy meter + CTs', L ? `${(L.voltage?.r ?? 0).toFixed(0)} V · ${L.current_a} A` : '…'],
    ['Hydraulic pressure', L?.pressure_bar != null ? `${L.pressure_bar} bar` : 'adapter pending'],
    ['Column height L / R', L ? `${L.left_mm} / ${L.right_mm} mm` : '…'],
    ['Arm locks L / R', L ? `${L.lock_left ? 'ON' : 'OFF'} / ${L.lock_right ? 'ON' : 'OFF'}` : '…'],
    ['Oil level + temperature', L ? `${L.oil_level_ok ? 'OK' : 'LOW'} · ${L.oil_temp_c ?? '–'} °C` : '…'],
    ['Phase monitor', L ? L.phase_relay : '…'],
  ]
  return (
    <>
      <Header title="Two-post lift · IoT sensor kit" sub="Pair the 4G gateway fitted on this lift and test every sensor" />
      <Steps step={4} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 18 }}>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>Gateway</div>
          <div style={{ marginTop: 10, height: 150, borderRadius: 12, background: '#111317', color: '#9db5ef', display: 'grid', placeItems: 'center', fontSize: 13 }}>
            <div style={{ textAlign: 'center' }}><div style={{ fontSize: 34 }}>▣</div>QR scanned on gateway label</div>
          </div>
          <div className="kv" style={{ padding: '12px 0 0', gridTemplateColumns: '120px 1fr' }}>
            <span className="k">Gateway ID</span><b className="mono">GW-KA410-L10</b>
            <span className="k">Model</span><span>4G + RS485 edge gateway</span>
            <span className="k">Signal</span><span className="tone-good">−67 dBm · 4G</span>
            <span className="k">Status</span><span className="tone-good">● Connected</span>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title" style={{ fontSize: 15 }}>Sensor test</div><div className="card-sub">Live readings from the gateway – raise and lower the lift once to complete</div></div></div>
          <div className="list" style={{ marginTop: 6 }}>
            {checks.map(([n, v]) => (
              <div className="list-item" key={n} style={{ alignItems: 'center', fontSize: 14 }}>
                <span style={{ fontSize: 18, color: v === 'adapter pending' ? '#e08a00' : '#17a05d' }}>{v === 'adapter pending' ? '◔' : '✔'}</span>
                <div className="li-main"><b>{n}</b></div><span className="mono" style={{ fontSize: 13 }}>{v}</span>
              </div>))}
          </div>
        </div>
      </div>
      <Footer back="#/tablet/register/3" next="#/tablet/register/5" />
    </>
  )
}

function Step5() {
  const plan = CAT_BY_ID['lift-2p'].plan
  return (
    <>
      <Header title="Two-post lift · maintenance plan" sub="Default schedule from the MSIL master – the workshop can adjust dates" />
      <Steps step={5} />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 18 }}>
        <div className="card">
          <table className="t" style={{ fontSize: 14 }}>
            <thead><tr><th>Task</th><th>Frequency</th><th>First due</th><th>Reminder</th></tr></thead>
            <tbody>{plan.map((p, i) => (
              <tr key={p.task}><td><b>{p.task}</b></td><td>{p.every}</td>
                <td>{['Tomorrow', '10 Dec', '03 Jan', '03 Mar', '03 Dec 2027'][i]}</td>
                <td>{['—', '1 day before', '3 days before', '7 days before', '30 days before'][i]}</td></tr>))}</tbody>
          </table>
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>Summary</div>
          <div className="kv" style={{ padding: '10px 0 0', gridTemplateColumns: '120px 1fr', fontSize: 13.5 }}>
            <span className="k">Equipment</span><span>Two-post lift · Bay 10</span>
            <span className="k">Type</span><span>Electro-hydraulic twin cylinder · clear-floor · symmetric · 4.0 t</span>
            <span className="k">Make / serial</span><span>ELGi · ELG-2PL-23-0418</span>
            <span className="k">QR tag</span><span className="mono">KA-BLR-410-LFT-10</span>
            <span className="k">IoT</span><span className="tone-good">Gateway paired · 9 sensors</span>
            <span className="k">Reminders</span><span>To this workshop (app + SMS)</span>
          </div>
        </div>
      </div>
      <Footer back="#/tablet/register/4" next="#/tablet/register/6" nextLabel="Save equipment" />
    </>
  )
}

function Done() {
  return (
    <>
      <Header title="Equipment registered" />
      <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 64 }}>✅</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>Two-post lift · Bay 10 saved</div>
          <div className="card-sub" style={{ fontSize: 14, marginTop: 6 }}>Added to the workshop register · schedule created · visible to Kalyani Motors, RO Bengaluru and MSIL HO</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18 }}>
            <a className="btn" style={{ padding: '12px 20px' }} href="#/tablet/register/1">Register another</a>
            <a className="btn btn-primary" style={{ padding: '12px 20px' }} href="#/tablet/equipment">View equipment</a>
          </div>
        </div>
      </div>
    </>
  )
}

function Log() {
  return (
    <>
      <Header title="Log maintenance" sub="Wheel aligner · John Bean · calibration 6 days overdue" />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 18 }}>
        <div className="card" style={{ padding: 18 }}>
          <div className="card-title" style={{ fontSize: 15 }}>Work done</div>
          {['Clean cameras and targets', 'Field calibration check', 'Reference vehicle verified'].map((t, i) => (
            <label key={t} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
              <input type="checkbox" defaultChecked={i < 2} style={{ width: 20, height: 20 }} /> {t}</label>))}
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
            <div className="field"><label>Done by</label><select defaultValue="vendor" style={{ fontSize: 14, padding: 10 }}><option value="self">In-house technician</option><option value="vendor">Service vendor</option></select></div>
            <div className="field"><label>Date</label><input defaultValue="03 Dec 2026" style={{ fontSize: 14, padding: 10 }} /></div>
            <div className="field"><label>Cost (₹)</label><input defaultValue="2,500" style={{ fontSize: 14, padding: 10 }} /></div>
            <div className="field"><label>Next due (auto)</label><input defaultValue="03 Mar 2027" style={{ fontSize: 14, padding: 10 }} /></div>
          </div>
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div className="card-title" style={{ fontSize: 15 }}>Evidence</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
            <div style={{ height: 120, borderRadius: 12, background: 'linear-gradient(135deg, #e9eef6, #d4dceb)', display: 'grid', placeItems: 'center', fontWeight: 600, color: '#5d6573' }}>🧾 Invoice.pdf</div>
            <div style={{ height: 120, borderRadius: 12, background: 'linear-gradient(135deg, #e9eef6, #d4dceb)', display: 'grid', placeItems: 'center', fontWeight: 600, color: '#5d6573' }}>📷 Calibration report</div>
          </div>
          <div className="hint" style={{ marginTop: 10 }}>The overdue alert clears only when this completion is saved with evidence (BRD control principle).</div>
        </div>
      </div>
      <Footer back="#/tablet/home" next="#/tablet/home" nextLabel="Save & clear alert" />
    </>
  )
}

function Breakdown() {
  return (
    <>
      <Header title="Report breakdown" sub="Scan the QR tag or pick the machine" />
      <div style={{ padding: '16px 26px', flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
        <div className="card" style={{ padding: 18 }}>
          <div className="card-title" style={{ fontSize: 15 }}>Two-post lift · Bay 07</div>
          <div className="card-sub">ELGi · KA-BLR-410-LFT-07</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#8a93a3', margin: '14px 0 8px' }}>WHAT IS WRONG?</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {['Not lifting', 'Not lowering', 'Lock not releasing', 'Oil leak', 'Noise / jerky', 'Other'].map((o, i) => <div key={o}><Opt label={o} on={i === 3} /></div>)}
          </div>
        </div>
        <div className="card" style={{ padding: 18, alignSelf: 'start' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#8a93a3', marginBottom: 8 }}>CAN IT STILL BE USED?</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            {['No – stop', 'Partly', 'Yes'].map((o, i) => <div key={o}><Opt label={o} on={i === 0} /></div>)}
          </div>
          <div className="field" style={{ marginTop: 14 }}><label>Note</label><textarea defaultValue="Oil seeping at right cylinder, lift isolated." style={{ fontSize: 14 }} /></div>
          <div className="hint" style={{ marginTop: 8 }}>Marks the lift as under repair, starts the downtime clock and notifies the workshop manager.</div>
        </div>
      </div>
      <Footer back="#/tablet/home" next="#/tablet/home" nextLabel="Report breakdown" />
    </>
  )
}

export default function Tablet({ screen, step }: { screen: string; step: number }) {
  let body: React.ReactNode
  let active = screen
  if (screen === 'register') {
    body = [<Step1 />, <Step2 />, <Step3 />, <Step4 />, <Step5 />, <Done />][Math.min(6, Math.max(1, step)) - 1]
  } else if (screen === 'equipment') body = <Equipment />
  else if (screen === 'log') body = <Log />
  else if (screen === 'breakdown') body = <Breakdown />
  else { body = <Home />; active = 'home' }
  return (
    <div style={{ minHeight: '100vh', background: 'radial-gradient(circle at 50% 30%, #e9edf3, #cfd6e0)', display: 'grid', placeItems: 'center', padding: 40 }}>
      <div style={C.frame}>
        <Rail active={active} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>{body}</div>
      </div>
    </div>
  )
}
