"""Breakdown ticketing, asset register, AMC / calibration contracts and vendor SLA."""
import json
import statistics
import time

from shared.registry import (EQUIPMENT, EQUIPMENT_BY_ID, ESCALATION_TO, LIFT_BY_ID, LIFTS, REVENUE_PER_BAY_HOUR,
                             TECH_BY_ID, TECHNICIANS, VENDOR_BY_ID, VENDORS, asset_info, assignee_info)

from .analytics import DAY, working_overlap_h
from .floorkit import LIFT_STOP_PROBLEMS
from .db import Database

OPEN_STATES = ("open", "assigned", "in_progress", "waiting_parts")
STATUS_LABEL = {"open": "Open", "assigned": "Assigned", "in_progress": "In progress", "waiting_parts": "Waiting for parts",
                "waiting_approval": "Waiting for approval",
                "resolved": "Resolved", "closed": "Closed"}
PRIORITY_LABEL = {"P1": "P1 · Critical", "P2": "P2 · High", "P3": "P3 · Medium", "P4": "P4 · Low"}


def _actor_name(aid):
    a = assignee_info(aid) if aid else None
    return a["name"] if a else None


class CMMS:
    def __init__(self, db: Database):
        self.db = db

    # ------------------------------------------------------------------ helpers
    def event(self, tid, kind, text, actor=None, ts=None):
        self.db.x("INSERT INTO ticket_events(ticket_id, ts, kind, text, actor) VALUES(?,?,?,?,?)",
                  (tid, ts or time.time(), kind, text, actor))

    def current_contract(self, asset_id):
        return self.db.one("SELECT * FROM contracts WHERE asset_id=? AND status IN ('active','lapsed') "
                           "ORDER BY start_ts DESC LIMIT 1", (asset_id,))

    def _sla(self, t, now):
        a = assignee_info(t["assignee_id"]) if t["assignee_id"] else None
        if not a:
            return {"assignee": None, "response": {"state": "unassigned"}, "resolution": {"state": "unassigned"}}

        def clock(due, done):
            if done:
                return {"state": "met" if done <= due else "breached", "due": due, "done": done,
                        "delta_s": round(done - due)}
            return {"state": "overdue" if now > due else "running", "due": due, "remaining_s": round(due - now)}
        resp_due = t["opened_at"] + a["response_sla_h"] * 3600
        res_due = t["opened_at"] + a["resolution_sla_h"] * 3600
        return {"assignee": a, "response_sla_h": a["response_sla_h"], "resolution_sla_h": a["resolution_sla_h"],
                "response": clock(resp_due, t["responded_at"]),
                "resolution": clock(res_due, t["resolved_at"]) if t["status"] not in ("closed",) or t["resolved_at"]
                else clock(res_due, t["closed_at"])}

    def _decorate(self, t, now):
        t = dict(t)
        info = asset_info(t["asset_id"]) or {"name": t["asset_id"], "location": ""}
        t["asset"] = info
        t["evidence"] = json.loads(t["evidence"] or "[]")
        t["parts"] = json.loads(t["parts"] or "[]")
        end = t["resolved_at"] or t["closed_at"] or now
        t["age_s"] = round(end - t["opened_at"])
        if t["impact"] == "down":
            t["downtime_h"] = round(working_overlap_h(t["opened_at"], end), 1)
            t["downtime_cost"] = round(t["downtime_h"] * REVENUE_PER_BAY_HOUR) if t["asset_kind"] == "lift" else None
        else:
            t["downtime_h"] = 0.0
            t["downtime_cost"] = None
        t["sla"] = self._sla(t, now)
        t["status_label"] = STATUS_LABEL.get(t["status"], t["status"])
        t["priority_label"] = PRIORITY_LABEL.get(t["priority"], t["priority"])
        return t

    def next_ticket_id(self):
        rows = self.db.q("SELECT id FROM tickets")
        n = max([int(r["id"].split("-")[-1]) for r in rows] + [400]) + 1
        return f"BD-2026-{n:04d}"

    def suggest_assignee(self, asset_id, category=""):
        c = self.current_contract(asset_id)
        if c and c["status"] == "active":
            return c["vendor_id"]
        if asset_id in LIFT_BY_ID:
            if category in ("Power supply", "Electrical", "Controls", "IoT device"):
                return "T-02"
            return "T-01"
        return "T-01"

    # ------------------------------------------------------------------ tickets
    def tickets(self, status=None, asset_kind=None, asset_id=None, limit=300, now=None):
        now = now or time.time()
        sql = "SELECT * FROM tickets WHERE 1=1"
        params = []
        if status == "open":
            sql += " AND status IN ('open','assigned','in_progress','waiting_parts','waiting_approval')"
        elif status == "resolved":
            sql += " AND status IN ('resolved','closed')"
        elif status:
            sql += " AND status=?"
            params.append(status)
        if asset_kind:
            sql += " AND asset_kind=?"
            params.append(asset_kind)
        if asset_id:
            sql += " AND asset_id=?"
            params.append(asset_id)
        sql += " ORDER BY CASE WHEN status IN ('resolved','closed') THEN 1 ELSE 0 END, opened_at DESC LIMIT ?"
        params.append(limit)
        return [self._decorate(t, now) for t in self.db.q(sql, params)]

    def ticket_kpis(self, now=None):
        now = now or time.time()
        open_t = [self._decorate(t, now) for t in self.db.q(
            "SELECT * FROM tickets WHERE status IN ('open','assigned','in_progress','waiting_parts')")]
        recent = [self._decorate(t, now) for t in self.db.q(
            "SELECT * FROM tickets WHERE opened_at > ? AND assignee_id IS NOT NULL", (now - 90 * DAY,))]
        resp = [(t["responded_at"] - t["opened_at"]) / 3600 for t in recent if t["responded_at"]]
        res = [(t["resolved_at"] - t["opened_at"]) / 3600 for t in recent if t["resolved_at"]]
        judged = [t for t in recent if t["sla"]["response"]["state"] in ("met", "breached", "overdue")]
        met = sum(1 for t in judged if t["sla"]["response"]["state"] == "met")
        return {
            "open": len(open_t),
            "down": sum(1 for t in open_t if t["impact"] == "down"),
            "unassigned": sum(1 for t in open_t if not t["assignee_id"]),
            "waiting_parts": sum(1 for t in open_t if t["status"] == "waiting_parts"),
            "sla_breached_open": sum(1 for t in open_t if "overdue" in (t["sla"]["response"]["state"], t["sla"]["resolution"]["state"])),
            "avg_response_h_90d": round(statistics.mean(resp), 1) if resp else None,
            "avg_resolution_h_90d": round(statistics.mean(res), 1) if res else None,
            "response_sla_pct_90d": round(met / len(judged) * 100) if judged else None,
            "tickets_90d": len(recent),
        }

    def ticket(self, tid, now=None):
        now = now or time.time()
        t = self.db.one("SELECT * FROM tickets WHERE id=?", (tid,))
        if not t:
            return None
        d = self._decorate(t, now)
        d["events"] = self.db.q("SELECT * FROM ticket_events WHERE ticket_id=? ORDER BY ts, id", (tid,))
        c = self.current_contract(t["asset_id"])
        if c:
            c = dict(c)
            c["vendor"] = VENDOR_BY_ID.get(c["vendor_id"])
            c["covers_assignee"] = c["vendor_id"] == t["assignee_id"] and c["status"] == "active"
        d["contract"] = c
        d["vendor"] = VENDOR_BY_ID.get(t["assignee_id"])
        d["assignee_options"] = self.assignee_options(t["asset_id"])
        return d

    def assignee_options(self, asset_id=None):
        rec = self.suggest_assignee(asset_id) if asset_id else None
        opts = [{"id": x["id"], "type": "in_house", "name": x["name"], "detail": x["role"],
                 "recommended": x["id"] == rec} for x in TECHNICIANS]
        opts += [{"id": v["id"], "type": "vendor", "name": v["name"], "detail": f"{v['category']} · {v['engagement']}",
                  "recommended": v["id"] == rec} for v in VENDORS]
        return opts

    def create_ticket(self, body, now=None):
        now = now or time.time()
        asset = asset_info(body["asset_id"])
        if not asset:
            raise ValueError("unknown asset")
        tid = self.next_ticket_id()
        assignee = body.get("assignee_id") or self.suggest_assignee(body["asset_id"], body.get("category", ""))
        source = body.get("source") or "Desk"
        impact = body.get("impact") or "down"
        # lock, lowering and noise problems on a lift always mean "Stop using" (P1), whatever was answered to "Can it be used?"
        stop = asset["kind"] == "lift" and ((body.get("title") or "") in LIFT_STOP_PROBLEMS or bool(body.get("stop_use")))
        if stop:
            impact = "down"
        priority = "P1" if stop else body.get("priority") or ("P1" if impact == "down" and asset["kind"] == "lift" else "P2" if impact == "down" else "P3")
        self.db.x("INSERT INTO tickets(id, asset_id, asset_kind, opened_at, status, source, priority, impact, category, title, "
                  "description, evidence, parts, assignee_id, reported_by, stop_use) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                  (tid, body["asset_id"], asset["kind"], now, "assigned" if assignee else "open", source, priority, impact,
                   body.get("category") or "General", body.get("title") or "Breakdown reported",
                   body.get("description"), "[]", "[]", assignee, body.get("reported_by") or "Service advisor", 1 if stop else 0))
        if stop:
            self.event(tid, "comment", "Stop using: a lock, lowering or noise problem on a lift always takes it out of use (P1)", "System", now)
        how = "via QR tag scan" if source == "QR scan" else "from service desk"
        self.event(tid, "opened", f"Ticket raised {how} by {body.get('reported_by') or 'Service advisor'}"
                   f"{' – ' + body['description'] if body.get('description') else ''}", body.get("reported_by"), now)
        if assignee:
            a = assignee_info(assignee)
            self.event(tid, "assigned", f"Assigned to {a['name']} ({a['detail']}) – response SLA {a['response_sla_h']} h, "
                       f"resolution SLA {a['resolution_sla_h']} h", "System", now + 1)
            if a["type"] == "vendor":
                v = VENDOR_BY_ID[assignee]
                self.event(tid, "notified", f"Vendor notified: {v['contact']} ({v['name']})", "System", now + 2)
        return self.ticket(tid)

    def assign(self, tid, assignee_id, actor="Service manager"):
        t = self.db.one("SELECT * FROM tickets WHERE id=?", (tid,))
        a = assignee_info(assignee_id)
        if not t or not a:
            raise ValueError("bad ticket or assignee")
        status = "assigned" if t["status"] == "open" else t["status"]
        self.db.x("UPDATE tickets SET assignee_id=?, status=? WHERE id=?", (assignee_id, status, tid))
        prev = _actor_name(t["assignee_id"])
        self.event(tid, "assigned", f"{'Re-assigned from ' + prev + ' to ' if prev else 'Assigned to '}{a['name']} ({a['detail']})",
                   actor)
        if a["type"] == "vendor":
            v = VENDOR_BY_ID[assignee_id]
            self.event(tid, "notified", f"Vendor notified: {v['contact']} ({v['name']})", "System")
        return self.ticket(tid)

    def contact(self, tid, channel, note=None, actor="Service manager"):
        t = self.db.one("SELECT * FROM tickets WHERE id=?", (tid,))
        v = VENDOR_BY_ID.get(t["assignee_id"]) if t else None
        if not t:
            raise ValueError("ticket not found")
        who = f"{v['contact']} ({v['name']})" if v else (_actor_name(t["assignee_id"]) or "assignee")
        if channel == "call":
            text = f"Call to {who} logged{': ' + note if note else ''}"
        elif channel == "escalate":
            esc = v["escalation"] if v else TECH_BY_ID[ESCALATION_TO]["name"]
            text = f"Escalated to {esc}{': ' + note if note else ''}"
        else:
            label = {"whatsapp": "WhatsApp", "email": "Email"}.get(channel, channel)
            text = f"{label} sent to {who}{': “' + note + '”' if note else ''}"
        self.event(tid, "contact", text, actor)
        return self.ticket(tid)

    def comment(self, tid, text, actor="Service manager"):
        self.event(tid, "comment", text, actor)
        return self.ticket(tid)

    def set_status(self, tid, status, body, actor="Service manager", now=None):
        now = now or time.time()
        t = self.db.one("SELECT * FROM tickets WHERE id=?", (tid,))
        if not t:
            raise ValueError("ticket not found")
        sets = {"status": status}
        note = body.get("note")
        if status == "in_progress":
            if not t["responded_at"]:
                sets["responded_at"] = now
            text = "Work started on site" if not note else f"Work started – {note}"
        elif status == "waiting_parts":
            if not t["responded_at"]:
                sets["responded_at"] = now
            text = f"Waiting for parts{': ' + note if note else ''}"
        elif status == "resolved":
            sets["resolved_at"] = now
            if not t["responded_at"]:
                sets["responded_at"] = now
            if body.get("root_cause"):
                sets["root_cause"] = body["root_cause"]
            sets["action_taken"] = body.get("action_taken") or t["action_taken"] or "Repaired and tested."
            text = f"Resolved – {sets['action_taken']}"
        elif status == "closed":
            if not t["resolved_at"]:
                sets["resolved_at"] = now
                sets["action_taken"] = body.get("action_taken") or t["action_taken"] or "Repaired and tested. Back in use."
            if not t["responded_at"]:
                sets["responded_at"] = now
            sets["closed_at"] = now
            text = "Closed after verification – equipment back in service"
        elif status == "assigned":
            text = "Re-opened"
            sets["resolved_at"] = None
        else:
            raise ValueError("bad status")
        if body.get("parts"):
            sets["parts"] = json.dumps(body["parts"])
        if body.get("cost") is not None:
            sets["cost"] = body["cost"]
        cols = ", ".join(f"{k}=?" for k in sets)
        self.db.x(f"UPDATE tickets SET {cols} WHERE id=?", (*sets.values(), tid))
        self.event(tid, status, text, actor, now)
        if status in ("resolved", "closed"):
            vendor = t["assignee_id"] if t["assignee_id"] in VENDOR_BY_ID else None
            summary = f"{t['title']} – {sets.get('action_taken') or t['action_taken'] or 'repaired'}"
            cost = body.get("cost") if body.get("cost") is not None else t["cost"]
            if self.db.one("SELECT id FROM service_log WHERE ticket_id=? AND kind='Breakdown repair'", (tid,)):
                self.db.x("UPDATE service_log SET summary=?, cost=?, vendor_id=? WHERE ticket_id=? AND kind='Breakdown repair'",
                          (summary, cost, vendor, tid))      # resolved -> closed updates the one repair record
            else:
                self.db.x("INSERT INTO service_log(asset_id, ts, kind, vendor_id, summary, cost, ticket_id, done_by, source) "
                          "VALUES(?,?,?,?,?,?,?,?, 'ticket')",
                          (t["asset_id"], now, "Breakdown repair", vendor, summary, cost, tid, _actor_name(t["assignee_id"])))
        elif status == "assigned":
            self.db.x("DELETE FROM service_log WHERE ticket_id=? AND kind='Breakdown repair' AND source='ticket'", (tid,))
        return self.ticket(tid)

    def escalation_tick(self, now=None):
        now = now or time.time()
        for t in self.db.q("SELECT * FROM tickets WHERE status IN ('assigned','open') AND responded_at IS NULL "
                           "AND escalated_at IS NULL AND assignee_id IS NOT NULL"):
            a = assignee_info(t["assignee_id"])
            if a and now > t["opened_at"] + a["response_sla_h"] * 3600:
                self.db.x("UPDATE tickets SET escalated_at=? WHERE id=?", (now, t["id"]))
                esc = TECH_BY_ID[ESCALATION_TO]
                self.event(t["id"], "escalated", f"Response SLA ({a['response_sla_h']} h) breached by {a['name']} – "
                           f"escalated to {esc['name']} ({esc['role']})", "System", now)

    # ------------------------------------------------------------------ assets & AMC
    def _contract_view(self, c, now):
        if not c:
            return None
        c = dict(c)
        c["vendor"] = VENDOR_BY_ID.get(c["vendor_id"])
        days_left = (c["end_ts"] - now) / DAY
        c["days_left"] = int(days_left // 1) if days_left >= 0 else -int((-days_left) // 1 + 1)
        c["stage"] = ("overdue" if days_left < 0 else "30" if days_left <= 30 else "60" if days_left <= 60
                      else "90" if days_left <= 90 else None)
        c["reminders"] = self.db.q("SELECT * FROM reminders WHERE contract_id=? ORDER BY sent_at", (c["id"],))
        c["visits_done"] = self.db.one("SELECT COUNT(*) n FROM service_log WHERE contract_id=? AND kind IN ('PM visit','Calibration')",
                                       (c["id"],))["n"]
        nxt = [(90, c["end_ts"] - 90 * DAY), (60, c["end_ts"] - 60 * DAY), (30, c["end_ts"] - 30 * DAY)]
        c["next_reminder"] = next(({"stage": s, "ts": ts} for s, ts in nxt if ts > now), None)
        return c

    def assets(self, now=None):
        now = now or time.time()
        out = []
        for e in EQUIPMENT:
            if e.get("retired"):
                continue
            c = self._contract_view(self.current_contract(e["id"]), now)
            open_t = self.db.q("SELECT id, title, status, impact, priority FROM tickets WHERE asset_id=? AND status IN "
                               "('open','assigned','in_progress','waiting_parts')", (e["id"],))
            last_pm = self.db.one("SELECT ts, kind FROM service_log WHERE asset_id=? AND kind IN ('PM visit','Calibration') "
                                  "ORDER BY ts DESC LIMIT 1", (e["id"],))
            status = "down" if any(t["impact"] == "down" for t in open_t) else "limited" if open_t else "running"
            out.append({**e, "contract": c, "open_tickets": open_t, "last_service": last_pm, "status": status})
        lifts_open = self.db.q("SELECT asset_id, id, title, impact FROM tickets WHERE asset_kind='lift' AND status IN "
                               "('open','assigned','in_progress','waiting_parts')")
        return {"equipment": out, "lifts": {"count": len(LIFTS), "amc": "Not covered", "open_tickets": lifts_open,
                                            "note": "No AMC on lifts – breakdowns handled by LiftPro Lift Services on call. "
                                                    f"Annual AMC quote requested for {'both' if len(LIFTS) == 2 else f'all {len(LIFTS)}'} lifts."}}

    def asset(self, asset_id, now=None):
        now = now or time.time()
        e = EQUIPMENT_BY_ID.get(asset_id)
        if not e:
            return None
        contracts = self.db.q("SELECT * FROM contracts WHERE asset_id=? ORDER BY start_ts DESC", (asset_id,))
        current = self._contract_view(self.current_contract(asset_id), now)
        history = []
        for c in contracts:
            c = dict(c)
            c["vendor_name"] = VENDOR_BY_ID[c["vendor_id"]]["name"]
            history.append(c)
        log = self.db.q("SELECT * FROM service_log WHERE asset_id=? ORDER BY ts DESC LIMIT 40", (asset_id,))
        for l in log:
            l["vendor_name"] = VENDOR_BY_ID[l["vendor_id"]]["name"] if l["vendor_id"] in VENDOR_BY_ID else "In-house"
        tickets = self.tickets(asset_id=asset_id, now=now)
        down_h = sum(t["downtime_h"] for t in tickets if t["opened_at"] > now - 365 * DAY)
        return {"asset": e, "contract": current, "contracts": history, "service_log": log, "tickets": tickets,
                "stats": {"breakdowns_12m": sum(1 for t in tickets if t["opened_at"] > now - 365 * DAY),
                          "downtime_h_12m": round(down_h, 1),
                          "contract_value": (current or {}).get("value") or 0,
                          "repair_spend_12m": sum(t["cost"] or 0 for t in tickets if t["opened_at"] > now - 365 * DAY)},
                "assignee_options": self.assignee_options(asset_id)}

    def amc_overview(self, now=None):
        now = now or time.time()
        current = [self._contract_view(self.current_contract(e["id"]), now) for e in EQUIPMENT]
        current = [c for c in current if c]
        for c in current:
            c["asset"] = EQUIPMENT_BY_ID[c["asset_id"]]
        # renewals in the last 12 months: on time if the new contract was signed before the old one ended
        renewals = self.db.q("SELECT * FROM contracts WHERE end_ts BETWEEN ? AND ?", (now - 365 * DAY, now))
        judged = []
        for c in renewals:
            on_time = c["renewed_on"] is not None and c["renewed_on"] <= c["end_ts"]
            judged.append({"contract_id": c["id"], "asset_id": c["asset_id"], "end_ts": c["end_ts"],
                           "renewed_on": c["renewed_on"], "on_time": on_time,
                           "late_days": round((c["renewed_on"] - c["end_ts"]) / DAY) if c["renewed_on"] and not on_time
                           else (round((now - c["end_ts"]) / DAY) if not c["renewed_on"] else 0)})
        reminders = self.db.q("SELECT r.*, c.asset_id FROM reminders r JOIN contracts c ON c.id=r.contract_id "
                              "ORDER BY r.sent_at DESC LIMIT 12")
        for r in reminders:
            r["asset_name"] = EQUIPMENT_BY_ID[r["asset_id"]]["name"]
        active = [c for c in current if c["status"] == "active" and c["days_left"] >= 0]
        return {
            "kpis": {
                "covered": len(active), "equipment_total": sum(1 for e in EQUIPMENT if not e.get("retired")),
                "due_90d": sum(1 for c in current if 0 <= c["days_left"] <= 90),
                "overdue": sum(1 for c in current if c["days_left"] < 0),
                "on_time_pct_12m": round(sum(1 for j in judged if j["on_time"]) / len(judged) * 100) if judged else None,
                "renewals_12m": len(judged), "on_time_12m": sum(1 for j in judged if j["on_time"]),
                "annual_value": sum(c["value"] or 0 for c in current),
            },
            "contracts": sorted(current, key=lambda c: c["end_ts"]),
            "renewals_12m": judged,
            "reminders": reminders,
        }

    def renew(self, contract_id, body, now=None):
        now = now or time.time()
        c = self.db.one("SELECT * FROM contracts WHERE id=?", (contract_id,))
        if not c:
            raise ValueError("contract not found")
        start = max(c["end_ts"], day0(now))
        value = body.get("value") or round((c["value"] or 0) * 1.06 / 500) * 500
        year = time.localtime(start).tm_year
        prefix = c["id"].rsplit("-", 2)[0]
        nid = f"{prefix}-{year}-{int(c['id'].rsplit('-', 1)[-1]) + 37:03d}"
        self.db.x("INSERT INTO contracts(id, asset_id, vendor_id, kind, coverage, start_ts, end_ts, value, visits_per_year, "
                  "status, notes) VALUES(?,?,?,?,?,?,?,?,?, 'active', ?)",
                  (nid, c["asset_id"], c["vendor_id"], c["kind"], c["coverage"], start, start + 365 * DAY, value,
                   c["visits_per_year"], f"Renewed from {c['id']}"))
        self.db.x("UPDATE contracts SET status='renewed', renewed_on=? WHERE id=?", (now, contract_id))
        self.db.x("INSERT INTO service_log(asset_id, ts, kind, vendor_id, summary, cost, contract_id) VALUES(?,?,?,?,?,?,?)",
                  (c["asset_id"], now, "Contract renewed", c["vendor_id"], f"{c['kind']} renewed as {nid} for ₹{value:,.0f}",
                   value, nid))
        return self.asset(c["asset_id"], now)

    # ------------------------------------------------------------------ vendors
    def vendors(self, now=None):
        now = now or time.time()
        out = []
        for party in [*VENDORS, *[{**t, "in_house": True} for t in TECHNICIANS]]:
            rows = [self._decorate(t, now) for t in self.db.q("SELECT * FROM tickets WHERE assignee_id=? AND opened_at > ?",
                                                              (party["id"], now - 180 * DAY))]
            resp = [(t["responded_at"] - t["opened_at"]) / 3600 for t in rows if t["responded_at"]]
            res = [(t["resolved_at"] - t["opened_at"]) / 3600 for t in rows if t["resolved_at"]]
            judged = [t for t in rows if t["sla"]["response"]["state"] in ("met", "breached", "overdue")]
            met = sum(1 for t in judged if t["sla"]["response"]["state"] == "met")
            rjudged = [t for t in rows if t["sla"]["resolution"]["state"] in ("met", "breached", "overdue")]
            rmet = sum(1 for t in rjudged if t["sla"]["resolution"]["state"] == "met")
            contracts = self.db.q("SELECT id, asset_id, end_ts, value, kind, status FROM contracts WHERE vendor_id=? "
                                  "AND status IN ('active','lapsed')", (party["id"],))
            for c in contracts:
                c["asset_name"] = EQUIPMENT_BY_ID[c["asset_id"]]["name"]
            out.append({**party, "tickets_180d": len(rows),
                        "open_tickets": sum(1 for t in rows if t["status"] in OPEN_STATES),
                        "avg_response_h": round(statistics.mean(resp), 1) if resp else None,
                        "avg_resolution_h": round(statistics.mean(res), 1) if res else None,
                        "response_sla_pct": round(met / len(judged) * 100) if judged else None,
                        "resolution_sla_pct": round(rmet / len(rjudged) * 100) if rjudged else None,
                        "contracts": contracts, "contract_value": sum(c["value"] or 0 for c in contracts)})
        return out


def day0(ts):
    return ((ts + 19800) // DAY) * DAY - 19800
