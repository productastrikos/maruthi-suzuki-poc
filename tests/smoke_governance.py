"""Backend checks for logins, scope, approvals (maker-checker), alerts, master lists, reports and the landing page.
Uses a throw-away data dir:  .venv/Scripts/python.exe tests/smoke_governance.py"""
import base64
import json
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, ROOT)
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="iems-gov-")

from backend.seed import seed  # noqa: E402
seed(verbose=False)

from fastapi.testclient import TestClient  # noqa: E402
import backend.app as appmod  # noqa: E402
from backend.planner import make_pdf  # noqa: E402
from backend.xlsx import read_xlsx, write_xlsx  # noqa: E402

PDF = base64.b64encode(make_pdf(["Test bill", "Rs 1,000"])).decode()
JPG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 64).decode()
WEBM = base64.b64encode(b"\x1a\x45\xdf\xa3" + b"0" * 64).decode()
fails = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def photo():
    return {"kind": "photo", "filename": "photo.jpg", "mime": "image/jpeg", "data": JPG, "captured_in_app": True, "captured_at": time.time()}


with TestClient(appmod.app) as c:
    check(c.get("/api/v1/equipment").status_code == 401, "no sign-in -> 401")
    demo = c.get("/api/v1/auth/demo-accounts").json()
    check(demo["demo_only"] and len(demo["accounts"]) == 7, "7 demo accounts, labelled demo only")
    tok = {}
    for a in demo["accounts"]:
        r = c.post("/api/v1/auth/demo-login", json={"user_id": a["id"]})
        tok[a["role"]] = {"Authorization": "Bearer " + r.json()["token"]}
    # real sign-in paths
    check(c.post("/api/v1/auth/otp/request", json={"phone": "9800000104"}).status_code == 200, "OTP request for the technician's phone")
    check(c.post("/api/v1/auth/otp/verify", json={"phone": "9800000104", "otp": "000000"}).status_code == 422, "wrong OTP refused")
    check(c.post("/api/v1/auth/otp/verify", json={"phone": "9800000104", "otp": "123456"}).json()["user"]["role"] == "technician",
          "OTP 123456 signs in the technician")
    check(c.post("/api/v1/auth/login", json={"email": "dpm.service@msil.demo", "password": "Astrikos2026"}).status_code == 200, "HO email login")
    check(c.post("/api/v1/auth/login", json={"username": "regional.head", "password": "Astrikos2026"}).json()["user"]["role"] == "regional_viewer",
          "username + password (regional head)")
    check(c.post("/api/v1/auth/login", json={"username": "technician", "password": "Astrikos2026"}).json()["user"]["role"] == "technician",
          "outlet staff can also use username + password")
    for name, role in (("Workshop Manager", "workshop_manager"), ("network admin", "network_admin"), ("HO Viewer", "ho_viewer"), ("Executive View", "ho_viewer"), ("HO - Network Admin", "network_admin"),
                       ("Regional Viewer", "regional_viewer"), ("Dealer Admin", "dealer_admin"), ("Supervisor", "supervisor")):
        r = c.post("/api/v1/auth/login", json={"username": name, "password": "Astrikos2026"})
        check(r.status_code == 200 and r.json()["user"]["role"] == role, f"role name '{name}' + Astrikos2026 signs in as {role}")
    check(c.post("/api/v1/auth/login", json={"username": "Technician", "password": "wrong"}).status_code == 422, "role name with a wrong password is refused")
    check(c.post("/api/v1/auth/login", json={"email": "dpm.service@msil.demo", "password": "x"}).status_code == 422, "wrong password refused")
    T, S, W, D, R, H, N = (tok[k] for k in ("technician", "supervisor", "workshop_manager", "dealer_admin", "regional_viewer", "ho_viewer",
                                            "network_admin"))

    # ---- role checks (section 5b)
    check(c.get("/api/v1/vendors", headers=T).status_code == 403, "technician cannot see Vendors & SLA")
    check(c.get("/api/v1/amc", headers=T).status_code == 403, "technician cannot see contracts")
    check(c.get("/api/v1/equipment", headers=T).status_code == 200, "technician sees the outlet dashboard (read only)")
    check(c.get("/api/v1/network/summary", headers=T).status_code == 403, "technician cannot see the network view")
    check(c.get("/api/v1/floor/home", headers=T).status_code == 200, "technician gets the shop-floor home")
    check(c.get("/api/v1/vendors", headers=S).status_code == 200 and c.get("/api/v1/vendors", headers=H).status_code == 200,
          "supervisor and HO can read vendors")
    check(c.get("/api/v1/reminders", headers=H).status_code == 403 and c.get("/api/v1/reminders", headers=D).status_code == 403,
          "alerts never go to HO / dealer")
    check(c.post("/api/v1/plans", headers=S, json={"asset_id": "EQ-01", "task": "x", "every_days": 30}).status_code == 403,
          "supervisor cannot change a plan")
    check(c.post("/api/v1/equipment/EQ-09/retire", headers=S, json={"reason": "Sold"}).status_code == 403, "only the manager deactivates")
    check(c.post("/api/v1/master/formats", headers=W, json={"code": "X1", "name": "x"}).status_code == 403, "only network admin edits masters")
    check(c.get("/api/v1/audit", headers=W).status_code == 403 and c.get("/api/v1/audit", headers=N).status_code == 200, "audit page: admin only")
    rsm = c.get("/api/v1/network/summary", headers=R).json()
    check(all(o["ro"] == "RO-BLR" for o in rsm["outlets"]) and rsm["count"] > 0, f"RSM sees only RO Bengaluru outlets ({rsm['count']})")
    da = c.get("/api/v1/network/summary", headers=D).json()
    check(all(o["dealer"] == "S01" for o in da["outlets"]) and da["count"] == 15, "dealer admin sees only own 15 outlets")
    ho = c.get("/api/v1/network/summary", headers=H).json()
    check(ho["count"] > da["count"] and len(ho["kpis"]) == 5 and ho["missing_mandatory"], "HO sees all India, 5 KPIs, missing-mandatory list")
    check(ho["benefits"]["label"] == "Estimate", "benefits strip from the config file, labelled Estimate")

    # ---- machine not working -> work done -> approval (section 6)
    t = c.post("/api/v1/tickets", headers=T, json={"asset_id": "EQ-09", "title": "Not charging", "impact": "down",
                                                    "proofs": [{**photo(), "kind": "photo"}]}).json()
    check(t["status"] in ("open", "assigned") and len(t["proofs"]) == 1, f"technician reports machine not working with a photo ({t['id']})")
    alerts = c.get("/api/v1/reminders", headers=W).json()
    a = next((x for x in alerts["items"] if x.get("ticket", {}).get("id") == t["id"]), None)
    check(a and a["owner"]["role"] == "supervisor" and a["escalates_to"]["role"] == "workshop_manager" and a["state"] == "Sent",
          "breakdown alert: owner supervisor, escalates to manager, state Sent")
    check(c.post(f"/api/v1/reminders/{a['id']}/seen", headers=S).json()["state"] == "Seen", "OK, I will do it -> Seen")
    nojob = c.post("/api/v1/work/submit", headers=T, json={"ticket_id": t["id"], "checklist": [], "proofs": []})
    check(nojob.status_code == 422 and "photo" in nojob.json()["detail"], "send for approval blocked without the photo")
    gallery = {**photo(), "captured_in_app": False}
    check(c.post("/api/v1/work/submit", headers=T, json={"ticket_id": t["id"], "proofs": [gallery]}).status_code == 422,
          "gallery photo refused as evidence")
    fixed = time.time()
    wo = c.post("/api/v1/work/submit", headers=T, json={
        "ticket_id": t["id"], "fixed_at": fixed, "checklist": [{"item": x, "ok": True} for x in ["Tested", "Guards", "Clean"]],
        "proofs": [photo(), {"kind": "voice_note", "filename": "note.webm", "mime": "audio/webm;codecs=opus", "data": WEBM}]}).json()
    check(wo["state"] == "awaiting_approval" and any(p["kind"] == "voice_note" for p in wo["proofs"]), "work done sent for approval with voice note")
    tk = c.get(f"/api/v1/tickets/{t['id']}", headers=W).json()
    check(tk["status"] == "waiting_approval" and abs(tk["resolved_at"] - fixed) < 1, "downtime stops at the fix time, not at approval")
    still = [x for x in c.get("/api/v1/reminders", headers=W).json()["items"] if x.get("ticket", {}).get("id") == t["id"]]
    check(still and still[0]["state"] == "Waiting for approval", "alert stays (Waiting for approval) until approved")
    check(c.post(f"/api/v1/approvals/{wo['id']}/approve", headers=T).status_code == 403, "technician cannot approve")
    small = wo["approver_role"]
    r = c.post(f"/api/v1/approvals/{wo['id']}/approve", headers=S)
    check((r.status_code == 403) == (small != "supervisor"), f"supervisor approval follows the rule (approver: {small})")
    if r.status_code != 200:
        r = c.post(f"/api/v1/approvals/{wo['id']}/approve", headers=W)
    check(r.status_code == 200 and r.json()["state"] == "approved", "approved: OK, close it")
    tk = c.get(f"/api/v1/tickets/{t['id']}", headers=W).json()
    check(tk["status"] == "closed" and abs(tk["resolved_at"] - fixed) < 1 and tk["closed_at"] > fixed, "closed; downtime still ends at fix time")
    check(not [x for x in c.get("/api/v1/reminders", headers=W).json()["items"] if x.get("ticket", {}).get("id") == t["id"]],
          "alert cleared only after approval")

    # nobody approves their own work: the manager does the job, the manager cannot approve it
    jobs = c.get("/api/v1/floor/jobs", headers=W).json()
    j = next(x for x in jobs if x["kind"] == "planned" and x["evidence"] == "Photo+Checklist" and x["state"] == "todo")
    wo2 = c.post("/api/v1/work/submit", headers=W, json={"plan_id": j["id"], "checklist": [{"item": i, "ok": True} for i in j["checklist"]],
                                                         "proofs": [photo()]}).json()
    r = c.post(f"/api/v1/approvals/{wo2['id']}/approve", headers=W)
    check(r.status_code == 403 and "own work" in r.json()["detail"], "manager cannot approve own work")
    appr = c.get("/api/v1/approvals", headers=W).json()["items"]
    mine = next(x for x in appr if x["id"] == wo2["id"])
    check(mine["can_decide"] is False and mine["cannot_reason"] == "You cannot approve your own work", "approvals list says why")
    sb = c.post(f"/api/v1/approvals/{wo2['id']}/send-back", headers=S, json={"reason": ""})
    check(sb.status_code in (403, 422), "send back needs the right approver and a reason")
    before_due = next(x for x in c.get("/api/v1/planning", headers=W).json()["items"] if x["id"] == j["id"])["due"]
    r = c.post(f"/api/v1/approvals/{wo2['id']}/approve", headers=S)
    check(r.status_code == 200, "supervisor approves a routine in-house job")
    after_due = next(x for x in c.get("/api/v1/planning", headers=W).json()["items"] if x["id"] == j["id"])["due"]
    check(after_due > before_due, "next due date set after approval")

    # bill required for outside-company work; send back returns it to the technician
    vj = {"id": "PL-EQ-05-2", "vendor_id": "V-04"}       # check visit by the outside company (not under the calibration contract)
    if vj:
        r = c.post("/api/v1/work/submit", headers=S, json={"plan_id": vj["id"], "done_by_id": vj["vendor_id"], "cost": 900, "proofs": [photo()]})
        check(r.status_code == 422 and "bill" in r.json()["detail"], "outside-company job blocked without a bill")
        wo3 = c.post("/api/v1/work/submit", headers=S, json={"plan_id": vj["id"], "done_by_id": vj["vendor_id"], "cost": 900,
                                                             "proofs": [{"kind": "invoice", "filename": "bill.pdf", "mime": "application/pdf", "data": PDF}]}).json()
        check(wo3["approver_role"] == "workshop_manager", "job with a bill goes to the workshop manager")
        r = c.post(f"/api/v1/approvals/{wo3['id']}/send-back", headers=W, json={"reason": "Bill photo missing or not clear"}).json()
        check(r["state"] == "sent_back", "sent back with a reason")
        back = next(x for x in c.get("/api/v1/floor/jobs", headers=S).json() if x["id"] == vj["id"])
        check(back["state"] == "sent_back" and back["sent_back_reason"], "sent-back job is back in My jobs with the reason")
    else:
        check(False, "an outside-company job with a bill rule exists")

    # ---- machines: duplicate serial, deactivate, purchase, value
    allowed = c.get("/api/v1/master/allowed-types", headers=W).json()
    check(allowed["format"]["code"] == "ARENA" and len(allowed["types"]) >= 10, "pilot outlet (ARENA) sees its allowed types")
    dup = c.post("/api/v1/equipment", headers=W, json={"type_code": "BATT", "make": "Exide", "serial": "EX1224-21-5530", "bay_id": "B-FF-01"})
    check(dup.status_code == 422 and "Duplicate" in dup.json()["detail"], "duplicate make + serial blocked, says where")
    new = c.post("/api/v1/equipment", headers=T, json={"type_code": "BATT", "make": "Amaron", "serial": "AM-26-0001", "bay_id": "B-FF-01",
                                                       "purchase_date": "2026-06-01", "purchase_cost": 40000})
    check(new.status_code == 201 and new.json()["plan"]["count"] >= 1, "technician adds a machine; plan from the master tasks")
    nid = new.json()["id"]
    m = c.get(f"/api/v1/machines/{nid}", headers=W).json()
    check(m["value"] and m["value"]["current_value"] < 40000 and "straight-line" in m["value"]["assumption"], "current value with assumption note")
    check(any(a["action"] == "added" for a in m["activity"]), "activity history records the add")
    check(c.post("/api/v1/equipment", headers=W, json={"type_code": "NOPE"}).status_code == 422, "unknown type refused")
    r = c.post(f"/api/v1/equipment/{nid}/retire", headers=W, json={"reason": "Sold"})
    check(r.status_code == 200, "manager deactivates with a reason")
    check(any(i["id"] == nid and i["retired"] for i in c.get("/api/v1/equipment?include_retired=true", headers=W).json()["items"]),
          "deactivated machine kept in history")

    # ---- master lists: template, upload with an error, fix, publish; NEXA rural types
    tpl = c.get("/api/v1/master/template.xlsx", headers=N)
    check(tpl.status_code == 200 and tpl.content[:2] == b"PK", "template download (.xlsx)")
    wb = read_xlsx(tpl.content)
    check(set(wb) >= {"instructions", "machine_types", "maintenance_tasks", "applicability", "outlets", "bay_types"}, "template has all sheets")
    sheets = [(name, rows, None) for name, rows in wb.items()]
    bad = [(n, [list(r) for r in rows], None) for n, rows, _ in sheets]
    tasks = next(rows for n, rows, _ in bad if n == "maintenance_tasks")
    tasks[2][2] = "Sometimes"          # an invalid task_type
    res = c.post("/api/v1/master/upload", headers=N, json={"data": base64.b64encode(write_xlsx(bad)).decode()}).json()
    check(res["state"] == "invalid" and any(e["row"] == 3 and e["sheet"] == "maintenance_tasks" for e in res["errors"]),
          "upload with an error shows a row-level error")
    good = [(n, [list(r) for r in rows], None) for n, rows, _ in sheets]
    mt = next(rows for n, rows, _ in good if n == "machine_types")
    mt.append(["TYRE-PRES", "Tyre service", "Tyre pressure gauge", "", "Normal", "Yes", "No"])
    ap = next(rows for n, rows, _ in good if n == "applicability")
    ap.append(["TYRE-PRES"] + ["Optional" if h != "PND" else "N/A" for h in ap[0][1:]])
    res = c.post("/api/v1/master/upload", headers=N, json={"data": base64.b64encode(write_xlsx(good)).decode()}).json()
    check(res["state"] == "ready" and res["diff"]["types"]["added"] == ["TYRE-PRES"], "fixed upload previews 1 added type")
    v = c.post(f"/api/v1/master/uploads/{res['id']}/publish", headers=N, json={"notes": "test"}).json()
    check(v["id"] == 2 and v["published_by"].startswith("HO - Network Admin"), "publish creates version 2 with publisher")
    nr = c.get("/api/v1/master/allowed-types?outlet=S01-15", headers=D).json()
    codes = {t["type_code"] for t in nr["types"]}
    check(nr["format"]["code"] == "NEXA_RURAL" and "ALIGN" not in codes and "LIFT-2P" in codes,
          f"NEXA rural outlet only sees its allowed types ({len(codes)}: {sorted(codes)})")
    req = c.post("/api/v1/master/requests", headers=W, json={"name": "Brake tester", "category": "Testing", "reason": "New bay"})
    check(req.status_code == 201, "workshop asks to add a new machine type")
    check(c.post(f"/api/v1/master/requests/{req.json()['id']}/approve", headers=N, json={}).json()["state"] == "approved",
          "network admin approves the request (new version)")
    audit = c.get("/api/v1/audit", headers=N).json()
    acts = {a["action"] for a in audit}
    check({"published", "sent for approval", "approved (OK, close it)", "added"} <= acts, "audit log has master, approvals and machine changes")

    # ---- reports, budget, settings
    for fmt, head in (("xlsx", b"PK"), ("pdf", b"%PDF")):
        r = c.get(f"/api/v1/reports/overview.{fmt}", headers=D)
        check(r.status_code == 200 and r.content[:len(head)] == head, f"overview report .{fmt} (dealer scope)")
        r = c.get(f"/api/v1/reports/machine/EQ-01.{fmt}", headers=W)
        check(r.status_code == 200 and r.content[:len(head)] == head, f"machine report .{fmt}")
    check(c.get("/api/v1/reports/overview.xlsx", headers=T).status_code == 403, "technician has no reports")
    dl = c.get("/api/v1/auth/download-token", headers=W).json()["token"]
    check(c.get(f"/api/v1/reports/overview.pdf?dl={dl}").status_code == 200, "report link works with a short-lived download token")
    check(c.get(f"/api/v1/equipment?dl={dl}").status_code == 401, "download token does not open the API")
    b = c.get("/api/v1/budget", headers=W).json()
    check(len(b["quarters"]) == 4 and b["fy"].startswith("FY"), f"budget by quarter ({b['fy']})")
    st = c.put("/api/v1/settings", headers=W, json={"late_escalate_days": 4}).json()
    check(st["late_escalate_days"] == 4, "manager changes the late trigger")
    check(c.put("/api/v1/settings", headers=S, json={"late_escalate_days": 2}).status_code == 403, "supervisor cannot change settings")
    inv = c.post("/api/v1/users", headers=W, json={"role": "technician", "name": "Ravi P", "phone": "9876500011"})
    check(inv.status_code == 201, "manager invites a technician")
    check(c.post("/api/v1/users", headers=W, json={"role": "dealer_admin", "name": "x", "phone": "9876500012"}).status_code == 403,
          "manager cannot invite a dealer admin")
    w = c.get("/api/v1/reminders", headers=W).json()
    check(any(x["type"] == "warranty" for x in w["items"]), "warranty reminder for a machine still under warranty")

print(f"\n{'ALL PASSED' if not fails else str(len(fails)) + ' FAILED'}")
sys.exit(1 if fails else 0)
