"""Workshop, lift and sensor registry shared by the platform and the gateway agent."""
import os
from datetime import timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))

WORKSHOP = {
    "network": "MSIL Dealer Service Network",
    "name": "Pilot Workshop A",
    "platform": "S!aP",
}

# Working window used for downtime-cost and utilisation accounting (IST, decimal hours).
WORK_START_H = 8.5   # 08:30
WORK_END_H = 19.5    # 19:30

REVENUE_PER_BAY_HOUR = 2000      # INR lost per lift-hour of downtime inside working hours
TARIFF_PER_KWH = 9.5             # INR, commercial LT tariff

DEVICE_API_KEY = os.environ.get("DEVICE_API_KEY", "gw-demo-key")   # X-Device-Key sent by every gateway

LIFT_SPEC = {
    "type": "Electro-mechanical two-post lift (screw drive)",
    "capacity_kg": 4000,
    "max_height_mm": 1800,
    "motor_kw": 2.2,
    "motors": 2,                                   # one drive motor per column, synchronised electronically
    "drive": "Lead screw per column, bronze load nut with a steel safety nut below it",
    "supply": "415 V AC, 3-phase, 50 Hz",
    "rated_cycles_per_day": 40,                    # maker's duty rating used for the over-utilisation rule
}

# Industrial IoT gateway beside the lift's main control box. RS-485 (Modbus RTU) to the sensors inside the noisy
# workshop, Wi-Fi, Ethernet or 4G LTE to the cloud. Any of these can be used; the demo gateway is the ESP32 option.
GATEWAY_MODEL = "Industrial IoT gateway mounted inside or beside the main control box"
GATEWAY_OPTIONS = ["ESP32-based industrial controller", "Siemens IOT2050", "Advantech gateway"]

# ---------------------------------------------------------------- SME sensor plan for the two-post lift
# Rules that run on the gateway itself (immediate, no cloud round trip) and in the cloud (predictive).
# Edge rules (immediate), as the SME specifies: relay cut-off or buzzer on carriage drift of 15-20 mm or a current spike (jam).
EDGE_RULES = {
    "sync_buzzer_mm": 15.0,       # left vs right carriage height differential: buzzer
    "sync_stop_mm": 20.0,         # ... relay cut-off
    "jam_current_x": 1.6,         # current spike (1.6x the normal raise current for 2 s) = mechanical jam: relay cut-off
    "jam_hold_s": 2.0,
}

# The pilot site: one place for its name (shown everywhere), locality and map position (outlet master).
PILOT_SITE = {"code": "S01-01", "dealer": "Kalyani Motors", "locality": "Bannerghatta Road", "name": "Kalyani Bannerghatta Road", "lat": 12.8896, "lng": 77.5970}
CLOUD_RULES = {
    "current_creep_warn_pct": 10.0,    # baseline motor current during a standard lift creeping up 10-15%: dry screws / worn nuts
    "current_creep_alert_pct": 15.0,
    "lube_every_cycles": 500,          # grease the lead screws every 500 lift cycles ...
    "lube_friction_hf_x": 1.6,         # ... or earlier when friction vibration is 1.6x baseline together with current creep
    "lube_fallback_days": 90,          # calendar fallback (was "every 3 months regardless of use")
    "belt_lag_pct": 8.0,               # carriage travel time up 8% (or start-up current lasting longer) = belt / chain inspection
    "nut_gap_new_mm": 4.0,             # load nut to safety nut gap when the nut is new
    "nut_gap_replace_mm": 1.5,         # plan a nut replacement below this
    "nut_gap_stop_mm": 0.5,            # load nut has settled on the safety nut: stop using the lift
    "motor_temp_warn_c": 75.0,
    "motor_temp_stop_c": 90.0,
}

