import { PILOT_DEALER_ID, PILOT_DEALER_NAME, WORKSHOPS } from '../data/network'
import IndiaMap from '../geo/IndiaMap'

const STEPS = ['Dealer details', 'Verify admin', 'Add workshops', 'Invite users', 'Submit for approval']

const OUTLETS = WORKSHOPS.filter((w) => w.dealerId === PILOT_DEALER_ID)
const short = (name: string) => name.replace(`${PILOT_DEALER_NAME} – `, '')

const USERS = [
  { name: 'Dealer admin', role: 'Parent dealer admin', ws: 'All workshops', mobile: '+91 98••• ••112', status: 'Active' },
  { name: 'Service manager', role: 'Workshop manager', ws: 'Kalyani Bannerghatta Road', mobile: '+91 99••• ••540', status: 'Active' },
  { name: 'Maintenance lead', role: 'Technician', ws: 'Kalyani Bannerghatta Road', mobile: '+91 97••• ••208', status: 'Active' },
  { name: 'Technician 2', role: 'Technician', ws: 'Kalyani Bannerghatta Road', mobile: '+91 96••• ••871', status: 'Invited' },
  { name: 'Service manager', role: 'Workshop manager', ws: 'Hebbal', mobile: '+91 98••• ••336', status: 'Invited' },
  { name: 'Service manager', role: 'Workshop manager', ws: 'Whitefield', mobile: '+91 90••• ••724', status: 'Invited' },
]

