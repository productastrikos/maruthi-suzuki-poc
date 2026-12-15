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
    "type": "Electro-hydraulic two-post lift (twin cylinder)",
    "capacity_kg": 4000,
    "max_height_mm": 1800,
    "motor_kw": 2.2,
    "supply": "415 V AC, 3-phase, 50 Hz",
    "oil_tank_l": 12,
}

GATEWAY_MODEL = "WittelB WIN-GW-4G+RS485"

# One row per sensor group fitted on every lift. `count` = physical sensors in the group.
SENSOR_TYPES = [
    {
        "key": "energy_meter",
        "name": "Energy meter + split-core CTs",
        "model": "Selec MFM384-C-CE + 3x split-core CT",
        "measures": "Voltage R/Y/B, current, kW, PF, Hz, kWh",
        "protocol": "RS485 Modbus RTU",
        "endpoint": "/api/v1/telemetry/energy-meter",
        "interval": "1 s moving / 5 s idle",
        "prefix": "EM",
        "count": 1,
    },
    {
        "key": "hydraulic_pressure",
        "name": "Hydraulic pressure transmitter",
        "model": "WIKA 0-250 bar, 4-20 mA",
        "measures": "Cylinder pressure (bar)",
        "protocol": "4-20 mA analog",
        "endpoint": "/api/v1/telemetry/hydraulic-pressure",
        "interval": "1 s moving / 5 s idle",
        "prefix": "PT",
        "count": 1,
    },
    {
        "key": "column_height",
        "name": "Column height sensors (L/R)",
        "model": "Ultrasonic range finder, 4-20 mA",
        "measures": "Carriage height per column (mm)",
        "protocol": "4-20 mA analog",
        "endpoint": "/api/v1/telemetry/column-height",
        "interval": "1 s moving / 5 s idle",
        "prefix": "US",
        "count": 2,
    },
    {
        "key": "oil_health",
        "name": "Oil level switch + oil temperature",
        "model": "Filpro magnetic float switch + PT100 RTD",
        "measures": "Tank level OK/LOW, oil temperature",
        "protocol": "Digital input + RTD",
        "endpoint": "/api/v1/telemetry/oil-health",
        "interval": "30 s",
        "prefix": "OIL",
        "count": 2,
    },
    {
        "key": "lock_status",
        "name": "Arm-lock proximity switches (L/R)",
        "model": "Autonics PR18-8DP inductive, PNP",
        "measures": "Mechanical lock engaged per column",
        "protocol": "Digital input",
        "endpoint": "/api/v1/telemetry/lock-status",
        "interval": "On change + 30 s",
        "prefix": "LK",
        "count": 2,
    },
    {
        "key": "phase_monitor",
        "name": "Voltage & phase monitor",
        "model": "Selec 600VPR-310/520-CE",
        "measures": "Under/over-voltage, phase loss, imbalance",
        "protocol": "Relay contact",
        "endpoint": "/api/v1/telemetry/phase-monitor",
        "interval": "15 s + on fault",
        "prefix": "PM",
        "count": 1,
    },
]
SENSORS_PER_LIFT = sum(s["count"] for s in SENSOR_TYPES)

_INSTALL = ["2018-03-14", "2018-03-14", "2019-07-02", "2019-07-02", "2020-11-19", "2017-09-08",
            "2021-02-25", "2021-02-25", "2019-01-17", "2019-01-17", "2022-06-10", "2018-12-04",
            "2020-08-21", "2020-08-21", "2023-03-30", "2017-05-11", "2022-10-06", "2019-09-27"]


def _build_lifts():
    lifts = []
    n = 0
    for floor, floor_name, count in (("GF", "Ground floor", 8), ("FF", "First floor", 10)):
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
                "make": "ELGi",
                "model": "Two-post 4.0 t electro-hydraulic",
                "criticality": "High",
                "warranty_end": f"{int(_INSTALL[n][:4]) + 2}{_INSTALL[n][4:]}",
                "notes": "",
                "qty": 1,
            })
            n += 1
    return lifts