# The SME's table, word for word: component, common failure mode, recommended IoT sensor, metric monitored.
COMPONENTS = [
    {"key": "nuts", "name": "Load & Safety Nuts", "failure": "Thread wear, lubrication dry-out, nut drop",
     "sensor": "Ultrasonic / Proximity Sensor (or Micro-switch)", "metric": "Gap distance between load nut and safety nut",
     "sensors": ["nut_gap"]},
    {"key": "motors", "name": "Drive Motors (1 or 2)", "failure": "Winding overheating, phase imbalance, overload",
     "sensor": "Split-Core Current Transformer (CT) + RTD/Thermistor", "metric": "Amperage draw, voltage spikes, motor casing temp",
     "sensors": ["energy_meter", "motor_temp"]},
    {"key": "screws", "name": "Lead Screws & Bearings", "failure": "Lack of grease, pitting, misalignment",
     "sensor": "Tri-axial MEMS Accelerometer + Acoustic Sensor", "metric": "High-frequency vibration, friction noise spikes",
     "sensors": ["vibration"]},
    {"key": "sync", "name": "Carriage Synchronization", "failure": "Uneven lifting (chain/cable stretch or electronic drift)",
     "sensor": "Rotary Encoder or Laser Time-of-Flight (ToF)", "metric": "Left vs. right carriage height differential",
     "sensors": ["carriage_height"]},
    {"key": "usage", "name": "Usage & Duty Cycle", "failure": "Over-utilization beyond rated cycles",
     "sensor": "Magnetic Reed Switch or Current Threshold", "metric": "Total lift cycles, loaded vs. unloaded runtime",
     "sensors": ["reed_switch", "energy_meter"]},
]

# The sensors behind that table (plus the latch limit switches used for Safety Lock Verification). Mounting as the SME
# describes it: magnetic-mount vibration sensors on the bearing housings and clip-on CTs inside the control panel, so the
# lift's safety certification (EN 1493 or ALI/ALCTV) is not voided.
SENSOR_TYPES = [
    {"key": "nut_gap", "component": "nuts", "name": "Ultrasonic / proximity sensor (or micro-switch)", "model": "Inductive proximity sensor",
     "measures": "Gap distance between load nut and safety nut",
     "mounting": "On the carriage, to detect the primary bronze/nylon load nut wearing down and settling onto the secondary safety nut",
     "protocol": "RS-485 (Modbus RTU)", "endpoint": "/api/v1/telemetry/nut-gap", "interval": "", "prefix": "NG", "count": 2},
    {"key": "energy_meter", "component": "motors", "name": "Split-core current transformer (CT)", "model": "Clip-on CT",
     "measures": "Amperage draw, voltage spikes", "mounting": "Clip-on CTs inside the control panel",
     "protocol": "RS-485 (Modbus RTU)", "endpoint": "/api/v1/telemetry/energy-meter", "interval": "", "prefix": "EM", "count": 1},
    {"key": "motor_temp", "component": "motors", "name": "RTD / thermistor", "model": "RTD / thermistor",
     "measures": "Motor casing temp", "mounting": "On each motor casing",
     "protocol": "RS-485 (Modbus RTU)", "endpoint": "/api/v1/telemetry/motor-temp", "interval": "", "prefix": "MT", "count": 2},
    {"key": "vibration", "component": "screws", "name": "Tri-axial MEMS accelerometer + acoustic sensor", "model": "MEMS accelerometer + acoustic",
     "measures": "High-frequency vibration, friction noise spikes", "mounting": "Magnetic mount on the bearing housings",
     "protocol": "RS-485 (Modbus RTU)", "endpoint": "/api/v1/telemetry/vibration", "interval": "", "prefix": "VB", "count": 2},
    {"key": "carriage_height", "component": "sync", "name": "Rotary encoder or laser time-of-flight (ToF)", "model": "Encoder / laser ToF",
     "measures": "Left vs. right carriage height differential", "mounting": "One per column",
     "protocol": "RS-485 (Modbus RTU)", "endpoint": "/api/v1/telemetry/carriage-height", "interval": "", "prefix": "CH", "count": 2},
    {"key": "reed_switch", "component": "usage", "name": "Magnetic reed switch or current threshold", "model": "Reed switch",
     "measures": "Total lift cycles, loaded vs. unloaded runtime", "mounting": "Column base",
     "protocol": "RS-485 (Modbus RTU)", "endpoint": "/api/v1/telemetry/reed-switch", "interval": "", "prefix": "RS", "count": 1},
    {"key": "lock_status", "component": "latches", "name": "Limit switches (safety latches)", "model": "Limit switch",
     "measures": "Mechanical safety latches engage at every resting height", "mounting": "On the safety latches",
     "protocol": "RS-485 (Modbus RTU)", "endpoint": "/api/v1/telemetry/lock-status", "interval": "", "prefix": "LK", "count": 2},
]
SENSORS_PER_LIFT = sum(s["count"] for s in SENSOR_TYPES)

