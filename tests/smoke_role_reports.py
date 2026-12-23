"""Role report packs and the Dealer Admin's actions on escalated items. Uses a throw-away data dir:
    .venv/Scripts/python.exe tests/smoke_role_reports.py"""
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, ROOT)
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="iems-roles-")

from backend.seed import seed  # noqa: E402
seed(verbose=False)

from fastapi.testclient import TestClient  # noqa: E402
import backend.app as appmod  # noqa: E402

fails = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


with TestClient(appmod.app) as c:
    tok = {}
    for a in c.get("/api/v1/auth/demo-accounts").json()["accounts"]:
        tok[a["role"]] = {"Authorization": "Bearer " + c.post("/api/v1/auth/demo-login", json={"user_id": a["id"]}).json()["token"]}

    # every MSIL / dealer role has its own pack; the outlet's users keep the machine register
    want = {"ho_viewer": "executive", "network_admin": "network", "regional_viewer": "regional", "dealer_admin": "dealer"}
    for role, view in want.items():
        r = c.get("/api/v1/reports/scorecard.json", headers=tok[role])
        j = r.json() if r.status_code == 200 else {}
        check(r.status_code == 200 and j.get("view") == view, f"{role}: scorecard view is {view}")
        check(len(j.get("headline", [])) == 5, f"{role}: five headline numbers")
        for fmt, magic in (("pdf", b"%PDF"), ("xlsx", b"PK")):
            f = c.get(f"/api/v1/reports/scorecard.{fmt}", headers=tok[role])
            check(f.status_code == 200 and f.content[:4].startswith(magic), f"{role}: scorecard .{fmt} downloads")
    ex = c.get("/api/v1/reports/scorecard.json", headers=tok["ho_viewer"]).json()
    check(ex["scope"] == "All outlets" and ex["outlets"] > 200, "executive: all outlets")
    check(len(ex["regions"]) == 5 and ex["watch"] and ex["benefits"]["cost_saved_month"] > 0, "executive: regions, outlets to watch, benefits")
    rg = c.get("/api/v1/reports/scorecard.json", headers=tok["regional_viewer"]).json()
    check(rg["scope"].startswith("RO ") and all(o["ro_name"] == "Bengaluru" for o in rg["follow_up"]), "regional: own RO only")
    nw = c.get("/api/v1/reports/scorecard.json", headers=tok["network_admin"]).json()
    check(nw["compliance"]["outlets_missing"] == len({m["outlet"] for m in nw["missing"]}), "network: missing-machine lines match the count")
    dl = c.get("/api/v1/reports/scorecard.json", headers=tok["dealer_admin"]).json()
    check(dl["outlets"] == 15 and dl["spend"] is not None, "dealer: 15 outlets of the dealer and the pilot's spend")
    check(c.get("/api/v1/reports/scorecard.json", headers=tok["workshop_manager"]).status_code == 403, "workshop manager: no scorecard (machine register)")

    # escalated items: the dealer can act
    e = c.get("/api/v1/escalations", headers=tok["dealer_admin"]).json()
    check(e["items"] and all("remind" in a["can"] for a in e["items"]), "dealer: every escalated item can be reminded")
    mine = [a for a in e["items"] if "approve" in a["can"]]
    check(bool(mine), "dealer: a job that waited past the manager can be approved by the dealer")
    first = e["items"][0]
    r = c.post("/api/v1/escalations/action", headers=tok["dealer_admin"], json={"alert_id": first["id"], "action": "deadline", "days": 2, "note": "Close by Friday"})
    check(r.status_code == 200 and r.json()["due_by"] and r.json()["actions"][0]["note"] == "Close by Friday", "dealer: done-by date recorded")
    r = c.post("/api/v1/escalations/action", headers=tok["dealer_admin"], json={"alert_id": first["id"], "action": "remind"})
    check(r.status_code == 200 and r.json()["actions"][0]["action"] == "remind", "dealer: reminder recorded")
    check(c.post("/api/v1/escalations/action", headers=tok["workshop_manager"], json={"alert_id": first["id"], "action": "remind"}).status_code == 403,
          "workshop manager cannot use the dealer's actions")
    wm = c.get("/api/v1/escalations", headers=tok["workshop_manager"]).json()
    seen = next(a for a in wm["items"] if a["id"] == first["id"])
    check(len(seen["actions"]) == 2 and not seen["can"], "the workshop manager sees the dealer's reminder and date, read-only")
    if mine:
        wid = mine[0]["work"]["id"]
        check(c.post(f"/api/v1/escalations/approvals/{wid}/approve", headers=tok["regional_viewer"]).status_code == 403, "regional viewer cannot approve")
        r = c.post(f"/api/v1/escalations/approvals/{wid}/approve", headers=tok["dealer_admin"])
        check(r.status_code == 200 and r.json()["state"] == "approved", "dealer approves the escalated job")
        aud = c.get("/api/v1/audit", headers=tok["network_admin"]).json()
        rows = aud.get("items", aud) if isinstance(aud, dict) else aud
        check(any(x.get("entity_id") == wid and "approved" in (x.get("action") or "") for x in rows), "approval by the dealer is in the audit log")
    # a job still within the manager's time is not the dealer's to decide
    from backend.app import ctx  # noqa: E402
    young = [w for w in ctx.wf.pending() if (time.time() - w["submitted_at"]) / 3600 < 24 and w["approver_role"] != "supervisor"]
    if young:
        r = c.post(f"/api/v1/escalations/approvals/{young[0]['id']}/approve", headers=tok["dealer_admin"])
        check(r.status_code == 403, "dealer cannot approve a job the workshop manager still has time for")

print(f"\n{len(fails)} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
