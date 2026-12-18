"""Equipment register, service planning (dues), service documents and the reminder feed.

  register / edit equipment ........ Planner.register_equipment / update_equipment / retire_equipment
  service dues and planning ........ Planner.planning (+ plan CRUD)
  alerts and reminders ............. Planner.reminders
  service completion ............... Planner.complete / resolve_ticket / records (documents are optional)
  documents (challans, POs, ...) ... Planner.add_documents / documents (uploaded from the shop-floor screens or the dashboard)

Everything a user creates here (registered equipment, edited plans, completed services and their documents)
is kept across demo re-seeds: see export_user_data / import_user_data, used by seed.py.
"""
import base64
import binascii
import json
import random
import re
import secrets
import sqlite3
import time
import zlib

from shared.registry import (EDITABLE_FIELDS, EQUIPMENT, EQUIPMENT_BY_ID, ESCALATION_TO, LIFT_BY_ID, LIFT_EDITABLE, LIFT_IDS, LIFT_IOT,
                             RETIRE_FIELDS, TECH_BY_ID, VENDOR_BY_ID, apply_equipment_record, asset_info)

from .analytics import DAY
from .db import DB_PATH, Database

IST_OFFSET = 19800
OPEN_STATES = ("open", "assigned", "in_progress", "waiting_parts")
PROOF_DIR = DB_PATH.parent / "proofs"
MAX_PROOF_BYTES = 6 * 1024 * 1024
MAX_PROOFS = 5
ALLOWED_MIME = {"application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp",
                "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/mpeg": ".mp3"}
MAGIC = {"application/pdf": (b"%PDF",), "image/png": (b"\x89PNG",), "image/jpeg": (b"\xff\xd8\xff",), "image/webp": (b"RIFF",),
         "audio/webm": (b"\x1a\x45\xdf\xa3",), "audio/ogg": (b"OggS",), "audio/mp4": (b"",), "audio/mpeg": (b"ID3", b"\xff\xfb", b"\xff\xf3")}
PROOF_KINDS = ("invoice", "challan", "po", "service_report", "photo", "certificate", "voice_note", "other")
DOC_LABEL = {"invoice": "Invoice", "challan": "Delivery challan", "po": "Purchase order", "service_report": "Maintenance report",
             "photo": "Photo", "certificate": "Certificate", "voice_note": "Voice note", "other": "Document"}
