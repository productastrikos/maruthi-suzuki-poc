"""The pitch storyline in the demo data (one connected story through every role):

  HO landing ......... East region behind (~78% on time); MASS and rural outlets missing wheel aligners (masters.py)
  Pilot outlet ....... 61% on time at go-live, 94% now (meta pilot_ontime)
  Manager's day ...... 2 approvals waiting: camera cleaning (photo + checklist, 3 h) and the tyre-changer repair by the outside
                       company with a bill (27 h: past the 24 h limit, so it shows on the Dealer Admin's escalated items)
  Lift ............... GF-L01 friction rule raises the greasing job (liftiot.py); GF-L02 tripped on low R-phase after 3 dips
  Audit log .......... real events, not only sign-ins
"""
import datetime as dt
import json
import time

from shared.registry import IST

from .analytics import DAY
from .demoimg import photo
from .floorkit import task_words
from .planner import PROOF_DIR, make_pdf

GO_LIVE_DAYS = 92


def _proof(db, wid, pid, kind, filename, mime, data, ts, by, captured=True, note=None, ref_no=None):
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    ext = "png" if mime == "image/png" else "pdf"
    (PROOF_DIR / f"{pid}.{ext}").write_bytes(data)
    db.x("INSERT OR REPLACE INTO proofs(id, ref_kind, ref_id, kind, filename, mime, size, path, uploaded_at, uploaded_by, ref_no, note, doc_date) "
         "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", (pid, "work", wid, kind, filename, mime, len(data), f"{pid}.{ext}", ts, by, ref_no, note, ts))
    try:
        db.x("UPDATE proofs SET captured_in_app=? WHERE id=?", (1 if captured else 0, pid))
    except Exception:
        pass


def _audit(db, ts, uid, name, role, entity, eid, field, old, new, action):
    db.x("INSERT INTO audit_log(ts, user_id, user_name, role, entity, entity_id, field, old_value, new_value, action, source) "
         "VALUES(?,?,?,?,?,?,?,?,?,?, 'story')", (ts, uid, name, role, entity, eid, field, old, new, action))