# The pilot workshop has two two-post lifts, both on the ground floor.
_INSTALL = ["2019-07-02", "2021-02-25"]


# Lift condition at the end of the loaded history (cycle counter, nut gaps). GF-L01 is the older, busier lift.
# greased_days_ago: last lead-screw greasing before the end of the history (GF-L01 is due: friction rising).
LIFT_IOT = {
    "GF-L01": {"cycles0": 18240, "nut_gap": (2.6, 1.9), "nut_wear_mm_day": (0.0010, 0.0014), "sync_mm": 4.5, "sync_idle_mm": 1.4,
               "ambient_c": 32.4, "greased_days_ago": [38, 82, 123, 166]},
    "GF-L02": {"cycles0": 11870, "nut_gap": (3.6, 3.5), "nut_wear_mm_day": (0.0006, 0.0007), "sync_mm": 2.5, "sync_idle_mm": 0.6,
               "ambient_c": 30.6, "greased_days_ago": [21, 66, 112, 158]},
}

# Lift make / model: one value for both lifts (bought together). Confirm from the nameplate.
LIFT_MAKE = ("ATS ELGi", "Two-post 4.0 t, electro-mechanical, twin motor (screw)")
LIFT_MAKES = [LIFT_MAKE, LIFT_MAKE]


def _build_lifts():
    lifts = []
    n = 0
    for floor, floor_name, count in (("GF", "Ground floor", len(_INSTALL)),):
        for i in range(1, count + 1):
            lid = f"{floor}-L{i:02d}"
            lifts.append({
                "id": lid,
                "floor": floor,
                "floor_name": floor_name,
                "bay": n + 1,
                "name": f"2-Post Lift {lid}",
                "asset_tag": f"PWA-2PL-{n + 1:03d}",
                "serial": f"2PL{_INSTALL[n][2:4]}{_INSTALL[n][5:7]}-{4100 + n * 37}",
                "installed": _INSTALL[n],
                "gateway_id": f"GW-{lid}",
                "amc": "Not covered",
                "cat_id": "lift-2p",
                "make": LIFT_MAKES[n][0],
                "model": LIFT_MAKES[n][1],
                "criticality": "Very important",
                "warranty_end": f"{int(_INSTALL[n][:4]) + 2}{_INSTALL[n][4:]}",
                "notes": "",
                "qty": 1,
                "bay_id": f"B-GF-{n + 1:02d}",
                "purchase_date": _INSTALL[n],
                "purchase_cost": 245000,
            })
            n += 1
    return lifts


LIFTS = _build_lifts()
LIFT_IDS = [l["id"] for l in LIFTS]
LIFT_BY_ID = {l["id"]: l for l in LIFTS}

# Sensors in the kit that are not yet commissioned (device registry state).
NOT_COMMISSIONED = {}

