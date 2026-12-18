"""Backend smoke test for the equipment / planning / completion / documents flow. Uses a throw-away data dir."""
import base64
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, ROOT)
tmp = tempfile.mkdtemp(prefix="iems-test-")
os.environ["DATA_DIR"] = tmp

from backend.seed import seed  # noqa: E402
seed(verbose=True)

from fastapi.testclient import TestClient  # noqa: E402
import backend.app as appmod  # noqa: E402
from backend.planner import make_pdf  # noqa: E402

PDF = base64.b64encode(make_pdf(["Test invoice", "Rs 1,000"])).decode()
PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 64).decode()


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        check.failed += 1


check.failed = 0

JPG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 64).decode()


def photo():
    return {"kind": "photo", "filename": "p.jpg", "mime": "image/jpeg", "data": JPG, "captured_in_app": True}


with TestClient(appmod.app) as c:
    def login(uid):
        return {"Authorization": "Bearer " + c.post("/api/v1/auth/demo-login", json={"user_id": uid}).json()["token"]}
    TECH, SUP = login("U-TECH"), login("U-SUP")
    c.headers.update(login("U-WM"))          # the workshop manager drives the desktop flow
    r = c.get("/api/v1/equipment").json()
    k = r["kpis"]
    print("kpis", k)
    check(k["items"] == 10 and k["iot"] == 2, "10 items listed, 2 lifts")
    check({i["group"] for i in r["items"]} == {"Vehicle lifts", "Workshop machinery"}, "workshop machinery and lifts only")
    lift_text = " ".join(f"{i['model']} {i['plan']['next']['task']}" for i in r["items"] if i["kind"] == "lift").lower()
    check("oil" not in lift_text and "hydraulic" not in lift_text, "nothing about oil on the lifts")
    check(k["overdue"] == 0 and k["down"] == 1, "calm demo data: nothing overdue, only the one lift down")
    check(k["units_running"] + k["units_limited"] + k["units_down"] == k["units"] and k["units_down"] == 1,
          f"running counts units ({k['units_running']} / {k['units']} units)")
    mon = c.get("/api/v1/monitoring/lifts").json()
    down = [x for x in mon["lifts"] if x["status"] == "down"]
    check(len(mon["lifts"]) == 2 and len(down) == 1 and down[0]["id"] == "GF-L02", "monitoring: 2 lifts, GF-L02 down")
    labels = [e["label"] for e in down[0]["down"]["evidence"]]
    check({"Breakdown ticket open", "Supply voltage at the trip", "Motor current at the trip", "Lift cycles since then"} <= set(labels),
          "monitoring: down status explained with ticket, voltage, current and cycle data")
    check(all(d["GF-L01"] >= 0 and "GF-L02" in d for d in mon["daily_energy"]) and len(mon["daily_energy"]) == 14, "monitoring: 14 days of energy per lift")
    check(" oil" not in str(mon).lower() and "hydraulic" not in str(mon).lower(), "monitoring: nothing about oil or hydraulics (screw-drive lift)")
    paths = c.get("/openapi.json").json()["paths"]
    check(all(p in paths for p in ("/api/v1/telemetry/carriage-height", "/api/v1/telemetry/nut-gap", "/api/v1/telemetry/vibration",
                                   "/api/v1/telemetry/motor-temp", "/api/v1/telemetry/reed-switch")),
          "API docs: SME sensor endpoints (carriage height, nut gap, vibration, motor temperature, reed switch)")
    check(not any("oil" in p or "pressure" in p for p in c.get("/openapi.json").json()["paths"]), "API docs: no oil or pressure endpoints")
    names = " ".join(i["name"] for i in r["items"]).lower()
    check(not any(x in names for x in ("paint booth", "ac service station", "screw air compressor")), "removed equipment not listed")
    drill = [i for i in r["items"] if i["drilldown"]]
    check(len(drill) == 2 and all(i["kind"] == "lift" for i in drill), "only lifts have a drill-down")
    check(all(i["plan"]["count"] >= 1 for i in r["items"]), "every item has a maintenance plan")

    # --- 1 register
    plan = [{"task": "Monthly check", "every_days": 30, "remind_days": 3, "due_on": time.time() + 5 * 86400},
            {"task": "Yearly calibration", "every_days": 365, "remind_days": 30}]
    reg = {"name": "Tyre Changer #2", "category": "Tyre changer", "cat_id": "tyre", "group": "Workshop machinery", "make": "Hofmann",
           "model": "monty 3300", "serial": "TC-NEW-0001", "location": "Tyre bay", "installed": "2026-11-01", "criticality": "High",
           "plan": plan}
    n = c.post("/api/v1/equipment", json=reg)
    check(n.status_code == 201, f"register -> {n.status_code}")
    n = n.json()
    eid = n["id"]
    check(eid == "EQ-13" and n["asset_tag"] == "PWA-EQ-013" and n["plan"]["count"] == 2, f"new id {eid}, tag, 2 plan tasks")
    check(c.post("/api/v1/equipment", json=reg).status_code == 422, "duplicate serial rejected")
    check(c.post("/api/v1/equipment", json={**reg, "serial": "x", "cat_id": "paint-booth"}).status_code == 422, "type not in the master rejected")
    check(c.post("/api/v1/equipment", json={**reg, "serial": "y", "installed": "yesterday"}).status_code == 422, "bad date rejected")
    u = c.patch(f"/api/v1/equipment/{eid}", json={"location": "AC bay", "make": "Corghi"})
    check(u.status_code == 200 and u.json()["location"] == "AC bay", "update new equipment")
    u = c.patch("/api/v1/equipment/EQ-06", json={"location": "Tyre bay 2", "serial": "ATC-21-07718"})
    check(u.status_code == 200 and u.json()["location"] == "Tyre bay 2", "update built-in equipment")
    u = c.patch("/api/v1/equipment/GF-L01", json={"serial": "NEW-SERIAL-1", "name": "hack"})
    check(u.status_code == 200 and u.json()["serial"] == "NEW-SERIAL-1" and u.json()["name"] == "2-Post Lift GF-L01", "lift: serial editable, name not")
    check(c.post("/api/v1/equipment/GF-L01/retire", json={}).status_code == 422, "IoT lift cannot be removed")
    check(c.post("/api/v1/equipment/EQ-06/retire", json={}).status_code == 422, "equipment with open ticket cannot be removed")

    # --- 2 planning
    p = c.get("/api/v1/planning").json()
    print("planning kpis", p["kpis"])
    check(p["kpis"]["overdue"] == 0 and 1 <= p["kpis"]["due_soon"] <= 5, "no overdue tasks, a few due soon")
    check(sum(1 for x in p["items"] if x["last_done"].get("legacy") and x["asset_id"] != eid) == 0, "every seeded task has a recorded last completion")
    mine = [x for x in p["items"] if x["asset_id"] == eid]
    check(len(mine) == 2, "new equipment tasks show in planning")
    due0 = [x for x in mine if x["task"] == "Monthly check"][0]
    rs = c.patch(f"/api/v1/plans/{due0['id']}", json={"due_on": time.time() + 40 * 86400})
    check(rs.status_code == 200 and rs.json()["rescheduled"] and rs.json()["days_left"] >= 39, "reschedule")
    a = c.post("/api/v1/plans", json={"asset_id": eid, "task": "Extra", "every_days": 14, "remind_days": 2}).json()
    check(a["state"] in ("upcoming", "due_soon"), "add plan task")
    check(c.delete(f"/api/v1/plans/{a['id']}").status_code == 200, "delete plan task")

    # --- 3 reminders
    rem = c.get("/api/v1/reminders").json()
    types = {i["type"] for i in rem["items"]}
    print("reminders", rem["kpis"], types)
    check({"service_due", "contract_renewal", "breakdown"} <= types, "reminders cover service, contracts, breakdowns")
    check(rem["kpis"]["critical"] == 1, "only the lift breakdown is critical")

    # --- 4 maintenance completion: evidence is mandatory, work is sent for approval
    waiting = {w["plan_id"] for w in c.get("/api/v1/waiting-approval").json()["items"] if w["plan_id"]}   # the storyline seeds two
    overs = sorted([x for x in p["items"] if x["asset_id"].startswith("EQ-") and not x["vendor_id"] and x["id"] not in waiting],
                   key=lambda x: x["days_left"])
    over, other = overs[0], overs[1]
    base = {"plan_id": over["id"], "summary": "Done", "done_by_id": "T-01"}
    check(c.post("/api/v1/service/complete", headers=TECH, json={"plan_id": other["id"], "summary": "Done", "done_by_id": "T-01"}).status_code == 422,
          "work done without evidence refused")
    nd = c.post("/api/v1/service/complete", headers=TECH, json={"plan_id": other["id"], "summary": "Done", "done_by_id": "T-01",
                                                                 "checklist": [{"item": "Checked", "ok": True}], "proofs": [photo()]})
    check(nd.status_code == 201 and nd.json()["state"] == "awaiting_approval", "in-house job with photo + checklist sent for approval")
    check(c.post(f"/api/v1/approvals/{nd.json()['id']}/approve", headers=SUP).status_code == 200, "supervisor approves the routine job")
    check(c.post("/api/v1/service/complete", json={**base, "proofs": [{"kind": "invoice", "filename": "a.pdf", "mime": "application/pdf", "data": base64.b64encode(b"MZ not a pdf").decode()}]}).status_code == 422,
          "fake pdf rejected")
    check(c.post("/api/v1/service/complete", json={**base, "proofs": [{"kind": "invoice", "filename": "a.html", "mime": "text/html", "data": PDF}]}).status_code == 422,
          "html upload rejected")
    check(c.post("/api/v1/service/complete", headers=TECH, json={**base, "done_on": time.time() + 10 * 86400, "checklist": [{"item": "x", "ok": True}],
                                                                  "proofs": [photo()]}).status_code == 422, "future date rejected")
    ok = c.post("/api/v1/service/complete", headers=TECH, json={**base, "cost": 1000, "proofs": [{"kind": "invoice", "filename": "inv 1.pdf", "mime": "application/pdf", "data": PDF}]})
    check(ok.status_code == 201, f"paid job with a bill sent for approval -> {ok.status_code} {ok.text[:200] if ok.status_code != 201 else ''}")
    wo = ok.json()
    pending_due = next(x for x in c.get("/api/v1/planning").json()["items"] if x["id"] == over["id"])
    check(pending_due["state"] in ("overdue", "due_soon"), "job stays due until approved")
    check(c.post(f"/api/v1/approvals/{wo['id']}/approve", headers=SUP).status_code == 403, "supervisor cannot approve a job with a bill")
    ap = c.post(f"/api/v1/approvals/{wo['id']}/approve")
    check(ap.status_code == 200, "manager approves")
    plan_now = next(x for x in c.get("/api/v1/planning").json()["items"] if x["id"] == over["id"])
    check(plan_now["state"] != "overdue" and plan_now["days_left"] > 20, f"next due moved after approval: {plan_now['days_left']} d")
    res = {"uid": wo["id"]}
    pr = next(r for r in c.get("/api/v1/service/records").json() if r["uid"] == wo["id"])["proofs"][0]
    f = c.get(pr["url"])
    check(f.status_code == 200 and f.headers["content-type"] == "application/pdf" and f.content.startswith(b"%PDF"), "proof downloadable")
    check(c.get("/api/v1/proofs/PF-NOPE/file").status_code == 404, "unknown proof 404")
    recs = c.get("/api/v1/service/records").json()
    check(any(r["uid"] == res["uid"] and r["proofs"] for r in recs), "record listed with its document")
    check(sum(1 for r in recs if r["proofs"]) >= 4, "sample records with documents seeded")

    # breakdown: work done -> approval (no direct resolve)
    open_t = c.get("/api/v1/tickets?status=open").json()
    print("open tickets", [(t["id"], t["asset_id"], t["source"]) for t in open_t])
    check(len(open_t) == 2 and sum(1 for t in open_t if t["impact"] == "down") == 1, "two open breakdowns: the lift that is down, one minor")
    check(all(t["source"] != "Auto (IoT)" for t in c.get("/api/v1/tickets").json()), "no ticket raised by IoT")
    nt = c.post("/api/v1/tickets", json={"asset_id": "EQ-02", "title": "Display flickering", "impact": "limited", "source": "QR scan"})
    check(nt.status_code == 201, f"raise a ticket {nt.status_code}")
    open_t = c.get("/api/v1/tickets?status=open").json()
    check(all("gateway" not in t["title"].lower() for t in c.get("/api/v1/tickets").json()), "no gateway tickets")
    tk0, tk = open_t[0], open_t[1]
    r1 = c.post(f"/api/v1/tickets/{tk0['id']}/status", json={"status": "resolved", "action_taken": "Fixed"})
    check(r1.status_code == 409, "a repair cannot be resolved directly")
    r2 = c.post("/api/v1/work/submit", headers=TECH, json={"ticket_id": tk["id"], "summary": "Fixed", "cost": 250,
                                                          "proofs": [{"kind": "invoice", "filename": "t.pdf", "mime": "application/pdf", "data": PDF}]})
    check(r2.status_code == 201 and len(r2.json()["proofs"]) == 1, "repair sent for approval with its bill")
    r3 = c.post(f"/api/v1/approvals/{r2.json()['id']}/approve")
    check(r3.status_code == 200 and c.get(f"/api/v1/tickets/{tk['id']}").json()["status"] == "closed", "approved: repair closed, bill kept")
    n_rows = [r for r in c.get(f"/api/v1/service/records?asset_id={tk['asset_id']}").json() if r["ticket_id"] == tk["id"]]
    check(len(n_rows) == 1 and n_rows[0]["proofs"], "single repair record with the ticket's document")

    # documents uploaded against equipment (shop floor): challans, purchase orders
    up = c.post("/api/v1/equipment/EQ-06/documents", json={"kind": "challan", "ref_no": "DC-1042", "note": "Seal kit delivered",
                                                          "files": [{"filename": "challan.png", "mime": "image/png", "data": PNG}]})
    check(up.status_code == 201 and up.json()[0]["label"] == "Delivery challan" and up.json()[0]["ref_no"] == "DC-1042", f"challan uploaded {up.status_code}")
    po = c.post("/api/v1/equipment/EQ-06/documents", json={"kind": "po", "ref_no": "PO/26/311", "files": [{"filename": "po.pdf", "mime": "application/pdf", "data": PDF}]})
    check(po.status_code == 201 and po.json()[0]["kind"] == "po", "purchase order uploaded")
    check(c.post("/api/v1/equipment/EQ-06/documents", json={"kind": "po", "files": []}).status_code == 422, "upload without a file rejected")
    check(c.post("/api/v1/equipment/EQ-06/documents", json={"kind": "bogus", "files": [{"filename": "a.png", "mime": "image/png", "data": PNG}]}).status_code == 422, "unknown document type rejected")
    check(c.post("/api/v1/equipment/NOPE/documents", json={"kind": "po", "files": [{"filename": "a.png", "mime": "image/png", "data": PNG}]}).status_code == 422, "unknown equipment rejected")
    docs = c.get("/api/v1/documents?asset_id=EQ-06").json()
    check({"challan", "po"} <= {d["kind"] for d in docs} and all(d["asset"]["id"] == "EQ-06" for d in docs), "documents listed per equipment")
    alld = c.get("/api/v1/documents").json()
    check({"asset", "service", "ticket"} <= {d["attached_to"] for d in alld}, "documents list covers uploads, services and repairs")
    check(c.get("/api/v1/flow/summary").json()["documents"] == len(alld), "document count in summary")

    # --- 5 retire & restore
    rt = c.post(f"/api/v1/equipment/{eid}/retire", json={"reason": "Sold"})
    check(rt.status_code == 200, "retire user equipment")
    check(all(i["id"] != eid for i in c.get("/api/v1/equipment").json()["items"]), "retired hidden from register")
    check(all(x["asset_id"] != eid for x in c.get("/api/v1/planning").json()["items"]), "retired removed from planning")
    rs = c.patch(f"/api/v1/equipment/{eid}", json={"retired": False})
    check(rs.status_code == 200 and not rs.json()["retired"], "restore")

    n_before = len(c.get("/api/v1/service/records").json())

