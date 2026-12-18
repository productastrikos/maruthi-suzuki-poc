// Master lists (Network Admin): machine types, which outlet formats must have them, maintenance tasks, outlet formats,
// bay types and outlets.
// Update flow first: get the file -> upload it -> row-level problems -> preview (added / changed / retired) -> publish a new version.
// Names are shown everywhere; codes only as a small grey hint or tooltip.
import { useMemo, useRef, useState } from 'react'
import { postJSON, usePoll, type Any } from '../api'
import { useFileUrl, useSession } from '../auth'
import { dateTimeIST } from '../format'
import { CatIcon, ICheck, ICheckCircle, IPlus, IUpload, IXCircle } from '../icons'
import { readB64 } from '../serviceUi'
import { StatusChip } from '../status'

/** Dummy equipment lists (backend/mastersamples.py): each is the live master plus one visible change. */
const SAMPLE_LISTS: [number, string, string][] = [
  [1, 'New machines for main workshops', 'Adds AC recharge machine and headlight tester (must have in ARENA and NEXA) and an optional brake tester.'],
  [2, 'Tighter list for compact formats', 'Retires the scissor lift, stops nitrogen inflators in ARENA, makes the wheel aligner a must in extension workshops.'],
  [3, 'Bodyshop list', 'Adds spray booth, dent puller and paint-mixing scale: must have for Bodyshop on Wheels, optional in ARENA and NEXA.'],
]

const IDownload = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></svg>)

const PILOT_OUTLET = 'S01-01'      // the pilot workshop: its name comes from the server (site_name)
const TABS: [string, string][] = [['upload', 'Update the lists'], ['types', 'Machine types'], ['matrix', 'Which outlet needs what'],
  ['tasks', 'Maintenance tasks'], ['formats', 'Outlet formats'], ['bays', 'Bay types'], ['outlets', 'Outlets']]
const SHEET: Record<string, string> = { machine_types: 'Machine types', maintenance_tasks: 'Maintenance tasks', applicability: 'Which outlet needs what',
  outlets: 'Outlets', bay_types: 'Bay types', instructions: 'Instructions' }
const FIELD: Record<string, string> = { category: 'category', name: 'name', variants: 'variants', default_importance: 'importance',
  calibration_required: 'calibration', iot_kit_available: 'IoT kit' }
const EVIDENCE: Record<string, string> = { 'Photo+Checklist': 'Photo + checklist', Bill: 'Bill', Certificate: 'Certificate' }

/** "Must · 2", "Optional" or "N/A" instead of M:2 / opt / —. */
function RuleChip({ rule, qty }: { rule?: string | null; qty?: number | null }) {
  if (rule === 'Mandatory') return <span className="adm-chip must" title={`Mandatory: at least ${qty ?? 1}`}><ICheck size={11} /> Must · {qty ?? 1}</span>
  if (rule === 'Optional') return <span className="adm-chip opt" title="Optional: the outlet may have it">Optional</span>
  return <span className="adm-chip na" title="Not applicable to this format">N/A</span>
}
/** Rule text as written in the file ("Mandatory:2", "Optional", "N/A") -> chip. */
function RuleText({ text }: { text: string }) {
  const m = /^Mandatory:?(\d+)?$/i.exec(text.trim())
  return m ? <RuleChip rule="Mandatory" qty={Number(m[1] ?? 1)} /> : <RuleChip rule={/^optional$/i.test(text.trim()) ? 'Optional' : 'N/A'} />
}
const Variants = ({ v }: { v?: string | null }) => v
  ? <span className="adm-chips">{v.split('|').filter(Boolean).map((x) => <span key={x} className="adm-chip var">{x.trim()}</span>)}</span>
  : <span className="adm-hint">One kind</span>
const Code = ({ c }: { c: string }) => <span className="adm-code" title="Code used in the master file">{c}</span>

