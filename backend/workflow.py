"""Maker-checker closure, alert owners, shop-floor data, machine pages, budget and the network landing page.

  work done -> waiting for approval -> OK, close it (closed, next due set, alert cleared)
                                    -> Send back (reason) -> open again for the technician
Downtime ("not working since") stops at the fix time the technician records, not at approval.
"""
import calendar
import json
import re
import secrets
import time
from pathlib import Path

from shared.registry import EQUIPMENT_BY_ID, LIFT_BY_ID, TECH_BY_ID, VENDOR_BY_ID, asset_info

from .analytics import DAY
from .floorkit import BAY_TYPE_KEY, bay_short, task_words
from .auth import PILOT_OUTLET, SITE_NAME, get_settings
from .masters import CAT_TO_TYPE, evidence_for

ROOT = Path(__file__).resolve().parent.parent
SEND_BACK_REASONS = ["Bill photo missing or not clear", "Work not finished", "Wrong machine", "Photo not clear",
                     "Certificate missing or expired", "Cost looks wrong", "Other"]
BREAKDOWN_CHECKS = ["Machine tested after the repair", "Guards and covers back on", "Area cleaned"]
# English problem text (as stored on the ticket) -> phone i18n key
PROBLEM_KEY = {"Not lifting": "issue.notLifting", "Not lowering": "issue.notLowering", "Lock not opening": "issue.lockStuck",
               "Noise / shaking": "issue.noise", "No power": "issue.noPower", "Wrong readings": "issue.wrongReadings",
               "Not starting": "issue.notStarting", "Leak": "issue.leak", "Part broken": "issue.broken"}
WO_SCHEMA = """
CREATE TABLE IF NOT EXISTS work_orders (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, asset_id TEXT NOT NULL, plan_id TEXT, ticket_id TEXT, state TEXT NOT NULL,
    summary TEXT, checklist TEXT, cost REAL, parts TEXT, done_by_id TEXT, done_by TEXT, done_on REAL, fixed_at REAL,
    evidence_rule TEXT, approver_role TEXT, submitted_by TEXT, submitted_by_name TEXT, submitted_at REAL,
    approved_by TEXT, approved_by_name TEXT, approved_at REAL, sent_back_reason TEXT, sent_back_by TEXT, sent_back_at REAL,
    cert_valid_until REAL, source TEXT DEFAULT 'user'
);
CREATE INDEX IF NOT EXISTS ix_wo_state ON work_orders(state, submitted_at);
CREATE TABLE IF NOT EXISTS alert_acks (alert_id TEXT, user_id TEXT, user_name TEXT, at REAL, PRIMARY KEY(alert_id, user_id));
CREATE TABLE IF NOT EXISTS escalation_actions (id TEXT PRIMARY KEY, alert_id TEXT, action TEXT, note TEXT, due_by REAL, user_id TEXT,
    user_name TEXT, role TEXT, at REAL);
"""


def plan_meta(task, vendor_id):
    """Task type and mandatory evidence for a plan task (matches the task templates)."""
    t = task.lower()
    if "certificate" in t or ("calibration" in t and vendor_id):
        return ("Calibration" if "calibration" in t else "Inspection"), "Certificate"
    if "calibration" in t or "accuracy" in t:
        return "Calibration", "Bill" if vendor_id else "Photo+Checklist"
    if any(w in t for w in ("check", "inspection", "test", "wear")):
        return "Inspection", "Bill" if vendor_id else "Photo+Checklist"
    return "Preventive", "Bill" if vendor_id else "Photo+Checklist"


def checklist_for(task):
    parts = [p.strip(" .") for p in re.split(r";|, and |,", task) if p.strip(" .")]
    items = [p[0].upper() + p[1:] for p in parts][:4] or [task]
    return items + ["Machine tested after the work"]


def owner_tech(asset_id):
    cat = (EQUIPMENT_BY_ID.get(asset_id) or {}).get("cat_id")
    return "T-02" if cat == "batt" else "T-01"


def fy_quarters(now):
    lt = time.gmtime(now + 19800)
    y = lt.tm_year if lt.tm_mon >= 4 else lt.tm_year - 1
    def ts(yy, m):
        return calendar.timegm((yy, m, 1, 0, 0, 0)) - 19800      # midnight IST on the 1st
    starts = [ts(y, 4), ts(y, 7), ts(y, 10), ts(y + 1, 1), ts(y + 1, 4)]
    return f"FY {y}-{str(y + 1)[-2:]}", [(f"Q{i + 1} ({['Apr-Jun', 'Jul-Sep', 'Oct-Dec', 'Jan-Mar'][i]})", starts[i], starts[i + 1]) for i in range(4)]


def _escalate(a):
    """An escalated item moves to the next person (technician -> supervisor -> workshop manager). Past the workshop manager it
    appears on the Dealer Admin's "Escalated items" panel (the Dealer Admin does not get outlet alerts)."""
    if not a.get("escalated") or not a.get("escalates_to"):
        return
    nxt = a["escalates_to"]
    a["escalated_from"] = a["owner"]
    a["owner"] = nxt
    a["state"] = f"Escalated to {nxt['role_label']}"
    a["next_step"] = (f"Escalated to {nxt['role_label']} {nxt['name']} ({a['trigger']})" +
                      (" · shown on the Dealer Admin's escalated items" if nxt["role"] == "dealer_admin" else ""))