def seed_story(db, now):
    # ---- pilot outlet: on-time maintenance since go-live (monthly)
    months = []
    for i, pct in enumerate((61, 72, 85, 94)):
        d = dt.datetime.fromtimestamp(now - (3 - i) * 30 * DAY, IST)
        months.append({"month": d.strftime("%b"), "pct": pct})
    db.set_meta("pilot_ontime", {"go_live": now - GO_LIVE_DAYS * DAY, "months": months})

    # ---- approval 1: camera lens and target cleaning on the wheel aligner, by Suresh M (photo + checklist), 3 h ago
    plan = db.one("SELECT * FROM service_plans WHERE asset_id='EQ-01' AND task LIKE 'Camera lens%'")
    if plan:
        ts = now - 3 * 3600
        _k, _s, items = task_words(plan["task"])
        wid = "WO-A1C2E3"
        db.x("INSERT OR REPLACE INTO work_orders(id, kind, asset_id, plan_id, ticket_id, state, summary, checklist, cost, parts, done_by_id, "
             "done_by, done_on, fixed_at, evidence_rule, approver_role, submitted_by, submitted_by_name, submitted_at, cert_valid_until) "
             "VALUES(?,?,?,?,?, 'awaiting_approval', ?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
             (wid, "planned", "EQ-01", plan["id"], None, plan["task"], json.dumps([{"item": c["item"], "ok": True} for c in items]), 0,
              "[]", "T-01", "Suresh M", ts - 1800, None, "Photo+Checklist", "supervisor", "U-TECH", "Suresh M", ts, None))
        _proof(db, wid, "PF-ST0001", "photo", "lens-after-cleaning.png", "image/png", photo("lens"), ts - 600, "Suresh M",
               note="Taken in the app")
        _audit(db, ts, "U-TECH", "Suresh M", "technician", "work_order", wid, "state", None, "awaiting_approval", "sent for approval")
        _audit(db, ts - 600, "U-TECH", "Suresh M", "technician", "work_order", wid, "evidence", None, "photo (in-app camera)", "photo added")
        _audit(db, ts - 7200, "U-TECH", "Suresh M", "technician", "alert", f"plan:{plan['id']}", "state", "Sent", "Seen", "OK, I will do it")

    # ---- approval 2: tyre changer repaired by the outside company, bill attached, sent by Vinod R 27 h ago (past the 24 h limit)
    t = db.one("SELECT * FROM tickets WHERE asset_id='EQ-06' AND status NOT IN ('resolved','closed') ORDER BY opened_at DESC LIMIT 1")
    if t:
        ts = now - 27 * 3600
        fixed = ts - 1800
        wid = "WO-B4D5F6"
        db.x("INSERT OR REPLACE INTO work_orders(id, kind, asset_id, plan_id, ticket_id, state, summary, checklist, cost, parts, done_by_id, "
             "done_by, done_on, fixed_at, evidence_rule, approver_role, submitted_by, submitted_by_name, submitted_at, cert_valid_until) "
             "VALUES(?,?,?,?,?, 'awaiting_approval', ?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
             (wid, "breakdown", "EQ-06", None, t["id"], "Seal kit fitted on the bead-breaker cylinder; tested on 3 tyres",
              json.dumps([{"item": "Machine tested after the repair", "ok": True}, {"item": "Guards and covers back on", "ok": True},
                          {"item": "Area cleaned", "ok": True}]), 2350, json.dumps(["Bead-breaker seal kit"]), "V-01",
              "Precision Garage Equipment Services", fixed, fixed, "Bill", "workshop_manager", "U-SUP", "Vinod R", ts, None))
        _proof(db, wid, "PF-ST0002", "invoice", "bill-PGE-4471.pdf", "application/pdf",
               make_pdf(["SAMPLE TAX INVOICE  (sample - not a real document)", "", "Precision Garage Equipment Services",
                         "Invoice PGE/4471", "Tyre changer (EQ-06): bead-breaker seal kit fitted", "Seal kit  Rs 1,650", "Labour    Rs   700",
                         "Total     Rs 2,350"]), ts - 900, "Vinod R", captured=False, ref_no="PGE/4471", note="Bill")
        _proof(db, wid, "PF-ST0003", "photo", "seal-kit-fitted.png", "image/png", photo("seal"), ts - 1200, "Vinod R", note="Taken in the app")
        db.x("UPDATE tickets SET status='waiting_approval', resolved_at=?, responded_at=COALESCE(responded_at, ?), cost=?, action_taken=? WHERE id=?",
             (fixed, fixed, 2350, "Seal kit fitted on the bead-breaker cylinder; tested on 3 tyres", t["id"]))
        db.x("INSERT INTO ticket_events(ticket_id, ts, kind, text, actor) VALUES(?,?,?,?,?)",
             (t["id"], fixed, "in_progress", "Seal kit received against the PO; Precision Garage on site", "Vinod R"))
        db.x("INSERT INTO ticket_events(ticket_id, ts, kind, text, actor) VALUES(?,?,?,?,?)",
             (t["id"], ts, "waiting_approval", "Work done by Precision Garage Equipment Services – sent for approval with the bill (Rs 2,350)",
              "Vinod R"))
        _audit(db, ts, "U-SUP", "Vinod R", "supervisor", "work_order", wid, "state", None, "awaiting_approval", "sent for approval")
        _audit(db, ts - 900, "U-SUP", "Vinod R", "supervisor", "work_order", wid, "evidence", None, "bill PGE/4471 Rs 2,350", "bill added")

    # ---- earlier events in the trail (not only sign-ins)
    d0 = now - (now + 19800) % DAY
    ev = [
        (d0 - 38 * DAY + 11 * 3600, "U-WM", "Anil K", "workshop_manager", "work_order", "WO-7G2K1D", "state", "awaiting_approval", "approved",
         "approved: OK, close it (GF-L01 greasing)"),
        (d0 - 38 * DAY + 10 * 3600, "U-TECH", "Suresh M", "technician", "work_order", "WO-7G2K1D", "state", None, "awaiting_approval",
         "sent for approval (GF-L01 greasing, photo + checklist)"),
        (d0 - 19 * DAY + 15 * 3600, "U-WM", "Anil K", "workshop_manager", "work_order", "WO-3H8P0Q", "state", "awaiting_approval", "sent_back",
         "sent back: Bill photo missing or not clear"),
        (d0 - 18 * DAY + 10 * 3600, "U-SUP", "Vinod R", "supervisor", "work_order", "WO-3H8P0Q", "evidence", None, "bill PGE/4390 Rs 1,200",
         "bill added (re-sent)"),
        (d0 - 18 * DAY + 12 * 3600, "U-WM", "Anil K", "workshop_manager", "work_order", "WO-3H8P0Q", "state", "awaiting_approval", "approved",
         "approved: OK, close it (impact wrench torque calibration)"),
        (d0 - 12 * DAY + 16 * 3600, "U-SUP", "Vinod R", "supervisor", "plan", "PL-EQ-05-2", "due", None, "moved 7 days later",
         "date change requested: outside company visit rescheduled"),
        (d0 - 12 * DAY + 17 * 3600, "U-WM", "Anil K", "workshop_manager", "plan", "PL-EQ-05-2", "due", "as planned", "moved 7 days later",
         "date change approved (reason: outside company visit rescheduled)"),
        (d0 - 30 * DAY + 11 * 3600, "U-ND", "ND network team", "network_admin", "master", "v1", "version", None, "1",
         "master lists version 1 published"),
        (d0 - 120 * DAY + 10 * 3600, "U-WM", "Anil K", "workshop_manager", "user", "U-TECH", "role", None, "technician",
         "invited Suresh M (technician)"),
    ]
    for e in ev:
        _audit(db, *e)
    trip = db.get_meta("lift_trip") or {}
    for i, ts in enumerate(trip.get("dips") or []):
        _audit(db, ts, "CHECK", "Lift check", "system", "lift", "GF-L02", "R-phase voltage", "236 V", "dip below 207 V",
               f"early warning {i + 1} of {len(trip.get('dips') or [])}: R-phase dip on the drive motor")
    if trip.get("ts"):
        _audit(db, trip["ts"] + 240, "U-TECH", "Suresh M", "technician", "machine", "GF-L02", "status", None, "Not working",
               "machine not working reported (QR scan)")
    _ = time
