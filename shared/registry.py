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
    {"id": "EQ-01", "name": "3D Wheel Aligner", "category": "Wheel alignment", "make": "Hunter Engineering",
     "model": "Hawkeye Elite", "serial": "HE21-0847-1932", "asset_tag": "PWA-EQ-001", "location": "Alignment bay · Ground floor",
     "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "High"},
    {"id": "EQ-02", "name": "Wheel Balancer", "category": "Wheel balancing", "make": "Hofmann",
     "model": "geodyna 6800-2", "serial": "GD68-21-04411", "asset_tag": "PWA-EQ-002", "location": "Tyre bay · Ground floor",
     "installed": "2021-08-24", "warranty_end": "2022-08-23", "criticality": "Medium"},
    {"id": "EQ-03", "name": "Screw Air Compressor 11 kW", "category": "Compressed air", "make": "ELGi",
     "model": "EG 11", "serial": "EG11-2019-38820", "asset_tag": "PWA-EQ-003", "location": "Compressor room",
     "installed": "2019-11-12", "warranty_end": "2021-11-11", "criticality": "Critical"},
    {"id": "EQ-04", "name": "AC Service Station", "category": "AC service", "make": "Bosch",
     "model": "ACS 652", "serial": "ACS652-22-1187", "asset_tag": "PWA-EQ-004", "location": "AC bay · First floor",
     "installed": "2022-02-10", "warranty_end": "2024-02-09", "criticality": "Medium"},
    {"id": "EQ-05", "name": "Exhaust Gas Analyser", "category": "Emission testing (PUC)", "make": "AVL",
     "model": "DiTEST Gas 1000", "serial": "DG1K-20-55102", "asset_tag": "PWA-EQ-005", "location": "PUC bay · Ground floor",
     "installed": "2020-06-18", "warranty_end": "2021-06-17", "criticality": "High"},
]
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
        return {"id": asset_id, "kind": "lift", "name": f"2-Post Lift {asset_id}", "location": f"{l['floor_name']} · Bay {l['bay']:02d}",
                "asset_tag": l["asset_tag"], "serial": l["serial"], "category": "Vehicle lift"}
    e = EQUIPMENT_BY_ID.get(asset_id)
    if e:
        return {"id": asset_id, "kind": "equipment", "name": e["name"], "location": e["location"],
                "asset_tag": e["asset_tag"], "serial": e["serial"], "category": e["category"]}
    return None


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
