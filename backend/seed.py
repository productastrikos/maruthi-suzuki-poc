"""Loads the platform's operating history (180 days of lift cycles, breakdown tickets and alerts).

The history ends `backlog_minutes` before now; the gateways upload the rest from their
store-and-forward buffer when they connect.
"""
import json
import random
import time
from datetime import datetime

from shared import physics as ph
from shared.registry import IST, LIFT_IDS, WORK_END_H, WORK_START_H

from .analytics import DAY, compute_baselines, day_start
from .db import DB_PATH, Database
from .planner import export_user_data, import_user_data, seed_plans, seed_samples

RNG_SEED = 20261202


# ----------------------------------------------------------------------------- time helpers
def in_work(ts):
    h = ((ts - day_start(ts)) / 3600)
    return WORK_START_H <= h < WORK_END_H


def back_working(now, minutes):
    """Walk back `minutes` of working time from now (skipping closed hours)."""
    t = now
    d = day_start(t)
    if not in_work(t):
        h = (t - d) / 3600
        t = d + WORK_END_H * 3600 if h >= WORK_END_H else d - DAY + WORK_END_H * 3600
    remaining = minutes * 60
    while True:
        d = day_start(t)
        ws = d + WORK_START_H * 3600
        avail = t - ws
        if avail >= remaining:
            return t - remaining
        remaining -= max(0, avail)
        t = d - DAY + WORK_END_H * 3600


def at(day_offset, hour, minute, now):
    return day_start(now) + day_offset * DAY + hour * 3600 + minute * 60


def fmt_date(ts):
    return datetime.fromtimestamp(ts, IST).strftime("%d %b")


def fmt_time(ts):
    return datetime.fromtimestamp(ts, IST).strftime("%H:%M")


# ----------------------------------------------------------------------------- lift profiles
class Profile:
    def __init__(self, lid, rng):
        self.lid = lid
        tr = ph.lift_traits(lid)
        self.speed_k = tr["speed_k"]
        self.energy_k = tr["energy_k"]
        self.gap0 = tr["gap0"]
        self.busy = tr["busy"]        # gap multiplier: lower = busier bay

    def speed_factor(self, t):
        return 1.0

    def energy_factor(self, t):
        return 1.0

    def gap(self, t):
        return self.gap0


class SealWear(Profile):          # FF-L07: internal seal bypass -> slow and uneven rise, then failure
    def __init__(self, lid, rng, fail_ts):
        super().__init__(lid, rng)
        self.fail = fail_ts
        self.start = fail_ts - 24 * DAY
        self.gap0 = 6.0

    def x(self, t):
        return min(1.0, max(0.0, (t - self.start) / (self.fail - self.start)))

    def speed_factor(self, t):
        return 1.0 - 0.275 * self.x(t) ** 0.6

    def energy_factor(self, t):
        return 1.0 + 0.06 * self.x(t)

    def gap(self, t):
        return 6.0 + 25.0 * self.x(t) ** 0.8


class PumpWear(Profile):          # FF-L02: pump wear -> more energy per cycle
    def __init__(self, lid, rng, now):
        super().__init__(lid, rng)
        self.start = now - 45 * DAY
        self.now = now

    def x(self, t):
        return min(1.0, max(0.0, (t - self.start) / (self.now - self.start)))

    def energy_factor(self, t):
        return 1.0 + 0.18 * self.x(t) ** 1.2

    def speed_factor(self, t):
        return 1.0 - 0.05 * self.x(t)


class GapDrift(Profile):          # GF-L06: carriage slider wear -> gap creeping up
    def __init__(self, lid, rng, now):
        super().__init__(lid, rng)
        self.gap0 = 5.0
        self.start = now - 30 * DAY
        self.now = now

    def gap(self, t):
        x = min(1.0, max(0.0, (t - self.start) / (self.now - self.start)))
        return 5.0 + 10.0 * x


def gap_multiplier(hour, sunday):
    if hour < 10:
        m = 0.9
    elif hour < 13:
        m = 1.0
    elif hour < 14:
        m = 1.9
    elif hour < 17.5:
        m = 1.0
    else:
        m = 1.5
    return m * (2.1 if sunday else 1.0)



from shared.registry import VENDOR_BY_ID, assignee_info  # noqa: E402