class Workflow:
    def __init__(self, db, planner, cmms, masters, auth):
        self.db, self.planner, self.cmms, self.masters, self.auth = db, planner, cmms, masters, auth

    # ------------------------------------------------------------ helpers
    def settings(self):
        return get_settings(self.db)

    def _user_name(self, uid):
        u = self.db.one("SELECT name, person FROM users WHERE id=?", (uid,))
        return (u or {}).get("person") or (u or {}).get("name") or uid

    def _role_person(self, role):
        u = self.db.one("SELECT * FROM users WHERE role=? AND scope_ref=? AND active=1 ORDER BY source DESC LIMIT 1",
                        (role, PILOT_OUTLET if role in ("workshop_manager", "supervisor", "technician") else "S01"))
        label = {"workshop_manager": "Workshop manager", "supervisor": "Supervisor", "technician": "Technician",
                 "dealer_admin": "Dealer Admin"}[role]
        return {"role": role, "role_label": label, "name": (u or {}).get("person") or label, "user_id": (u or {}).get("id")}

    def plan_info(self, plan):
        tt, ev = plan_meta(plan["task"], plan.get("vendor_id"))
        row = self.db.one("SELECT task_type, evidence FROM service_plans WHERE id=?", (plan["id"],)) or {}
        return row.get("task_type") or tt, row.get("evidence") or ev

    def pending(self, asset_id=None):
        sql, p = "SELECT * FROM work_orders WHERE state='awaiting_approval'", []
        if asset_id:
            sql += " AND asset_id=?"
            p.append(asset_id)
        return self.db.q(sql + " ORDER BY submitted_at", p)

    def _wo_view(self, w, now=None):
        now = now or time.time()
        info = asset_info(w["asset_id"]) or {"name": w["asset_id"], "location": ""}
        proofs = self.planner.proofs("work", w["id"]) if w["state"] != "approved" else (
            self.planner.proofs("service", w["id"]) + self.planner.proofs("ticket", w["ticket_id"]) if w["ticket_id"] else
            self.planner.proofs("service", w["id"]))
        t = self.db.one("SELECT * FROM tickets WHERE id=?", (w["ticket_id"],)) if w["ticket_id"] else None
        plan = self.db.one("SELECT * FROM service_plans WHERE id=?", (w["plan_id"],)) if w["plan_id"] else None
        sla = None
        if t:
            tv = self.cmms.ticket(t["id"], now=now)
            sla = tv.get("sla") if tv else None
        return {**{k: w[k] for k in w.keys()}, "checklist": json.loads(w["checklist"] or "[]"), "parts": json.loads(w["parts"] or "[]"),
                "asset": {"id": w["asset_id"], "name": info["name"], "location": info.get("location", ""),
                          "cat_id": (EQUIPMENT_BY_ID.get(w["asset_id"]) or {}).get("cat_id") or ("lift-2p" if w["asset_id"] in LIFT_BY_ID else None)},
                "problem": t["title"] if t else None, "priority": t["priority"] if t else None, "impact": t["impact"] if t else None,
                "task": plan["task"] if plan else None, "proofs": proofs,
                "short_key": task_words(plan["task"])[0] if plan else "task.repair",
                "short": task_words(plan["task"])[1] if plan else "Repair",
                "problem_key": PROBLEM_KEY.get(t["title"]) if t else None,
                "not_working_since": t["opened_at"] if t else None,
                "downtime_h": round(((w["fixed_at"] or now) - t["opened_at"]) / 3600, 1) if t else None,
                "waiting_h": round(((w["approved_at"] or now) - w["submitted_at"]) / 3600, 1) if w["submitted_at"] else None,
                "sla": sla}

    # ------------------------------------------------------------ evidence
    def evidence_rule(self, kind, plan, cost, outside, priority=None):
        if kind == "planned" and plan:
            tt, ev = self.plan_info(plan)
            return evidence_for(ev, outside, cost, tt)
        return evidence_for("", outside, cost, "Preventive")

    @staticmethod
    def missing_evidence(rule, files, checklist, cert_valid_until, amc_covered=False):
        kinds = [f.get("kind") for f in files]
        photos_in_app = [f for f in files if f.get("kind") == "photo" and f.get("captured_in_app")]
        miss = []
        if rule == "Bill" and "invoice" not in kinds and not (amc_covered and "service_report" in kinds):
            miss.append("bill")
        if rule == "Certificate":
            if "certificate" not in kinds:
                miss.append("certificate")
            elif not cert_valid_until:
                miss.append("certificate_valid_until")
        if rule == "Photo+Checklist":
            if not photos_in_app:
                miss.append("photo")
            if not checklist or any(c.get("ok") is None for c in checklist):
                miss.append("checklist")
        return miss

    # ------------------------------------------------------------ work done -> send for approval
    def submit(self, user, body, now=None):
        now = now or time.time()
        kind = body.get("kind") or ("breakdown" if body.get("ticket_id") else "planned" if body.get("plan_id") else "unplanned")
        plan = ticket = None
        if kind == "planned":
            plan = self.db.one("SELECT * FROM service_plans WHERE id=? AND active=1", (body.get("plan_id"),))
            if not plan:
                raise ValueError("job not found")
            asset_id = plan["asset_id"]
            if self.db.one("SELECT id FROM work_orders WHERE plan_id=? AND state='awaiting_approval'", (plan["id"],)):
                raise ValueError("This job is already waiting for approval")
        elif kind == "breakdown":
            ticket = self.db.one("SELECT * FROM tickets WHERE id=?", (body.get("ticket_id"),))
            if not ticket or ticket["status"] in ("closed", "resolved", "waiting_approval"):
                raise ValueError("This breakdown is not open")
            asset_id = ticket["asset_id"]
        else:
            asset_id = body.get("asset_id")
            if not asset_info(asset_id or ""):
                raise ValueError("unknown equipment")
        cost = float(body.get("cost") or 0)
        if not 0 <= cost <= 10_000_000:
            raise ValueError("cost must be between 0 and 1,00,00,000")
        did = body.get("done_by_id") or (user.get("tech_id") or "")
        outside = did in VENDOR_BY_ID
        who = VENDOR_BY_ID[did]["name"] if outside else (TECH_BY_ID.get(did) or {}).get("name") or user.get("person") or user["name"]
        files = body.get("proofs") or []
        for f in files:
            if f.get("kind") == "photo" and not f.get("captured_in_app"):
                raise ValueError("Evidence photos must be taken with the in-app camera")
        checklist = [{"item": str(c.get("item", ""))[:160], "ok": c.get("ok")} for c in (body.get("checklist") or [])][:12]
        cert_until = body.get("cert_valid_until")
        cert_until = float(cert_until) if cert_until not in (None, "") else None
        cv = self.cmms.current_contract(asset_id)
        amc = bool(cv and cv["status"] == "active" and did == cv["vendor_id"])
        rule = self.evidence_rule(kind, plan, cost, outside)
        miss = self.missing_evidence(rule, files, checklist, cert_until, amc)
        if miss:
            raise ValueError("Missing: " + ", ".join(miss))
        checked = self.planner._check_docs(files)
        for c, f in zip(checked, files):
            c["captured_in_app"] = bool(f.get("captured_in_app"))
            c["captured_at"] = f.get("captured_at")
        done_on = float(body.get("done_on") or body.get("fixed_at") or now)
        if done_on > now + DAY or done_on < now - 400 * DAY:
            raise ValueError("the work date cannot be in the future or more than a year ago")
        fixed_at = float(body.get("fixed_at") or now)
        if fixed_at > now + 300 or (ticket and fixed_at < ticket["opened_at"]):
            raise ValueError("the fix time must be after the breakdown and not in the future")
        summary = str(body.get("summary") or "").strip()[:400] or (plan["task"] if plan else (ticket["title"] + " – repaired") if ticket else "Work done")
        small = (kind == "breakdown" and ticket["priority"] in ("P3", "P4") and not outside and cost == 0) or \
                (kind != "breakdown" and rule == "Photo+Checklist" and not outside and cost == 0)
        wid = "WO-" + secrets.token_hex(3).upper()
        self.db.x("INSERT INTO work_orders(id, kind, asset_id, plan_id, ticket_id, state, summary, checklist, cost, parts, done_by_id, done_by, "
                  "done_on, fixed_at, evidence_rule, approver_role, submitted_by, submitted_by_name, submitted_at, cert_valid_until) "
                  "VALUES(?,?,?,?,?, 'awaiting_approval', ?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                  (wid, kind, asset_id, plan["id"] if plan else None, ticket["id"] if ticket else None, summary, json.dumps(checklist), cost,
                   json.dumps(body.get("parts") or []), did or None, who, done_on, fixed_at if ticket else None,
                   rule, "supervisor" if small else "workshop_manager", user["id"], user.get("person") or user["name"], now, cert_until))
        for c in checked:
            pid = self.planner._store_proofs("work", wid, [c], user.get("person") or user["name"], now,
                                             {"note": "Taken in the app" if c["captured_in_app"] else None,
                                              "doc_date": c.get("captured_at") or (cert_until if c["kind"] == "certificate" else None)})[0]
            self.db.x("UPDATE proofs SET captured_in_app=?, valid_until=? WHERE id=?",
                      (1 if c["captured_in_app"] else 0, cert_until if c["kind"] == "certificate" else None, pid))
        if ticket:   # the machine works again: downtime stops at the fix time
            self.db.x("UPDATE tickets SET status='waiting_approval', resolved_at=?, responded_at=COALESCE(responded_at, ?), cost=?, "
                      "action_taken=? WHERE id=?", (fixed_at, fixed_at, cost, summary, ticket["id"]))
            self.cmms.event(ticket["id"], "waiting_approval", f"Work done by {who} – sent for approval", user.get("person") or user["name"], now)
        self.auth.audit(user, "work_order", wid, "state", None, "awaiting_approval", "sent for approval", now)
        return self._wo_view(self.db.one("SELECT * FROM work_orders WHERE id=?", (wid,)), now)

    def can_decide(self, user, w, now=None):
        if user["role"] == "dealer_admin":
            # the Dealer Admin decides a job only once it went past the workshop manager (waited longer than the limit)
            waited = ((now or time.time()) - (w["submitted_at"] or 0)) / 3600
            if w["approver_role"] == "supervisor" or waited < self.settings()["approval_wait_h"]:
                return False, "The workshop manager decides this job; it reaches you only after it waits past the limit"
            if w["submitted_by"] == user["id"]:
                return False, "You cannot approve your own work"
            return True, ""
        if user["role"] not in ("workshop_manager", "supervisor"):
            return False, "Only the workshop manager or supervisor can approve"
        if w["submitted_by"] == user["id"]:
            return False, "You cannot approve your own work"
        if user["role"] == "supervisor" and w["approver_role"] != "supervisor":
            return False, "This job needs the workshop manager (it has a bill, a certificate or is a breakdown)"
        return True, ""

    def approvals(self, user, now=None):
        now = now or time.time()
        out = []
        for w in self.pending():
            ok, why = self.can_decide(user, w)
            v = self._wo_view(w, now)
            v["can_decide"], v["cannot_reason"] = ok, why
            out.append(v)
        return {"items": out, "reasons": SEND_BACK_REASONS, "wait_limit_h": self.settings()["approval_wait_h"]}

    def approve(self, user, wid, now=None):
        now = now or time.time()
        w = self.db.one("SELECT * FROM work_orders WHERE id=?", (wid,))
        if not w or w["state"] != "awaiting_approval":
            raise ValueError("This job is not waiting for approval")
        ok, why = self.can_decide(user, w)
        if not ok:
            raise PermissionError(why)
        if w["kind"] == "breakdown":
            self.cmms.set_status(w["ticket_id"], "closed", {"cost": w["cost"], "action_taken": w["summary"]},
                                 actor=user.get("person") or user["name"], now=now)
            self.db.x("UPDATE tickets SET resolved_at=? WHERE id=?", (w["fixed_at"], w["ticket_id"]))     # keep the fix time
            self.db.x("UPDATE proofs SET ref_kind='ticket', ref_id=? WHERE ref_kind='work' AND ref_id=?", (w["ticket_id"], wid))
        else:
            res = self.planner.complete({"plan_id": w["plan_id"], "asset_id": w["asset_id"], "summary": w["summary"], "cost": w["cost"],
                                         "done_by_id": w["done_by_id"] or "", "done_by_name": w["done_by"], "done_on": w["done_on"]},
                                        now=now, actor=w["submitted_by_name"])
            self.db.x("UPDATE service_log SET uid=? WHERE uid=?", (wid, res["uid"]))
            self.db.x("UPDATE proofs SET ref_kind='service', ref_id=? WHERE ref_kind='work' AND ref_id=?", (wid, wid))
        self.db.x("UPDATE work_orders SET state='approved', approved_by=?, approved_by_name=?, approved_at=? WHERE id=?",
                  (user["id"], user.get("person") or user["name"], now, wid))
        self.auth.audit(user, "work_order", wid, "state", "awaiting_approval", "approved", "approved (OK, close it)", now)
        return self._wo_view(self.db.one("SELECT * FROM work_orders WHERE id=?", (wid,)), now)

    def send_back(self, user, wid, reason, files=None, now=None):
        now = now or time.time()
        w = self.db.one("SELECT * FROM work_orders WHERE id=?", (wid,))
        if not w or w["state"] != "awaiting_approval":
            raise ValueError("This job is not waiting for approval")
        ok, why = self.can_decide(user, w)
        if not ok:
            raise PermissionError(why)
        reason = str(reason or "").strip()[:200]
        if not reason:
            raise ValueError("Choose a reason")
        if files:
            self.planner._store_proofs("work", wid, self.planner._check_docs(files), user.get("person") or user["name"], now,
                                       {"note": "Approver's voice note"})
        self.db.x("UPDATE work_orders SET state='sent_back', sent_back_reason=?, sent_back_by=?, sent_back_at=? WHERE id=?",
                  (reason, user.get("person") or user["name"], now, wid))
        if w["ticket_id"]:      # not fixed after all: the machine is not working again
            self.db.x("UPDATE tickets SET status='in_progress', resolved_at=NULL WHERE id=?", (w["ticket_id"],))
            self.cmms.event(w["ticket_id"], "sent_back", f"Sent back: {reason}", user.get("person") or user["name"], now)
        self.auth.audit(user, "work_order", wid, "state", "awaiting_approval", "sent_back", f"sent back: {reason}", now)
        return self._wo_view(self.db.one("SELECT * FROM work_orders WHERE id=?", (wid,)), now)

    # ------------------------------------------------------------ alerts: owner, state, next step (outlet users only)
    def alerts(self, user, now=None):
        now = now or time.time()
        s = self.settings()
        rem = self.planner.reminders(now)
        acks = {}
        for a in self.db.q("SELECT * FROM alert_acks"):
            acks.setdefault(a["alert_id"], a)
        pend_plan = {w["plan_id"]: w for w in self.pending() if w["plan_id"]}
        pend_tkt = {w["ticket_id"]: w for w in self.pending() if w["ticket_id"]}
        sup, wm, da = self._role_person("supervisor"), self._role_person("workshop_manager"), self._role_person("dealer_admin")
        items = []
        for i in rem["items"]:
            a = dict(i)
            if i["type"] == "service_due":
                pid = i["action"]["plan_id"]
                plan = self.db.one("SELECT * FROM service_plans WHERE id=?", (pid,))
                vendor = bool(plan and plan["vendor_id"])
                late = i["days_left"] < 0
                tech = TECH_BY_ID.get(owner_tech(i["asset_id"]))
                tech_user = self.db.one("SELECT id, person FROM users WHERE tech_id=?", (owner_tech(i["asset_id"]),))
                owner = sup if (late or vendor) else {"role": "technician", "role_label": "Technician", "name": tech["name"],
                                                      "user_id": (tech_user or {}).get("id")}
                a["kind"] = "late" if late else "due"
                # "3 d" -> "3 days" (only a number followed by d: a plain replace of " d" turned "due today" into "daysue today")
                t_ = re.sub(r"(\d+) d\b", lambda m_: f"{m_.group(1)} day{'' if m_.group(1) == '1' else 's'}", i["title"])
                a["title"] = t_.replace(": overdue by", ": late by") if late else t_
                a["owner"] = owner
                a["escalates_to"] = wm if late else sup
                a["trigger"] = (f"{s['late_escalate_days']} days late" if late else "not acknowledged by the due date")
                a["escalated"] = late and -i["days_left"] >= s["late_escalate_days"]
                pw = pend_plan.get(pid)
            elif i["type"] == "breakdown":
                tid = i["ticket"]["id"]
                t = self.db.one("SELECT * FROM tickets WHERE id=?", (tid,))
                a["kind"] = "breakdown"
                a["owner"] = sup
                a["escalates_to"] = wm
                a["trigger"] = "P1 not responded within the outside company's SLA"
                a["escalated"] = bool(t and t["escalated_at"])
                pw = pend_tkt.get(tid)
            elif i["type"] == "contract_renewal":
                lapsed = (i["days_left"] or 0) < 0
                cal = "Calibration" in i["title"]
                a["kind"] = "calibration_expired" if (lapsed and cal) else "renewal"
                a["owner"] = sup
                a["escalates_to"] = wm
                a["trigger"] = "immediately when equipment status is 'Stop using'" if (lapsed and cal) else "30-day point passed, not renewed"
                a["escalated"] = lapsed or (i["days_left"] or 99) <= 30
                pw = None
            else:
                continue
            ack = acks.get(i["id"])
            a["state"] = "Waiting for approval" if pw else "Seen" if ack else "Sent"
            a["seen_by"] = ack["user_name"] if ack else None
            a["next_step"] = (f"If ignored: goes to {a['escalates_to']['role_label']} {a['escalates_to']['name']} ({a['trigger']})")
            _escalate(a)
            a["work_order"] = pw["id"] if pw else None
            a["channels"] = {"in_app": True, "email": "proposed", "whatsapp": "proposed"}
            items.append(a)
        for w in self.pending():          # work waiting for approval
            v = self._wo_view(w, now)
            waited = (now - w["submitted_at"]) / 3600
            owner = sup if w["approver_role"] == "supervisor" else wm
            nxt = wm if owner is sup else da
            a = {"id": f"approval:{w['id']}", "type": "approval", "kind": "approval", "severity": "warning",
                 "asset_id": w["asset_id"], "asset_name": v["asset"]["name"], "location": v["asset"]["location"],
                 "title": f"Waiting for approval: {v['task'] or v['problem'] or w['summary']}",
                 "detail": f"Sent by {w['submitted_by_name']} · waiting {round(waited, 1)} h", "due": w["submitted_at"], "days_left": None,
                 "owner": owner, "escalates_to": nxt, "trigger": f"{s['approval_wait_h']} h waiting",
                 "escalated": waited >= s["approval_wait_h"], "state": "Waiting for approval", "work_order": w["id"],
                 "next_step": f"If ignored: goes to {nxt['role_label']} {nxt['name']} ({s['approval_wait_h']} h waiting)",
                 "action": {"type": "approve", "work_order": w["id"]}, "channels": {"in_app": True, "email": "proposed", "whatsapp": "proposed"}}
            _escalate(a)
            items.append(a)
        for w in self.warranty(now):
            if w["alert"]:
                items.append({"id": f"warranty:{w['asset_id']}", "type": "warranty", "kind": "warranty", "severity": "info" if w["days_left"] > 30 else "warning",
                              "asset_id": w["asset_id"], "asset_name": w["name"], "location": w["location"],
                              "title": f"Warranty ends in {w['days_left']} days", "detail": w["note"], "due": w["ends_ts"], "days_left": w["days_left"],
                              "owner": sup, "escalates_to": wm, "trigger": "warranty end date", "escalated": False,
                              "state": "Seen" if acks.get(f"warranty:{w['asset_id']}") else "Sent", "next_step": "Plan renewal or an AMC before it ends",
                              "action": {"type": "machine", "asset_id": w["asset_id"]}, "channels": {"in_app": True, "email": "proposed", "whatsapp": "proposed"}})
        if user["role"] == "technician":
            items = [a for a in items if (a.get("owner") or {}).get("user_id") == user["id"]]
        rank = {"critical": 0, "warning": 1, "info": 2}
        items.sort(key=lambda a: (rank.get(a.get("severity"), 3), a.get("days_left") if a.get("days_left") is not None else -9999))
        k = {"total": len(items), "late": sum(1 for a in items if a["kind"] == "late"), "due": sum(1 for a in items if a["kind"] == "due"),
             "breakdowns": sum(1 for a in items if a["kind"] == "breakdown"), "approvals": sum(1 for a in items if a["kind"] == "approval"),
             "renewals": sum(1 for a in items if a["kind"] in ("renewal", "calibration_expired")),
             "seen": sum(1 for a in items if a["state"] == "Seen"), "escalated": sum(1 for a in items if a.get("escalated")),
             "critical": sum(1 for a in items if a.get("severity") == "critical")}
        return {"items": items, "kpis": k, "settings": {key: s[key] for key in ("late_escalate_days", "approval_wait_h", "renewal_days", "warranty_days")}}

    def escalations(self, user, now=None):
        """Items escalated inside the outlet, and those that went past the workshop manager (the Dealer Admin's panel). Each item
        carries what the Dealer Admin can do with it (approve / send back a job that waited past the manager, remind the manager,
        set a done-by date) and what was done so far."""
        now = now or time.time()
        out = [a for a in self.alerts({"role": "workshop_manager", "id": None}, now)["items"] if a.get("escalated")]
        acts = {}
        for r in self.db.q("SELECT * FROM escalation_actions ORDER BY at DESC"):
            acts.setdefault(r["alert_id"], []).append({k: r[k] for k in ("action", "note", "due_by", "user_name", "role", "at")})
        dealer = user["role"] == "dealer_admin"
        items = []
        for a in out:
            it = {k: a.get(k) for k in ("id", "kind", "title", "asset_id", "asset_name", "owner", "escalated_from", "trigger",
                                        "next_step", "state", "detail", "days_left", "work_order", "severity")}
            it["actions"] = acts.get(a["id"], [])[:5]
            due = next((x["due_by"] for x in it["actions"] if x["action"] == "deadline" and x["due_by"]), None)
            it["due_by"] = due
            it["overdue_vs_dealer"] = bool(due and due < now)
            with_dealer = (a.get("owner") or {}).get("role") == "dealer_admin"
            it["with_you"] = dealer and with_dealer
            can = []
            if dealer:
                if a["kind"] == "approval" and a.get("work_order"):
                    w = self.db.one("SELECT * FROM work_orders WHERE id=?", (a["work_order"],))
                    if w and w["state"] == "awaiting_approval":
                        ok, why = self.can_decide(user, w, now)
                        v = self._wo_view(w, now)
                        v["can_decide"], v["cannot_reason"] = ok, why
                        it["work"] = v
                        if ok:
                            can += ["approve", "send_back"]
                can += ["remind", "deadline"]
            it["can"] = can
            items.append(it)
        items.sort(key=lambda x: (not x["with_you"], not x["overdue_vs_dealer"], x.get("days_left") if x.get("days_left") is not None else -9999))
        return {"items": items, "reasons": SEND_BACK_REASONS,
                "past_outlet": sum(1 for a in items if (a.get("owner") or {}).get("role") == "dealer_admin"),
                "with_you": sum(1 for a in items if a["with_you"]), "outlet": SITE_NAME}

    def escalation_action(self, user, alert_id, action, note=None, days=None, now=None):
        """Dealer Admin on an escalated item: remind the workshop manager (with a note) or set the date it must be done by.
        Recorded with the person and time, shown on the escalated item to the outlet's manager, and written to the audit log."""
        now = now or time.time()
        if user["role"] != "dealer_admin":
            raise PermissionError("Only the Dealer Admin acts on escalated items here")
        if action not in ("remind", "deadline"):
            raise ValueError("unknown action")
        item = next((a for a in self.escalations(user, now)["items"] if a["id"] == alert_id), None)
        if not item:
            raise ValueError("This item is no longer escalated")
        note = str(note or "").strip()[:300]
        due = None
        if action == "deadline":
            try:
                d = int(days)
            except (TypeError, ValueError):
                raise ValueError("Choose by when it must be done")
            if not 1 <= d <= 30:
                raise ValueError("Choose a date within 30 days")
            due = now + d * DAY
        elif not note:
            note = "Please close this item"
        rid = f"EA-{int(now * 1000)}-{len(self.db.q('SELECT id FROM escalation_actions'))}"
        self.db.x("INSERT INTO escalation_actions(id, alert_id, action, note, due_by, user_id, user_name, role, at) VALUES(?,?,?,?,?,?,?,?,?)",
                  (rid, alert_id, action, note or None, due, user["id"], user.get("person") or user["name"], user["role"], now))
        what = "reminded the workshop manager" if action == "remind" else f"set done-by date {time.strftime('%d %b %Y', time.gmtime(due + 19800))}"
        self.auth.audit(user, "escalation", alert_id, "action", None, action, f"{what}{': ' + note if note else ''}", now)
        return next(a for a in self.escalations(user, now)["items"] if a["id"] == alert_id)

    def ack(self, user, alert_id, now=None):
        now = now or time.time()
        self.db.x("INSERT OR REPLACE INTO alert_acks(alert_id, user_id, user_name, at) VALUES(?,?,?,?)",
                  (alert_id, user["id"], user.get("person") or user["name"], now))
        self.auth.audit(user, "alert", alert_id, "state", "Sent", "Seen", "OK, I will do it", now)
        return {"alert_id": alert_id, "state": "Seen"}

    # ------------------------------------------------------------ warranty, AMC suggested, value
    def warranty(self, now=None):
        now = now or time.time()
        s = self.settings()
        late = {p["asset_id"] for p in self.planner._plan_views(now) if p["state"] == "overdue"}
        out = []
        for e in [*LIFT_BY_ID.values(), *EQUIPMENT_BY_ID.values()]:
            if e.get("retired") or not e.get("warranty_end"):
                continue
            try:
                end = calendar.timegm(time.strptime(e["warranty_end"], "%Y-%m-%d")) - 19800 + DAY
            except ValueError:
                continue
            days = int((end - now) // DAY)
            if days < 0:
                continue
            info = asset_info(e["id"]) or {}
            warn = e["id"] in late
            out.append({"asset_id": e["id"], "name": info.get("name", e["id"]), "location": info.get("location", ""), "ends": e["warranty_end"],
                        "ends_ts": end, "days_left": days, "alert": days <= max(s["warranty_days"]),
                        "late_maintenance_warning": warn,
                        "note": ("Late maintenance may void the warranty" if warn else f"Under warranty until {e['warranty_end']}")})
        return out

    def amc_flags(self, now=None):
        now = now or time.time()
        s = self.settings()
        spend = {}
        for r in self.db.q("SELECT asset_id, SUM(cost) c FROM service_log WHERE kind='Breakdown repair' AND ts > ? GROUP BY asset_id", (now - 365 * DAY,)):
            spend[r["asset_id"]] = r["c"] or 0
        out = {}
        for aid, c in spend.items():
            e = LIFT_BY_ID.get(aid) or EQUIPMENT_BY_ID.get(aid) or {}
            t = self.masters.type_by_code(CAT_TO_TYPE.get(e.get("cat_id") or ("lift-2p" if aid in LIFT_BY_ID else ""), ""))
            price = (t or {}).get("typical_amc_price") or s["typical_amc_price"]
            cv = self.cmms.current_contract(aid)
            covered = bool(cv and cv["status"] == "active" and cv["kind"] == "AMC")
            if c > price and not covered:
                out[aid] = {"repair_spend_12m": c, "typical_amc_price": price}
        return out

    def value(self, e, now=None):
        now = now or time.time()
        s = self.settings()
        cost, date = e.get("purchase_cost"), e.get("purchase_date") or e.get("installed")
        if not cost or not date:
            return None
        try:
            start = calendar.timegm(time.strptime(date, "%Y-%m-%d"))
        except ValueError:
            return None
        age = max(0.0, (now - start) / (365.25 * DAY))
        life, res = s["useful_life_years"], s["residual_pct"] / 100
        if s["depreciation_method"] == "Written-down value":
            rate = 1 - res ** (1 / life) if res > 0 else 0.2
            val = max(cost * res, cost * (1 - rate) ** age)
        else:
            val = cost - (cost - cost * res) * min(1.0, age / life)
        return {"purchase_cost": cost, "purchase_date": date, "age_years": round(age, 1), "current_value": round(val),
                "method": s["depreciation_method"], "life_years": life, "residual_pct": s["residual_pct"],
                "assumption": f"Assumption: {s['depreciation_method'].lower()}, {life} yrs, {s['residual_pct']}% residual"}

    # ------------------------------------------------------------ machine page
    def machine(self, asset_id, now=None):
        now = now or time.time()
        items = self.planner._equipment_items(now, only=[asset_id], include_retired=True)
        if not items:
            raise ValueError("unknown equipment")
        m = items[0]
        e = LIFT_BY_ID.get(asset_id) or EQUIPMENT_BY_ID.get(asset_id) or {}
        bay = self.masters.bay(e.get("bay_id")) if e.get("bay_id") else None
        hist = self.planner.records(asset_id=asset_id, now=now)
        spend_total = sum(r["cost"] or 0 for r in hist)
        flags = self.amc_flags(now)
        w = next((x for x in self.warranty(now) if x["asset_id"] == asset_id), None)
        return {**m, "bay": bay, "type_code": CAT_TO_TYPE.get(m.get("cat_id") or ""), "purchase_date": e.get("purchase_date") or "",
                "purchase_cost": e.get("purchase_cost"), "value": self.value(e, now), "warranty": w,
                "amc_suggested": flags.get(asset_id), "plans": self.planner._plan_views(now, asset_id=asset_id),
                "history": hist, "spend_total": spend_total, "documents": self.planner.documents(asset_id=asset_id, now=now),
                "pending": [self._wo_view(x, now) for x in self.pending(asset_id)],
                "activity": [dict(r) for r in self.auth.audit_rows("machine", asset_id, 200)]}

    # ------------------------------------------------------------ shop floor
    def floor_machines(self, now=None):
        now = now or time.time()
        flags = self.amc_flags(now)
        out = []
        for i in self.planner._equipment_items(now):
            e = LIFT_BY_ID.get(i["id"]) or EQUIPMENT_BY_ID.get(i["id"]) or {}
            bay = self.masters.bay(e.get("bay_id")) if e.get("bay_id") else None
            n = i["plan"]["next"]
            ot = i["open_tickets"][0] if i["open_tickets"] else None
            out.append({"id": i["id"], "name": i["name"], "kind": i["kind"], "cat_id": i.get("cat_id") or ("lift-2p" if i["kind"] == "lift" else None),
                        "make": i["make"], "model": i["model"], "qty": i["qty"], "asset_tag": i["asset_tag"], "status": i["status"],
                        "bay": bay["label"] if bay else i["location"], "bay_short": bay_short(bay) or i["location"],
                        "bay_type_key": BAY_TYPE_KEY.get(bay["bay_type"]) if bay else None, "bay_number": bay["number"] if bay else None,
                        "next": {**n, "short_key": task_words(n["task"])[0], "short": task_words(n["task"])[1]} if n else n,
                        "late": i["plan"]["overdue"],
                        "open_problem": ot["title"] if ot else None, "open_ticket": ot["id"] if ot else None,
                        "open_problem_key": PROBLEM_KEY.get(ot["title"]) if ot else None, "amc_suggested": i["id"] in flags})
        return out

    def floor_jobs(self, user, now=None):
        now = now or time.time()
        acks = {a["alert_id"] for a in self.db.q("SELECT alert_id FROM alert_acks")}
        pend_plan = {w["plan_id"]: w for w in self.pending() if w["plan_id"]}
        jobs = []
        sent_back_plans = {r["plan_id"] for r in self.db.q("SELECT plan_id FROM work_orders WHERE state='sent_back' AND plan_id IS NOT NULL")}
        for p in self.planner._plan_views(now):
            if p["days_left"] > 30 and p["id"] not in pend_plan and p["id"] not in sent_back_plans:
                continue
            # technicians see their own in-house jobs; outside-company jobs belong to the supervisor
            if user["role"] == "technician" and (p["vendor_id"] or owner_tech(p["asset_id"]) != user.get("tech_id")):
                continue
            tt, ev = self.plan_info(p)
            w = pend_plan.get(p["id"])
            sent_back = self.db.one("SELECT * FROM work_orders WHERE plan_id=? AND state='sent_back' ORDER BY sent_back_at DESC LIMIT 1", (p["id"],))
            sk, short, items = task_words(p["task"])
            jobs.append({"kind": "planned", "id": p["id"], "alert_id": f"plan:{p['id']}", "asset": p["asset"], "asset_id": p["asset_id"],
                         "task": p["task"], "task_type": tt, "evidence": evidence_for(ev, bool(p["vendor_id"]), 0, tt),
                         "days_left": p["days_left"], "due": p["due"], "vendor_id": p["vendor_id"], "vendor": p["vendor"],
                         "short": short, "short_key": sk, "checklist": [c["item"] for c in items], "checklist_items": items,
                         "outside": bool(p["vendor_id"]), "mine": not p["vendor_id"] and owner_tech(p["asset_id"]) == user.get("tech_id"),
                         "every_label": p.get("every_label"), "usage": p.get("usage"), "seen": f"plan:{p['id']}" in acks,
                         "state": "waiting_approval" if w else ("sent_back" if sent_back and (not p["last_done"].get("ts") or sent_back["sent_back_at"] > p["last_done"]["ts"]) else "todo"),
                         "sent_back_reason": sent_back["sent_back_reason"] if sent_back else None})
        for t in self.cmms.tickets(status="open", now=now):
            w = next((x for x in self.pending() if x["ticket_id"] == t["id"]), None)
            sb = self.db.one("SELECT * FROM work_orders WHERE ticket_id=? AND state='sent_back' ORDER BY sent_back_at DESC LIMIT 1", (t["id"],))
            sk, short, items = task_words(t["title"], breakdown=True)
            jobs.append({"kind": "breakdown", "id": t["id"], "alert_id": f"ticket:{t['id']}", "asset": t["asset"], "asset_id": t["asset_id"],
                         "task": t["title"], "priority": t["priority"], "impact": t["impact"], "not_working_since": t["opened_at"],
                         "stop_use": bool(t.get("stop_use")), "problem_key": PROBLEM_KEY.get(t["title"]),
                         "short": short, "short_key": sk, "checklist_items": items,
                         "mine": t["assignee_id"] == user.get("tech_id") or (user["role"] != "technician" and t["assignee_id"] not in VENDOR_BY_ID),
                         "days_left": None, "seen": f"ticket:{t['id']}" in acks, "checklist": [c["item"] for c in items],
                         "assignee": (t["sla"].get("assignee") or {}).get("name"),
                         "outside": t["assignee_id"] in VENDOR_BY_ID, "vendor_id": t["assignee_id"] if t["assignee_id"] in VENDOR_BY_ID else None,
                         "state": "waiting_approval" if (w or t["status"] == "waiting_approval") else "sent_back" if sb and t["status"] != "waiting_approval" else "todo",
                         "sent_back_reason": sb["sent_back_reason"] if sb else None})
        order = {"sent_back": 0, "todo": 1, "waiting_approval": 2}
        jobs.sort(key=lambda j: (order[j["state"]], 0 if j["kind"] == "breakdown" else 1, j["days_left"] if j["days_left"] is not None else -999))
        return jobs

    def floor_home(self, user, now=None):
        now = now or time.time()
        jobs = self.floor_jobs(user, now)
        eq = self.planner.equipment(now)["kpis"]
        appr = self.approvals(user, now)["items"] if user["role"] in ("workshop_manager", "supervisor") else []
        return {"jobs": jobs, "counts": {"late": sum(1 for j in jobs if (j["days_left"] or 0) < 0 and j["kind"] == "planned"),
                                         "due_7": sum(1 for j in jobs if j["days_left"] is not None and 0 <= j["days_left"] <= 7),
                                         "not_working": eq["units_down"], "waiting": sum(1 for j in jobs if j["state"] == "waiting_approval"),
                                         "approvals": sum(1 for a in appr if a["can_decide"])},
                "approvals": appr[:5], "machines_not_working": [m for m in self.floor_machines(now) if m["status"] in ("down", "stopped")]}

    def resolve_code(self, code):
        c = str(code or "").strip()
        m = re.search(r"(GF-L\d+|EQ-\d+)", c.upper())
        cand = m.group(1) if m else c
        for e in [*LIFT_BY_ID.values(), *EQUIPMENT_BY_ID.values()]:
            if e.get("retired"):
                continue
            if e["id"].upper() == cand.upper() or str(e.get("asset_tag", "")).upper() == c.upper() or str(e.get("serial", "")).upper() == c.upper():
                return {"id": e["id"], "name": (asset_info(e["id"]) or {}).get("name", e["id"])}
        raise ValueError("No equipment found for this sticker")

    # ------------------------------------------------------------ budget (financial year, April to March)
    def budget(self, now=None):
        """No maintenance budget has been set for the workshop, so the planned figure is 0 and nothing is projected. Only the costs
        actually recorded on approved work are shown; a quarter with fewer than 3 costed jobs is marked as not enough data."""
        now = now or time.time()
        fy, qs = fy_quarters(now)
        actual, jobs = [0.0] * 4, [0] * 4
        for r in self.db.q("SELECT ts, cost FROM service_log WHERE cost IS NOT NULL AND cost > 0"):
            for i, (_l, a, b) in enumerate(qs):
                if a <= r["ts"] < b:
                    actual[i] += r["cost"]
                    jobs[i] += 1
        started = [a <= now for (_l, a, _b) in qs]
        return {"fy": fy, "budget_set": False,
                "quarters": [{"label": l, "planned": 0, "actual": round(actual[i]) if started[i] else None, "jobs": jobs[i],
                              "enough_data": jobs[i] >= 3, "current": a <= now < b} for i, (l, a, b) in enumerate(qs)],
                "annual": {"planned": 0, "planned_to_date": 0, "actual": round(sum(actual[i] for i in range(4) if started[i])),
                           "jobs": sum(jobs[i] for i in range(4) if started[i])},
                "lines": [], "assumptions": ["No maintenance budget has been set for this workshop yet (budget Rs 0).",
                                             "Spend = costs recorded on approved maintenance, repairs and contract renewals.",
                                             "In-house jobs have no cost recorded."]}

    # ------------------------------------------------------------ network landing page
    def pilot_stats(self, now=None):
        now = now or time.time()
        eq = self.planner.equipment(now)
        k = eq["kpis"]
        pl = self.planner.planning(now)["kpis"]
        late = pl["overdue"]
        ontime = round(100 * (pl["total"] - late) / max(pl["total"], 1))
        trend = self.db.get_meta("pilot_ontime") or {}
        if trend.get("months"):                       # on time over the last 90 days since go-live; each job late now costs 3 points
            ontime = max(40, trend["months"][-1]["pct"] - 3 * late)
        down_h = 0.0
        for t in self.cmms.tickets(status="open", now=now):
            if t["impact"] == "down" and t["status"] != "waiting_approval":
                down_h += (now - t["opened_at"]) / 3600
        counts = {}
        for i in eq["items"]:
            if i["retired"]:
                continue
            tc = CAT_TO_TYPE.get(i.get("cat_id") or "")
            if tc:
                counts[tc] = counts.get(tc, 0) + (i["qty"] or 1)
        return {"on_time_pct": ontime, "availability_pct": round(100 * k["units_running"] / max(k["units"], 1), 1), "late": late,
                "not_working": k["units_down"], "not_working_hours": round(down_h, 1), "machines": k["units"], "lifts": k["iot"],
                "amc_coverage_pct": round(100 * k["with_amc"] / max(k["items"], 1)), "due_7d": pl["due_soon"],
                "trend": trend.get("months"), "go_live": trend.get("go_live"),
                "prev": {"on_time_pct": trend["months"][0]["pct"] if trend.get("months") else ontime,
                         "availability_pct": round(100 * k["units_running"] / max(k["units"], 1), 1), "late": late,
                         "not_working": k["units_down"], "amc_coverage_pct": round(100 * k["with_amc"] / max(k["items"], 1))},
                "counts": counts, "live": True}

    def outlets_view(self, user, now=None):
        now = now or time.time()
        fmts = {f["code"]: f["name"] for f in self.masters.formats()}
        pilot = None
        out = []
        for o in self.masters.outlets():
            if not self.auth.sees_outlet(user, o["code"]):
                continue
            if o["code"] == PILOT_OUTLET:
                pilot = pilot or self.pilot_stats(now)
                st = pilot
            else:
                st = self.masters.stats(o["code"]) or {}
            out.append({"code": o["code"], "name": o["name"] if o["code"] != PILOT_OUTLET else SITE_NAME,
                        "format": o["format_code"], "format_name": fmts.get(o["format_code"], o["format_code"]), "dealer": o["dealer"],
                        "dealer_name": o["dealer_name"], "ro": o["ro"], "ro_name": o["ro_name"], "region": o["region"], "city": o["city"],
                        "state": o["state"], "lat": o["lat"], "lng": o["lng"], "pilot": o["code"] == PILOT_OUTLET,
                        **{k: v for k, v in st.items() if k not in ("counts",)}})
        return out, (pilot or {}).get("counts")

    def network_summary(self, user, f, now=None):
        now = now or time.time()
        all_outlets, pilot_counts = self.outlets_view(user, now)
        rows = [o for o in all_outlets if (not f.get("format") or o["format"] == f["format"]) and (not f.get("region") or o["region"] == f["region"])
                and (not f.get("ro") or o["ro"] == f["ro"]) and (not f.get("dealer") or o["dealer"] == f["dealer"])
                and (not f.get("band") or (f["band"] == "good" and o["on_time_pct"] >= 90) or (f["band"] == "watch" and 75 <= o["on_time_pct"] < 90)
                     or (f["band"] == "bad" and o["on_time_pct"] < 75))]
        mach = sum(o["machines"] for o in rows) or 1

        def wavg(key, src="cur"):
            return round(sum((o[key] if src == "cur" else o["prev"][key]) * o["machines"] for o in rows) / mach, 1) if rows else 0
        kpis = {
            "availability": {"value": wavg("availability_pct"), "prev": wavg("availability_pct", "prev"), "unit": "%", "good": "up"},
            "on_time": {"value": round(wavg("on_time_pct")), "prev": round(wavg("on_time_pct", "prev")), "unit": "%", "good": "up"},
            "late": {"value": sum(o["late"] for o in rows), "prev": sum(o["prev"]["late"] for o in rows), "unit": "", "good": "down"},
            "not_working": {"value": sum(o["not_working"] for o in rows), "prev": sum(o["prev"]["not_working"] for o in rows), "unit": "",
                            "hours": round(sum(o.get("not_working_hours", 0) for o in rows), 1), "good": "down"},
            "coverage": {"value": round(wavg("amc_coverage_pct")), "prev": round(wavg("amc_coverage_pct", "prev")), "unit": "%", "good": "up"},
        }

        def group(key, label_key):
            g = {}
            for o in rows:
                x = g.setdefault(o[key], {"id": o[key], "label": o[label_key], "outlets": 0, "m": 0, "s": 0})
                x["outlets"] += 1
                x["m"] += o["machines"]
                x["s"] += o["on_time_pct"] * o["machines"]
            return [{"id": x["id"], "label": x["label"], "outlets": x["outlets"], "on_time_pct": round(x["s"] / max(x["m"], 1))} for x in g.values()]
        bench = json.loads((ROOT / "config" / "benefits.json").read_text(encoding="utf-8"))
        return {
            "as_of": now, "outlets": rows, "count": len(rows), "dealers": len({o["dealer"] for o in rows}), "kpis": kpis,
            "by_region": sorted(group("region", "region"), key=lambda x: x["label"]),
            "by_format": sorted(group("format", "format_name"), key=lambda x: -x["outlets"]),
            "needs_attention": sorted(rows, key=lambda o: o["on_time_pct"])[:6],
            "missing_mandatory": self.masters.missing_mandatory([{"code": o["code"], "name": o["name"], "format_code": o["format"], "dealer": o["dealer"],
                                                                   "ro": o["ro"]} for o in rows], pilot_counts),
            "pilot": next((o for o in all_outlets if o["pilot"]), None),
            "filters": {"formats": [{"code": x["code"], "name": x["name"]} for x in self.masters.formats()],
                        "regions": sorted({o["region"] for o in all_outlets}),
                        "ros": sorted({(o["ro"], o["ro_name"]) for o in all_outlets}),
                        "dealers": sorted({(o["dealer"], o["dealer_name"]) for o in all_outlets})},
            "benefits": bench,
        }