# --- re-seed keeps user data
carried_files = list(Path(tmp, "proofs").glob("PF-*"))
appmod.db.conn.close()
seed(verbose=False)
from backend.db import Database  # noqa: E402
import backend.planner as pl  # noqa: E402
db2 = Database()
check(db2.one("SELECT COUNT(*) n FROM equipment_reg")["n"] >= 3, "register rows survive re-seed")
check(db2.one("SELECT COUNT(*) n FROM service_log WHERE source='user'")["n"] == 2, "completed services survive re-seed")
check(db2.one("SELECT COUNT(*) n FROM proofs WHERE ref_kind='service' AND uploaded_by != 'Demo data'")["n"] == 2, "their documents survive")
check(db2.one("SELECT COUNT(*) n FROM work_orders")["n"] >= 2 and db2.one("SELECT COUNT(*) n FROM audit_log")["n"] > 5,
      "approvals and audit log survive re-seed")
check(db2.one("SELECT COUNT(*) n FROM proofs WHERE ref_kind='asset' AND uploaded_by != 'Demo data'")["n"] == 2, "uploaded challan and PO survive")
check(db2.one("SELECT COUNT(*) n FROM service_plans WHERE source='user'")["n"] >= 3, "user plans survive")
print("document files:", len(carried_files), "temp dir", tmp)
print("FAILED" if check.failed else "ALL PASSED", check.failed)