// ------------------------------------------------------------------ update the lists (upload flow)
function Upload({ typeName, fmtName, onPublished }: {
  typeName: Record<string, string>; fmtName: Record<string, string>; onPublished: () => void
}) {
  const file = useFileUrl()
  const input = useRef<HTMLInputElement>(null)
  const [f, setF] = useState<File | null>(null)
  const [over, setOver] = useState(false)
  const [res, setRes] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [notes, setNotes] = useState('')
  const [pub, setPub] = useState<Any>(null)
  const check = async (picked: File) => {
    setF(picked); setBusy(true); setErr(''); setRes(null); setPub(null)
    try { setRes(await postJSON('/api/v1/master/upload', { filename: picked.name, data: await readB64(picked) })) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const publish = async () => {
    setBusy(true); setErr('')
    try { setPub(await postJSON(`/api/v1/master/uploads/${res.id}/publish`, { notes })); onPublished() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const d = res?.diff
  const names: Record<string, string> = { ...typeName, ...(res?.type_names ?? {}) }
  const fmts: Record<string, string> = { ...fmtName, ...(res?.format_names ?? {}) }
  const tn = (c: string) => names[c] ?? c
  const taskLine = (s: string) => { const i = s.indexOf(': '); return i > 0 ? `${tn(s.slice(0, i))}: ${s.slice(i + 2)}` : s }
  const appChanges: { type: string; fmt: string; from: string; to: string }[] = (d?.applicability ?? []).map((s: string) => {
    const m = /^(.+?) \/ (.+?): (.+?) -> (.+)$/.exec(s)
    return m ? { type: m[1], fmt: m[2], from: m[3], to: m[4] } : { type: s, fmt: '', from: '', to: '' }
  })
  const nothing = d && !d.types.added.length && !d.types.changed.length && !d.types.retired.length && !d.tasks.added.length
    && !d.tasks.changed.length && !d.tasks.removed.length && !appChanges.length
    && !(d.outlets && (d.outlets.added.length || d.outlets.changed.length || d.outlets.removed.length))
  const stage = pub ? 5 : res && !res.errors.length ? 4 : res ? 3 : f ? 2 : 1
  const pick = (fl?: FileList | null) => { const x = fl?.[0]; if (x) check(x) }
  return (
    <div className="adm-pad adm">
      <div className="adm-steps">
        <div className={`adm-step ${stage === 1 ? 'on' : 'done'}`}>
          <div className="adm-step-title"><span className="adm-step-n">1</span>Get the file</div>
          <p>Start from the live lists, change rows in Excel, keep the header rows as they are.</p>
          <div className="adm-btns">
            <a className="btn btn-primary btn-ico" href={file('/api/v1/master/template.xlsx')}><IDownload /> Current lists (.xlsx)</a>
            <a className="btn btn-ico" href={file('/api/v1/master/template.xlsx?blank=true')}><IDownload /> Blank template</a>
          </div>
          <div className="adm-samples-h">Sample equipment lists (dummy, for the demo)</div>
          {SAMPLE_LISTS.map(([n, title, what]) => (
            <a key={n} className="adm-demo" href={file(`/api/v1/master/sample/${n}.xlsx`)}>
              <IDownload size={14} /><span><b>{n}. {title}</b><br />{what}</span>
            </a>))}
          <a className="adm-demo" href={file('/api/v1/master/demo-v2.xlsx')}>
            <IDownload size={14} /><span><b>Prepared version 2</b><br />The live lists plus one new machine type that becomes mandatory for NEXA rural outlets.</span>
          </a>
        </div>
        <div className={`adm-step ${stage === 2 ? 'on' : stage > 2 ? 'done' : ''}`}>
          <div className="adm-step-title"><span className="adm-step-n">2</span>Upload it</div>
          <p>Nothing changes yet: the file is only checked.</p>
          <div className={`dropzone adm-drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files) }}>
            <IUpload size={18} />
            <span>{f ? <b>{f.name}</b> : 'Drop the .xlsx file here or'}</span>
            <button className="btn btn-ico" disabled={busy} onClick={() => input.current?.click()}>{f ? 'Choose another file' : 'Choose file'}</button>
            <input ref={input} type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
          </div>
        </div>
        <div className={`adm-step ${stage === 3 ? 'on bad' : stage > 3 ? 'done' : ''}`}>
          <div className="adm-step-title"><span className="adm-step-n">3</span>Fix problems</div>
          {busy && !res ? <p>Checking every row…</p>
            : !res ? <p>Each row is checked: codes, frequencies, evidence, formats and outlets.</p>
              : res.errors.length ? <StatusChip kind="late" text={`${res.errors.length} problem${res.errors.length > 1 ? 's' : ''} to fix`} />
                : <StatusChip kind="ok" text="No problems found" />}
        </div>
        <div className={`adm-step ${stage === 4 ? 'on' : stage > 4 ? 'done' : ''}`}>
          <div className="adm-step-title"><span className="adm-step-n">4</span>Preview and publish</div>
          <p>{pub ? 'Published: workshops now see this list.' : 'Publishing replaces the current list; workshops then register only these types.'}</p>
        </div>
      </div>

      {err && <div className="adm-alert bad"><IXCircle size={16} /> {err}</div>}

      {res && res.errors.length > 0 && (
        <div className="card">
          <div className="card-head"><div><div className="card-title tone-bad">{res.errors.length} problem{res.errors.length > 1 ? 's' : ''} found: nothing was published</div>
            <div className="card-sub">Fix these rows in the file and upload it again</div></div></div>
          <div className="table-wrap"><table className="t adm-t">
            <thead><tr><th>Sheet</th><th className="num">Row</th><th>Problem</th></tr></thead>
            <tbody>{res.errors.map((e: Any, i: number) => <tr key={i}><td>{SHEET[e.sheet] ?? e.sheet}</td><td className="num">{e.row ?? 'Whole sheet'}</td><td>{e.message}</td></tr>)}</tbody>
          </table></div>
        </div>
      )}

      {res && !res.errors.length && d && !pub && (
        <div className="card">
          <div className="card-head"><div><div className="card-title">Preview: what changes against the current lists</div>
            <div className="card-sub">The file has {res.counts.types ?? 0} machine types, {res.counts.tasks ?? 0} maintenance tasks{res.counts.outlets != null ? ` and ${res.counts.outlets} outlets` : ''}</div></div></div>
          <div className="adm-diff">
            <div className="adm-diff-box add"><b>{d.types.added.length}</b><span>machine type{d.types.added.length === 1 ? '' : 's'} added</span></div>
            <div className="adm-diff-box chg"><b>{d.types.changed.length}</b><span>changed</span></div>
            <div className="adm-diff-box ret"><b>{d.types.retired.length}</b><span>retired</span></div>
            <div className="adm-diff-box"><b>{appChanges.length}</b><span>outlet-format rule{appChanges.length === 1 ? '' : 's'} changed</span></div>
          </div>
          {nothing && <div className="adm-pad"><StatusChip kind="ok" text="The file is the same as the live lists" /></div>}
          {(res.added_types ?? []).map((t: Any) => (
            <div key={t.type_code} className="adm-added">
              <div className="adm-added-head"><span className="adm-chip add-tag"><IPlus size={11} /> New</span><b>{t.name}</b><Code c={t.type_code} />
                <span className="adm-hint">{t.category}</span></div>
              <div className="adm-kv">
                <span>Kinds</span><Variants v={t.variants} />
                <span>Importance</span><span>{t.default_importance}{t.calibration_required ? ' · needs calibration' : ''}</span>
                <span>Needed in</span><span className="adm-chips">{t.rules.length ? t.rules.map((a: Any) => <span key={a.format_code} className="adm-chips">
                  <RuleChip rule={a.rule} qty={a.min_qty} /><span className="adm-fmt">{fmts[a.format_code] ?? a.format_code}</span></span>) : <span className="adm-hint">No outlet format yet</span>}</span>
                <span>Maintenance</span><span>{t.tasks.length ? t.tasks.map((x: Any) => `${x.task_name} (${x.frequency.toLowerCase()})`).join(' · ') : 'No tasks'}</span>
              </div>
            </div>))}
          {d.types.changed.length > 0 && <div className="adm-pad adm-list"><b>Changed</b>{d.types.changed.map((c: Any) =>
            <div key={c.type_code}>{tn(c.type_code)} <span className="adm-hint">({c.fields.map((x: string) => FIELD[x] ?? x).join(', ')})</span></div>)}</div>}
          {d.types.retired.length > 0 && <div className="adm-pad adm-list"><b>Retired</b>
            <div>{d.types.retired.map(tn).join(', ')}</div>
            <div className="adm-hint">Retired types cannot be added any more; existing machines keep their history.</div></div>}
          {appChanges.length > 0 && (
            <div className="table-wrap"><table className="t adm-t">
              <thead><tr><th>Machine type</th><th>Outlet format</th><th>Before</th><th>After</th></tr></thead>
              <tbody>{appChanges.slice(0, 40).map((a, i) => <tr key={i}><td>{tn(a.type)}</td><td>{fmts[a.fmt] ?? a.fmt}</td>
                <td>{a.from ? <RuleText text={a.from} /> : '—'}</td><td>{a.to ? <RuleText text={a.to} /> : '—'}</td></tr>)}</tbody>
            </table>{appChanges.length > 40 && <div className="foot-note">+{appChanges.length - 40} more rule changes</div>}</div>)}
          {(d.tasks.added.length + d.tasks.changed.length + d.tasks.removed.length > 0 || d.outlets) && (
            <div className="adm-pad adm-list">
              <b>Maintenance tasks</b>
              <div>{d.tasks.added.length} added · {d.tasks.changed.length} changed · {d.tasks.removed.length} removed</div>
              {[...d.tasks.added.map((s: string) => `Added: ${taskLine(s)}`), ...d.tasks.changed.map((s: string) => `Changed: ${taskLine(s)}`),
                ...d.tasks.removed.map((s: string) => `Removed: ${taskLine(s)}`)].slice(0, 8).map((s: string) => <div key={s} className="adm-hint">{s}</div>)}
              {d.outlets && <><b style={{ marginTop: 8 }}>Outlets</b><div>{d.outlets.added.length} added · {d.outlets.changed.length} changed · {d.outlets.removed.length} removed</div></>}
            </div>)}
          <div className="adm-publish">
            <div className="field" style={{ flex: 1, minWidth: 260 }}><label>Note for this version</label>
              <input placeholder="For example: adds the AC recovery machine for NEXA rural" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <button className="btn btn-primary btn-ico adm-big" disabled={busy || nothing} onClick={publish}><ICheckCircle size={15} /> Publish this list</button>
          </div>
        </div>
      )}
      {pub && (
        <div className="adm-alert good"><ICheckCircle size={16} /><span><b>Published</b> on {dateTimeIST(pub.published_at)} by {pub.published_by}. Add-machine screens now offer the types in this list.
          {' '}<a href="#/masters/matrix">See which outlet needs what</a></span></div>
      )}
      <div className="adm-hint">MSIL NDNC's "List of Equipment.xlsx" can be mapped to these columns once its headers are shared (column-mapping step: to be added).</div>
    </div>
  )
}

// ------------------------------------------------------------------ page
export default function Masters({ tab: tabProp }: { tab: string }) {
  const me = useSession()
  const file = useFileUrl()
  const m = usePoll<Any>('/api/v1/master', 120000)
  const d = m.data
  const tab = /^#\/masters\/?$/.test(window.location.hash) ? 'upload' : tabProp   // the update flow comes first for the Network Admin
  const [q, setQ] = useState('')
  const [fmtFilter, setFmtFilter] = useState('')
  const [fmt, setFmt] = useState({ code: '', name: '', note: '' })
  const [msg, setMsg] = useState('')
  const typeName = useMemo(() => Object.fromEntries((d?.types ?? []).map((t: Any) => [t.type_code, t.name])) as Record<string, string>, [d])
  const fmtName = useMemo(() => Object.fromEntries((d?.formats ?? []).map((f: Any) => [f.code, f.name])) as Record<string, string>, [d])
  const outletName = useMemo(() => Object.fromEntries((d?.outlets ?? []).map((o: Any) => [o.code, o.code === PILOT_OUTLET
    ? me?.site_name ?? o.name : o.name])) as Record<string, string>, [d, me])
  const rules = useMemo(() => {
    const r: Record<string, Any> = {}
    for (const a of d?.applicability ?? []) r[`${a.type_code}|${a.format_code}`] = a
    return r
  }, [d])
  const shownOutlets = useMemo(() => (d?.outlets ?? []).filter((o: Any) => (!fmtFilter || o.format_code === fmtFilter)
    && (!q || `${o.code} ${o.name} ${o.dealer_name} ${o.ro_name} ${o.city} ${o.state}`.toLowerCase().includes(q.toLowerCase()))), [d, q, fmtFilter])
  const saveFormat = async () => {
    setMsg('')
    try { const v = await postJSON('/api/v1/master/formats', fmt); setMsg(`Saved (list ${v.id}).`); setFmt({ code: '', name: '', note: '' }); m.reload() } catch (e) { setMsg((e as Error).message) }
  }
  if (!d) return <div className="loading">Loading master lists…</div>
  const fmts: Any[] = d.formats
  const liveTypes: Any[] = d.types.filter((t: Any) => !t.retired)
  const tasksOf = (tc: string) => d.tasks.filter((t: Any) => t.type_code === tc)
  const mustCount = (tc: string) => fmts.filter((f) => rules[`${tc}|${f.code}`]?.rule === 'Mandatory').length
  const optCount = (tc: string) => fmts.filter((f) => rules[`${tc}|${f.code}`]?.rule === 'Optional').length
  return (
    <div className="adm">
      <div className="adm-head">
        <div><h2>Master lists</h2>
          <div className="sub">Machine types, maintenance tasks and which outlet formats must have them. Workshops can register only the types listed here.</div></div>
        <div className="adm-actions">
          <a className="btn btn-ico" href={file('/api/v1/master/template.xlsx')}><IDownload /> Download current lists</a>
          <a className="btn btn-primary btn-ico" href="#/masters/upload"><IUpload size={15} /> Upload a new list</a>
        </div>
      </div>
      <div className="adm-stats">
        <div className="adm-stat"><span>Machine types</span><b>{liveTypes.length}</b><em>{d.types.length - liveTypes.length} retired</em></div>
        <div className="adm-stat"><span>Maintenance tasks</span><b>{d.tasks.length}</b><em>templates for new machines</em></div>
        <div className="adm-stat"><span>Outlet formats</span><b>{fmts.length}</b><em>{d.bay_types.length} bay types</em></div>
        <div className="adm-stat"><span>Outlets</span><b>{d.outlets.length.toLocaleString('en-IN')}</b><em>{d.dealers.length} dealers · {d.ros.length} ROs</em></div>
      </div>
      <div className="card">
        <div className="card-head adm-tabs-head"><div className="tabs" role="tablist">
          {TABS.map(([k, l]) => <a key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} href={`#/masters/${k}`}>
            {l}</a>)}
        </div></div>

        {tab === 'upload' && <Upload typeName={typeName} fmtName={fmtName} onPublished={m.reload} />}

        {tab === 'types' && (
          <div className="table-wrap adm-top"><table className="t adm-t">
            <thead><tr><th>Machine type</th><th>Category</th><th>Kinds</th><th>How important</th><th>Calibration</th><th>IoT kit</th><th className="num">Tasks</th><th>Needed in</th></tr></thead>
            <tbody>{d.types.map((t: Any) => (
              <tr key={t.type_code} className={t.retired ? 'row-muted' : ''}>
                <td><span className="adm-name"><span className="eq-ico"><CatIcon id={t.icon} size={14} /></span><span><b>{t.name}</b><br /><Code c={t.type_code} />
                  {t.retired ? <span className="adm-chip na"> Retired</span> : null}</span></span></td>
                <td>{t.category}</td><td><Variants v={t.variants} /></td>
                <td>{t.default_importance === 'Very important' ? <span className="adm-chip imp">Very important</span> : <span className="adm-chip opt">Normal</span>}</td>
                <td>{t.calibration_required ? <span className="adm-yes"><ICheck size={13} /> Needed</span> : <span className="adm-hint">No</span>}</td>
                <td>{t.iot_kit_available ? <span className="adm-yes"><ICheck size={13} /> Available</span> : <span className="adm-hint">No</span>}</td>
                <td className="num">{tasksOf(t.type_code).length}</td>
                <td>{t.retired ? '—' : <a href="#/masters/matrix">Must in {mustCount(t.type_code)} · optional in {optCount(t.type_code)}</a>}</td>
              </tr>))}</tbody>
          </table></div>
        )}

        {tab === 'matrix' && (
          <>
            <div className="adm-pad adm-legend"><span>Which machine types each outlet format must or may have:</span>
              <RuleChip rule="Mandatory" qty={2} /><span className="adm-hint">must have at least 2</span>
              <RuleChip rule="Optional" /><span className="adm-hint">may have</span><RuleChip rule="N/A" /><span className="adm-hint">does not apply</span></div>
            <div className="table-wrap"><table className="t adm-t adm-matrix">
              <thead><tr><th>Machine type</th>{fmts.map((f) => <th key={f.code} className="fmt" title={`Code ${f.code}${f.note ? ` · ${f.note}` : ''}`}>{f.name}</th>)}</tr></thead>
              <tbody>{liveTypes.map((t: Any) => (
                <tr key={t.type_code}><td><span className="adm-name"><span className="eq-ico"><CatIcon id={t.icon} size={14} /></span><b>{t.name}</b></span></td>
                  {fmts.map((f) => { const a = rules[`${t.type_code}|${f.code}`]; return <td key={f.code} className="cell"><RuleChip rule={a?.rule} qty={a?.min_qty} /></td> })}</tr>))}</tbody>
            </table></div>
          </>
        )}

        {tab === 'tasks' && (
          <div className="table-wrap adm-top"><table className="t adm-t">
            <thead><tr><th>Task</th><th>Kind of task</th><th>How often</th><th>Reminder</th><th>Done by</th><th>Proof needed</th></tr></thead>
            <tbody>{liveTypes.map((t: Any) => [
              <tr key={t.type_code} className="adm-group"><td colSpan={6}><span className="adm-name"><CatIcon id={t.icon} size={14} /> {t.name}<span className="adm-hint"> · {tasksOf(t.type_code).length} task(s)</span></span></td></tr>,
              ...tasksOf(t.type_code).map((x: Any) => <tr key={x.id}><td>{x.task_name}</td><td><span className={`adm-chip ${x.task_type === 'Calibration' ? 'imp' : 'opt'}`}>{x.task_type}</span></td>
                <td>{x.frequency}</td><td>{x.reminder_days ? `${x.reminder_days} day${x.reminder_days > 1 ? 's' : ''} before` : 'On the day'}</td>
                <td>{x.default_done_by}</td><td>{EVIDENCE[x.mandatory_evidence] ?? x.mandatory_evidence}</td></tr>),
            ])}</tbody>
          </table></div>
        )}

        {tab === 'formats' && (
          <div className="adm-cols adm-pad">
            <div className="table-wrap"><table className="t adm-t">
              <thead><tr><th>Outlet format</th><th className="num">Outlets</th><th className="num">Must-have machine types</th><th>Note</th></tr></thead>
              <tbody>{fmts.map((f) => <tr key={f.code}><td><b>{f.name}</b><br /><Code c={f.code} /></td>
                <td className="num">{d.outlets.filter((o: Any) => o.format_code === f.code).length}</td>
                <td className="num">{liveTypes.filter((t: Any) => rules[`${t.type_code}|${f.code}`]?.rule === 'Mandatory').length}</td>
                <td>{f.note ? <span className="adm-chip note">{f.note}</span> : <span className="adm-hint">—</span>}</td></tr>)}</tbody>
            </table></div>
            <div className="adm-form-card">
              <div className="card-title">Add or rename an outlet format</div>
              <div className="adm-hint">Saving publishes a new version. A new format starts with every machine type as N/A.</div>
              <div className="field"><label>Code</label><input placeholder="For example NEXA_RURAL" value={fmt.code} onChange={(e) => setFmt({ ...fmt, code: e.target.value.toUpperCase() })} />
                <div className="hint">Capital letters, digits and _. Use an existing code to rename that format.</div></div>
              <div className="field"><label>Name shown on screens</label><input placeholder="For example NEXA rural (compact)" value={fmt.name} onChange={(e) => setFmt({ ...fmt, name: e.target.value })} /></div>
              <div className="field"><label>Note (optional)</label><input placeholder="For example: scope to confirm with MSIL" value={fmt.note} onChange={(e) => setFmt({ ...fmt, note: e.target.value })} /></div>
              <div><button className="btn btn-primary btn-ico" disabled={!fmt.code || !fmt.name} onClick={saveFormat}><ICheckCircle size={14} /> Save as a new version</button></div>
              {msg && <div className="hint">{msg}</div>}
            </div>
          </div>
        )}

        {tab === 'bays' && (
          <div className="table-wrap adm-top"><table className="t adm-t">
            <thead><tr><th>Bay type</th><th>Code</th></tr></thead>
            <tbody>{d.bay_types.map((b: Any) => <tr key={b.code}><td><b>{b.name}</b></td><td><Code c={b.code} /></td></tr>)}</tbody>
          </table></div>
        )}

        {tab === 'outlets' && (
          <>
            <div className="adm-filter">
              <div className="field" style={{ flex: 1, minWidth: 260 }}><label>Search</label>
                <input placeholder="Outlet, dealer, RO, city or state" value={q} onChange={(e) => setQ(e.target.value)} /></div>
              <div className="field" style={{ minWidth: 220 }}><label>Outlet format</label>
                <select value={fmtFilter} onChange={(e) => setFmtFilter(e.target.value)}><option value="">All formats</option>
                  {fmts.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}</select></div>
              <div className="adm-hint" style={{ paddingBottom: 9 }}>Showing {Math.min(shownOutlets.length, 300)} of {shownOutlets.length.toLocaleString('en-IN')}</div>
            </div>
            <div className="table-wrap"><table className="t adm-t">
              <thead><tr><th>Outlet</th><th>Format</th><th>Dealer</th><th>Regional office</th><th>City, state</th></tr></thead>
              <tbody>{shownOutlets.slice(0, 300).map((o: Any) => (
                <tr key={o.code}><td><b>{outletName[o.code]}</b>{outletName[o.code] !== o.name && <span className="adm-chip must" style={{ marginLeft: 6 }}>Pilot</span>}<br /><Code c={o.code} /></td>
                  <td title={`Code ${o.format_code}`}>{fmtName[o.format_code] ?? o.format_code}</td><td>{o.dealer_name}</td>
                  <td>RO {o.ro_name}<br /><span className="adm-hint">{o.region} region</span></td><td>{o.city}, {o.state}</td></tr>))}</tbody>
            </table>{!shownOutlets.length && <div className="empty">No outlet matches.</div>}</div>
          </>
        )}

      </div>
    </div>
  )
}