function Stepper({ step }: { step: number }) {
  return (
    <div style={{ display: 'flex', gap: 8, padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
      {STEPS.map((s, i) => (
        <a key={s} href={`#/onboarding/${i + 1}`} style={{ flex: 1, textDecoration: 'none', color: 'inherit' }}>
          <div style={{ height: 4, borderRadius: 4, background: i + 1 <= step ? 'var(--blue)' : 'var(--border)' }} />
          <div style={{ marginTop: 8, fontSize: 12, fontWeight: i + 1 === step ? 700 : 500, color: i + 1 === step ? 'var(--blue)' : i + 1 < step ? 'var(--text)' : 'var(--faint)' }}>
            {i + 1 < step ? '✓ ' : `${i + 1}. `}{s}
          </div>
        </a>
      ))}
    </div>
  )
}

const F = ({ label, value, hint, wide }: { label: string; value: string; hint?: string; wide?: boolean }) => (
  <div className="field" style={wide ? { gridColumn: '1 / -1' } : undefined}>
    <label>{label}</label><input defaultValue={value} />{hint && <div className="hint" style={{ marginTop: 4 }}>{hint}</div>}
  </div>
)

export default function Onboarding({ step }: { step: number }) {
  const next = Math.min(5, step + 1)
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Dealer &amp; Workshop Onboarding</h2>
          <div className="sub">A parent dealer registers once with its MSIL dealer code, adds its workshops and invites users. The Regional Office approves.</div>
        </div>
        <span className="pill-count">STEP {step} OF 5</span>
      </div>

      <div className="grid row-main">
        <div className="card">
          <Stepper step={step} />
          <div style={{ padding: 18 }}>
            {step === 1 && (
              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <F label="MSIL dealer code" value="MSIL-DLR-KA-0417" hint="Issued by MSIL – validated against the dealer master" />
                <F label="Dealer (trade) name" value={PILOT_DEALER_NAME} />
                <F label="Registered legal name" value="As per GST registration" />
                <F label="GSTIN" value="29AAxxxxxxxx1Z5" />
                <F label="Region (from dealer code)" value="South" />
                <F label="Regional office" value="RO Bengaluru" />
                <F label="Registered office address" value="Bengaluru, Karnataka" wide />
                <div className="hint" style={{ gridColumn: '1 / -1' }}>Region and RO are filled from the MSIL dealer master and cannot be edited by the dealer.</div>
              </div>
            )}
            {step === 2 && (
              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <F label="Dealer admin name" value="Dealer admin" />
                <F label="Designation" value="Works manager" />
                <F label="Official email" value="admin@dealer-domain.in" />
                <F label="Mobile number" value="+91 98••• ••112" />
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>One-time password sent to mobile</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {['4', '8', '1', '9', '2', '6'].map((d, i) => <input key={i} defaultValue={d} style={{ width: 46, textAlign: 'center', fontSize: 18, fontWeight: 700 }} />)}
                    <span className="badge b-green" style={{ alignSelf: 'center', marginLeft: 8 }}>VERIFIED</span>
                  </div>
                </div>
                <div className="hint" style={{ gridColumn: '1 / -1' }}>Sign-in for all users is mobile number + OTP. SSO with MSIL systems is an open decision (BRD).</div>
              </div>
            )}
            {step === 3 && (
              <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 14 }}>
                <div>
                  <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <F label="Workshop name" value="Kalyani Bannerghatta Road" />
                    <F label="MSIL workshop code" value="KA-BLR-410" />
                    <F label="Address" value="Bannerghatta Road, Bengaluru 560076" wide />
                    <F label="Service bays" value="22" />
                    <F label="Two-post lifts" value="10" />
                    <F label="Location (from map pin)" value="13.0150, 77.6600" wide />
                  </div>
                  <button className="btn btn-primary" style={{ marginTop: 12 }}>+ Add workshop</button>
                </div>
                <div style={{ border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
                  <IndiaMap outlets={OUTLETS.map((w) => ({ code: w.id, name: w.name, lat: w.lat, lng: w.lon, on_time_pct: w.compliance, machines: w.equipment, region: w.region, pilot: w.iot === 'pilot' }))} onPick={() => undefined} height={300} />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <div className="card-title" style={{ margin: '6px 0 8px' }}>Workshops added ({OUTLETS.length})</div>
                  <table className="t">
                    <thead><tr><th>Workshop</th><th>Code</th><th>City</th><th className="num">Lifts</th><th>Status</th></tr></thead>
                    <tbody>{OUTLETS.slice(0, 6).map((w) => (
                      <tr key={w.id}><td><b>{short(w.name)}</b></td><td className="mono">{w.code}</td><td>{w.city}</td><td className="num">{w.lifts}</td>
                        <td><span className="badge b-green">ADDED</span></td></tr>))}</tbody>
                  </table>
                  <div className="card-sub" style={{ marginTop: 6 }}>+ {OUTLETS.length - 6} more · bulk upload from Excel also supported</div>
                </div>
              </div>
            )}
            {step === 4 && (
              <>
                <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 1fr 1fr auto', gap: 12, alignItems: 'end' }}>
                  <F label="Name" value="Technician 2" />
                  <div className="field"><label>Role</label><select defaultValue="tech"><option value="admin">Parent dealer admin</option><option value="wm">Workshop manager</option><option value="tech">Technician</option></select></div>
                  <div className="field"><label>Workshop</label><select defaultValue="Bannerghatta Road">{OUTLETS.map((w) => <option key={w.id}>{short(w.name)}</option>)}</select></div>
                  <F label="Mobile" value="+91 96••• ••871" />
                  <button className="btn btn-primary">Send invite</button>
                </div>
                <table className="t" style={{ marginTop: 16 }}>
                  <thead><tr><th>User</th><th>Role</th><th>Workshop</th><th>Mobile</th><th>Status</th></tr></thead>
                  <tbody>{USERS.map((u, i) => (
                    <tr key={i}><td><b>{u.name}</b></td><td>{u.role}</td><td>{u.ws}</td><td className="mono">{u.mobile}</td>
                      <td>{u.status === 'Active' ? <span className="badge b-green">ACTIVE</span> : <span className="badge b-amber">INVITED</span>}</td></tr>))}</tbody>
                </table>
              </>
            )}
            {step === 5 && (
              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div className="card" style={{ padding: 16 }}>
                  <div className="card-title">Summary</div>
                  <div className="kv" style={{ padding: '10px 0 0' }}>
                    <span className="k">Dealer</span><span>{PILOT_DEALER_NAME} · MSIL-DLR-KA-0417</span>
                    <span className="k">Region / RO</span><span>South · RO Bengaluru</span>
                    <span className="k">Workshops</span><span>{OUTLETS.length}</span>
                    <span className="k">Users invited</span><span>{USERS.length}</span>
                    <span className="k">Equipment master</span><span>MSIL default list applied to every workshop</span>
                  </div>
                </div>
                <div className="card" style={{ padding: 16, borderColor: '#f3d49b', background: '#fffaf0' }}>
                  <div className="card-title">Waiting for RO approval</div>
                  <div className="card-sub" style={{ marginTop: 4 }}>RO Bengaluru checks the dealer code and workshop list. On approval, the workshops are activated and invited users can sign in.</div>
                  <div className="timeline" style={{ padding: '10px 0 0' }}>
                    {[['Submitted by dealer admin', 'k-opened'], ['RO Bengaluru reviewing', 'k-in_progress'], ['Workshops activated', ''], ['Technicians add machines from the shop floor', '']].map(([t, k]) => (
                      <div className="tl-item" key={t}><span className={`tl-dot ${k}`} /><div className="tl-text">{t}</div></div>))}
                  </div>
                </div>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 18px 18px' }}>
            <a className="btn" href={`#/onboarding/${Math.max(1, step - 1)}`}>Back</a>
            {step < 5 ? <a className="btn btn-primary" href={`#/onboarding/${next}`}>Continue</a> : <button className="btn btn-primary">Submit for approval</button>}
          </div>
        </div>

        <div className="card">
          <div className="card-head"><div><div className="card-title">How onboarding works</div><div className="card-sub">Hierarchy: MSIL HO → Region → RO → Parent dealer → Workshop → Users</div></div></div>
          <div className="timeline" style={{ paddingTop: 12 }}>
            {[
              ['MSIL HO maintains the dealer master and the default equipment list', 'k-assigned'],
              ['Parent dealer registers with its MSIL dealer code and verifies by OTP', 'k-assigned'],
              ['Dealer adds its workshops (pin on map) and invites workshop managers and technicians', 'k-assigned'],
              ['Regional office approves – workshops are activated', 'k-in_progress'],
              ['Technicians add each machine from the shop floor and pick the exact type (for example the two-post lift type)', ''],
              ['Maintenance schedules, reminders and dashboards start automatically', ''],
            ].map(([t, k], i) => (
              <div className="tl-item" key={i}><span className={`tl-dot ${k}`} /><div className="tl-text">{t}</div></div>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
