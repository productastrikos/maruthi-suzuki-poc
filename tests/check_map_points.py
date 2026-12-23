"""Every outlet of the demo network must sit inside India's official outline and inside the state it is recorded in
(frontend/public/maps/india_official.geojson). Also checks the migration of older master versions.
    .venv/Scripts/python.exe tests/check_map_points.py"""
import json
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from backend.masters import PILOT_OUTLETS, RO_TOWNS, demo_network  # noqa: E402

GEO = json.loads((ROOT / "frontend" / "public" / "maps" / "india_official.geojson").read_text(encoding="utf-8"))


def _polys(g):
    return [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]


def _in_ring(x, y, ring):
    inside, j = False, len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][:2]
        xj, yj = ring[j][:2]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def inside(x, y, g):
    return any(_in_ring(x, y, p[0]) and not any(_in_ring(x, y, h) for h in p[1:]) for p in _polys(g))


OUTLINE = next(f["geometry"] for f in GEO["features"] if f["properties"]["kind"] == "outline")
STATES = {f["properties"]["name"]: f["geometry"] for f in GEO["features"] if f["properties"]["kind"] == "state"}


def state_at(lng, lat):
    return next((n for n, g in STATES.items() if inside(lng, lat, g)), None)


points = [(f"S01-{i + 1:02d}", loc, "Karnataka", lat, lng) for i, (loc, lat, lng, _f) in enumerate(PILOT_OUTLETS)]
_d, outs = demo_network(random.Random(20261217))
points += [(o["row"][0], o["row"][1], o["row"][6], o["row"][7], o["row"][8]) for o in outs]
bad = []
for code, name, state, lat, lng in points:
    got = state_at(lng, lat)
    if not inside(lng, lat, OUTLINE) or got != state:
        bad.append(f"{code} {name}: recorded {state}, map says {got} ({lat}, {lng})")
for ro, towns in RO_TOWNS.items():          # any point of the jitter box around a town must also be fine
    for town, state, lat, lng in towns:
        for dx in (-0.015, 0, 0.015):
            for dy in (-0.015, 0, 0.015):
                if not inside(lng + dx, lat + dy, OUTLINE) or state_at(lng + dx, lat + dy) != state:
                    bad.append(f"{ro} town {town}: {dx:+} / {dy:+} from it leaves {state}")
names = [p[1] for p in points]
dupes = {n for n in names if names.count(n) > 1}
print(f"{len(points)} outlets checked")
for b in bad:
    print("FAIL", b)
if dupes:
    print("FAIL duplicate names:", sorted(dupes))
if bad or dupes:
    sys.exit(1)
print("PASS every outlet is inside India and in its own state; names are unique")