# ----------------------------------------------------------------------------- lift breakdown history
# lift, days ago, hh, mm, hours to fix, category, title, root cause, action, assignee, source, parts, cost (INR)
HISTORY = [
    ("GF-L02", 168, 11, 5, 26, "Hydraulic", "Hydraulic hose burst at power-pack outlet",
     "High-pressure hose aged and cracked at the crimp; sudden oil loss while lifting.",
     "Hose assembly replaced, 6 L oil topped up, load-tested at 2 t.", "V-05", "QR scan",
     ["HP hose assembly 1/4\" x 1.2 m", "Hydraulic oil ISO VG 32 – 6 L"], 4350),
    ("FF-L05", 151, 15, 40, 9, "Electrical", "Lift not responding to UP command",
     "Motor contactor coil burnt; contacts pitted.", "Contactor replaced (32 A, 3-pole).", "T-02", "QR scan",
     ["Contactor 32 A 3-pole, 230 V coil"], 1450),
    ("GF-L07", 139, 9, 50, 31, "Safety system", "Left lock release cable snapped",
     "Lock release cable frayed at the pulley and snapped; left carriage could not be released.",
     "Release cable and pulley bush replaced; both locks adjusted.", "V-05", "QR scan",
     ["Lock release cable", "Pulley bush"], 2700),
    ("FF-L09", 122, 12, 15, 6, "Controls", "Top limit switch fault – motor not cutting off",
     "Limit switch roller lever bent; motor kept running at full height.", "Limit switch replaced.",
     "T-02", "QR scan", ["Limit switch, roller lever"], 650),
    ("GF-L01", 109, 10, 30, 18, "Hydraulic", "Slow rise under load – relief valve stuck",
     "Pressure relief valve partly open due to contamination.", "Relief valve cleaned and reset, oil filtered.",
     "V-05", "QR scan", [], 1500),
    ("FF-L03", 97, 14, 20, 44, "Mechanical", "Carriage jamming on right column",
     "Carriage slider pads worn through; carriage binding in column. Spares took 2 days.",
     "Slider pads replaced on both carriages, columns greased.", "V-05", "QR scan",
     ["Slider pad set (2 carriages)"], 7900),
    ("GF-L04", 88, 16, 5, 7, "Power supply", "Motor overload trip – single phasing",
     "Y-phase fuse blown at sub-DB; motor ran on two phases and tripped.", "Fuse replaced; DB terminals tightened.",
     "T-02", "Auto (IoT)", ["HRC fuse 16 A"], 120),
    ("FF-L07", 79, 11, 45, 12, "Hydraulic", "Oil seepage at cylinder fitting",
     "Loose banjo fitting on right cylinder inlet.", "Fitting re-sealed with new copper washers.",
     "T-01", "Auto (IoT)", ["Copper washer set"], 80),
    ("FF-L01", 64, 10, 10, 22, "Mechanical", "Front-left arm restraint not holding",
     "Arm restraint gear teeth broken; arm swinging under load.", "Arm restraint gear set replaced.",
     "V-05", "QR scan", ["Arm restraint gear set"], 5400),
    ("GF-L08", 52, 17, 30, 5, "Controls", "UP push button failure", "Push button contact block failed.",
     "Push button replaced.", "T-02", "QR scan", ["Push button, NO contact block"], 350),
    ("FF-L06", 41, 9, 35, 27, "Hydraulic", "Pump noisy, then no lift",
     "Pump-motor coupling worn; pump not driven under load.", "Coupling and spider replaced.",
     "V-05", "Auto (IoT)", ["Pump coupling with spider"], 3700),
    ("GF-L03", 33, 15, 10, 4, "Power supply", "Supply MCB tripping – low voltage on R phase",
     "R-phase voltage dips during peak load in the workshop; MCB tripping on motor start.",
     "MCB replaced; DB load balancing recommended (pending).", "T-02", "Auto (IoT)", ["MCB 20 A TP"], 780),
    ("FF-L10", 24, 12, 40, 11, "Hydraulic", "Pump cavitation – oil contaminated",
     "Water-contaminated oil causing pump cavitation and jerky rise.", "Oil drained and replaced (12 L), suction strainer cleaned.",
     "T-01", "Auto (IoT)", ["Hydraulic oil ISO VG 32 – 12 L"], 2100),
    ("GF-L06", 15, 14, 25, 8, "Hydraulic", "Lift not lowering – lowering valve coil burnt",
     "Lowering solenoid valve coil open circuit.", "Solenoid coil replaced.", "T-02", "Auto (IoT)",
     ["Solenoid coil 24 V DC"], 1650),
    ("FF-L08", 8, 11, 20, 6, "Safety system", "Lock release lever jammed",
     "Lock release lever pivot seized (no lubrication).", "Pivot freed and lubricated; lock action checked on both columns.",
     "T-01", "Auto (IoT)", [], 0),
]

# time to first action on site, hours (in-house is quick, the lift vendor slower)
RESPONSE_H = {"T-01": (0.3, 0.9), "T-02": (0.3, 0.95), "V-05": (2.5, 5.5)}

# Equipment contracts: asset, vendor, kind, coverage, visits/yr, periods [(id, start day, end day, value, renewed-on day)],
# status of the current contract, note
CONTRACTS = [
    ("EQ-01", "V-01", "AMC", "Comprehensive – labour, PM visits and spares (excl. camera modules)", 4,
     [("AMC-PGE-2024-058", -1029, -664, 34500, -658), ("AMC-PGE-2025-074", -664, -299, 36000, -313),
      ("AMC-PGE-2026-114", -299, 66, 38000, None)], "active", None),
    ("EQ-02", "V-01", "AMC", "Non-comprehensive – labour and 2 PM visits; spares chargeable", 2,
     [("AMC-PGE-2024-071", -976, -611, 12000, -618), ("AMC-PGE-2025-096", -611, -246, 13000, -252),
      ("AMC-PGE-2026-131", -246, 119, 14000, None)], "active", None),
    ("EQ-03", "V-02", "AMC", "Comprehensive – labour, 4 PM visits, oil, filters and separator", 4,
     [("AMC-ATC-2023-164", -1072, -707, 37000, -715), ("AMC-ATC-2024-187", -707, -342, 39500, -350),
      ("AMC-ATC-2025-219", -342, 23, 42000, None)], "active",
     "Renewal quote received ₹45,500 (+8.3%) – awaiting PO approval"),
    ("EQ-04", "V-03", "AMC", "Labour and 2 PM visits; gas, oil and spares chargeable", 2,
     [("AMC-CSA-2024-022", -1021, -656, 14000, -662), ("AMC-CSA-2025-031", -656, -291, 15000, -285),
      ("AMC-CSA-2026-047", -285, 74, 16500, None)], "active", None),
    ("EQ-05", "V-04", "Calibration", "Annual NABL-traceable calibration + 1 check visit", 2,
     [("CAL-EMI-2023-061", -1110, -745, 8500, -751), ("CAL-EMI-2024-077", -745, -380, 9000, -392),
      ("CAL-EMI-2025-088", -380, -15, 9500, None)], "lapsed", "Calibration expired – analyser not to be used for PUC"),
]
PM_TEXT = {
    "EQ-01": "Quarterly PM – cameras and targets cleaned, turntables greased, field calibration verified (OK)",
    "EQ-02": "Half-yearly PM – shaft and flange cleaned, self-calibration with test weight (OK)",
    "EQ-03": "Quarterly PM – oil and oil filter changed at {h:,} run hours, air filter cleaned, drain valves checked",
    "EQ-04": "PM – vacuum pump oil changed, scale calibrated, hose leak test (OK)",
    "EQ-05": "Annual calibration with NABL-traceable span gas – certificate {c} issued",
}


