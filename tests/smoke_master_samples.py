"""The network team's equipment lists: each dummy sample uploads without errors, previews and publishes, and afterwards
technicians can register only the machine types the pilot outlet's format allows. Also writes the three sample files to
samples/equipment-lists/.   .venv/Scripts/python.exe tests/smoke_master_samples.py"""
import base64
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="iems-ms-")

from backend.seed import seed  # noqa: E402
seed(verbose=False)
from fastapi.testclient import TestClient  # noqa: E402
import backend.app as appmod  # noqa: E402
from backend.mastersamples import SAMPLES  # noqa: E402

fails = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


with TestClient(appmod.app) as c:
    def login(n):
        return {"Authorization": "Bearer " + c.post("/api/v1/auth/login", json={"username": n, "password": "Astrikos2026"}).json()["token"]}
    N, T = login("Network Admin"), login("Technician")
    out = ROOT / "samples" / "equipment-lists"
    out.mkdir(parents=True, exist_ok=True)
    for n in SAMPLES:                                   # the files for the repo, from the fresh seed master
        r = c.get(f"/api/v1/master/sample/{n}.xlsx", headers=N)
        check(r.status_code == 200 and r.content[:2] == b"PK", f"sample {n} downloads as xlsx")
        (out / SAMPLES[n]["file"]).write_bytes(r.content)
    check(c.get("/api/v1/master/sample/1.xlsx", headers=T).status_code == 403, "technician cannot download the master samples")

    def allowed():
        return {t["type_code"] for t in c.get("/api/v1/master/allowed-types", headers=T).json()["types"]}

    def publish(n):
        data = base64.b64encode(c.get(f"/api/v1/master/sample/{n}.xlsx", headers=N).content).decode()
        up = c.post("/api/v1/master/upload", headers=N, json={"data": data, "filename": SAMPLES[n]["file"]}).json()
        check(not up["errors"] and up["state"] == "ready", f"sample {n} uploads without errors ({up['errors'][:2]})")
        pub = c.post(f"/api/v1/master/uploads/{up['id']}/publish", headers=N, json={"notes": SAMPLES[n]["title"]})
        check(pub.status_code == 200, f"sample {n} publishes ({pub.status_code} {pub.text[:120]})")
        return up["diff"]

    before = allowed()
    d = publish(1)
    a = allowed()
    check({"AC-RR", "HLT", "BRK-T"} <= a and not ({"AC-RR", "HLT"} & before), f"sample 1: new types offered to the pilot workshop ({sorted(a - before)})")
    r = c.post("/api/v1/equipment", headers=T, json={"type_code": "AC-RR", "make": "Bosch", "model": "ACS 752", "serial": "ACS-TEST-001"})
    check(r.status_code == 201, f"technician registers a newly listed type ({r.status_code} {r.text[:120]})")
    miss = c.get("/api/v1/network/summary", headers=N).json()["missing_mandatory"]
    pilot_miss = next((m for m in miss if m["outlet"] == "S01-01"), None)
    check(pilot_miss and any(x["type_code"] == "HLT" for x in pilot_miss["missing"]), "pilot shows the new mandatory headlight tester as missing")

    publish(2)
    a = allowed()
    check("N2" not in a and "LIFT-SC" not in a, f"sample 2: nitrogen inflator and scissor lift no longer offered ({sorted(a)})")
    r = c.post("/api/v1/equipment", headers=T, json={"type_code": "N2", "make": "ATS ELGi", "serial": "N2-TEST-002"})
    check(r.status_code == 422, f"registering a type the list does not allow is refused ({r.status_code})")

    publish(3)
    a = allowed()
    check({"PAINT", "DENT", "PSCALE"} <= a and "AC-RR" in a, "sample 3: bodyshop types added on top of the live list")

print(f"\n{len(fails)} failed" if fails else "\nALL PASSED")
sys.exit(1 if fails else 0)
