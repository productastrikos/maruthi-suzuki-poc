"""Loads the platform's operating history (180 days of lift cycles, breakdown tickets and alerts).

The history ends `backlog_minutes` before now; the gateways upload the rest from their
store-and-forward buffer when they connect.
"""
import json
import random
import time
from datetime import datetime

from shared import physics as ph
from shared.registry import EDGE_RULES, IST, LIFT_IDS, LIFT_IOT, WORK_END_H, WORK_START_H

from .analytics import DAY, compute_baselines, day_start
from .db import DB_PATH, Database
from .governance import fill_plan_meta, seed_governance
from .masters import fix_outlet_locations
from .planner import export_user_data, import_user_data, seed_plans, seed_samples
from .storyline import seed_story

RNG_SEED = 20261202
DOWN_LIFT = "GF-L02"         # the lift shown as down on the monitoring page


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
    ("GF-L01", 168, 11, 5, 26, "Mechanical", "Columns rising unevenly – right carriage lagging",
     "Right-column encoder coupling slipping; the sync controller let the right carriage lag the left by about 40 mm.",
     "Encoder coupling replaced, carriages re-synchronised, load-tested at 2 t.", "V-05", "QR scan",
     ["Encoder coupling", "Sync controller recalibration"], 3850),
    ("GF-L02", 151, 15, 40, 9, "Electrical", "Lift not responding to UP command",
     "Motor contactor coil burnt; contacts pitted.", "Contactor replaced (32 A, 3-pole).", "T-02", "QR scan",
     ["Contactor 32 A 3-pole, 230 V coil"], 1450),
    ("GF-L01", 109, 10, 30, 18, "Safety system", "Left arm lock not engaging",
     "Lock pawl return spring broken; arm could swing under load.", "Lock pawl spring and pin replaced; both arm locks adjusted.",
     "V-05", "QR scan", ["Lock pawl spring", "Pawl pin"], 1500),
    ("GF-L02", 41, 14, 25, 8, "Controls", "Top limit switch fault – motor not cutting off",
     "Limit switch roller lever bent; motor kept running at full height.", "Limit switch replaced and height stop reset.",
     "T-02", "QR scan", ["Limit switch, roller lever"], 1650),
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
    ("EQ-05", "V-04", "Calibration", "Annual NABL-traceable calibration + 1 check visit", 2,
     [("CAL-EMI-2024-061", -945, -580, 8500, -586), ("CAL-EMI-2025-077", -580, -215, 9000, -227),
      ("CAL-EMI-2026-088", -215, 150, 9500, None)], "active", None),
]
PM_TEXT = {
    "EQ-01": "Quarterly PM – cameras and targets cleaned, turntables greased, field calibration verified (OK)",
    "EQ-02": "Half-yearly PM – shaft and flange cleaned, self-calibration with test weight (OK)",
    "EQ-05": "Annual calibration with NABL-traceable span gas – certificate {c} issued",
}