def seed(now=None, backlog_minutes=20, verbose=True):
    now = now or time.time()
    carried = export_user_data(DB_PATH)       # equipment, plans and completed services users created stay across re-seeds
    for suffix in ("", "-wal", "-shm"):
        p = DB_PATH.with_name(DB_PATH.name + suffix)
        if p.exists():
            p.unlink()
    db = Database()
    cutoff = now - backlog_minutes * 60
    D0 = day_start(now)

    def d(offset, hh=0, mm=0):
        return D0 + offset * DAY + hh * 3600 + mm * 60

    fail_l07 = back_working(now, 160)
    fail_l03 = back_working(now, 65)
    offline_l09 = back_working(now, 215)                      # FF-L09 gateway stopped reporting
    gf02_fault = at(-4, 10, 20, now)                          # GF-L02 right column height sensor out of range
    gf04_gap = (at(-38, 13, 40, now), at(-36, 11, 15, now))   # GF-L04 gateway power adapter failure (no data)
    no_pressure = {"GF-L01", "FF-L06"}                        # pressure transmitters not commissioned

    profiles = {}
    for lid in LIFT_IDS:
        r = random.Random(f"{RNG_SEED}-{lid}")
        if lid == "FF-L07":
            profiles[lid] = SealWear(lid, r, fail_l07)
        elif lid == "FF-L02":
            profiles[lid] = PumpWear(lid, r, now)
        elif lid == "GF-L06":
            profiles[lid] = GapDrift(lid, r, now)
        else:
            profiles[lid] = Profile(lid, r)

    # ---- windows with no recorded lift cycles (breakdowns and data gaps)
    windows = {lid: [] for lid in LIFT_IDS}
    for h in HISTORY:
        o = at(-h[1], h[2], h[3], now)
        windows[h[0]].append((o - 600, o + h[4] * 3600))
    windows["FF-L07"].append((fail_l07 - 300, now + DAY))
    windows["GF-L03"].append((fail_l03 - 300, now + DAY))
    windows["FF-L09"].append((offline_l09, now + DAY))
    windows["GF-L04"].append(gf04_gap)

    # ---- lift cycles
    lock_skips_l05 = [at(-27, 11, 12, now), at(-16, 16, 40, now), at(-4, 10, 5, now)]
    rows = []
    for lid in LIFT_IDS:
        P = profiles[lid]
        r = random.Random(f"{RNG_SEED}-cycles-{lid}")
        for k in range(180, -1, -1):
            d0 = D0 - k * DAY
            sunday = datetime.fromtimestamp(d0 + 43200, IST).weekday() == 6
            t = d0 + WORK_START_H * 3600 + r.uniform(2, 22) * 60
            end_of_day = d0 + WORK_END_H * 3600
            while t < end_of_day - 20 * 60:
                vname, w = ph.pick_vehicle(r)
                job, dur_min, work_h = ph.pick_job(r)
                dur = dur_min * 60
                if t + dur > end_of_day + 15 * 60:
                    dur = max(12 * 60, end_of_day + 15 * 60 - t)
                sf = P.speed_factor(t)
                ef = P.energy_factor(t)
                speed = ph.RISE_SPEED_MMS * P.speed_k * sf * r.gauss(1, 0.015)
                raise_s = work_h / speed + 1.2
                motor_s = raise_s + 2 * r.uniform(1.0, 1.6)
                max_h = work_h
                if r.random() < 0.3 and work_h < 1500:
                    adj = r.uniform(150, 300)
                    motor_s += adj / speed + 1.0 + r.uniform(1.0, 1.6)
                    max_h += adj
                p_raise = ph.raise_pressure(w) * r.gauss(1, 0.02)
                i = ph.run_current(p_raise, P.energy_k * ef) * r.gauss(1, 0.01)
                kw_ = ph.kw(ph.V_NOMINAL * r.gauss(1, 0.006), i, ph.power_factor(p_raise))
                energy = kw_ * (motor_s + 1.5) / 3600
                lower_s = max_h / ph.LOWER_SPEED_MMS + 6
                start = t
                end = t + raise_s + dur + lower_s
                gap = abs(r.gauss(P.gap(t), 1.6))
                if lid == "GF-L02" and start >= gf02_fault:
                    gap = None
                blocked = any(o <= end and start <= c for (o, c) in windows[lid])
                if end > cutoff:
                    break
                if not blocked:
                    lock_ok = 1
                    if lid == "GF-L05" and any(abs(start - s) < 50 * 60 for s in lock_skips_l05):
                        lock_ok = 0
                    pr = None if lid in no_pressure else p_raise
                    rows.append((lid, start, end, raise_s, speed, ph.FULL_STROKE_MM / speed, max_h, motor_s,
                                 energy, i * r.uniform(2.0, 2.5), pr, ph.load_from_pressure(pr) if pr else None,
                                 lock_ok, gap))
                t = end + r.uniform(10, 38) * 60 * gap_multiplier((end - d0) / 3600, sunday) * P.busy
    db.many("INSERT INTO sessions(lift_id, start_ts, end_ts, raise_s, rise_speed_mms, full_rise_s, max_height_mm, "
            "motor_run_s, energy_kwh, peak_current_a, raise_pressure_bar, est_load_kg, lock_engaged, column_gap_mm) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)

    baselines = compute_baselines(db, now)

    # ================================================================ tickets
    tickets, events, service = [], [], []

    def add_ticket(**kw):
        t = {"closed_at": None, "description": None, "root_cause": None, "evidence": [], "action_taken": None,
             "parts": [], "cost": None, "reported_by": None, "first_warning_at": None, "responded_at": None,
             "resolved_at": None, "escalated_at": None, "_events": []}
        t.update(kw)
        tickets.append(t)
        return t

    def name(aid):
        a = assignee_info(aid)
        return f"{a['name']} ({a['detail']})"

    def vendor_notify(evs, t, who, o, resp, r):
        v = VENDOR_BY_ID[who]
        evs.append((o + r.uniform(13, 16) * 60, "notified", f"WhatsApp and email sent to {v['contact']} ({v['name']})", "System"))
        if resp and resp - o > v["response_sla_h"] * 3600:
            t["escalated_at"] = o + v["response_sla_h"] * 3600
            evs.append((t["escalated_at"], "escalated", f"Response SLA ({v['response_sla_h']} h) breached – escalated to "
                        f"{v['escalation']}", "System"))

    # ---- historical lift breakdowns
    for (lid, days, hh, mm, fix_h, cat, title, rc, act, who, src, parts, cost) in HISTORY:
        r = random.Random(f"tkt-{lid}-{days}")
        o = at(-days, hh, mm, now)
        lo, hi = RESPONSE_H[who]
        resp = o + r.uniform(lo, hi) * 3600
        if lid == "FF-L03":
            resp = o + 9.4 * 3600     # vendor came next morning: response SLA breach
        res = o + fix_h * 3600
        t = add_ticket(asset_id=lid, asset_kind="lift", opened_at=o, status="closed", source=src,
                       priority="P1", impact="down", category=cat, title=title, root_cause=rc, action_taken=act,
                       parts=parts, cost=cost, assignee_id=who, responded_at=resp, resolved_at=res,
                       closed_at=res + r.uniform(0.4, 2.5) * 3600,
                       reported_by="Bay technician" if src == "QR scan" else "S!aP IoT rule")
        evs = [(o, "opened", "Breakdown reported via QR tag scan by bay technician" if src == "QR scan"
                else "Auto-raised from lift sensor alert", None),
               (o + r.uniform(4, 12) * 60, "assigned", f"Assigned to {name(who)}", "Service manager")]
        if who.startswith("V-"):
            vendor_notify(evs, t, who, o, resp, r)
        evs.append((resp, "in_progress", "Technician on site – diagnosis started", None))
        if fix_h >= 20:
            evs.append((resp + 2 * 3600, "waiting_parts", f"Waiting for parts: {', '.join(parts) or 'spares'}", None))
            evs.append((res - 3 * 3600, "in_progress", "Parts received – repair in progress", None))
        evs.append((res, "resolved", f"Resolved – {act}", None))
        evs.append((t["closed_at"], "closed", "Closed after load test by works manager – lift back in service", "Vinod R"))
        t["_events"] = evs

    # ---- historical gateway outage on GF-L04 (data gap, lift kept working)
    o = gf04_gap[0] + 240
    t = add_ticket(asset_id="GF-L04", asset_kind="lift", opened_at=o, status="closed", source="Auto (IoT)",
                   priority="P3", impact="running", category="IoT device", title="Gateway GW-GF-L04 not reporting",
                   root_cause="Gateway 12 V power adapter failed after a voltage surge.",
                   action_taken="Power adapter replaced. Readings during the outage were lost (buffer is RAM-backed).",
                   parts=["12 V 2 A DIN-rail power supply"], cost=950, assignee_id="T-02",
                   responded_at=o + 20.5 * 3600, resolved_at=gf04_gap[1], closed_at=gf04_gap[1] + 1800,
                   escalated_at=o + 3600, reported_by="S!aP device health")
    t["_events"] = [(o, "opened", "Auto-raised: no packets from GW-GF-L04 for 4 min", None),
                    (o + 60, "assigned", f"Assigned to {name('T-02')}", "System"),
                    (o + 3600, "escalated", "Response SLA (1 h) breached – escalated to Vinod R (Works manager)", "System"),
                    (o + 20.5 * 3600, "in_progress", "Gateway found without power – adapter dead", None),
                    (gf04_gap[1], "resolved", "Power adapter replaced – data flowing again", None),
                    (gf04_gap[1] + 1800, "closed", "Closed – about 46 h of lift data not recorded", "Vinod R")]

    # ---- open lift tickets
    t7 = add_ticket(asset_id="FF-L07", asset_kind="lift", opened_at=fail_l07, status="waiting_parts", source="Auto (IoT)",
                    priority="P1", impact="down", category="Hydraulic", title="Hydraulic seal failure – lift isolated",
                    root_cause="Internal seal wear on the right cylinder: oil bypass slowed and unbalanced the rise, "
                               "then external seepage dropped the tank below minimum.",
                    assignee_id="V-05", responded_at=fail_l07 + 1.6 * 3600, reported_by="S!aP IoT rule",
                    parts=["Cylinder seal kit (OEM)", "Hydraulic oil ISO VG 32 – 4 L"])
    t7["_events"] = [(fail_l07, "opened", "Auto-raised: lift stopped mid-rise, oil level LOW, column gap 31 mm", None),
                     (fail_l07 + 180, "assigned", f"Assigned to {name('V-05')}", "Service manager"),
                     (fail_l07 + 200, "notified", "WhatsApp and email sent to Prakash Gowda (LiftPro Hydraulics)", "System"),
                     (fail_l07 + 1.6 * 3600, "in_progress", "Prakash Gowda on site – right cylinder gland seeping, seal worn", None),
                     (fail_l07 + 2.3 * 3600, "waiting_parts", "Seal kit ordered from OEM – ETA 2 working days", "Prakash Gowda")]
    t3 = add_ticket(asset_id="GF-L03", asset_kind="lift", opened_at=fail_l03, status="in_progress", source="Auto (IoT)",
                    priority="P1", impact="down", category="Power supply", title="Motor thermal trip – R-phase under-voltage",
                    root_cause="Sustained R-phase under-voltage made the pump motor draw excess current until the "
                               "thermal overload tripped mid-lift.",
                    assignee_id="T-02", responded_at=fail_l03 + 22 * 60, reported_by="S!aP IoT rule",
                    first_warning_at=at(-6, 12, 10, now))
    t3["_events"] = [(fail_l03, "opened", "Auto-raised: motor stopped at 640 mm, phase monitor tripped (under-voltage)", None),
                     (fail_l03 + 90, "assigned", f"Assigned to {name('T-02')}", "System"),
                     (fail_l03 + 22 * 60, "in_progress", "Ramesh K on site – overload reset, R-phase 186–196 V at sub-DB", None),
                     (fail_l03 + 40 * 60, "comment", "Lift kept isolated until supply is corrected. Asked Sri Sai Electricals "
                                                    "to rebalance DB-2 (same issue 33 days ago).", "Ramesh K")]
    t9 = add_ticket(asset_id="FF-L09", asset_kind="lift", opened_at=offline_l09 + 180, status="assigned", source="Auto (IoT)",
                    priority="P3", impact="running", category="IoT device", title="Gateway GW-FF-L09 not reporting",
                    description="No packets from any FF-L09 sensor. Lift is in use; its status is unknown on the dashboard.",
                    assignee_id="T-02", reported_by="S!aP device health")
    t9["_events"] = [(offline_l09 + 180, "opened", "Auto-raised: no packets from GW-FF-L09 for 3 min", None),
                     (offline_l09 + 240, "assigned", f"Assigned to {name('T-02')}", "System")]

    # ================================================================ equipment: contracts, PM history, tickets
    contracts, reminders = [], []
    for (aid, vid, kind, cov, visits, periods, cur_status, notes) in CONTRACTS:
        for k, (cid, s_off, e_off, val, ren) in enumerate(periods):
            last = k == len(periods) - 1
            contracts.append([cid, aid, vid, kind, cov, d(s_off), d(e_off, 23, 59), val, visits,
                              cur_status if last else "renewed", d(ren, 11, 30) if ren is not None else None,
                              notes if last else None])
            for v in range(visits):
                if aid == "EQ-05":      # certificate issued at the start of the contract, check visit mid-year
                    ts = d(s_off + (1 if v == 0 else 182), 11, 0)
                else:
                    ts = d(s_off + int((v + 0.5) * 365 / visits), 10 + v % 3, 15)
                if ts > now - DAY:
                    continue
                if aid == "EQ-05":
                    kind_v = "Calibration" if v == 0 else "PM visit"
                    text = (PM_TEXT[aid].format(c=f"CAL/{cid[-3:]}/{datetime.fromtimestamp(ts, IST):%y%m}") if v == 0
                            else "Check visit – leak test, HC residue and zero check (OK)")
                elif aid == "EQ-03":
                    kind_v = "PM visit"
                    text = PM_TEXT[aid].format(h=21400 + int((ts - d(-1100)) / DAY * 9.1))
                else:
                    kind_v, text = "PM visit", PM_TEXT[aid]
                service.append([aid, ts, kind_v, vid, text, 0, None, cid])
        cid, e_off = periods[-1][0], periods[-1][2]
        for stage in (90, 60, 30):
            ts = d(e_off - stage, 9, 30)
            if ts <= now:
                reminders.append([cid, f"{stage}-day", ts, "Email + WhatsApp", "Vinod R (Works manager), Service manager"])
        if e_off < 0:
            reminders.append([cid, "Expired", d(e_off + 1, 9, 30), "Email + WhatsApp", "Vinod R (Works manager), Service manager"])
            reminders.append([cid, "Escalation", d(e_off + 8, 9, 30), "Email", "Workshop GM"])

    EQT = [
        # asset, opened, hours to fix (None = open), status, prio, impact, category, title, description,
        # root cause, action, assignee, response h, parts, cost
        ("EQ-03", at(-71, 10, 15, now), 26, "closed", "P1", "down", "Mechanical", "Compressor tripping on high discharge temperature",
         "Compressor stops after 20–30 min; display shows high discharge temperature. Air tools unusable in all bays.",
         "Oil cooler fins clogged with dust; oil level low.", "Oil cooler cleaned, oil topped up, cooling fan checked.",
         "V-02", 3.1, ["Compressor oil – 2 L (covered under AMC)"], 0),
        ("EQ-01", at(-118, 16, 5, now), 3, "closed", "P3", "limited", "Mechanical", "Turntable plate jammed",
         "Left front turntable not floating.", "Grit inside the turntable bearing plate.", "Turntable cleaned and greased.",
         "T-01", 0.5, [], 0),
        ("EQ-01", at(-46, 11, 30, now), 30, "closed", "P2", "down", "Calibration", "Camera not detecting rear targets",
         "Alignment cannot start – rear targets not found.", "Camera lens contamination and calibration drift.",
         "Cameras cleaned, field calibration performed and verified with a reference vehicle.", "V-01", 6.5, [], 0),
        ("EQ-04", at(-25, 10, 50, now), 52, "closed", "P2", "down", "Mechanical", "Vacuum pump not reaching target vacuum",
         "Vacuum test fails at 4 mbar; AC jobs moved to the backup station.", "Vacuum pump oil contaminated, shaft seal worn.",
         "Vacuum pump oil and seal kit replaced; vacuum test OK at 0.5 mbar.", "V-03", 7.2,
         ["Vacuum pump seal kit", "Vacuum pump oil 0.5 L"], 3850),
        ("EQ-02", at(-12, 12, 40, now), 9, "closed", "P3", "limited", "Calibration", "Inconsistent balance readings",
         "Repeated spins show different imbalance on the same wheel.", "Dirt on shaft flange; calibration drift.",
         "Shaft flange cleaned, recalibrated with test weight.", "V-01", 5.0, [], 0),
        ("EQ-03", at(-1, 15, 10, now), None, "waiting_parts", "P2", "limited", "Mechanical", "Auto-drain valve stuck – water in air line",
         "Water at tyre inflators and air guns; auto-drain on the receiver not discharging.", None, None,
         "V-02", 2.5, ["Zero-loss auto-drain valve"], None),
        ("EQ-05", d(-14, 9, 0), None, "assigned", "P2", "down", "Calibration", "Calibration overdue – analyser not to be used for PUC",
         "Annual calibration certificate expired. PUC certificates cannot be issued until recalibrated.", None, None,
         "V-04", 20.0, [], None),
    ]
    for (aid, o, fix_h, status, prio, impact, cat, title, desc, rc, act, who, resp_h, parts, cost) in EQT:
        r = random.Random(f"eqt-{aid}-{int(o)}")
        resp = o + resp_h * 3600
        res = o + fix_h * 3600 if fix_h else None
        t = add_ticket(asset_id=aid, asset_kind="equipment", opened_at=o, status=status,
                       source="AMC tracker" if aid == "EQ-05" else "QR scan",
                       priority=prio, impact=impact, category=cat, title=title, description=desc, root_cause=rc,
                       action_taken=act, parts=parts, cost=cost, assignee_id=who, responded_at=resp, resolved_at=res,
                       closed_at=(res + r.uniform(0.5, 2) * 3600) if res else None,
                       reported_by="AMC tracker" if aid == "EQ-05" else r.choice(["Bay technician", "Service advisor", "Suresh M"]))
        evs = [(o, "opened", "Auto-raised by AMC tracker: calibration certificate expired" if aid == "EQ-05"
                else f"Breakdown reported via QR tag scan – {desc}", None)]
        if aid == "EQ-02":
            evs.append((o + 6 * 60, "assigned", f"Assigned to {name('T-01')}", "Service manager"))
            evs.append((o + 50 * 60, "comment", "Suresh M: cleaned and recalibrated – readings still inconsistent.", "Suresh M"))
            evs.append((o + 55 * 60, "assigned", f"Re-assigned from Suresh M to {name(who)}", "Service manager"))
        else:
            evs.append((o + r.uniform(3, 12) * 60, "assigned", f"Assigned to {name(who)}", "Service manager"))
        if who.startswith("V-"):
            vendor_notify(evs, t, who, o, resp, r)
        if aid == "EQ-05":
            evs.append((resp, "comment", f"EmiCal confirmed calibration visit on {fmt_date(d(2))} (span gas lot awaited)", "Deepa Rao"))
            evs.append((o + 5 * DAY, "escalated", "Resolution SLA (72 h) breached – escalated to S. Raghavan (Lab Manager)", "System"))
            t["escalated_at"] = o + 5 * DAY
        elif aid == "EQ-03" and status == "waiting_parts":
            evs.append((resp, "in_progress", "Manjunath S on site – drain valve solenoid stuck, internal diaphragm torn", None))
            evs.append((resp + 1800, "waiting_parts", "Zero-loss drain valve not in stock – ETA next day", "Manjunath S"))
            evs.append((resp + 2400, "comment", "Interim: receiver drained manually every 2 h by Suresh M", "Vinod R"))
        else:
            evs.append((resp, "in_progress", "On site – diagnosis started", None))
            if fix_h and fix_h > 24:
                evs.append((resp + 2 * 3600, "waiting_parts", f"Waiting for parts: {', '.join(parts) or 'spares'}", None))
        if res:
            evs.append((res, "resolved", f"Resolved – {act}", None))
            evs.append((t["closed_at"], "closed", "Closed after functional check by works manager", "Vinod R"))
        t["_events"] = evs

    # ---- ticket ids, events, service-log entries for repairs
    tickets.sort(key=lambda t: t["opened_at"])
    for n, t in enumerate(tickets):
        t["id"] = f"BD-2026-{412 + n:04d}"
        for (ts, kind, text, actor) in t["_events"]:
            events.append([t["id"], ts, kind, text, actor])
        if t["resolved_at"]:
            service.append([t["asset_id"], t["resolved_at"], "Breakdown repair",
                            t["assignee_id"] if t["assignee_id"].startswith("V-") else None,
                            f"{t['title']} – {t['action_taken']}", t["cost"], t["id"], None])

    # ================================================================ alerts
    alerts = []

    def alert(lid, ts, sev, type_, title, detail, status, source="IoT rule", ticket=None, cleared=None):
        alerts.append([lid, ts, sev, type_, source, title, detail, status, ticket, cleared])

    P7 = profiles["FF-L07"]
    b7 = baselines["FF-L07"]["full_rise_s"]
    w1 = day_start(fail_l07 - 12 * DAY) + 11 * 3600 + 20 * 60
    rise_w1 = b7 / P7.speed_factor(w1)
    w2 = day_start(fail_l07 - 5 * DAY) + 15 * 3600 + 5 * 60
    rise_fail = b7 / P7.speed_factor(fail_l07)
    t7["first_warning_at"] = w1
    t7["evidence"] = [
        f"Full-stroke rise time {b7:.0f} s → {rise_fail:.0f} s over 24 days (+{(rise_fail / b7 - 1) * 100:.0f}%)",
        f"Left/right column gap grew from 6 mm to {P7.gap(fail_l07):.0f} mm",
        f"First early warning on {fmt_date(w1)} – {round((fail_l07 - w1) / DAY)} days before failure (acknowledged, no action)",
        f"Lift stopped at 1,120 mm at {fmt_time(fail_l07)} and crept down 38 mm in 10 min on hydraulics",
        "Oil level switch LOW – external seepage at right cylinder gland",
    ]
    t3["evidence"] = [
        "R/Y/B voltage 182/237/235 V at failure (R-phase 23% low)",
        "Motor phase current R = 6.9 A vs 3.4 A normal for the vehicle load",
        "Motor stopped at 640 mm while raising (est. load 1,180 kg); vehicle lowered manually",
        f"3 R-phase dips recorded in the last 7 days (first on {fmt_date(at(-6, 12, 10, now))})",
        "Similar MCB trip on this lift 33 days ago – DB load balancing still pending",
    ]
    alert("FF-L07", w1, "warning", "SLOW_RISE", f"Rise time up {(rise_w1 / b7 - 1) * 100:.0f}% vs baseline",
          f"Full-stroke rise {rise_w1:.1f} s against {b7:.1f} s baseline. Typical of pump wear or internal seal bypass.",
          "acknowledged", "AI baseline")
    alert("FF-L07", w2, "warning", "UNEVEN_RISE", f"Columns rising unevenly ({P7.gap(w2):.0f} mm gap)",
          f"Left/right carriage height gap above 25 mm in 4 of last 5 lifts (baseline {baselines['FF-L07']['column_gap_mm']:.0f} mm).",
          "acknowledged", "AI baseline")
    alert("FF-L07", fail_l07 - 240, "critical", "OIL_LOW", "Hydraulic oil below minimum level",
          "Float switch in the power-pack tank reports LOW. Check for leaks before topping up.", "open", ticket=t7["id"])
    for dd, hh, mm, v in ((6, 12, 10, 201), (3, 16, 45, 199), (1, 11, 30, 197)):
        ts = at(-dd, hh, mm, now)
        alert("GF-L03", ts, "info", "VOLTAGE_DIP", f"R-phase dip to {v} V for 4 min",
              f"R/Y/B = {v}/236/235 V during workshop peak load. Recovered without trip.", "resolved", cleared=ts + 240)
    alert("GF-L03", fail_l03 - 9 * 60, "warning", "UNDER_VOLTAGE", "R-phase under-voltage (182 V)",
          "R/Y/B = 182/237/235 V. Motor will draw higher current and run hot.", "open")
    alert("GF-L03", fail_l03 - 9 * 60 + 20, "warning", "PHASE_IMBALANCE", "Supply imbalance 15.6%",
          "R/Y/B = 182/237/235 V (limit 4%).", "open")
    alert("GF-L03", fail_l03, "critical", "MOTOR_TRIP", "Motor stopped mid-lift – thermal overload tripped",
          "Pump motor current fell to 0 A at 640 mm while raising. Phase current R = 6.9 A before trip (normal 3.4 A).",
          "open", ticket=t3["id"])
    b2 = baselines["FF-L02"]["energy_kwh"]
    alert("FF-L02", at(-6, 10, 40, now), "warning", "HIGH_ENERGY", "Energy per lift cycle up 15% vs baseline",
          f"7-day average {b2 * 1.15 * 1000:.1f} Wh/cycle against {b2 * 1000:.1f} Wh baseline with similar vehicle mix. "
          "Pump efficiency dropping – plan pump/coupling inspection.", "open", "AI baseline")
    for s in lock_skips_l05:
        alert("GF-L05", s + 75, "critical", "LOCK_NOT_ENGAGED", "Vehicle held without mechanical lock",
              "Lift held on hydraulic pressure only; arm locks L=OFF R=OFF. Technician lowered onto locks after alert.",
              "resolved", "Safety rule", cleared=s + 75 + random.Random(int(s)).randint(90, 300))
    alert("GF-L06", at(-3, 12, 15, now), "info", "GAP_TREND", "Column gap trending up (+8 mm in 30 days)",
          "Left/right height gap rising slowly; check carriage slider pads at next service.", "open", "AI baseline")
    alert("FF-L04", at(-2, 9, 55, now), "info", "SENSOR_FAULT", "Oil temperature probe not responding",
          "PT100 input reports open circuit. Probe or cable to be checked at next visit.", "open", "Device health")
    alert("FF-L10", at(-4, 15, 20, now), "info", "WEAK_SIGNAL", "Gateway 4G signal weak (−89 dBm)",
          "6.2% of packets needed retries in the last 24 h; data arrives in bursts. Consider an external antenna.", "open",
          "Device health")
    alert("FF-L09", offline_l09 + 180, "warning", "GATEWAY_OFFLINE", "Gateway not reporting",
          f"No packets from GW-FF-L09 since {fmt_time(offline_l09)}. Lift status unknown until the link is restored.",
          "open", "Device health", ticket=t9["id"])
    alert("GF-L02", gf02_fault, "info", "HEIGHT_SENSOR_FAULT", "Right column height sensor fault",
          "Loop current 3.6 mA (below 3.8 mA) – sensor or cable fault. Cycle detection continues on the left column; "
          "column-gap check suspended.", "open", "Device health")
    alert("GF-L08", at(-9, 11, 5, now), "info", "LOCK_SENSOR_SUSPECT", "Right arm-lock switch not detecting lock",
          "Cylinder pressure shows the load resting on the locks, but the right proximity switch reads OFF. "
          "Check switch alignment (8 mm sensing gap). Safety rule uses pressure meanwhile.", "open", "Device health")
    alert("GF-L04", gf04_gap[0] + 180, "warning", "GATEWAY_OFFLINE", "Gateway not reporting",
          "No packets from GW-GF-L04.", "resolved", "Device health", cleared=gf04_gap[1])
    for t in tickets:
        if t["asset_kind"] == "lift" and t["impact"] == "down" and t["status"] == "closed":
            alert(t["asset_id"], t["opened_at"], "critical", "BREAKDOWN", t["title"], t["root_cause"], "resolved",
                  "QR report" if t["source"] == "QR scan" else "IoT rule", t["id"], t["resolved_at"])

    # ================================================================ write
    db.many("INSERT INTO tickets(id, asset_id, asset_kind, opened_at, closed_at, status, source, priority, impact, category, "
            "title, description, root_cause, evidence, action_taken, parts, cost, assignee_id, reported_by, first_warning_at, "
            "responded_at, resolved_at, escalated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [(t["id"], t["asset_id"], t["asset_kind"], t["opened_at"], t["closed_at"], t["status"], t["source"],
              t["priority"], t["impact"], t["category"], t["title"], t["description"], t["root_cause"],
              json.dumps(t["evidence"]), t["action_taken"], json.dumps(t["parts"]), t["cost"], t["assignee_id"],
              t["reported_by"], t["first_warning_at"], t["responded_at"], t["resolved_at"], t["escalated_at"])
             for t in tickets])
    db.many("INSERT INTO ticket_events(ticket_id, ts, kind, text, actor) VALUES(?,?,?,?,?)", sorted(events, key=lambda e: e[1]))
    db.many("INSERT INTO contracts(id, asset_id, vendor_id, kind, coverage, start_ts, end_ts, value, visits_per_year, status, "
            "renewed_on, notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", contracts)
    db.many("INSERT INTO reminders(contract_id, stage, sent_at, channel, recipient) VALUES(?,?,?,?,?)", reminders)
    db.many("INSERT INTO service_log(asset_id, ts, kind, vendor_id, summary, cost, ticket_id, contract_id) "
            "VALUES(?,?,?,?,?,?,?,?)", service)
    alerts.sort(key=lambda a: a[1])
    db.many("INSERT INTO alerts(lift_id, ts, severity, type, source, title, detail, status, ticket_id, cleared_at) "
            "VALUES(?,?,?,?,?,?,?,?,?,?)", alerts)
    seed_plans(db, now)
    seed_samples(db, now, tickets)
    import_user_data(db, carried)
    db.set_meta("history_until", cutoff)
    db.set_meta("gateway_last_seen", {"FF-L09": {"ts": offline_l09, "gateway": {
        "fw": "2.4.1", "uptime_s": 1640212, "network": "4G", "rssi_dbm": -73, "queue_depth": 0, "modbus_errors": 2,
        "cpu_temp_c": 46.5, "ts": offline_l09, "ntp_synced": True, "pkts_sent_24h": 24811, "pkts_lost_24h": 96}}})
    if verbose:
        print(f"history loaded: {len(rows)} lift cycles, {len(tickets)} tickets, {len(contracts)} contracts, "
              f"{len(alerts)} alerts (until {datetime.fromtimestamp(cutoff, IST):%d %b %H:%M})")
    db.conn.close()
    return cutoff


if __name__ == "__main__":
    seed()
