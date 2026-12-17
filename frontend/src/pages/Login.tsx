import { ROLES, type RoleId } from '../roles'

const WHAT: Record<RoleId, string[]> = {
  ho: ['India map of all dealer workshops', 'Compliance, availability and overdue by region / RO / dealer', 'Equipment master and dealer onboarding'],
  ro: ['Region map filtered to own RO', 'Dealer and workshop drill-down', 'Approve dealer onboarding'],
  dealer: ['All own workshops on one page', 'Reports for each outlet', 'Add workshops and invite users'],
  workshop: ['Equipment register and schedules', 'Maintenance due, reminders and completion records', 'Breakdown tickets, AMC and vendors'],
  tech: ['Shop-floor screens in plain words', 'Add machines and pick the lift type', 'Record work done, upload challans and POs'],
}

export default function Login({ onPick }: { onPick: (r: RoleId) => void }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: '440px 1fr', background: 'var(--bg)' }}>
      <div style={{ background: 'linear-gradient(160deg, #1b1e24, #111317)', color: '#e9ecf1', padding: '56px 44px', display: 'flex', flexDirection: 'column' }}>
        <img src="./astrikos-logo.png" alt="Astrikos" style={{ width: 210 }} />
        <div style={{ fontSize: 30, fontWeight: 700, marginTop: 48, lineHeight: 1.25 }}>Intelligent Equipment Management System</div>
        <div style={{ color: '#aab2c0', marginTop: 12, fontSize: 15, lineHeight: 1.6 }}>Workshop equipment register, maintenance schedules, reminders, maintenance records and dashboards for the dealer network.</div>
        <div style={{ marginTop: 'auto' }}>
          <div className="field"><label style={{ color: '#aab2c0' }}>Mobile number</label><input defaultValue="+91 98••• ••112" style={{ background: '#1f232b', color: '#fff', borderColor: '#2f3542', fontSize: 15, padding: 12 }} /></div>
          <button className="btn btn-primary" style={{ width: '100%', marginTop: 12, padding: 12, fontSize: 14 }}>Send OTP</button>
          <div style={{ color: '#7f8897', fontSize: 12, marginTop: 10 }}>Your role and the dealers / workshops you can see come from your user mapping.</div>
        </div>
      </div>
      <div style={{ padding: '56px 48px' }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>Role-based views</div>
        <div className="card-sub" style={{ fontSize: 13.5, marginTop: 4 }}>Each hierarchy level lands on its own view. Pick one to explore the demo.</div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', marginTop: 22 }}>
          {ROLES.map((r, i) => (
            <button key={r.id} onClick={() => onPick(r.id)} className="card" style={{ padding: 18, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', borderColor: i === 0 ? '#3b6fe0' : undefined }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{r.label}</div><span className="badge b-blue">LEVEL {i + 1}</span>
              </div>
              <div className="card-sub" style={{ marginTop: 2 }}>{r.who}</div>
              <ul style={{ margin: '12px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: 'var(--muted)' }}>
                {WHAT[r.id].map((w) => <li key={w}>{w}</li>)}
              </ul>
              <div style={{ marginTop: 10, fontSize: 11.5, color: 'var(--faint)' }}>Data scope: {r.scope}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
