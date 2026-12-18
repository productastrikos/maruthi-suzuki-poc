"""Backend checks for the admin pages: users (invite by mobile / email, scope in words, status, last sign-in, deactivate),
audit log (sign-ins hidden by default), master lists (prepared version 2 download, upload preview, publish), reports
(outlet and period filters, JSON previews) and the budget's annual total.
Uses a throw-away data dir:  .venv/Scripts/python.exe tests/smoke_admin.py"""
import base64
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, ROOT)
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="iems-admin-")

from backend.seed import seed  # noqa: E402
seed(verbose=False)

from fastapi.testclient import TestClient  # noqa: E402
import backend.app as appmod  # noqa: E402
from backend.xlsx import read_xlsx  # noqa: E402

fails = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


with TestClient(appmod.app) as c:
    demo = c.get("/api/v1/auth/demo-accounts").json()
    tok = {}
    for a in demo["accounts"]:
        r = c.post("/api/v1/auth/demo-login", json={"user_id": a["id"]})
        tok[a["role"]] = {"Authorization": "Bearer " + r.json()["token"]}
    T, S, W, D, R, H, N = (tok[k] for k in ("technician", "supervisor", "workshop_manager", "dealer_admin", "regional_viewer", "ho_viewer",
                                            "network_admin"))

    # ---- users: list with scope in words, status, last sign-in, protected demo accounts
    us = c.get("/api/v1/users", headers=N).json()
    by = {u["id"]: u for u in us}
    check(len(us) >= 7 and all("status" in u and "scope_label" in u and "last_sign_in" in u for u in us), "users list has status, scope, last sign-in")
    check(by["U-ND"]["scope_label"] == "All India" and by["U-RSM"]["scope_label"] == "RO Bengaluru"
          and by["U-DA"]["scope_label"] == "Kalyani Motors" and by["U-WM"]["scope_label"] == "Kalyani Bannerghatta Road",
          f"scope in words ({by['U-RSM']['scope_label']}, {by['U-DA']['scope_label']}, {by['U-WM']['scope_label']})")
    check(all(by[k]["protected"] and not by[k]["can_deactivate"] for k in ("U-ND", "U-TECH", "U-WM")), "demo accounts are protected")
    check(by["U-ND"]["last_sign_in"] and by["U-ND"]["status"] == "Active", "last sign-in from the sign-in record")
    check(by["U-TECH"]["login_kind"] == "mobile" and "••••" in by["U-TECH"]["login"] and by["U-RSM"]["login_kind"] == "email",
          "outlet staff shown by masked mobile, MSIL users by email")
    wm_list = c.get("/api/v1/users", headers=W).json()
    check(wm_list and all(u["scope_type"] == "outlet" for u in wm_list), "workshop manager sees only the outlet's staff")

    # ---- invite: mobile for outlet staff, email for MSIL / dealer users, scope checked
    r = c.post("/api/v1/users", headers=W, json={"role": "technician", "name": "Ravi P", "phone": "9876500011"})
    check(r.status_code == 201, "manager invites a technician by mobile")
    ravi = r.json()["id"]
    check(c.post("/api/v1/users", headers=W, json={"role": "technician", "name": "No Phone", "email": "x@y.in"}).status_code == 422,
          "outlet staff need a mobile number")
    check(c.post("/api/v1/users", headers=N, json={"role": "ho_viewer", "name": "No Mail", "phone": "9876500099"}).status_code == 422,
          "MSIL users need an email")
    r = c.post("/api/v1/users", headers=N, json={"role": "regional_viewer", "name": "Meera S", "email": "meera.s@msil.demo", "ro": "RO-DEL"})
    check(r.status_code == 201 and r.json()["scope_ref"] == "RO-DEL", "network admin invites a regional viewer for RO Delhi by email")
    meera = r.json()["id"]
    check(c.post("/api/v1/users", headers=N, json={"role": "ho_viewer", "name": "Dup", "email": "MEERA.S@msil.demo"}).status_code == 422,
          "the same email cannot be invited twice")
    check(c.post("/api/v1/users", headers=N, json={"role": "regional_viewer", "name": "X", "email": "x1@msil.demo", "ro": "RO-NOPE"}).status_code == 422,
          "unknown regional office refused")
    r = c.post("/api/v1/users", headers=N, json={"role": "dealer_admin", "name": "Kiran D", "email": "kiran.d@dealer.demo", "dealer": "S01"})
    check(r.status_code == 201, "network admin invites a dealer admin by email")
    kiran = r.json()["id"]
    us = {u["id"]: u for u in c.get("/api/v1/users", headers=N).json()}
    check(us[ravi]["status"] == "Invited" and us[meera]["scope_label"] == "RO Delhi" and us[kiran]["scope_label"] == "Kalyani Motors",
          "new users are Invited, scope shown in words")
    check(c.post("/api/v1/auth/otp/verify", json={"phone": "9876500011", "otp": "123456"}).status_code == 200, "invited technician signs in")
    us = {u["id"]: u for u in c.get("/api/v1/users", headers=W).json()}
    check(us[ravi]["status"] == "Active" and us[ravi]["last_sign_in"] and us[ravi]["can_deactivate"], "after signing in: Active, last sign-in set")

    # ---- deactivate
    r = c.post("/api/v1/users/U-ND/deactivate", headers=N)
    check(r.status_code == 422 and "own account" in r.json()["detail"], "nobody deactivates their own account")
    r = c.post("/api/v1/users/U-TECH/deactivate", headers=N)
    check(r.status_code == 422 and "demo account" in r.json()["detail"], "seed demo accounts cannot be deactivated (422)")
    check(c.post(f"/api/v1/users/{ravi}/deactivate", headers=T).status_code == 403, "technician cannot deactivate users")
    check(c.post(f"/api/v1/users/{kiran}/deactivate", headers=W).status_code == 404, "manager cannot touch a dealer admin (not in scope)")
    check(c.post("/api/v1/users/U-NOPE/deactivate", headers=N).status_code == 404, "unknown user -> 404")
    r = c.post(f"/api/v1/users/{ravi}/deactivate", headers=W)
    check(r.status_code == 200 and r.json()["status"] == "Deactivated" and not r.json()["can_deactivate"], "manager deactivates the technician")
    check(c.post(f"/api/v1/users/{ravi}/deactivate", headers=W).status_code == 422, "already deactivated")
    check(c.post("/api/v1/auth/otp/request", json={"phone": "9876500011"}).status_code == 422, "deactivated user cannot sign in")
    check(c.post(f"/api/v1/users/{meera}/deactivate", headers=N).status_code == 200, "network admin deactivates a regional viewer")

    # ---- audit log
    a = c.get("/api/v1/audit", headers=N).json()
    check(a and not any(x["entity"] == "session" for x in a), "audit hides sign-ins by default")
    a2 = c.get("/api/v1/audit?sessions=true", headers=N).json()
    check(any(x["entity"] == "session" and x["action"] == "signed in" for x in a2), "sessions=true shows sign-ins")
    check(all(x.get("role_label") for x in a if x.get("role")), "every row has a role label")
    check(any(x["entity"] == "user" and x["action"] == "deactivated" and x["entity_id"] == ravi for x in a), "deactivation is in the audit log")

    # ---- master lists: prepared version 2
    check(c.get("/api/v1/master/demo-v2.xlsx", headers=W).status_code == 403, "prepared version 2: network admin only")
    dl = c.get("/api/v1/auth/download-token", headers=N).json()["token"]
    v2 = c.get(f"/api/v1/master/demo-v2.xlsx?dl={dl}")
    check(v2.status_code == 200 and v2.content[:2] == b"PK", "prepared version 2 downloads with the link token")
    wb = read_xlsx(v2.content)
    check(any(r[0] == "AC-RR" for r in wb["machine_types"][1:]), "version 2 has the new machine type")
    res = c.post("/api/v1/master/upload", headers=N, json={"data": base64.b64encode(v2.content).decode()}).json()
    check(res["state"] == "ready" and res["diff"]["types"]["added"] == ["AC-RR"] and not res["diff"]["types"]["retired"]
          and not res["diff"]["types"]["changed"], "preview: exactly 1 added type, nothing changed or retired")
    check(any("AC-RR / NEXA_RURAL" in x and "Mandatory:1" in x for x in res["diff"]["applicability"]), "preview: mandatory for NEXA rural")
    check(res["type_names"].get("AC-RR", "").startswith("AC refrigerant") and res["format_names"].get("NEXA_RURAL") == "NEXA rural (compact)"
          and len(res["added_types"]) == 1 and len(res["added_types"][0]["tasks"]) == 2, "preview carries names, tasks and rules")
    v = c.post(f"/api/v1/master/uploads/{res['id']}/publish", headers=N, json={"notes": "Prepared version 2"}).json()
    check(v["id"] == 2, "published as version 2")
    nr = c.get("/api/v1/master/allowed-types?outlet=S01-15", headers=D).json()
    ac = next((t for t in nr["types"] if t["type_code"] == "AC-RR"), None)
    check(ac and ac["rule"] == "Mandatory" and ac["min_qty"] == 1, "NEXA rural outlet must now have the new machine")
    again = c.get("/api/v1/master/demo-v2.xlsx", headers=N)
    res2 = c.post("/api/v1/master/upload", headers=N, json={"data": base64.b64encode(again.content).decode()}).json()
    check(res2["state"] == "ready" and not res2["diff"]["types"]["added"], "after publishing, version 2 shows no further changes")

    # ---- reports: filters and previews
    j = c.get("/api/v1/reports/overview.json", headers=W).json()
    check(j["count"] >= 10 and j["rows"][0]["status"] and j["outlet_options"][0]["name"] == "Kalyani Bannerghatta Road",
          f"overview preview ({j['count']} machines, outlet options)")
    j = c.get("/api/v1/reports/overview.json?outlet=S01-02", headers=D).json()
    check(j["count"] == 0 and j["outlets"]["count"] == 1, "overview for another outlet: no machine rows, one outlet summary")
    check(c.get("/api/v1/reports/overview.json?outlet=D001-1", headers=R).status_code in (403, 422), "outlet outside scope refused")
    today = time.strftime("%Y-%m-%d")
    j = c.get(f"/api/v1/reports/overview.json?outlet=S01-01&from=2020-01-01&to={today}", headers=W).json()
    check(j["period"] and sum(r["jobs_in_period"] for r in j["rows"]) > 0, "period adds jobs done in the period")
    check(c.get("/api/v1/reports/overview.json?from=17-12-2026", headers=W).status_code == 422, "bad date -> 422")
    check(c.get(f"/api/v1/reports/overview.json?from={today}&to=2020-01-01", headers=W).status_code == 422, "from after to -> 422")
    for fmt, head in (("xlsx", b"PK"), ("pdf", b"%PDF")):
        r = c.get(f"/api/v1/reports/overview.{fmt}?outlet=S01-01&from=2026-04-01&to={today}", headers=D)
        check(r.status_code == 200 and r.content[:len(head)] == head, f"filtered overview .{fmt}")
        r = c.get(f"/api/v1/reports/machine/GF-L01.{fmt}?from=2026-01-01&to={today}", headers=W)
        check(r.status_code == 200 and r.content[:len(head)] == head, f"machine report .{fmt} with a period")
    m = c.get("/api/v1/reports/machine/GF-L01.json", headers=W).json()
    allh = m["history_count"]
    check(m["name"] and m["info"] and allh > 0, f"machine preview ({allh} history rows)")
    m2 = c.get(f"/api/v1/reports/machine/GF-L01.json?from={today}&to={today}", headers=W).json()
    check(m2["history_count"] <= allh and any(k == "History period" for k, _ in m2["info"]), "machine preview honours the period")
    sheet = read_xlsx(c.get(f"/api/v1/reports/overview.xlsx?from=2020-01-01&to={today}", headers=W).content)["Machines"][0]
    check("Jobs done in period" in sheet, "Excel overview has the period columns")
    plain = read_xlsx(c.get("/api/v1/reports/overview.xlsx", headers=W).content)["Machines"][0]
    check("Jobs done in period" not in plain and len(plain) == 13, "without filters the overview is unchanged")

    # ---- budget: annual total
    b = c.get("/api/v1/budget", headers=W).json()
    check(abs(b["annual"]["planned"] - sum(q["planned"] for q in b["quarters"])) <= 2
          and abs(b["annual"]["actual"] - sum(q["actual"] or 0 for q in b["quarters"])) <= 2, f"budget annual total ({b['annual']})")
    check(not any("estimate" in s.lower() for s in b["assumptions"]), "budget has no 'Estimate' wording")

print(f"\n{'ALL PASSED' if not fails else str(len(fails)) + ' FAILED'}")
sys.exit(1 if fails else 0)