# ---------------------------------------------------------------- workshop equipment (non-IoT, QR-tagged)
EQUIPMENT = [
    {"id": "EQ-01", "name": "3D Wheel Aligner", "category": "Wheel alignment", "cat_id": "align", "group": "Workshop machinery",
     "make": "Manatec", "model": "3D aligner, 4-camera", "serial": "MT3D-21-0847", "asset_tag": "PWA-EQ-001",
     "location": "Alignment bay · Ground floor", "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "Very important"},
    {"id": "EQ-02", "name": "Wheel Balancer", "category": "Wheel balancing", "cat_id": "balance", "group": "Workshop machinery",
     "make": "Manatec", "model": "Digital wheel balancer", "serial": "MTWB-21-4411", "asset_tag": "PWA-EQ-002",
     "location": "Tyre bay · Ground floor", "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "Normal"},
    {"id": "EQ-05", "name": "Exhaust Gas Analyser", "category": "Emission testing (PUC)", "cat_id": "gas", "group": "Workshop machinery",
     "make": "AVL", "model": "DiTEST Gas 1000", "serial": "DG1K-20-55102", "asset_tag": "PWA-EQ-005",
     "location": "PUC bay · Ground floor", "installed": "2020-06-18", "warranty_end": "2021-06-17", "criticality": "Very important"},
    # ---- rest of the workshop machinery (no AMC): planned maintenance is tracked in the platform
    {"id": "EQ-06", "name": "Tyre Changer", "category": "Tyre changer", "cat_id": "tyre", "group": "Workshop machinery",
     "make": "ATS ELGi", "model": "Tyre changer, swing-arm", "serial": "ATC-21-07718", "asset_tag": "PWA-EQ-006",
     "location": "Tyre bay · Ground floor", "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "Normal"},
    {"id": "EQ-07", "name": "Power / Impact Wrench Set", "category": "Power / impact wrench", "cat_id": "wrench",
     "group": "Workshop machinery", "make": "Ingersoll Rand", "model": "1/2\" pneumatic impact wrench", "serial": "IR-20-3391",
     "asset_tag": "PWA-EQ-007", "location": "Tool crib · Ground floor", "installed": "2020-03-02", "warranty_end": "2021-03-01",
     "criticality": "Normal", "qty": 6},
    {"id": "EQ-08", "name": "Nitrogen Tyre Inflator", "category": "Nitrogen tyre inflator", "cat_id": "n2", "group": "Workshop machinery",
     "make": "ATS ELGi", "model": "Nitrogen generator, 4-tyre", "serial": "ATN-22-0612", "asset_tag": "PWA-EQ-008",
     "location": "Tyre bay · Ground floor", "installed": "2025-02-14", "warranty_end": "2027-02-13", "criticality": "Normal"},
    {"id": "EQ-09", "name": "Battery Charger / Tester", "category": "Battery charger / tester", "cat_id": "batt",
     "group": "Workshop machinery", "make": "Exide", "model": "Battery charger 12/24 V", "serial": "EX1224-21-5530",
     "asset_tag": "PWA-EQ-009", "location": "Electrical bay · First floor", "installed": "2021-11-08", "warranty_end": "2022-11-07",
     "criticality": "Normal"},
    {"id": "EQ-12", "name": "Engine Oil Dispensers", "category": "Engine oil dispenser", "cat_id": "oil", "group": "Workshop machinery",
     "make": "Tushaco", "model": "Pneumatic oil pump with meter", "serial": "TU-OD-18-2207", "asset_tag": "PWA-EQ-012",
     "location": "Lube bay · Ground floor", "installed": "2018-10-03", "warranty_end": "2019-10-02", "criticality": "Normal", "qty": 4},
]
for _e in EQUIPMENT:
    _e.setdefault("qty", 1)
    _e.setdefault("notes", "")
    _e.setdefault("source", "seed")

# bay, purchase and master type of each machine; the location shown is the bay
_SEED_BAYS = {"EQ-01": ("B-GF-05", "GF-05"), "EQ-02": ("B-GF-06", "GF-06"), "EQ-05": ("B-GF-04", "GF-04"), "EQ-06": ("B-GF-06", "GF-06"),
              "EQ-07": ("B-GF-03", "GF-03"), "EQ-08": ("B-GF-06", "GF-06"), "EQ-09": ("B-FF-01", "FF-01"), "EQ-12": ("B-GF-01", "GF-01")}
_SEED_COST = {"EQ-01": 520000, "EQ-02": 145000, "EQ-05": 310000, "EQ-06": 120000, "EQ-07": 54000, "EQ-08": 165000, "EQ-09": 38000,
              "EQ-12": 96000}
_TYPE_OF = {"lift-2p": "LIFT-2P", "lift-4p": "LIFT-4P", "lift-sc": "LIFT-SC", "comp": "COMP", "gas": "EGA-4G", "align": "ALIGN",
            "balance": "BAL", "tyre": "TYRE", "n2": "N2", "batt": "BATT", "wrench": "WRENCH", "oil": "OIL"}
for _e in EQUIPMENT:
    _bay = _SEED_BAYS.get(_e["id"])
    if _bay:
        _floor = "First floor" if _bay[1].startswith("FF") else "Ground floor"
        _e.update({"bay_id": _bay[0], "location": f"Bay {_bay[1]} · {_floor}"})
    _e.setdefault("purchase_date", _e.get("installed", ""))
    _e.setdefault("purchase_cost", _SEED_COST.get(_e["id"]))
    _e.setdefault("type_code", _TYPE_OF.get(_e.get("cat_id", ""), ""))
EQUIPMENT_BY_ID = {e["id"]: e for e in EQUIPMENT}

VENDORS = [
    {"id": "V-01", "name": "Precision Garage Equipment Services", "category": "Wheel alignment & balancing equipment",
     "contact": "Arun Prakash", "role": "Service engineer", "phone": "+91 98••• ••201", "escalation": "Rakesh Nair (Service Manager)",
     "city": "Bengaluru", "response_sla_h": 8, "resolution_sla_h": 48, "engagement": "AMC partner"},
    {"id": "V-04", "name": "EmiCal Instruments & Calibration", "category": "Emission analyser calibration (NABL)",
     "contact": "Deepa Rao", "role": "Calibration coordinator", "phone": "+91 80••• ••912", "escalation": "S. Raghavan (Lab Manager)",
     "city": "Bengaluru", "response_sla_h": 24, "resolution_sla_h": 72, "engagement": "Calibration contract"},
    {"id": "V-05", "name": "LiftPro Lift Services", "category": "Vehicle lifts – repairs & spares",
     "contact": "Prakash Gowda", "role": "Lift service engineer", "phone": "+91 96••• ••448", "escalation": "Naveen Kumar (Ops Head)",
     "city": "Bengaluru", "response_sla_h": 6, "resolution_sla_h": 24, "engagement": "On-call (no AMC)"},
]
VENDOR_BY_ID = {v["id"]: v for v in VENDORS}

TECHNICIANS = [
    {"id": "T-01", "name": "Suresh M", "role": "Maintenance technician", "response_sla_h": 1, "resolution_sla_h": 8},
    {"id": "T-02", "name": "Ramesh K", "role": "Workshop electrician", "response_sla_h": 1, "resolution_sla_h": 8},
    {"id": "T-03", "name": "Vinod R", "role": "Supervisor", "response_sla_h": 2, "resolution_sla_h": 24},
    {"id": "T-04", "name": "Anil K", "role": "Works manager", "response_sla_h": 4, "resolution_sla_h": 24},
]
TECH_BY_ID = {t["id"]: t for t in TECHNICIANS}
ESCALATION_TO = "T-04"


def asset_info(asset_id: str):
    if asset_id in LIFT_BY_ID:
        l = LIFT_BY_ID[asset_id]
        return {"id": asset_id, "kind": "lift", "name": f"2-Post Lift {asset_id}",
                "location": l.get("location") or f"{l['floor_name']} · Bay {l['bay']:02d}",
                "asset_tag": l["asset_tag"], "serial": l["serial"], "category": "Vehicle lift", "cat_id": "lift-2p"}
    e = EQUIPMENT_BY_ID.get(asset_id)
    if e:
        return {"id": asset_id, "kind": "equipment", "name": e["name"], "location": e["location"],
                "asset_tag": e["asset_tag"], "serial": e["serial"], "category": e["category"], "cat_id": e.get("cat_id")}
    return None


# ---------------------------------------------------------------- user-maintained register (see backend/planner.py)
# Equipment registered or edited in the dashboard is stored in the database and applied to the structures above
# in place: other modules import EQUIPMENT / EQUIPMENT_BY_ID / LIFT_BY_ID by reference, so never rebind them.
EDITABLE_FIELDS = ("name", "category", "cat_id", "group", "make", "model", "serial", "asset_tag", "location", "installed",
                   "warranty_end", "criticality", "qty", "notes", "bay_id", "purchase_date", "purchase_cost", "type_code")
LIFT_EDITABLE = ("make", "model", "serial", "asset_tag", "location", "installed", "warranty_end", "criticality", "notes",
                 "purchase_date", "purchase_cost")
RETIRE_FIELDS = ("retired", "retired_on", "retired_reason")


def apply_equipment_record(rec: dict) -> None:
    """Apply one stored register record: source 'user' = a newly registered item, 'patch' = edits to a built-in item."""
    data = dict(rec["data"])
    eid = rec["id"]
    if rec["source"] == "user":
        row = EQUIPMENT_BY_ID.get(eid)
        if row is None:
            row = {"id": eid, "source": "user"}
            EQUIPMENT.append(row)
            EQUIPMENT_BY_ID[eid] = row
        row.update(data)
        return
    if eid in LIFT_BY_ID:
        LIFT_BY_ID[eid].update({k: v for k, v in data.items() if k in LIFT_EDITABLE})
    elif eid in EQUIPMENT_BY_ID:
        EQUIPMENT_BY_ID[eid].update({k: v for k, v in data.items() if k in EDITABLE_FIELDS or k in RETIRE_FIELDS})


def assignee_info(aid: str):
    if aid in VENDOR_BY_ID:
        v = VENDOR_BY_ID[aid]
        return {"id": aid, "type": "vendor", "name": v["name"], "detail": v["contact"],
                "response_sla_h": v["response_sla_h"], "resolution_sla_h": v["resolution_sla_h"]}
    if aid in TECH_BY_ID:
        t = TECH_BY_ID[aid]
        return {"id": aid, "type": "in_house", "name": t["name"], "detail": t["role"],
                "response_sla_h": t["response_sla_h"], "resolution_sla_h": t["resolution_sla_h"]}
    return None


def device_id(prefix: str, lift_id: str) -> str:
    return f"{prefix}-{lift_id}"


# ---------------------------------------------------------------- pitch reset: back to the built-in register
import copy as _copy  # noqa: E402

_BASE_EQUIPMENT = _copy.deepcopy(EQUIPMENT)
_BASE_LIFTS = {lid: _copy.deepcopy(l) for lid, l in LIFT_BY_ID.items()}


def reset_registry() -> None:
    """Drop machines registered or edited while testing (in place: other modules hold references to these structures)."""
    EQUIPMENT.clear()
    EQUIPMENT_BY_ID.clear()
    for e in _BASE_EQUIPMENT:
        row = _copy.deepcopy(e)
        EQUIPMENT.append(row)
        EQUIPMENT_BY_ID[row["id"]] = row
    for lid, base in _BASE_LIFTS.items():
        LIFT_BY_ID[lid].clear()
        LIFT_BY_ID[lid].update(_copy.deepcopy(base))