CRITICALITY = ("Normal", "Very important")
LEGACY_IMPORTANCE = {"Low": "Normal", "Medium": "Normal", "High": "Very important", "Critical": "Very important"}
SERVICE_KINDS = ("Planned maintenance", "Calibration", "Inspection", "Other maintenance")
OLD_KINDS = {"Planned service": "Planned maintenance", "Other service": "Other maintenance"}
EVERY_LABEL = {1: "Daily", 7: "Weekly", 30: "Monthly", 91: "Quarterly", 182: "Half-yearly", 365: "Yearly"}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def day0(ts):
    """Start of the IST day containing ts."""
    return ((ts + IST_OFFSET) // DAY) * DAY - IST_OFFSET


def _is_lube(plan_id):
    return plan_id.startswith("PL-GF-L") and plan_id.endswith("-M")


def every_label(days):
    return EVERY_LABEL.get(days) or (f"Every {days // 30} months" if days % 30 == 0 and days >= 60 else f"Every {days} days")


def _text(v, name, maxlen, required=False):
    v = "" if v is None else str(v).strip()
    if required and not v:
        raise ValueError(f"{name} is required")
    if len(v) > maxlen:
        raise ValueError(f"{name} is too long (max {maxlen} characters)")
    return v


def _num(v, name, lo, hi, default=None):
    if v in (None, ""):
        if default is None:
            raise ValueError(f"{name} is required")
        return default
    try:
        n = float(v)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be a number")
    if not lo <= n <= hi:
        raise ValueError(f"{name} must be between {lo:g} and {hi:g}")
    return n


# ------------------------------------------------------------------------------------ sample documents (seed data)
def make_pdf(lines):
    """Tiny one-page PDF (Helvetica) used for the sample invoices and reports in the demo data."""
    def esc(t):
        return t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    body = ["BT /F1 12 Tf 56 780 Td 18 TL"] + [f"({esc(l)}) Tj T*" for l in lines] + ["ET"]
    stream = "\n".join(body).encode("latin-1", "replace")
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
            b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offs = bytearray(b"%PDF-1.4\n"), []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n".encode() + b"0000000000 65535 f \n"
    for o in offs:
        out += f"{o:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


# ------------------------------------------------------------------------------------ seed plans
LIFT_TASKS = [   # key, task, every (days), remind (days before), earliest / latest first-due offset from today
    # greasing is usage-based with the IoT kit: every 500 lift cycles, or earlier on a friction alert (motor current creep +
    # high-frequency vibration). The 3-month calendar date is only the fallback. See backend/liftiot.py.
    ("D", "Pre-use check: arms, pads, safety latches and limit switches", 1, 0, 0, 0),
    ("M", "Grease lead screws and nuts; check safety latches and limit switches", 90, 7, 0, 0),
    # twin-motor lift with electronic synchronisation: no synchronising belt or chain to tension
    ("Q", "Lifting-nut wear, anchor-bolt torque and electrical check", 91, 7, 15, 80),
    ("Y", "Annual load test and safety certificate", 365, 30, 60, 280),
]

# asset -> [(task, every days, remind days, due in days from today, vendor id)]
EQ_PLANS = {
    "EQ-01": [("Quarterly PM visit: cameras, targets, turntables and field calibration (AMC)", 91, 7, 26, "V-01"),
              ("Camera lens and target cleaning", 30, 3, 3, None)],
    "EQ-02": [("Half-yearly PM: shaft and flange cleaning and lubrication, self-calibration (AMC)", 182, 14, 84, "V-01"),
              ("Self-calibration with test weight", 30, 3, 12, None)],
    "EQ-05": [("Annual NABL calibration certificate (AMC)", 365, 30, 150, "V-04"),
              ("Check visit: leak test, HC residue and zero check", 182, 14, 41, "V-04")],
    "EQ-06": [("Lubricate mount head and clamps", 30, 3, 9, None), ("Pneumatic check", 91, 7, 33, None)],
    "EQ-07": [("Torque calibration", 182, 14, 57, "V-01")],
    "EQ-08": [("Membrane and filter check", 91, 7, 14, None)],
    "EQ-09": [("Lead and clamp inspection", 30, 3, 9, None)],
    "EQ-12": [("Meter accuracy check", 91, 7, 5, None)],
}


# completed services with sample documents: asset, plan, days ago, who (id), name, cost, summary, document kind
SAMPLES = [
    ("EQ-09", "PL-EQ-09-1", 21, "T-01", "Suresh M", 0, "Leads, clamps and terminals inspected; one clamp tightened.", "service_report"),
    ("EQ-07", "PL-EQ-07-1", 125, "V-01", "Precision Garage Equipment Services", 1200, "Torque calibration of 6 impact wrenches; 1 wrench adjusted.", "invoice"),
    ("EQ-08", "PL-EQ-08-1", 77, "T-01", "Suresh M", 0, "Membrane and inline filter checked, purity 97.8% N2.", "service_report"),
]
ELECTRICAL = {"batt"}


def seed_plans(db, now):
    D0 = day0(now)
    rows = []
    for lid in LIFT_IDS:
        r = random.Random(f"plan-{lid}")
        for key, task, every, remind, lo, hi in LIFT_TASKS:
            vendor = "V-05" if key == "Y" else None      # load test and safety certificate by the lift service vendor
            due = D0 + r.randint(lo, hi) * DAY + 12 * 3600
            if key == "M":                                # last greasing as in the lift history (LIFT_IOT)
                due = D0 + (every - LIFT_IOT[lid]["greased_days_ago"][0]) * DAY + 12 * 3600
            if key == "D":                                # daily pre-use check: done yesterday, due today
                due = D0 + 9 * 3600
            rows.append((f"PL-{lid}-{key}", lid, task, every, remind, due, vendor, "seed"))
    for eid, tasks in EQ_PLANS.items():
        for i, (task, every, remind, due_in, vendor) in enumerate(tasks, 1):
            rows.append((f"PL-{eid}-{i}", eid, task, every, remind, D0 + due_in * DAY + 12 * 3600, vendor, "seed"))
    db.many("INSERT INTO service_plans(id, asset_id, task, every_days, remind_days, first_due, vendor_id, source, created_at) "
            f"VALUES(?,?,?,?,?,?,?,?,{now})", rows)

    # the previous completion of every task, so "last done" shows who did it and when. Tasks done by a contract vendor
    # (AMC / calibration) are linked to that contract's latest visit instead of getting a second record.
    skip = {smp[1] for smp in SAMPLES}
    hist = []
    for pid, aid, task, every, _remind, first_due, vendor, _src in rows:
        uid = f"SR-P{zlib.crc32(pid.encode()) % 10 ** 6:06d}"
        if vendor and db.one("SELECT id FROM contracts WHERE asset_id=? AND vendor_id=? LIMIT 1", (aid, vendor)):
            kind = "Calibration" if "calibration certificate" in task.lower() else "PM visit"
            visit = db.one("SELECT id FROM service_log WHERE asset_id=? AND kind=? AND plan_id IS NULL AND ts <= ? "
                           "ORDER BY ts DESC LIMIT 1", (aid, kind, now))
            if visit:
                db.x("UPDATE service_log SET plan_id=?, uid=? WHERE id=?", (pid, uid, visit["id"]))
                continue
        ts = first_due - every * DAY - 1.5 * 3600
        if pid in skip or ts > now - 3600:
            continue
        cat = (EQUIPMENT_BY_ID.get(aid) or {}).get("cat_id")
        who = VENDOR_BY_ID[vendor]["name"] if vendor in VENDOR_BY_ID else "Ramesh K" if cat in ELECTRICAL else "Suresh M"
        hist.append((aid, ts, "Planned maintenance", vendor, task, 600.0 if vendor else None, uid, pid, who))   # vendor visit charge
    db.many("INSERT INTO service_log(asset_id, ts, kind, vendor_id, summary, cost, uid, plan_id, done_by, source) "
            "VALUES(?,?,?,?,?,?,?,?,?, 'seed')", hist)


def _sample_proof(db, ref_kind, ref_id, kind, filename, lines, ts, ref_no=None, note=None):
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    pid = f"PF-S{zlib.crc32(f'{ref_kind}/{ref_id}/{kind}'.encode()) % 10 ** 6:06d}"
    data = make_pdf(lines)
    (PROOF_DIR / f"{pid}.pdf").write_bytes(data)
    db.x("INSERT OR REPLACE INTO proofs(id, ref_kind, ref_id, kind, filename, mime, size, path, uploaded_at, uploaded_by, ref_no, note, "
         "doc_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
         (pid, ref_kind, ref_id, kind, filename, "application/pdf", len(data), f"{pid}.pdf", ts, "Demo data", ref_no, note, ts))


def seed_samples(db, now, tickets):
    """A few completed services with sample documents, so the document trail is visible from the first start."""
    def vendor_name(vid):
        return VENDOR_BY_ID[vid]["name"] if vid in VENDOR_BY_ID else "In-house stores"

    for t in tickets:
        if t["asset_kind"] != "lift" or (t["cost"] or 0) < 1500 or t["status"] != "closed":
            continue
        dt = time.strftime("%d %b %Y", time.gmtime(t["resolved_at"] + IST_OFFSET))
        _sample_proof(db, "ticket", t["id"], "invoice", f"Invoice-{t['id']}.pdf", [
            "SAMPLE TAX INVOICE  (demo data - not a real document)", "",
            f"Supplier : {vendor_name(t['assignee_id'])}", f"Invoice  : SINV/{t['id'][-4:]}/26   Date: {dt}",
            f"Asset    : {asset_info(t['asset_id'])['name']}", f"Work     : {t['title']}", "",
            f"Amount   : Rs {t['cost']:,.0f}  (incl. GST)", "", "Generated by the Astrikos IEMS demo seed."], t["resolved_at"] + 3600,
            ref_no=f"SINV/{t['id'][-4:]}/26")
        if t["title"].startswith("Drive belt worn"):      # the belt came in on a delivery challan the next day
            _sample_proof(db, "asset", t["asset_id"], "challan", f"Delivery-challan-{t['id'][-4:]}.pdf", [
                "SAMPLE DELIVERY CHALLAN  (demo data - not a real document)", "",
                f"From     : {vendor_name(t['assignee_id'])}", f"Challan  : DC/{t['id'][-4:]}/26   Date: {dt}",
                f"Asset    : {asset_info(t['asset_id'])['name']}", "Items    : Synchronising belt - 1 no.; belt tensioner - 1 no."],
                t["opened_at"] + 26 * 3600, ref_no=f"DC/{t['id'][-4:]}/26", note="Belt and tensioner delivered by the lift vendor")

    for aid, plan, ago, who, name, cost, summary, kind in SAMPLES:
        ts = day0(now) - ago * DAY + 11 * 3600
        uid = f"SR-S{plan[-4:].replace('-', '')}"
        db.x("INSERT INTO service_log(asset_id, ts, kind, vendor_id, summary, cost, uid, plan_id, done_by, source) "
             "VALUES(?,?,?,?,?,?,?,?,?, 'seed')", (aid, ts, "Planned maintenance", who if who in VENDOR_BY_ID else None, summary, cost,
                                                   uid, plan, name))
        dt = time.strftime("%d %b %Y", time.gmtime(ts + IST_OFFSET))
        head = "SAMPLE TAX INVOICE" if kind == "invoice" else "SAMPLE SERVICE REPORT"
        lines = [f"{head}  (demo data - not a real document)", "", f"Done by  : {name}", f"Date     : {dt}",
                 f"Asset    : {asset_info(aid)['name']}", f"Work     : {summary}"]
        if cost:
            lines += ["", f"Amount   : Rs {cost:,.0f}  (incl. GST)"]
        _sample_proof(db, "service", uid, kind, f"{'Invoice' if kind == 'invoice' else 'Service-report'}-{uid}.pdf", lines, ts + 2 * 3600)

    for t in tickets:       # open tyre-changer repair: seal kit ordered against a purchase order
        if t["asset_id"] == "EQ-06" and t["status"] == "waiting_parts":
            ts = t["opened_at"] + 3 * 3600
            _sample_proof(db, "asset", "EQ-06", "po", "PO-seal-kit.pdf", [
                "SAMPLE PURCHASE ORDER  (demo data - not a real document)", "",
                "To       : Local tyre-equipment dealer", f"PO no.   : PO/26/0311   Date: {time.strftime('%d %b %Y', time.gmtime(ts + IST_OFFSET))}",
                f"Asset    : {asset_info('EQ-06')['name']}", "Items    : Bead breaker cylinder seal kit - 1 no.", "",
                "Amount   : Rs 1,450  (incl. GST)"], ts, ref_no="PO/26/0311", note="Seal kit for the bead breaker cylinder")


# ------------------------------------------------------------------------------------ keep user data across re-seeds
def export_user_data(path):
    """Read everything users created from an existing database file (None if there is nothing usable)."""
    if not path.exists():
        return None
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    try:
        from .governance import export as gov_export
        q = {"equipment_reg": "SELECT * FROM equipment_reg",
             "service_plans": "SELECT * FROM service_plans WHERE source='user'",
             "service_log": "SELECT * FROM service_log WHERE source='user'",
             "proofs": "SELECT * FROM proofs WHERE ref_kind IN ('service', 'asset') AND uploaded_by IS NOT 'Demo data'"}
        out = {t: [dict(r) for r in conn.execute(sql).fetchall()] for t, sql in q.items()}
        out["_governance"] = gov_export(conn)
        return out
    except sqlite3.Error:
        return None
    finally:
        conn.close()


def import_user_data(db, data):
    from .governance import import_ as gov_import
    gov = (data or {}).pop("_governance", None) if data else None
    for table, rows in (data or {}).items():
        for r in rows:
            r = {k: v for k, v in r.items() if not (table == "service_log" and k == "id")}
            cols = ", ".join(r)
            db.x(f"INSERT OR REPLACE INTO {table}({cols}) VALUES({', '.join('?' * len(r))})", tuple(r.values()))
    gov_import(db, gov)


# ------------------------------------------------------------------------------------ the planner
class Planner:
    def __init__(self, db: Database, cmms):
        self.db = db
        self.cmms = cmms
        PROOF_DIR.mkdir(parents=True, exist_ok=True)
        self.load_registry()

    # ------------------------------------------------------------ register
    def load_registry(self):
        for r in self.db.q("SELECT * FROM equipment_reg ORDER BY created_at"):
            apply_equipment_record({"id": r["id"], "source": r["source"], "data": json.loads(r["data"])})

    def _clean_equipment(self, body, lift=False, partial=False):
        out = {}
        spec = [("name", 120, True), ("category", 80, True), ("cat_id", 30, True), ("group", 40, True), ("make", 80, False),
                ("model", 80, False), ("serial", 60, False), ("asset_tag", 40, False), ("location", 120, False),
                ("notes", 500, False)]
        for key, maxlen, req in spec:
            if key not in body and partial:
                continue
            if lift and key not in LIFT_EDITABLE:
                continue
            out[key] = _text(body.get(key), key.replace("_", " "), maxlen, required=req)
        for key in ("installed", "warranty_end"):
            if key in body or not partial:
                v = _text(body.get(key), key.replace("_", " "), 10)
                if v and not DATE_RE.match(v):
                    raise ValueError(f"{key.replace('_', ' ')} must be a date (YYYY-MM-DD)")
                out[key] = v
        if "criticality" in body or not partial:
            c = LEGACY_IMPORTANCE.get(body.get("criticality"), body.get("criticality")) or "Normal"
            if c not in CRITICALITY:
                raise ValueError("'How important?' must be Normal or Very important")
            out["criticality"] = c
        if "purchase_date" in body or not partial:
            v = _text(body.get("purchase_date"), "purchase date", 10)
            if v and not DATE_RE.match(v):
                raise ValueError("purchase date must be a date (YYYY-MM-DD)")
            out["purchase_date"] = v
        if "purchase_cost" in body or not partial:
            v = body.get("purchase_cost")
            out["purchase_cost"] = None if v in (None, "") else _num(v, "purchase cost", 0, 100_000_000)
        for key in ("bay_id", "type_code"):
            if key in body and not (lift and key == "type_code"):
                out[key] = _text(body.get(key), key.replace("_", " "), 30)
        if not lift and ("qty" in body or not partial):
            out["qty"] = int(_num(body.get("qty"), "quantity", 1, 999, default=1))
        return out

    def _check_serial(self, serial, own_id=None, make=None):
        """Block the same make + serial number anywhere in the network (REQ007). Only the pilot outlet holds machine
        records in this demo, so 'anywhere' is the pilot register today."""
        s = (serial or "").strip().lower()
        if not s or s in ("per unit", "per pit", "per pump", "—", "-"):
            return
        mk = (make or "").strip().lower()
        own = next((e for e in [*EQUIPMENT, *LIFT_BY_ID.values()] if e["id"] == own_id), {})
        mk = mk or str(own.get("make", "")).strip().lower()
        for e in [*EQUIPMENT, *LIFT_BY_ID.values()]:
            if e["id"] != own_id and str(e.get("serial", "")).strip().lower() == s and (not mk or str(e.get("make", "")).strip().lower() == mk):
                where = "deactivated, " if e.get("retired") else ""
                raise ValueError(f"Duplicate: {e.get('make', '')} serial {serial} is already registered as {e['id']} "
                                 f"({e.get('name', '')}, {where}Pilot workshop {e.get('location', '')})")

    def _next_eq(self):
        # also skip ids still held by stored records (e.g. edits to equipment no longer in the built-in list)
        ids = [e["id"] for e in EQUIPMENT] + [r["id"] for r in self.db.q("SELECT id FROM equipment_reg")]
        n = max(int(i.split("-")[1]) for i in ids if re.fullmatch(r"EQ-\d+", i)) + 1
        return f"EQ-{n:02d}", f"PWA-EQ-{n:03d}"

    def register_equipment(self, body, now=None):
        now = now or time.time()
        data = self._clean_equipment(body)
        self._check_serial(data.get("serial"), make=data.get("make"))
        eid, tag = self._next_eq()
        if data.get("asset_tag"):
            if any(e.get("asset_tag") == data["asset_tag"] for e in [*EQUIPMENT, *LIFT_BY_ID.values()]):
                raise ValueError(f"QR / asset tag {data['asset_tag']} is already in use")
        else:
            data["asset_tag"] = tag
        data["registered_on"] = now
        plans = body.get("plan") or []
        if len(plans) > 30:
            raise ValueError("too many plan tasks (max 30)")
        cleaned = [self._clean_plan(p, now) for p in plans]
        self.db.x("INSERT INTO equipment_reg(id, source, data, created_at, updated_at) VALUES(?, 'user', ?, ?, ?)",
                  (eid, json.dumps(data), now, now))
        apply_equipment_record({"id": eid, "source": "user", "data": data})
        for p in cleaned:
            self._insert_plan(eid, p, now)
        return self._equipment_items(now, only=[eid])[0]

    def update_equipment(self, eid, body, now=None):
        now = now or time.time()
        is_lift = eid in LIFT_BY_ID
        if not is_lift and eid not in EQUIPMENT_BY_ID:
            raise ValueError("unknown equipment")
        clean = self._clean_equipment(body, lift=is_lift, partial=True)
        if not clean.get("asset_tag"):
            clean.pop("asset_tag", None)        # the QR tag cannot be blanked; it is already printed on the machine
        if "retired" in body and not is_lift and body["retired"] is False:
            clean.update({"retired": False, "retired_on": None, "retired_reason": ""})
        if "serial" in clean or "make" in clean:
            self._check_serial(clean.get("serial", (LIFT_BY_ID.get(eid) or EQUIPMENT_BY_ID.get(eid) or {}).get("serial")), own_id=eid,
                               make=clean.get("make"))
        if clean.get("asset_tag") and any(e.get("asset_tag") == clean["asset_tag"] and e["id"] != eid
                                          for e in [*EQUIPMENT, *LIFT_BY_ID.values()]):
            raise ValueError(f"QR / asset tag {clean['asset_tag']} is already in use")
        self._save_register(eid, clean, now)
        return self._equipment_items(now, only=[eid], include_retired=True)[0]

    def retire_equipment(self, eid, reason, now=None):
        now = now or time.time()
        if eid in LIFT_BY_ID:
            raise ValueError("IoT-monitored lifts cannot be removed here (decommission the gateway first)")
        if eid not in EQUIPMENT_BY_ID:
            raise ValueError("unknown equipment")
        open_t = self.db.one("SELECT COUNT(*) n FROM tickets WHERE asset_id=? AND status IN ('open','assigned','in_progress','waiting_parts')",
                             (eid,))["n"]
        if open_t:
            raise ValueError("Close the open breakdown ticket(s) on this equipment before removing it")
        self._save_register(eid, {"retired": True, "retired_on": now, "retired_reason": _text(reason, "reason", 200)}, now)
        return {"id": eid, "retired": True}

    def _save_register(self, eid, changes, now):
        row = self.db.one("SELECT * FROM equipment_reg WHERE id=?", (eid,))
        if row:
            data = {**json.loads(row["data"]), **changes}
            source = row["source"]
        else:
            source = "user" if EQUIPMENT_BY_ID.get(eid, {}).get("source") == "user" else "patch"
            data = dict(changes)
        self.db.x("INSERT OR REPLACE INTO equipment_reg(id, source, data, created_at, updated_at) VALUES(?,?,?,?,?)",
                  (eid, source, json.dumps(data), (row or {}).get("created_at") or now, now))
        apply_equipment_record({"id": eid, "source": source, "data": data})

    # ------------------------------------------------------------ equipment list
    def _equipment_items(self, now, only=None, include_retired=False):
        open_t = {}
        for t in self.db.q("SELECT id, asset_id, title, status, impact, priority, stop_use FROM tickets WHERE status IN "
                           "('open','assigned','in_progress','waiting_parts')"):
            open_t.setdefault(t["asset_id"], []).append(t)
        plans = {}
        for p in self._plan_views(now):
            plans.setdefault(p["asset_id"], []).append(p)
        last = {}
        for r in self.db.q("SELECT l.* FROM service_log l JOIN (SELECT asset_id, MAX(ts) m FROM service_log "
                           "WHERE kind != 'Contract renewed' GROUP BY asset_id) x ON x.asset_id=l.asset_id AND x.m=l.ts"):
            last.setdefault(r["asset_id"], r)
        proofed = self._proofed()
        items = []
        rows = [*({**l, "name": f"2-Post Lift {l['id']}", "category": "Two-post lift", "group": "Vehicle lifts",
                   "location": l.get("location") or f"{l['floor_name']} · Bay {l['bay']:02d}", "kind": "lift"} for l in LIFT_BY_ID.values()),
                *({**e, "kind": "equipment"} for e in EQUIPMENT)]
        for e in rows:
            if only and e["id"] not in only:
                continue
            if e.get("retired") and not include_retired:
                continue
            tk = open_t.get(e["id"], [])
            pl = sorted(plans.get(e["id"], []), key=lambda p: p["due"])
            lr = last.get(e["id"])
            c = None
            if e["kind"] == "equipment":
                cv = self.cmms._contract_view(self.cmms.current_contract(e["id"]), now)
                if cv:
                    c = {"id": cv["id"], "kind": cv["kind"], "vendor": cv["vendor"]["name"], "end_ts": cv["end_ts"],
                         "days_left": cv["days_left"], "status": cv["status"]}
            items.append({
                "id": e["id"], "kind": e["kind"], "name": e["name"], "category": e["category"], "cat_id": e.get("cat_id"),
                "group": e.get("group") or "Workshop machinery", "make": e.get("make", ""), "model": e.get("model", ""),
                "serial": e.get("serial", ""), "asset_tag": e.get("asset_tag", ""), "location": e.get("location", ""),
                "installed": e.get("installed", ""), "warranty_end": e.get("warranty_end", ""),
                "criticality": e.get("criticality", "Medium"), "qty": e.get("qty", 1), "notes": e.get("notes", ""),
                "source": e.get("source", "seed"), "retired": bool(e.get("retired")), "retired_reason": e.get("retired_reason", ""),
                "floor": e.get("floor"), "bay": e.get("bay"),
                "iot": e["kind"] == "lift", "drilldown": f"#/lift/{e['id']}" if e["kind"] == "lift" else None,
                # one status, the same words everywhere: OK / Working a little / Not working / Stop using (safety)
                "status": ("stopped" if any(t.get("stop_use") for t in tk) else "down" if any(t["impact"] == "down" for t in tk) else
                           "stopped" if c and c["kind"] == "Calibration" and c["days_left"] < 0 else "limited" if tk else "running"),
                "bay_id": e.get("bay_id"), "purchase_date": e.get("purchase_date", ""), "purchase_cost": e.get("purchase_cost"),
                "type_code": e.get("type_code", ""),
                "open_tickets": tk,
                "plan": {"count": len(pl), "overdue": sum(1 for p in pl if p["state"] == "overdue"),
                         "due_soon": sum(1 for p in pl if p["state"] == "due_soon"),
                         "next": ({k: pl[0][k] for k in ("id", "task", "due", "days_left", "state")} if pl else None)},
                "last_service": ({"ts": lr["ts"], "kind": lr["kind"], "summary": lr["summary"],
                                  "has_proof": bool(lr["uid"] in proofed["service"] or lr["ticket_id"] in proofed["ticket"])} if lr else None),
                "contract": c,
            })
        return items

    def equipment(self, now=None, include_retired=False):
        now = now or time.time()
        items = self._equipment_items(now, include_retired=include_retired)
        live = [i for i in items if not i["retired"]]
        # count machines (units), not item types: each open breakdown takes one unit of a multi-unit item out of use
        u_down = u_limited = 0
        for i in live:
            d = min(i["qty"], sum(1 for t in i["open_tickets"] if t["impact"] == "down"))
            u_down += d
            u_limited += min(i["qty"] - d, sum(1 for t in i["open_tickets"] if t["impact"] == "limited"))
        units = sum(i["qty"] for i in live)
        u_stopped = sum(i["qty"] for i in live if i["status"] == "stopped")
        u_down += u_stopped          # "Stopped (do not use)" counts as not working
        return {"items": items, "kpis": {
            "items": len(live), "units": units,
            "units_running": units - u_down - u_limited, "units_limited": u_limited, "units_down": u_down,
            "running": sum(1 for i in live if i["status"] == "running"),
            "limited": sum(1 for i in live if i["status"] == "limited"),
            "down": sum(1 for i in live if i["status"] == "down"),
            "overdue": sum(1 for i in live if i["plan"]["overdue"]),
            "due_soon": sum(1 for i in live if i["plan"]["due_soon"] and not i["plan"]["overdue"]),
            "iot": sum(1 for i in live if i["iot"]), "with_amc": sum(1 for i in live if i["contract"]),
            "retired": len(items) - len(live)}}

    # ------------------------------------------------------------ plans
    def _clean_plan(self, p, now, partial=False):
        out = {}
        if "task" in p or not partial:
            out["task"] = _text(p.get("task"), "task", 200, required=True)
        if "every_days" in p or not partial:
            out["every_days"] = int(_num(p.get("every_days"), "frequency (days)", 1, 3650))
        if "remind_days" in p or not partial:
            out["remind_days"] = int(_num(p.get("remind_days"), "reminder (days before)", 0, 365, default=7))
        if "vendor_id" in p or not partial:
            v = p.get("vendor_id") or None
            if v and v not in VENDOR_BY_ID:
                raise ValueError("unknown vendor")
            out["vendor_id"] = v
        if p.get("due_on") not in (None, ""):
            d = _num(p.get("due_on"), "due date", 946684800, 4102444800)
            if d < now - 400 * DAY:
                raise ValueError("due date is too far in the past")
            out["due_on"] = d
        return out

    def _insert_plan(self, asset_id, p, now):
        pid = "PU-" + secrets.token_hex(4).upper()
        first = p.get("due_on") or now + p["every_days"] * DAY
        self.db.x("INSERT INTO service_plans(id, asset_id, task, every_days, remind_days, first_due, vendor_id, source, created_at) "
                  "VALUES(?,?,?,?,?,?,?, 'user', ?)", (pid, asset_id, p["task"], p["every_days"], p["remind_days"],
                                                       day0(first) + 12 * 3600, p.get("vendor_id"), now))
        return pid

    def add_plan(self, asset_id, body, now=None):
        now = now or time.time()
        if not asset_info(asset_id) or (EQUIPMENT_BY_ID.get(asset_id) or {}).get("retired"):
            raise ValueError("unknown equipment")
        pid = self._insert_plan(asset_id, self._clean_plan(body, now), now)
        return self.plan(pid, now)

    def update_plan(self, pid, body, now=None):
        now = now or time.time()
        row = self.db.one("SELECT * FROM service_plans WHERE id=?", (pid,))
        if not row:
            raise ValueError("plan not found")
        c = self._clean_plan(body, now, partial=True)
        sets = {k: v for k, v in c.items() if k in ("task", "every_days", "remind_days", "vendor_id")}
        if "due_on" in c:
            sets["due_override"] = day0(c["due_on"]) + 12 * 3600
        if body.get("active") is not None:
            sets["active"] = 1 if body["active"] else 0
        if sets:
            sets["source"] = "user"        # edited built-in plans are kept across re-seeds
            self.db.x(f"UPDATE service_plans SET {', '.join(f'{k}=?' for k in sets)} WHERE id=?", (*sets.values(), pid))
        return self.plan(pid, now)

    def delete_plan(self, pid):
        if not self.db.one("SELECT id FROM service_plans WHERE id=?", (pid,)):
            raise ValueError("plan not found")
        self.db.x("UPDATE service_plans SET active=0, source='user' WHERE id=?", (pid,))
        return {"id": pid, "deleted": True}

    def plan(self, pid, now=None):
        now = now or time.time()
        return next((p for p in self._plan_views(now) if p["id"] == pid), None)

    def _proofed(self):
        out = {"service": set(), "ticket": set()}
        for r in self.db.q("SELECT DISTINCT ref_kind, ref_id FROM proofs"):
            if r["ref_kind"] in out:
                out[r["ref_kind"]].add(r["ref_id"])
        return out

    def _who(self, r):
        if r.get("done_by"):
            return r["done_by"]
        return VENDOR_BY_ID[r["vendor_id"]]["name"] if r.get("vendor_id") in VENDOR_BY_ID else "In-house team"

    def _plan_views(self, now, asset_id=None, include_inactive=False):
        sql, params = "SELECT * FROM service_plans WHERE 1=1", []
        if not include_inactive:
            sql += " AND active=1"
        if asset_id:
            sql += " AND asset_id=?"
            params.append(asset_id)
        plans = self.db.q(sql, params)
        last = {r["plan_id"]: r for r in self.db.q(
            "SELECT l.* FROM service_log l JOIN (SELECT plan_id, MAX(ts) m FROM service_log WHERE plan_id IS NOT NULL "
            "GROUP BY plan_id) x ON x.plan_id=l.plan_id AND x.m=l.ts")}
        proofed = self._proofed()["service"]
        today = day0(now)
        out = []
        usage_every = 500                                  # lift greasing: every 500 lift cycles (CLOUD_RULES), 91 days at the latest
        for p in plans:
            info = asset_info(p["asset_id"])
            row = LIFT_BY_ID.get(p["asset_id"]) or EQUIPMENT_BY_ID.get(p["asset_id"])
            if not info or row is None or row.get("retired"):
                continue
            lr = last.get(p["id"])
            due = p["due_override"] or ((lr["ts"] + p["every_days"] * DAY) if lr else p["first_due"])
            days_left = round((day0(due) - today) / DAY)
            state = ("overdue" if days_left < 0 else "due_soon" if days_left <= max(p["remind_days"], 0) else
                     "upcoming" if days_left <= 30 else "scheduled")
            out.append({
                "id": p["id"], "asset_id": p["asset_id"], "asset": {**info, "group": row.get("group") or "Vehicle lifts",
                                                                   "criticality": row.get("criticality", "Medium")},
                "task": p["task"], "every_days": p["every_days"],
                "every_label": (f"Every {usage_every} lift cycles, or {p['every_days']} days at the latest" if _is_lube(p["id"])
                                else every_label(p["every_days"])),
                "usage": self._lube_usage(p, lr, usage_every) if _is_lube(p["id"]) else None,
                "owner": self._owner(p),
                "remind_days": p["remind_days"], "vendor_id": p["vendor_id"],
                "vendor": VENDOR_BY_ID[p["vendor_id"]]["name"] if p["vendor_id"] in VENDOR_BY_ID else None,
                "due": due, "days_left": days_left, "state": state, "rescheduled": bool(p["due_override"]), "source": p["source"],
                "task_type": p.get("task_type"), "evidence": p.get("evidence"),
                "last_done": ({"ts": lr["ts"], "by": self._who(lr), "cost": lr["cost"], "summary": lr["summary"], "uid": lr["uid"],
                               "has_proof": lr["uid"] in proofed} if lr
                              else {"ts": p["first_due"] - p["every_days"] * DAY, "legacy": True}),
            })
        return out

    def _lube_usage(self, p, lr, every):
        since = lr["ts"] if lr else p["first_due"] - p["every_days"] * DAY
        n = self.db.one("SELECT COUNT(*) n FROM sessions WHERE lift_id=? AND start_ts > ?", (p["asset_id"], since))["n"]
        return {"used": n, "every": every, "unit": "lift cycles"}

    def _owner(self, p):
        """The named person (or outside company) a task belongs to (REQ010)."""
        oid = p.get("owner_id") or p["vendor_id"] or ("T-02" if (EQUIPMENT_BY_ID.get(p["asset_id"]) or {}).get("cat_id") == "batt" else "T-01")
        if oid in VENDOR_BY_ID:
            v = VENDOR_BY_ID[oid]
            return {"id": oid, "name": v["name"], "short": v.get("short") or v["name"].split(" ")[0], "kind": "outside"}
        t = TECH_BY_ID.get(oid) or {"name": oid, "role": ""}
        return {"id": oid, "name": t["name"], "short": t["name"], "role": t.get("role"), "kind": "in_house"}

    def planning(self, now=None):
        now = now or time.time()
        items = sorted(self._plan_views(now), key=lambda p: (p["due"], p["asset_id"]))
        by = lambda s: sum(1 for p in items if p["state"] == s)  # noqa: E731
        return {"items": items, "kpis": {
            "total": len(items), "overdue": by("overdue"), "due_soon": by("due_soon"), "next_30": by("upcoming"),
            "scheduled": by("scheduled"), "equipment_with_overdue": len({p["asset_id"] for p in items if p["state"] == "overdue"}),
            "completed_30d": self.db.one("SELECT COUNT(*) n FROM service_log WHERE ts > ? AND ts <= ? AND kind != 'Contract renewed'",
                                         (now - 30 * DAY, now))["n"]}}

    # ------------------------------------------------------------ documents (optional on completion; challans / POs from the shop floor)
    def _check_docs(self, files):
        files = files or []
        if len(files) > MAX_PROOFS:
            raise ValueError(f"attach at most {MAX_PROOFS} documents")
        out = []
        for f in files:
            mime = str(f.get("mime") or "").lower().split(";")[0].strip()
            if mime not in ALLOWED_MIME:
                raise ValueError("Only PDF, PNG, JPG, WebP or voice-note audio files can be attached")
            try:
                raw = base64.b64decode(str(f.get("data") or ""), validate=True)
            except (binascii.Error, ValueError):
                raise ValueError("A document could not be read; attach it again")
            if not raw:
                raise ValueError("An attached document is empty")
            if len(raw) > MAX_PROOF_BYTES:
                raise ValueError(f"A document is larger than {MAX_PROOF_BYTES // 1024 // 1024} MB")
            if not any(raw.startswith(m) for m in MAGIC[mime]) or (mime == "image/webp" and raw[8:12] != b"WEBP") or \
                    (mime == "audio/mp4" and raw[4:8] != b"ftyp"):
                raise ValueError("A document does not match its file type")
            kind = f.get("kind") if f.get("kind") in PROOF_KINDS else "other"
            name = re.sub(r"[^\w.\- ]+", "_", str(f.get("filename") or "document"))[:80] or "document"
            out.append({"kind": kind, "filename": name, "mime": mime, "raw": raw})
        return out

    def _store_proofs(self, ref_kind, ref_id, files, by, now, extra=None):
        extra = extra or {}
        ids = []
        for f in files:
            pid = "PF-" + secrets.token_hex(5).upper()
            fname = pid + ALLOWED_MIME[f["mime"]]
            (PROOF_DIR / fname).write_bytes(f["raw"])
            self.db.x("INSERT INTO proofs(id, ref_kind, ref_id, kind, filename, mime, size, path, uploaded_at, uploaded_by, ref_no, note, "
                      "doc_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                      (pid, ref_kind, ref_id, f["kind"], f["filename"], f["mime"], len(f["raw"]), fname, now, by,
                       extra.get("ref_no") or None, extra.get("note") or None, extra.get("doc_date")))
            ids.append(pid)
        return ids

    def add_documents(self, asset_id, body, now=None, actor="Technician (shop floor)"):
        """File documents against an equipment: delivery challans, purchase orders, invoices, reports or photos."""
        now = now or time.time()
        info = asset_info(asset_id or "")
        if not info:
            raise ValueError("unknown equipment")
        kind = body.get("kind")
        if kind not in PROOF_KINDS:
            raise ValueError("choose the document type")
        files = body.get("files") or []
        if not files:
            raise ValueError("attach at least one file (PDF or photo)")
        for f in files:
            f["kind"] = kind
        checked = self._check_docs(files)
        extra = {"ref_no": _text(body.get("ref_no"), "reference number", 60), "note": _text(body.get("note"), "note", 300)}
        if body.get("doc_date") not in (None, ""):
            extra["doc_date"] = _num(body.get("doc_date"), "document date", 946684800, 4102444800)
        who = _text(body.get("uploaded_by"), "uploaded by", 80) or actor
        ids = self._store_proofs("asset", asset_id, checked, who, now, extra)
        return [d for d in self.documents(now=now) if d["id"] in ids]

    def documents(self, asset_id=None, kind=None, limit=300, now=None):
        """Every document on file, newest first: uploaded against equipment, attached to a service or to a repair ticket."""
        svc = {r["uid"]: r["asset_id"] for r in self.db.q("SELECT uid, asset_id FROM service_log WHERE uid IS NOT NULL")}
        tkt = {r["id"]: r["asset_id"] for r in self.db.q("SELECT id, asset_id FROM tickets")}
        out = []
        for r in self.db.q("SELECT * FROM proofs ORDER BY uploaded_at DESC, id DESC"):
            aid = r["ref_id"] if r["ref_kind"] == "asset" else svc.get(r["ref_id"]) if r["ref_kind"] == "service" else tkt.get(r["ref_id"])
            if not aid or (asset_id and aid != asset_id) or (kind and r["kind"] != kind):
                continue
            info = asset_info(aid) or {"id": aid, "name": aid, "location": ""}
            out.append({**self._proof_view(r), "asset_id": aid, "asset": {"id": aid, "name": info["name"], "location": info["location"]},
                        "attached_to": r["ref_kind"], "ref_id": r["ref_id"]})
            if len(out) >= limit:
                break
        return out

    def proofs(self, ref_kind, ref_id):
        rows = self.db.q("SELECT * FROM proofs WHERE ref_kind=? AND ref_id=? ORDER BY uploaded_at", (ref_kind, ref_id))
        return [self._proof_view(r) for r in rows]

    @staticmethod
    def _proof_view(r):
        return {"id": r["id"], "kind": r["kind"], "label": DOC_LABEL.get(r["kind"], "Document"), "filename": r["filename"],
                "mime": r["mime"], "size": r["size"], "uploaded_at": r["uploaded_at"], "uploaded_by": r["uploaded_by"],
                "ref_no": r.get("ref_no"), "note": r.get("note"), "doc_date": r.get("doc_date"),
                "url": f"/api/v1/proofs/{r['id']}/file"}

    def proof_file(self, pid):
        r = self.db.one("SELECT * FROM proofs WHERE id=?", (pid,))
        if not r:
            return None
        p = PROOF_DIR / r["path"]
        return (p, r) if p.is_file() else None

    # ------------------------------------------------------------ complete a planned service
    def _done_by(self, body):
        did = body.get("done_by_id")
        if did in VENDOR_BY_ID:
            return did, VENDOR_BY_ID[did]["name"]
        if did in TECH_BY_ID:
            return None, TECH_BY_ID[did]["name"]
        return None, _text(body.get("done_by_name"), "who did the work", 80, required=True)

    def complete(self, body, now=None, actor="Maintenance lead"):
        now = now or time.time()
        plan = None
        if body.get("plan_id"):
            plan = self.db.one("SELECT * FROM service_plans WHERE id=? AND active=1", (body["plan_id"],))
            if not plan:
                raise ValueError("planned task not found")
        asset_id = plan["asset_id"] if plan else body.get("asset_id")
        info = asset_info(asset_id or "")
        if not info:
            raise ValueError("unknown equipment")
        summary = _text(body.get("summary"), "what was done", 400, required=True)
        cost = _num(body.get("cost"), "cost", 0, 10_000_000, default=0.0)
        notes = _text(body.get("notes"), "notes", 500)
        done_on = _num(body.get("done_on"), "maintenance date", 946684800, 4102444800, default=now)
        if done_on > now + DAY:
            raise ValueError("maintenance date cannot be in the future")
        if done_on < now - 400 * DAY:
            raise ValueError("maintenance date is more than a year ago")
        vendor_id, who = self._done_by(body)
        files = self._check_docs(body.get("proofs"))
        kind = OLD_KINDS.get(body.get("kind"), body.get("kind"))
        kind = kind if kind in SERVICE_KINDS else "Planned maintenance"
        contract_id = None
        cv = self.cmms.current_contract(asset_id)
        if plan and cv and cv["status"] == "active" and vendor_id == cv["vendor_id"]:
            contract_id, kind = cv["id"], ("Calibration" if cv["kind"] == "Calibration" else "PM visit")   # counts as an AMC visit
        uid = "SR-" + secrets.token_hex(4).upper()
        self.db.x("INSERT INTO service_log(asset_id, ts, kind, vendor_id, summary, cost, contract_id, uid, plan_id, done_by, notes, source) "
                  "VALUES(?,?,?,?,?,?,?,?,?,?,?, 'user')",
                  (asset_id, done_on, kind, vendor_id, summary, cost or None, contract_id, uid, plan["id"] if plan else None, who, notes or None))
        self._store_proofs("service", uid, files, actor, now)
        if plan:
            self.db.x("UPDATE service_plans SET due_override=NULL, source='user' WHERE id=?", (plan["id"],))
        return {"uid": uid, "asset_id": asset_id, "plan": self.plan(plan["id"], now) if plan else None,
                "record": next((r for r in self.records(asset_id=asset_id, now=now) if r["uid"] == uid), None)}

    # ------------------------------------------------------------ resolve a breakdown ticket (documents optional)
    def resolve_ticket(self, tid, status, body, now=None, actor="Service manager"):
        now = now or time.time()
        t = self.db.one("SELECT * FROM tickets WHERE id=?", (tid,))
        if not t:
            raise ValueError("ticket not found")
        files = []
        if status in ("resolved", "closed"):
            cost = _num(body.get("cost"), "repair cost", 0, 10_000_000, default=float(t["cost"] or 0))
            files = self._check_docs(body.get("proofs"))
            body = {**body, "cost": cost}
        res = self.cmms.set_status(tid, status, body, actor=actor, now=now)
        if files:
            self._store_proofs("ticket", tid, files, actor, now)
            names = ", ".join(f["filename"] for f in files)
            self.cmms.event(tid, "comment", f"Documents attached: {names}", actor, now + 1)
        return res

    # ------------------------------------------------------------ service records
    def records(self, asset_id=None, kind=None, limit=300, now=None):
        sql, params = "SELECT * FROM service_log WHERE kind != 'Contract renewed'", []
        if asset_id:
            sql += " AND asset_id=?"
            params.append(asset_id)
        if kind:
            sql += " AND kind=?"
            params.append(kind)
        sql += " ORDER BY ts DESC, id DESC LIMIT ?"
        params.append(limit)
        rows = self.db.q(sql, params)
        refs = {}
        for p in self.db.q("SELECT * FROM proofs"):
            refs.setdefault((p["ref_kind"], p["ref_id"]), []).append(self._proof_view(p))
        out = []
        for r in rows:
            info = asset_info(r["asset_id"]) or {"name": r["asset_id"], "location": "", "kind": "equipment"}
            proofs = [*refs.get(("service", r["uid"]), []), *refs.get(("ticket", r["ticket_id"]), [])] if (r["uid"] or r["ticket_id"]) else []
            out.append({"id": r["id"], "uid": r["uid"], "asset_id": r["asset_id"], "asset": info, "ts": r["ts"], "kind": r["kind"],
                        "summary": r["summary"], "cost": r["cost"], "by": self._who(r), "ticket_id": r["ticket_id"],
                        "plan_id": r["plan_id"], "notes": r["notes"], "proofs": proofs,
                        "legacy": not proofs, "source": r["source"]})
        return out

    def awaiting(self, now=None):
        """Work that is open and needs a completion: breakdown tickets and overdue / due planned tasks."""
        now = now or time.time()
        tickets = self.cmms.tickets(status="open", now=now)
        planned = [p for p in self._plan_views(now) if p["state"] in ("overdue", "due_soon")]
        return {"breakdowns": tickets, "planned": sorted(planned, key=lambda p: p["due"])}

    # ------------------------------------------------------------ reminders
    def reminders(self, now=None):
        now = now or time.time()
        items = []
        escalate_to = TECH_BY_ID[ESCALATION_TO]["name"]
        for p in self._plan_views(now):
            if p["state"] not in ("overdue", "due_soon"):
                continue
            d = p["days_left"]
            title = (f"{p['task']}: overdue by {-d} d" if d < 0 else f"{p['task']}: due today" if d == 0 else f"{p['task']}: due in {d} d")
            sent = [{"stage": f"{p['remind_days']}-day reminder", "ts": day0(p["due"]) - p["remind_days"] * DAY + 9.5 * 3600,
                     "channel": "App + WhatsApp", "to": "Maintenance lead, Service manager"}]
            if d < 0:
                sent.append({"stage": "Overdue notice", "ts": day0(p["due"]) + DAY + 9.5 * 3600, "channel": "App + WhatsApp",
                             "to": "Maintenance lead, Service manager"})
            if d <= -7:
                sent.append({"stage": "Escalation", "ts": day0(p["due"]) + 7 * DAY + 9.5 * 3600, "channel": "Email",
                             "to": f"{escalate_to} (Works manager)"})
            items.append({"id": f"plan:{p['id']}", "type": "service_due", "severity": "critical" if d < 0 else "warning" if d <= 2 else "info",
                          "asset_id": p["asset_id"], "asset_name": p["asset"]["name"], "location": p["asset"]["location"],
                          "title": title, "detail": f"{p['every_label']} · last done {self._ddmmm(p['last_done']['ts'])}"
                          + (f" by {p['last_done']['by']}" if p["last_done"].get("by") else " (before the platform)")
                          + (f" · vendor {p['vendor']}" if p["vendor"] else ""),
                          "due": p["due"], "days_left": d, "sent": [s for s in sent if s["ts"] <= now],
                          "action": {"type": "complete", "plan_id": p["id"]}})
        amc = self.cmms.amc_overview(now)
        sent_by_contract = {}
        for r in amc["reminders"]:
            sent_by_contract.setdefault(r["contract_id"], []).append({"stage": r["stage"], "ts": r["sent_at"], "channel": r["channel"],
                                                                      "to": r["recipient"]})
        for c in amc["contracts"]:
            if c["days_left"] > 90:
                continue
            lapsed = c["days_left"] < 0
            kind, left = c["kind"], c["days_left"]
            if lapsed and kind == "Calibration":
                title = f"Calibration expired {-left} d ago: do not use {c['asset']['name']} until recalibrated"
            elif lapsed:
                title = f"{kind} expired {-left} d ago"
            else:
                title = f"{kind} renewal due in {left} d"
            items.append({"id": f"contract:{c['id']}", "type": "contract_renewal", "severity": "critical" if lapsed or left <= 30 else "warning",
                          "asset_id": c["asset_id"], "asset_name": c["asset"]["name"], "location": c["asset"]["location"],
                          "title": title,
                          "detail": f"{c['id']} · {c['vendor']['name']} · {c['coverage']}" + (f" · {c['notes']}" if c.get("notes") else ""),
                          "due": c["end_ts"], "days_left": c["days_left"], "sent": sent_by_contract.get(c["id"], []),
                          "action": {"type": "renew", "contract_id": c["id"], "contract": c}})
        for t in self.cmms.tickets(status="open", now=now):
            sla = t["sla"]
            overdue = "overdue" in (sla["response"]["state"], sla["resolution"]["state"])
            items.append({"id": f"ticket:{t['id']}", "type": "breakdown", "severity": "critical" if t["impact"] == "down" or overdue else "warning",
                          "asset_id": t["asset_id"], "asset_name": t["asset"]["name"], "location": t["asset"]["location"],
                          "title": t["title"], "detail": f"{t['id']} · {t['status_label']} · "
                          f"{(sla['assignee'] or {}).get('name') or 'Unassigned'}" + (" · SLA missed, escalated" if overdue else ""),
                          "due": t["opened_at"], "days_left": None, "sent": [], "ticket": {"id": t["id"], "impact": t["impact"], "status": t["status"]},
                          "action": {"type": "ticket", "ticket_id": t["id"]}})
        for i in items:
            i["drilldown"] = f"#/lift/{i['asset_id']}" if i["asset_id"] in LIFT_BY_ID else None    # only lifts open a drill-down
        rank = {"critical": 0, "warning": 1, "info": 2}
        items.sort(key=lambda i: (rank[i["severity"]], i["days_left"] if i["days_left"] is not None else -9999))
        count = lambda ty: sum(1 for i in items if i["type"] == ty)  # noqa: E731
        return {"items": items, "kpis": {
            "critical": sum(1 for i in items if i["severity"] == "critical"), "warning": sum(1 for i in items if i["severity"] == "warning"),
            "service_overdue": sum(1 for i in items if i["type"] == "service_due" and i["days_left"] < 0),
            "service_due": count("service_due"), "contracts": count("contract_renewal"), "breakdowns": count("breakdown")}}

    # ------------------------------------------------------------ one-call counts for the sidebar badges
    def summary(self, now=None):
        now = now or time.time()
        eq = self.equipment(now)["kpis"]
        pl = self.planning(now)["kpis"]
        rem = self.reminders(now)["kpis"]
        week_ago = now - 30 * DAY
        spend = self.db.one("SELECT COALESCE(SUM(cost), 0) s FROM service_log WHERE ts > ? AND kind != 'Contract renewed'", (week_ago,))["s"]
        lifts_down = sum(1 for i in self._equipment_items(now) if i["kind"] == "lift" and i["status"] in ("down", "stopped"))
        split = self.db.one("SELECT SUM(CASE WHEN vendor_id IS NULL OR vendor_id LIKE 'T-%' THEN 1 ELSE 0 END) ih, "
                            "SUM(CASE WHEN vendor_id IS NOT NULL AND vendor_id NOT LIKE 'T-%' THEN 1 ELSE 0 END) oc, "
                            "COALESCE(SUM(CASE WHEN vendor_id IS NOT NULL AND vendor_id NOT LIKE 'T-%' THEN cost END), 0) occ "
                            "FROM service_log WHERE ts > ? AND kind != 'Contract renewed'", (week_ago,))
        return {"register": {"items": eq["items"], "units": eq["units"], "iot": eq["iot"], "down": eq["down"], "lifts_down": lifts_down,
                             "units_down": eq["units_down"], "units_running": eq["units_running"]},
                "planning": {"overdue": pl["overdue"], "due_soon": pl["due_soon"], "next_30": pl["next_30"], "total": pl["total"]},
                "alerts": {"critical": rem["critical"], "warning": rem["warning"], "contracts": rem["contracts"]},
                "completion": {"breakdowns": rem["breakdowns"], "planned": pl["overdue"] + pl["due_soon"],
                               "completed_30d": pl["completed_30d"], "spend_30d": spend,
                               "in_house_30d": split["ih"] or 0, "outside_30d": split["oc"] or 0, "outside_cost_30d": split["occ"] or 0},
                "documents": self.db.one("SELECT COUNT(*) n FROM proofs WHERE ref_kind != 'work'")["n"]}   # waiting-for-approval evidence is not on file yet

    @staticmethod
    def _ddmmm(ts):
        return time.strftime("%d %b", time.gmtime(ts + IST_OFFSET))