def seed(now=None, backlog_minutes=20, verbose=True, keep_user_data=True):
    now = now or time.time()
    # equipment, plans and completed services users created stay across re-seeds (not for the pitch reset: keep_user_data=False)
    carried = export_user_data(DB_PATH) if keep_user_data else None
    for suffix in ("", "-wal", "-shm"):
        p = DB_PATH.with_name(DB_PATH.name + suffix)
        if p.exists():
            p.unlink()
    db = Database()
    cutoff = now - backlog_minutes * 60
    D0 = day_start(now)

    def d(offset, hh=0, mm=0):
        return D0 + offset * DAY + hh * 3600 + mm * 60

    profiles = {lid: Profile(lid, random.Random(f"{RNG_SEED}-{lid}")) for lid in LIFT_IDS}

    # ---- windows with no recorded lift cycles (breakdowns)
    windows = {lid: [] for lid in LIFT_IDS}
    for h in HISTORY:
        o = at(-h[1], h[2], h[3], now)
        windows[h[0]].append((o - 600, o + h[4] * 3600))
    fail_l02 = back_working(now, 65)                       # GF-L02 motor overload trip (low R-phase supply)
    windows[DOWN_LIFT].append((fail_l02 - 120, now + DAY))
    dips_l02 = [at(-6, 12, 10, now), at(-3, 16, 45, now), at(-1, 11, 30, now)]

    # ---- lift cycles (with the SME sensor kit's per-cycle metrics)
    rows = []
    belt = HISTORY[0]                                       # GF-L01 sync failure: carriages drifted out of step first
    belt_fail = at(-belt[1], belt[2], belt[3], now)
    edge_rows = []
    for lid in LIFT_IDS:
        P = profiles[lid]
        r = random.Random(f"{RNG_SEED}-cycles-{lid}")
        iot = LIFT_IOT[lid]
        greased = sorted(D0 - g * DAY + 10.5 * 3600 for g in iot["greased_days_ago"])
        wear_l, wear_r = iot["nut_wear_mm_day"]
        buzz_last = 0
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
                lower_s = max_h / ph.LOWER_SPEED_MMS + 6
                # screw drive: the motor also runs to lower, at about 55% of the raise power
                energy = kw_ * (motor_s + 1.5) / 3600 + kw_ * 0.55 * lower_s / 3600
                motor_s += lower_s
                start = t
                end = t + raise_s + dur + lower_s
                blocked = any(o <= end and start <= c for (o, c) in windows[lid])
                if end > cutoff:
                    break
                if not blocked:
                    lock_ok = 1
                    pr = None                          # no hydraulic pressure on a screw-drive lift
                    last_g = max([g for g in greased if g <= start] or [start - 30 * DAY])
                    dry = ph.dryness((start - last_g) / DAY)
                    cf = ph.screw_current_factor(dry)
                    i_raise = i * cf
                    days_before = (now - start) / DAY
                    sync = iot["sync_mm"] * r.gauss(1.15, 0.12)
                    startup = 1.0 + (1.0 if r.random() < 0.25 else 0.0)
                    if lid == belt[0] and belt_fail - 12 * DAY < start < belt_fail:     # encoder slipping before it failed
                        x = 1 - (belt_fail - start) / (12 * DAY)
                        sync += 13.0 * x ** 1.6
                        startup += 1.5 * x
                        if sync >= EDGE_RULES["sync_buzzer_mm"] and start - buzz_last > 6 * 3600:
                            buzz_last = start
                            edge_rows.append((lid, start + raise_s * 0.6, "BUZZER", "SYNC_BUZZER", round(sync, 1),
                                              EDGE_RULES["sync_buzzer_mm"], "Carriages out of step: buzzer sounded"))
                    hf = ph.VIB_HF_G * ph.hf_factor(dry) * r.gauss(1, 0.06)
                    lower_run = lower_s
                    checks = 2 if max_h > work_h else 1
                    rows.append((lid, start, end, raise_s, speed, ph.FULL_STROKE_MM / speed, max_h, motor_s,
                                 energy * cf, i_raise * r.uniform(2.0, 2.5), pr, ph.load_from_pressure(pr) if pr else None,
                                 lock_ok, None, round(i_raise, 3), startup, round(ph.VIB_RMS_G * (1 + 0.5 * dry) * r.gauss(1, 0.05), 4),
                                 round(hf, 4), sum(1 for _ in range(int(motor_s)) if r.random() < ph.noise_peak_p(dry)),
                                 round(sync, 1), round(ph.AMBIENT_C + 11 + 4 * dry + motor_s / 40 + r.gauss(0, 1.2), 1),
                                 round(ph.nut_gap_at(iot["nut_gap"][0], wear_l, days_before) + r.gauss(0, 0.02), 2),
                                 round(ph.nut_gap_at(iot["nut_gap"][1], wear_r, days_before) + r.gauss(0, 0.02), 2),
                                 round(motor_s - lower_run, 1), round(lower_run, 1), checks, checks))
                t = end + r.uniform(10, 38) * 60 * gap_multiplier((end - d0) / 3600, sunday) * P.busy
    db.many("INSERT INTO sessions(lift_id, start_ts, end_ts, raise_s, rise_speed_mms, full_rise_s, max_height_mm, "
            "motor_run_s, energy_kwh, peak_current_a, raise_pressure_bar, est_load_kg, lock_engaged, column_gap_mm, "
            "raise_current_a, startup_s, vib_rms_g, vib_hf_g, noise_peaks, sync_max_mm, motor_temp_max_c, nut_gap_l_mm, "
            "nut_gap_r_mm, loaded_s, unloaded_s, latch_checks, latch_ok) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)
    # the edge rule that stopped GF-L01 when the encoder let go: alarm, beacon and "Stop using"
    edge_rows.append((belt[0], belt_fail - 300, "ALARM_STOP", "SYNC_STOP", 41.0, EDGE_RULES["sync_stop_mm"],
                      "Carriages out of step beyond the stop limit: alarm, beacon and Stop using shown"))
    db.many("INSERT INTO lift_events(lift_id, ts, kind, rule, value, limit_value, detail) VALUES(?,?,?,?,?,?,?)", edge_rows)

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
        evs.append((o + r.uniform(13, 16) * 60, "notified", f"Vendor notified: {v['contact']} ({v['name']})", "System"))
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
        res = o + fix_h * 3600
        t = add_ticket(asset_id=lid, asset_kind="lift", opened_at=o, status="closed", source=src,
                       priority="P1", impact="down", category=cat, title=title, root_cause=rc, action_taken=act,
                       parts=parts, cost=cost, assignee_id=who, responded_at=resp, resolved_at=res,
                       closed_at=res + r.uniform(0.4, 2.5) * 3600,
                       reported_by="Bay technician")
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
        evs.append((t["closed_at"], "closed", "Closed after load test by works manager – lift back in use", "Anil K"))
        t["_events"] = evs

    # ---- open lift breakdown: GF-L02 tripped mid-lift
    t2 = add_ticket(asset_id=DOWN_LIFT, asset_kind="lift", opened_at=fail_l02 + 240, status="in_progress", source="QR scan",
                    priority="P1", impact="down", category="Power supply", title="Motor overload trip – lift stopped mid-rise",
                    description="Lift stopped part-way while raising a car. Car lowered with the manual release; lift isolated.",
                    root_cause="R-phase supply voltage dropped to 182 V; the lift motor drew excess current on that phase "
                               "until the overload relay tripped.",
                    assignee_id="T-03", responded_at=fail_l02 + 26 * 60, reported_by="Bay technician", first_warning_at=dips_l02[0],
                    evidence=[f"Motor current fell to 0 A while raising at {fmt_time(fail_l02)} (motor CT)",
                              "R / Y / B voltage 182 / 237 / 235 V at the trip – R-phase 21% below normal (motor CT)",
                              "R-phase motor current 6.9 A against 3.4 A normal for this load (motor CT)",
                              "Motor overload tripped on phase imbalance",
                              f"3 R-phase voltage dips in the last 7 days, first on {fmt_date(dips_l02[0])}",
                              "Left drive motor casing 84 °C at the trip (motor RTD); normal after a cycle is 45-50 °C"])
    t2["_events"] = [(fail_l02 + 240, "opened", "Breakdown reported via QR tag scan: lift stopped mid-rise, overload tripped", None),
                     (fail_l02 + 330, "assigned", f"Assigned to {name('T-03')}", "Service manager"),
                     (fail_l02 + 26 * 60, "in_progress", "Ramesh K (electrician) on site – overload relay reset; R-phase 186–196 V "
                                                       "measured at the sub-DB", None),
                     (fail_l02 + 40 * 60, "comment", "Lift kept isolated until the R-phase supply is corrected. Complaint raised "
                                                    "with the electricity board.", "Ramesh K")]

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
                else:
                    kind_v, text = "PM visit", PM_TEXT[aid]
                service.append([aid, ts, kind_v, vid, text, 0, None, cid])
        cid, e_off = periods[-1][0], periods[-1][2]
        for stage in (90, 60, 30):
            ts = d(e_off - stage, 9, 30)
            if ts <= now:
                reminders.append([cid, f"{stage}-day", ts, "Email + WhatsApp", "Anil K (Works manager), Service manager"])
        if e_off < 0:
            reminders.append([cid, "Expired", d(e_off + 1, 9, 30), "Email + WhatsApp", "Anil K (Works manager), Service manager"])
            reminders.append([cid, "Escalation", d(e_off + 8, 9, 30), "Email", "Workshop GM"])

    EQT = [
        # asset, opened, hours to fix (None = open), status, prio, impact, category, title, description,
        # root cause, action, assignee, response h, parts, cost
        ("EQ-01", at(-118, 16, 5, now), 3, "closed", "P3", "limited", "Mechanical", "Turntable plate jammed",
         "Left front turntable not floating.", "Grit inside the turntable bearing plate.", "Turntable cleaned and greased.",
         "T-01", 0.5, [], 0),
        ("EQ-01", at(-46, 11, 30, now), 30, "closed", "P2", "down", "Calibration", "Camera not detecting rear targets",
         "Alignment cannot start – rear targets not found.", "Camera lens contamination and calibration drift.",
         "Cameras cleaned, field calibration performed and verified with a reference vehicle.", "V-01", 6.5, [], 0),
        ("EQ-02", at(-12, 12, 40, now), 9, "closed", "P3", "limited", "Calibration", "Inconsistent balance readings",
         "Repeated spins show different imbalance on the same wheel.", "Dirt on shaft flange; calibration drift.",
         "Shaft flange cleaned, recalibrated with test weight.", "V-01", 5.0, [], 0),
        ("EQ-06", back_working(now, 240), None, "waiting_parts", "P3", "limited", "Mechanical", "Bead breaker cylinder leaking air",
         "Bead breaker loses pressure half-way; tyres changed slowly with the manual lever.", None, None,
         "V-01", 2.0, ["Bead breaker cylinder seal kit"], None),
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
        elif aid == "EQ-06" and status == "waiting_parts":
            evs.append((resp, "in_progress", "Arun Prakash on site – bead breaker cylinder seal worn, air leaking past the piston", None))
            evs.append((resp + 1800, "waiting_parts", "Seal kit ordered – ETA next day (PO raised)", "Arun Prakash"))
            evs.append((resp + 2400, "comment", "Interim: tyres changed with the manual lever", "Vinod R"))
        else:
            evs.append((resp, "in_progress", "On site – diagnosis started", None))
            if fix_h and fix_h > 24:
                evs.append((resp + 2 * 3600, "waiting_parts", f"Waiting for parts: {', '.join(parts) or 'spares'}", None))
        if res:
            evs.append((res, "resolved", f"Resolved – {act}", None))
            evs.append((t["closed_at"], "closed", "Closed after functional check by works manager", "Anil K"))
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

    def alert(lid, ts, sev, type_, title, detail, status, source="Lift check", ticket=None, cleared=None):
        alerts.append([lid, ts, sev, type_, source, title, detail, status, ticket, cleared])

    for i, ts in enumerate(dips_l02):
        v = (201, 199, 197)[i]
        alert(DOWN_LIFT, ts, "info", "VOLTAGE_DIP", f"R-phase dip to {v} V for 4 min",
              f"R / Y / B = {v} / 236 / 235 V during workshop peak load. Recovered without a trip.", "resolved", "Drive motor (CT)",
              cleared=ts + 240)
    alert(DOWN_LIFT, fail_l02 - 9 * 60, "warning", "UNDER_VOLTAGE", "R-phase under-voltage (182 V)",
          "R / Y / B = 182 / 237 / 235 V. The motor draws more current on the low phase and runs hot.", "open", "Drive motor (CT)")
    alert(DOWN_LIFT, fail_l02, "critical", "MOTOR_TRIP", "Motor stopped mid-lift – overload tripped",
          "Motor current fell to 0 A while raising. R-phase current 6.9 A before the trip (normal 3.4 A).",
          "open", "Drive motor (CT)", t2["id"])
    db_meta_trip = {"lift_id": DOWN_LIFT, "ts": fail_l02, "v": [182, 237, 235], "i_r": 6.9, "i_normal": 3.4,
                    "motor_temp_c": 84, "dips": dips_l02, "ticket": t2["id"]}

    for t in tickets:
        if t["asset_kind"] == "lift" and t["impact"] == "down" and t["status"] == "closed":
            alert(t["asset_id"], t["opened_at"], "critical", "BREAKDOWN", t["title"], t["root_cause"], "resolved",
                  "QR report", t["id"], t["resolved_at"])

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
    seed_governance(db, now)
    if carried:
        import_user_data(db, carried)
    fix_outlet_locations(db)                  # master versions published before the outlets moved to real towns
    fill_plan_meta(db)
    db.set_meta("history_until", cutoff)
    db.set_meta("lift_trip", db_meta_trip)
    seed_story(db, now)                       # the pitch storyline: approvals waiting, audit trail, pilot trend
    if verbose:
        print(f"history loaded: {len(rows)} lift cycles, {len(tickets)} tickets, {len(contracts)} contracts, "
              f"{len(alerts)} alerts (until {datetime.fromtimestamp(cutoff, IST):%d %b %H:%M})")
    db.conn.close()
    return cutoff


if __name__ == "__main__":
    seed()
