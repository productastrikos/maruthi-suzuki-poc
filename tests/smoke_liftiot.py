"""Backend checks for the two-post lift sensor kit (SME plan): new sensor endpoints, per-cycle metrics, health score with
reasons, greasing work order (500 cycles or friction), edge rules (buzzer / Stop-using alarm) and the automatic breakdown ticket.
Uses a throw-away data dir:  .venv/Scripts/python.exe tests/smoke_liftiot.py"""
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, ROOT)
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="iems-iot-")

from backend.seed import seed  # noqa: E402
seed(verbose=False)

from fastapi.testclient import TestClient  # noqa: E402
import backend.app as appmod  # noqa: E402
from shared.registry import DEVICE_API_KEY, LIFTS  # noqa: E402
from simulator.gateway import ENDPOINTS  # noqa: E402
from simulator.lift_agent import LiftAgent, Supply  # noqa: E402

fails = []
KEY = {"X-Device-Key": DEVICE_API_KEY}


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


with TestClient(appmod.app) as c:
    tok = c.post("/api/v1/auth/login", json={"username": "Workshop Manager", "password": "Astrikos2026"}).json()["token"]
    W = {"Authorization": f"Bearer {tok}"}
    base = appmod.db.get_meta("baselines")
    check(all(base[l["id"]].get("raise_current_a") and base[l["id"]].get("vib_hf_g") for l in LIFTS),
          "baselines include the well-greased motor current and friction vibration")

    # ---- drive the gateway simulator for ~25 minutes of lift time through the real endpoints
    now = time.time()
    t0 = now - 1500
    agents = [LiftAgent(m, Supply(), t0) for m in LIFTS]
    for a in agents:
        a.next_car = t0 + 5                      # a car arrives straight away
        a.set_out_of_service(appmod.availability().get(a.id) == "down", t0)     # as the gateway learns it from availability
    seen = set()
    t = t0
    while t < now:
        for a in agents:
            for ep, p in a.step(t):
                r = c.post(ENDPOINTS[ep], json=p, headers=KEY)
                if r.status_code != 202:
                    check(False, f"{ep} accepted ({r.status_code} {r.text[:120]})")
                seen.add(ep)
        t += 1.0
    for ep in ("nut-gap", "motor-temp", "vibration", "carriage-height", "reed-switch"):
        check(ep in seen, f"gateway posts {ep}")

    m = c.get("/api/v1/monitoring/lifts", headers=W).json()
    L1 = next(x for x in m["lifts"] if x["id"] == "GF-L01")
    check([k["key"] for k in L1["components"]] == ["nuts", "motors", "screws", "sync", "usage"] and all(k["reasons"] for k in L1["components"]),
          "exactly the SME's five components, each with reasons")
    L2 = next(x for x in m["lifts"] if x["id"] == "GF-L02")
    check(L2["live"]["diff"] in (0, 0.0) or L2["live"]["height_l"] > 5, f"carriages on the floor read 0 mm apart (GF-L02 {L2['live']['diff']})")
    motors2 = next(k for k in L2["components"] if k["key"] == "motors")
    check(motors2["tone"] == "bad", "GF-L02 phase imbalance / overload shows on the drive motors (as in the SME table)")
    check("IoT rule" not in str(m) and "raised by" not in str(m).lower() and "Energy meter" not in str(m), "no raised-by-IoT wording and no energy meter in the lift view")
    check(L1["health"]["tone"] == "bad" if any(k["tone"] == "bad" for k in L1["components"]) else True, "any Act now component makes the lift Act now")
    check(0 <= L1["health"]["score"] <= 100 and L1["health"]["reasons"], f"health score {L1['health']['score']} with reasons")
    for L_ in (L1, L2):    # the simple rule: 100 - 10 per part on Watch - 30 per part on Act now; status = the worst part
        w_ = sum(k["tone"] == "warn" for k in L_["components"])
        a_ = sum(k["tone"] == "bad" for k in L_["components"])
        check(L_["health"]["score"] == max(0, 100 - 10 * w_ - 30 * a_), f"{L_['id']} score {L_['health']['score']} = 100 - 10x{w_} - 30x{a_}")
    check(L2["health"]["status"] == "Out of use" and L2["health"]["tone"] == "bad", "GF-L02 with an open breakdown ticket shows Out of use")
    check(L1["live"]["gap_l"] is not None and L1["live"]["diff"] is not None and L1["live"]["temp_l"] is not None,
          "live nut gap, carriage differential and motor temperature")
    check(L1["live"]["cycles_total"] and L1["live"]["cycles_total"] >= 18240, f"reed-switch cycle counter {L1['live']['cycles_total']}")
    screws = next(k for k in L1["components"] if k["key"] == "screws")
    check(screws["tone"] in ("warn", "bad"), f"GF-L01 lead screws flagged ({screws['headline']})")

    # ---- greasing work order: friction rule fires on GF-L01, the job is due today
    appmod.iot.tick(force=True)
    lube = c.get("/api/v1/monitoring/lifts", headers=W).json()["lifts"][0]["lube"]
    check(lube["trigger"] is not None, f"greasing work order raised ({(lube['trigger'] or {}).get('reason')})")
    plan = next(p for p in c.get("/api/v1/planning", headers=W).json()["items"] if p["id"] == "PL-GF-L01-M")
    check(plan["days_left"] <= 0, "greasing job due today in Maintenance due")
    act = {a["type"] for a in c.get("/api/v1/alerts?lift_id=GF-L01", headers=W).json()}
    check("LUBE_DUE" in act and "CURRENT_CREEP" in act, f"LUBE_DUE and CURRENT_CREEP alerts ({sorted(act)})")

    # ---- the storyline loop: technician greases GF-L01 on the phone, manager approves, the lift is back to Good
    import base64
    JPG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 64).decode()
    T = {"Authorization": "Bearer " + c.post("/api/v1/auth/login", json={"username": "Technician", "password": "Astrikos2026"}).json()["token"]}
    job = next(j for j in c.get("/api/v1/floor/jobs", headers=T).json() if j["id"] == "PL-GF-L01-M")
    check(job["short"] == "Grease screws" and job["usage"]["every"] == 500, f"greasing job on the technician's phone ({job['short']}, {job['usage']})")
    r = c.post("/api/v1/work/submit", headers=T, json={"plan_id": "PL-GF-L01-M", "checklist": [{"item": x, "ok": True} for x in job["checklist"]],
                                                        "proofs": [{"kind": "photo", "filename": "p.jpg", "mime": "image/jpeg", "data": JPG,
                                                                    "captured_in_app": True, "captured_at": time.time()}]})
    check(r.status_code in (200, 201), f"technician sends the greasing for approval ({r.status_code} {r.text[:120]})")
    wid = r.json()["id"]
    r = c.post(f"/api/v1/approvals/{wid}/approve", headers=W)
    check(r.status_code == 200, f"workshop manager approves: OK, close it ({r.status_code})")
    appmod.iot.tick(force=True)
    L1b = next(x for x in c.get("/api/v1/monitoring/lifts", headers=W).json()["lifts"] if x["id"] == "GF-L01")
    scr = next(k for k in L1b["components"] if k["key"] == "screws")
    check(scr["tone"] == "good" and L1b["lube"]["cycles_since"] == 0 and not L1b["lube"]["trigger"],
          f"after approval: screws Good, 0 / 500 cycles, work order cleared ({scr['status']}, {L1b['lube']['cycles_since']})")

    # ---- edge rule: buzzer at 15 mm differential (test hook), Stop-using alarm at 20 mm opens a breakdown ticket
    r = c.post("/api/v1/monitoring/lifts/GF-L01/edge-test", headers=W, json={"kind": "sync"})
    check(r.status_code == 200, "workshop manager starts an edge-rule test")
    tech = c.post("/api/v1/auth/login", json={"username": "Technician", "password": "Astrikos2026"}).json()["token"]
    check(c.post("/api/v1/monitoring/lifts/GF-L01/edge-test", headers={"Authorization": f"Bearer {tech}"}, json={}).status_code == 403,
          "technician cannot run an edge-rule test")
    a1 = agents[0]
    a1.extra_sync = 23.0
    a1.alarm, a1.out_of_service = False, False
    a1.state, a1.next_car, a1.h, a1.load, a1.locks = "idle", t, 0.0, 0.0, False
    for _ in range(120):
        for ep, p in a1.step(t):
            c.post(ENDPOINTS[ep], json=p, headers=KEY)
        t += 1.0
        if a1.alarm:
            break
    check(a1.alarm, "gateway alarm + Stop using when the carriages drift past 20 mm (no motor cut-off)")
    ev = c.get("/api/v1/monitoring/lifts", headers=W).json()["lifts"][0]["edge_events"]
    check(ev and ev[0]["rule"] == "SYNC_STOP" and ev[0]["kind"] == "ALARM_STOP", f"edge events recorded ({[e['rule'] for e in ev[:3]]})")
    tk = c.get("/api/v1/tickets?status=open", headers=W).json()
    tk = tk.get("items", tk) if isinstance(tk, dict) else tk
    auto = [x for x in tk if x["asset_id"] == "GF-L01" and x.get("source") == "Lift alert"]
    check(bool(auto), "critical edge alert opened a breakdown ticket for GF-L01")
    check(c.get("/api/v1/lifts/availability").status_code == 401, "availability needs a sign-in or the device key")
    r = c.get("/api/v1/lifts/availability", headers=KEY)
    check(r.status_code == 200, "the gateway reads availability with its device key")
    st = r.json()
    check(st["GF-L01"] == "down" and "_greased" in st and "_edge_tests" in st, "availability: GF-L01 down; greasing and test state for the gateway")

    trends = c.get("/api/v1/monitoring/lifts/GF-L01/trends?days=60", headers=W).json()
    check(len(trends["days"]) == 60 and any(d["current_pct"] is not None for d in trends["days"]), "60-day sensor trends")

print(f"\n{len(fails)} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
