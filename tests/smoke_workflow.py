"""Backend smoke test for the equipment / planning / proof flow. Uses a throw-away data dir."""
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

with TestClient(appmod.app) as c:
    r = c.get("/api/v1/equipment").json()
    k = r["kpis"]
    print("kpis", k)
    check(k["items"] == 36 and k["iot"] == 18, "36 items listed, 18 IoT lifts")
    drill = [i for i in r["items"] if i["drilldown"]]
    check(len(drill) == 18 and all(i["kind"] == "lift" for i in drill), "only lifts have a drill-down")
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
    check(eid == "EQ-19" and n["asset_tag"] == "PWA-EQ-019" and n["plan"]["count"] == 2, f"new id {eid}, tag, 2 plan tasks")
    check(c.post("/api/v1/equipment", json=reg).status_code == 422, "duplicate serial rejected")
    check(c.post("/api/v1/equipment", json={**reg, "serial": "x", "name": ""}).status_code == 422, "blank name rejected")
    check(c.post("/api/v1/equipment", json={**reg, "serial": "y", "installed": "yesterday"}).status_code == 422, "bad date rejected")
    u = c.patch(f"/api/v1/equipment/{eid}", json={"location": "AC bay", "make": "Corghi"})
    check(u.status_code == 200 and u.json()["location"] == "AC bay", "update new equipment")
    u = c.patch("/api/v1/equipment/EQ-03", json={"location": "Compressor room 2", "serial": "EG11-2019-38820"})
    check(u.status_code == 200 and u.json()["location"] == "Compressor room 2", "update built-in equipment")
    u = c.patch("/api/v1/equipment/GF-L01", json={"serial": "NEW-SERIAL-1", "name": "hack"})
    check(u.status_code == 200 and u.json()["serial"] == "NEW-SERIAL-1" and u.json()["name"] == "2-Post Lift GF-L01", "lift: serial editable, name not")
    check(c.post("/api/v1/equipment/GF-L01/retire", json={}).status_code == 422, "IoT lift cannot be removed")
    check(c.post("/api/v1/equipment/EQ-03/retire", json={}).status_code == 422, "equipment with open ticket cannot be removed")

    # --- 2 planning
    p = c.get("/api/v1/planning").json()
    print("planning kpis", p["kpis"])
    check(p["kpis"]["overdue"] >= 3, "some overdue planned tasks")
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

    # --- 4 completion with proof
    over = [x for x in p["items"] if x["state"] == "overdue" and x["asset_id"].startswith("EQ-")][0]
    base = {"plan_id": over["id"], "summary": "Done", "done_by_id": "T-01"}
    check(c.post("/api/v1/service/complete", json=base).status_code == 422, "completion without proof rejected")
    check(c.post("/api/v1/service/complete", json={**base, "cost": 500, "proofs": [{"kind": "photo", "filename": "a.png", "mime": "image/png", "data": PNG}]}).status_code == 422,
          "cost without invoice rejected")
    check(c.post("/api/v1/service/complete", json={**base, "proofs": [{"kind": "invoice", "filename": "a.pdf", "mime": "application/pdf", "data": base64.b64encode(b"MZ not a pdf").decode()}]}).status_code == 422,
          "fake pdf rejected")
    check(c.post("/api/v1/service/complete", json={**base, "proofs": [{"kind": "invoice", "filename": "a.html", "mime": "text/html", "data": PDF}]}).status_code == 422,
          "html upload rejected")
    check(c.post("/api/v1/service/complete", json={**base, "done_on": time.time() + 10 * 86400, "proofs": [{"kind": "photo", "filename": "a.png", "mime": "image/png", "data": PNG}]}).status_code == 422,
          "future date rejected")
    ok = c.post("/api/v1/service/complete", json={**base, "cost": 1000, "proofs": [{"kind": "invoice", "filename": "inv 1.pdf", "mime": "application/pdf", "data": PDF}]})
    check(ok.status_code == 201, f"completion with invoice -> {ok.status_code} {ok.text[:200] if ok.status_code != 201 else ''}")
    res = ok.json()
    check(res["plan"]["state"] != "overdue" and res["plan"]["days_left"] > 20, f"next due moved: {res['plan']['days_left']} d, {res['plan']['state']}")
    pr = res["record"]["proofs"][0]
    f = c.get(pr["url"])
    check(f.status_code == 200 and f.headers["content-type"] == "application/pdf" and f.content.startswith(b"%PDF"), "proof downloadable")
    check(c.get("/api/v1/proofs/PF-NOPE/file").status_code == 404, "unknown proof 404")
    recs = c.get("/api/v1/service/records").json()
    check(any(r["uid"] == res["uid"] and r["proofs"] for r in recs), "record listed with proof")
    check(sum(1 for r in recs if r["proofs"]) >= 4, "sample records with proofs seeded")

    # ticket resolution needs proof
    tk = c.get("/api/v1/tickets?status=open").json()[0]
    r1 = c.post(f"/api/v1/tickets/{tk['id']}/status", json={"status": "resolved", "action_taken": "Fixed"})
    check(r1.status_code == 422, "ticket resolve without proof rejected: " + r1.json().get("detail", ""))
    r2 = c.post(f"/api/v1/tickets/{tk['id']}/status", json={"status": "resolved", "action_taken": "Fixed", "cost": 250,
                                                              "proofs": [{"kind": "invoice", "filename": "t.pdf", "mime": "application/pdf", "data": PDF}]})
    check(r2.status_code == 200 and len(r2.json()["proofs"]) == 1 and r2.json()["status"] == "resolved", "ticket resolve with invoice")
    r3 = c.post(f"/api/v1/tickets/{tk['id']}/status", json={"status": "closed"})
    check(r3.status_code == 200, "close after resolve keeps proof")
    n_rows = [r for r in c.get(f"/api/v1/service/records?asset_id={tk['asset_id']}").json() if r["ticket_id"] == tk["id"]]
    check(len(n_rows) == 1 and n_rows[0]["proofs"], "single repair record with the ticket's proof")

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
check(db2.one("SELECT COUNT(*) n FROM service_log WHERE source='user'")["n"] == 1, "completed service survives re-seed")
check(db2.one("SELECT COUNT(*) n FROM proofs WHERE ref_kind='service' AND uploaded_by != 'Demo data'")["n"] == 1, "its proof survives")
check(db2.one("SELECT COUNT(*) n FROM service_plans WHERE source='user'")["n"] >= 3, "user plans survive")
print("proof files:", len(carried_files), "temp dir", tmp)
print("FAILED" if check.failed else "ALL PASSED", check.failed)