LIFTS = _build_lifts()
LIFT_IDS = [l["id"] for l in LIFTS]
LIFT_BY_ID = {l["id"]: l for l in LIFTS}

# Sensors in the kit that are not yet commissioned (device registry state).
NOT_COMMISSIONED = {
    ("GF-L01", "hydraulic_pressure"): "Not commissioned – adapter for older power pack on order",
    ("FF-L06", "hydraulic_pressure"): "Not commissioned – adapter for older power pack on order",
}

# ---------------------------------------------------------------- workshop equipment (non-IoT, QR-tagged)
EQUIPMENT = [
    {"id": "EQ-01", "name": "3D Wheel Aligner", "category": "Wheel alignment", "cat_id": "align", "group": "Workshop machinery",
     "make": "Hunter Engineering", "model": "Hawkeye Elite", "serial": "HE21-0847-1932", "asset_tag": "PWA-EQ-001",
     "location": "Alignment bay · Ground floor", "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "High"},
    {"id": "EQ-02", "name": "Wheel Balancer", "category": "Wheel balancing", "cat_id": "balance", "group": "Workshop machinery",
     "make": "Hofmann", "model": "geodyna 6800-2", "serial": "GD68-21-04411", "asset_tag": "PWA-EQ-002",
     "location": "Tyre bay · Ground floor", "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "Medium"},
    {"id": "EQ-03", "name": "Screw Air Compressor 11 kW", "category": "Compressed air", "cat_id": "comp", "group": "Workshop machinery",
     "make": "ELGi", "model": "EG 11", "serial": "EG11-2019-38820", "asset_tag": "PWA-EQ-003",
     "location": "Compressor room", "installed": "2019-11-12", "warranty_end": "2021-11-11", "criticality": "Critical"},
    {"id": "EQ-04", "name": "AC Service Station", "category": "AC service", "cat_id": "acm", "group": "Workshop machinery",
     "make": "Bosch", "model": "ACS 652", "serial": "ACS652-22-1187", "asset_tag": "PWA-EQ-004",
     "location": "AC bay · First floor", "installed": "2022-02-10", "warranty_end": "2024-02-09", "criticality": "Medium"},
    {"id": "EQ-05", "name": "Exhaust Gas Analyser", "category": "Emission testing (PUC)", "cat_id": "gas", "group": "Workshop machinery",
     "make": "AVL", "model": "DiTEST Gas 1000", "serial": "DG1K-20-55102", "asset_tag": "PWA-EQ-005",
     "location": "PUC bay · Ground floor", "installed": "2020-06-18", "warranty_end": "2021-06-17", "criticality": "High"},
    # ---- rest of the workshop equipment (no AMC, no IoT yet): planned maintenance is tracked in the platform
    {"id": "EQ-06", "name": "Tyre Changer", "category": "Tyre changer", "cat_id": "tyre", "group": "Workshop machinery",
     "make": "Hofmann", "model": "monty 3300", "serial": "MT33-21-07718", "asset_tag": "PWA-EQ-006",
     "location": "Tyre bay · Ground floor", "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "Medium"},
    {"id": "EQ-07", "name": "Power / Impact Wrench Set", "category": "Power / impact wrench", "cat_id": "wrench",
     "group": "Workshop machinery", "make": "Ingersoll Rand", "model": "2235TiMAX", "serial": "IR2235-20-3391",
     "asset_tag": "PWA-EQ-007", "location": "Tool crib · Ground floor", "installed": "2020-03-02", "warranty_end": "2021-03-01",
     "criticality": "Medium", "qty": 6},
    {"id": "EQ-08", "name": "Nitrogen Tyre Inflator", "category": "Nitrogen tyre inflator", "cat_id": "n2", "group": "Workshop machinery",
     "make": "Nitrofill", "model": "NF-4 Auto", "serial": "NF4-22-0612", "asset_tag": "PWA-EQ-008",
     "location": "Tyre bay · Ground floor", "installed": "2022-04-19", "warranty_end": "2023-04-18", "criticality": "Low"},
    {"id": "EQ-09", "name": "Battery Charger / Tester", "category": "Battery charger / tester", "cat_id": "batt",
     "group": "Workshop machinery", "make": "Electromen", "model": "EM-1224 Smart", "serial": "EM1224-21-5530",
     "asset_tag": "PWA-EQ-009", "location": "Electrical bay · First floor", "installed": "2021-11-08", "warranty_end": "2022-11-07",
     "criticality": "Low"},
    {"id": "EQ-10", "name": "Paint Booth (blower + exhaust)", "category": "Paint booth", "cat_id": "booth", "group": "Paint & body",
     "make": "Spray-Tech", "model": "SB-6000 Cross-draft", "serial": "SB6K-19-0214", "asset_tag": "PWA-EQ-010",
     "location": "Paint shop · First floor", "installed": "2019-05-20", "warranty_end": "2020-05-19", "criticality": "High"},
    {"id": "EQ-11", "name": "Paint Mixing Machine", "category": "Paint mixing machine", "cat_id": "mixer", "group": "Paint & body",
     "make": "Axalta", "model": "Cromax Mixer M-20", "serial": "CMX20-20-8841", "asset_tag": "PWA-EQ-011",
     "location": "Paint shop · First floor", "installed": "2020-09-14", "warranty_end": "2021-09-13", "criticality": "Medium"},
    {"id": "EQ-12", "name": "Engine Oil Dispensers", "category": "Engine oil dispenser", "cat_id": "oil", "group": "Workshop machinery",
     "make": "Raasm", "model": "Semi-automatic bank", "serial": "RS-OD-18-2207", "asset_tag": "PWA-EQ-012",
     "location": "Lube bay · Ground floor", "installed": "2018-10-03", "warranty_end": "2019-10-02", "criticality": "Low", "qty": 4},
    {"id": "EQ-13", "name": "DG Set 125 kVA", "category": "DG set", "cat_id": "dg", "group": "Power & utilities",
     "make": "Mahindra Powerol", "model": "MP-125 Silent", "serial": "MP125-18-40981", "asset_tag": "PWA-EQ-013",
     "location": "DG yard · Outside", "installed": "2018-07-16", "warranty_end": "2020-07-15", "criticality": "Critical"},
    {"id": "EQ-14", "name": "UPS 7.5 kVA", "category": "UPS", "cat_id": "ups", "group": "Power & utilities",
     "make": "Numeric", "model": "Modular 7.5 kVA", "serial": "NU75-20-1176", "asset_tag": "PWA-EQ-014",
     "location": "UPS room · First floor", "installed": "2020-01-22", "warranty_end": "2022-01-21", "criticality": "High"},
    {"id": "EQ-15", "name": "Air Conditioners (11 split + 1 cassette)", "category": "Air conditioner (split / cassette)",
     "cat_id": "hvac", "group": "Power & utilities", "make": "Voltas", "model": "Split 1.5 t / Cassette 2 t", "serial": "per unit",
     "asset_tag": "PWA-EQ-015", "location": "Showroom, offices & lounge", "installed": "2019-04-09", "warranty_end": "2021-04-08",
     "criticality": "Low", "qty": 12},
    {"id": "EQ-16", "name": "Earth Pits", "category": "Earth pit", "cat_id": "earth", "group": "Power & utilities",
     "make": "—", "model": "Chemical earthing", "serial": "per pit", "asset_tag": "PWA-EQ-016",
     "location": "Around the workshop building", "installed": "2018-03-01", "warranty_end": "2018-03-01", "criticality": "High", "qty": 4},
    {"id": "EQ-17", "name": "Motor Pumps", "category": "Water / motor pump", "cat_id": "pump", "group": "Power & utilities",
     "make": "Kirloskar", "model": "Monoblock 2 hp", "serial": "per pump", "asset_tag": "PWA-EQ-017",
     "location": "Pump room · Ground floor", "installed": "2018-03-01", "warranty_end": "2019-02-28", "criticality": "Medium", "qty": 4},
    {"id": "EQ-18", "name": "Effluent Treatment Plant (ETP)", "category": "Effluent treatment plant (ETP)", "cat_id": "etp",
     "group": "Power & utilities", "make": "Ion Exchange", "model": "ETP 10 KLD", "serial": "IE-ETP-18-0093",
     "asset_tag": "PWA-EQ-018", "location": "ETP yard · Outside", "installed": "2018-05-28", "warranty_end": "2019-05-27",
     "criticality": "High"},
]
for _e in EQUIPMENT:
    _e.setdefault("qty", 1)
    _e.setdefault("notes", "")
    _e.setdefault("source", "seed")

EQUIPMENT_BY_ID = {e["id"]: e for e in EQUIPMENT}

VENDORS = [
    {"id": "V-01", "name": "Precision Garage Equipment Services", "category": "Wheel alignment & balancing equipment",
     "contact": "Arun Prakash", "role": "Service engineer", "phone": "+91 98••• ••201", "escalation": "Rakesh Nair (Service Manager)",
     "city": "Bengaluru", "response_sla_h": 8, "resolution_sla_h": 48, "engagement": "AMC partner"},
    {"id": "V-02", "name": "AirTech Compressor Care", "category": "Compressors & air lines",
     "contact": "Manjunath S", "role": "Field technician", "phone": "+91 99••• ••784", "escalation": "Kiran Shetty (Branch Head)",
     "city": "Bengaluru", "response_sla_h": 4, "resolution_sla_h": 24, "engagement": "AMC partner"},
    {"id": "V-03", "name": "CoolServ Auto AC Equipment", "category": "AC service stations",
     "contact": "Imran Pasha", "role": "Service engineer", "phone": "+91 97••• ••356", "escalation": "Farhan Ali (Owner)",
     "city": "Bengaluru", "response_sla_h": 8, "resolution_sla_h": 48, "engagement": "AMC partner"},
    {"id": "V-04", "name": "EmiCal Instruments & Calibration", "category": "Emission analyser calibration (NABL)",
     "contact": "Deepa Rao", "role": "Calibration coordinator", "phone": "+91 80••• ••912", "escalation": "S. Raghavan (Lab Manager)",
     "city": "Bengaluru", "response_sla_h": 24, "resolution_sla_h": 72, "engagement": "Calibration contract"},
    {"id": "V-05", "name": "LiftPro Hydraulics", "category": "Vehicle lifts – service & spares",
     "contact": "Prakash Gowda", "role": "Lift service engineer", "phone": "+91 96••• ••448", "escalation": "Naveen Kumar (Ops Head)",
     "city": "Bengaluru", "response_sla_h": 6, "resolution_sla_h": 24, "engagement": "On-call (no AMC)"},
    {"id": "V-06", "name": "Sri Sai Electricals", "category": "Electrical contractor",
     "contact": "Venkatesh B", "role": "Electrical supervisor", "phone": "+91 94••• ••630", "escalation": "Venkatesh B",
     "city": "Bengaluru", "response_sla_h": 4, "resolution_sla_h": 12, "engagement": "On-call"},
]
VENDOR_BY_ID = {v["id"]: v for v in VENDORS}

TECHNICIANS = [
    {"id": "T-01", "name": "Suresh M", "role": "Maintenance technician", "response_sla_h": 1, "resolution_sla_h": 8},
    {"id": "T-02", "name": "Ramesh K", "role": "Workshop electrician", "response_sla_h": 1, "resolution_sla_h": 8},
    {"id": "T-03", "name": "Vinod R", "role": "Works manager", "response_sla_h": 2, "resolution_sla_h": 24},
]
TECH_BY_ID = {t["id"]: t for t in TECHNICIANS}
ESCALATION_TO = "T-03"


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
                   "warranty_end", "criticality", "qty", "notes")
LIFT_EDITABLE = ("make", "model", "serial", "asset_tag", "location", "installed", "warranty_end", "criticality", "notes")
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
