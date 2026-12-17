"""Live state per lift: ingests sensor payloads, derives lift cycles and raises alerts."""
import statistics
import time
from collections import deque

from shared import physics
from shared.registry import LIFT_BY_ID, LIFT_IDS, NOT_COMMISSIONED, SENSOR_TYPES

from .db import Database

FULL_STROKE = physics.FULL_STROKE_MM

MOTOR_ON_A = 1.0
LOWER_CURRENT_RATIO = 0.75   # a motor run after the hold drawing less than this share of the raise current = lowering
LOCK_GRACE_S = 60
DELAYED_AFTER_S = 15
OFFLINE_AFTER_S = 90
OFFLINE_ALERT_S = 180
UNDER_VOLTAGE_V = 207.0
IMBALANCE_PCT = 4.0

ACTIVE = ("open", "acknowledged")


class LiftLive:
    def __init__(self, lift_id: str):
        self.lift_id = lift_id
        self.v = {"r": None, "y": None, "b": None}
        self.i_avg = 0.0
        self.kw = 0.0
        self.pf = None
        self.hz = None
        self.kwh = None
        self.pressure = None
        self.oil_level_ok = True
        self.oil_temp = None
        self.oil_probe_fault = None
        self.lock_left = False
        self.lock_right = False
        self.phase_relay = "HEALTHY"
        self.phase_fault = None
        self.gateway = {}
        self.last_seen = {}          # sensor key -> epoch of last payload
        self.last_packet = None
        self.motor_on = False
        self.motion = "idle"         # idle | raising | lowering | holding
        self.session = None
        self.held_unlocked_since = None
        self.voltage_bad_count = 0
        self.voltage_ok_count = 0
        self.one_lock_since = None   # load on locks but only one lock switch detected
        self.lock_suspect = None
        self.clock_skew_s = 0.0
        self.samples = deque(maxlen=2400)


class Engine:
    def __init__(self, db: Database):
        self.db = db
        self.lifts = {lid: LiftLive(lid) for lid in LIFT_IDS}
        self.active_alerts = {}      # (lift_id, type) -> alert id
        self.baselines = {}
        self.recent = {lid: deque(maxlen=12) for lid in LIFT_IDS}
        self.load_state()

    # ------------------------------------------------------------------ setup
    def load_state(self):
        self.active_alerts = {}
        for a in self.db.q("SELECT id, lift_id, type, title FROM alerts WHERE status IN ('open','acknowledged')"):
            self.active_alerts[(a["lift_id"], a["type"])] = a["id"]
            if a["type"] == "LOCK_SENSOR_SUSPECT" and a["lift_id"] in self.lifts:
                self.lifts[a["lift_id"]].lock_suspect = "left" if a["title"].lower().startswith("left") else "right"
        self.baselines = self.db.get_meta("baselines", {}) or {}
        for lid in LIFT_IDS:
            rows = self.db.q("SELECT full_rise_s, column_gap_mm, energy_kwh FROM sessions WHERE lift_id=? "
                             "ORDER BY start_ts DESC LIMIT 12", (lid,))
            self.recent[lid] = deque(reversed(rows), maxlen=12)
        # gateways that stopped reporting before this service started keep their last-known state
        for lid, info in (self.db.get_meta("gateway_last_seen", {}) or {}).items():
            L = self.lifts.get(lid)
            if L and L.last_packet is None:
                L.last_packet = info["ts"]
                L.last_seen = {st["key"]: info["ts"] for st in SENSOR_TYPES}
                L.last_seen["gateway"] = info["ts"]
                L.gateway = info.get("gateway", {})

    # ------------------------------------------------------------------ alerts
    def raise_alert(self, lift_id, type_, severity, title, detail, ts, source="IoT rule"):
        key = (lift_id, type_)
        if key in self.active_alerts:
            return None
        aid = self.db.x("INSERT INTO alerts(lift_id, ts, severity, type, source, title, detail, status) "
                        "VALUES(?,?,?,?,?,?,?, 'open')", (lift_id, ts, severity, type_, source, title, detail))
        self.active_alerts[key] = aid
        return aid

    def resolve_alert(self, lift_id, type_, ts):
        aid = self.active_alerts.pop((lift_id, type_), None)
        if aid:
            self.db.x("UPDATE alerts SET status='resolved', cleared_at=? WHERE id=?", (ts, aid))

    def forget_alert(self, alert_id):
        for k, v in list(self.active_alerts.items()):
            if v == alert_id:
                del self.active_alerts[k]

    # ------------------------------------------------------------------ ingest
    def _touch(self, L: LiftLive, key, ts):
        L.last_seen[key] = ts
        L.last_packet = max(L.last_packet or 0, ts)
        if (L.lift_id, "GATEWAY_OFFLINE") in self.active_alerts and time.time() - ts < OFFLINE_AFTER_S:
            self.resolve_alert(L.lift_id, "GATEWAY_OFFLINE", ts)

    def on_energy(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "energy_meter", ts)
        L.v = {"r": r["v_r"], "y": r["v_y"], "b": r["v_b"]}
        L.i_avg = (r["i_r"] + r["i_y"] + r["i_b"]) / 3
        L.kw, L.pf, L.hz, L.kwh = r["kw"], r["pf"], r["hz"], r["kwh_import"]
        was_on = L.motor_on
        L.motor_on = L.i_avg > MOTOR_ON_A
        S = L.session
        if L.motor_on and S is None:                       # motor starts with no cycle open: a vehicle is being raised
            S = L.session = {"start": ts, "kwh0": L.kwh, "peak_i": L.i_avg, "raise_p": [], "motor_s_acc": 0.0,
                             "lock_engaged": False, "_motor_on_ts": ts, "burst_i": [], "raise_i": None, "raise_s": None}
        if S is not None:
            S["peak_i"] = max(S["peak_i"], L.i_avg)
            if L.motor_on:
                if not was_on and S.get("_motor_on_ts") is None:
                    S["_motor_on_ts"], S["burst_i"] = ts, []
                S["burst_i"].append(L.i_avg)
                lowering = S["raise_i"] is not None and statistics.median(S["burst_i"]) < LOWER_CURRENT_RATIO * S["raise_i"]
                L.motion = "lowering" if lowering else "raising"
            elif was_on:                                     # a motor run just ended
                if S.get("_motor_on_ts") is not None:
                    S["motor_s_acc"] += ts - S["_motor_on_ts"]
                    S["_motor_on_ts"] = None
                med = statistics.median(S["burst_i"]) if S["burst_i"] else 0.0
                if S["raise_i"] is None:                     # first run = the raise
                    S["raise_i"], S["raise_s"] = med, ts - S["start"]
                    L.motion = "holding"
                elif med < LOWER_CURRENT_RATIO * S["raise_i"]:   # lower-current run after the hold = lowering: cycle done
                    self._close_session(L, ts)
                else:                                        # re-adjustment while the vehicle is up
                    L.motion = "holding"
        self._voltage_rules(L, ts)
        L.samples.append({"ts": ts, "i": round(L.i_avg, 2), "kw": round(L.kw, 3),
                          "p": round(L.pressure, 1) if L.pressure is not None else None,
                          "vr": L.v["r"], "vy": L.v["y"], "vb": L.v["b"]})

    def on_pressure(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "hydraulic_pressure", ts)
        L.pressure = r["bar"]
        if L.session is not None and L.motor_on and L.motion == "raising":
            L.session["raise_p"].append(r["bar"])
        self._lock_rule(L, ts)

    def on_oil(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "oil_health", ts)
        L.oil_level_ok = r["level_ok"]
        L.oil_temp = r.get("temp_c")
        L.oil_probe_fault = r.get("probe_fault")
        if not L.oil_level_ok:
            self.raise_alert(lift_id, "OIL_LOW", "warning", "Hydraulic oil below minimum level",
                             "Float switch in the power-pack tank reports LOW. Check for leaks before topping up.", ts)
        else:
            self.resolve_alert(lift_id, "OIL_LOW", ts)
        if L.oil_temp is not None and L.oil_temp > 65:
            self.raise_alert(lift_id, "OIL_HOT", "warning", f"Oil temperature high ({L.oil_temp:.0f} °C)",
                             "Sustained oil temperature above 65 °C. Check duty cycle and relief valve.", ts)
        elif L.oil_temp is not None and L.oil_temp < 60:
            self.resolve_alert(lift_id, "OIL_HOT", ts)
        if L.oil_probe_fault:
            self.raise_alert(lift_id, "SENSOR_FAULT", "info", "Oil temperature probe not responding",
                             f"PT100 input reports {L.oil_probe_fault.replace('_', ' ').lower()}. Probe or cable to be checked at next visit.", ts)
        elif L.oil_temp is not None:
            self.resolve_alert(lift_id, "SENSOR_FAULT", ts)

    def on_lock(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "lock_status", ts)
        L.lock_left, L.lock_right = r["left_locked"], r["right_locked"]
        if L.session is not None and L.lock_left and L.lock_right:
            L.session["lock_engaged"] = True
        self._lock_rule(L, ts)

    def on_phase(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "phase_monitor", ts)
        L.phase_relay, L.phase_fault = r["relay"], r.get("fault")
        if L.phase_relay == "TRIPPED":
            self.raise_alert(lift_id, "PHASE_FAULT", "critical", f"Phase monitor tripped: {(L.phase_fault or 'fault').replace('_', ' ').lower()}",
                             "Supply protection relay has opened the motor control circuit.", ts)
        else:
            self.resolve_alert(lift_id, "PHASE_FAULT", ts)

    def on_heartbeat(self, lift_id, ts, hb):
        L = self.lifts[lift_id]
        now = time.time()
        if ts > now + 20:                 # gateway clock ahead of platform (NTP not syncing)
            L.clock_skew_s = ts - now
            ts = now
        elif ts > now - 20:
            L.clock_skew_s = 0.0
        self._touch(L, "gateway", ts)
        L.gateway = {"fw": hb["fw"], "uptime_s": hb["uptime_s"], "network": hb["network"],
                     "rssi_dbm": hb["rssi_dbm"], "queue_depth": hb["queue_depth"],
                     "modbus_errors": hb["modbus_errors"], "cpu_temp_c": hb["cpu_temp_c"], "ts": ts,
                     "ntp_synced": hb.get("ntp_synced", True), "pkts_sent_24h": hb.get("pkts_sent_24h"),
                     "pkts_lost_24h": hb.get("pkts_lost_24h")}

    # ------------------------------------------------------------------ rules
    def _voltage_rules(self, L: LiftLive, ts):
        vs = [v for v in L.v.values() if v is not None]
        if len(vs) < 3:
            return
        avg = sum(vs) / 3
        vmin = min(vs)
        imb = max(abs(v - avg) for v in vs) / avg * 100
        bad = vmin < UNDER_VOLTAGE_V or imb > IMBALANCE_PCT
        if bad:
            L.voltage_bad_count += 1
            L.voltage_ok_count = 0
        else:
            L.voltage_ok_count += 1
            L.voltage_bad_count = 0
        if L.voltage_bad_count >= 3:
            phase = min(L.v, key=lambda k: L.v[k] or 999).upper()
            if vmin < UNDER_VOLTAGE_V:
                self.raise_alert(L.lift_id, "UNDER_VOLTAGE", "warning", f"{phase}-phase under-voltage ({vmin:.0f} V)",
                                 f"R/Y/B = {L.v['r']:.0f}/{L.v['y']:.0f}/{L.v['b']:.0f} V. Motor will draw higher current and run hot.", ts)
            if imb > IMBALANCE_PCT:
                self.raise_alert(L.lift_id, "PHASE_IMBALANCE", "warning", f"Supply imbalance {imb:.1f}%",
                                 f"R/Y/B = {L.v['r']:.0f}/{L.v['y']:.0f}/{L.v['b']:.0f} V (limit {IMBALANCE_PCT:.0f}%).", ts)
        if L.voltage_ok_count >= 20:
            self.resolve_alert(L.lift_id, "UNDER_VOLTAGE", ts)
            self.resolve_alert(L.lift_id, "PHASE_IMBALANCE", ts)

    def _lock_rule(self, L: LiftLive, ts):
        held = L.session is not None and L.session.get("raise_i") is not None and not L.motor_on
        if held and L.lock_left and L.lock_right:
            L.session["lock_engaged"] = True
        unlocked_hold = held and not (L.lock_left or L.lock_right)
        if unlocked_hold:
            if L.held_unlocked_since is None:
                L.held_unlocked_since = ts
            elif ts - L.held_unlocked_since >= LOCK_GRACE_S:
                self.raise_alert(L.lift_id, "LOCK_NOT_ENGAGED", "critical", "Vehicle held without mechanical lock",
                                 f"Vehicle raised but arm locks L={'ON' if L.lock_left else 'OFF'} R={'ON' if L.lock_right else 'OFF'}. "
                                 "Technician must engage the locks before working under the vehicle.", ts, source="Safety rule")
        else:
            L.held_unlocked_since = None
            if (L.lift_id, "LOCK_NOT_ENGAGED") in self.active_alerts:
                self.resolve_alert(L.lift_id, "LOCK_NOT_ENGAGED", ts)

    def _close_session(self, L: LiftLive, ts):
        S = L.session
        L.session = None
        L.motion = "idle"
        if ts - S["start"] < 60:
            return
        energy = (L.kwh - S["kwh0"]) if (L.kwh is not None and S["kwh0"] is not None) else None
        speed = full_rise = None                            # no height measurement: rise speed is not known
        rp = statistics.median(S["raise_p"]) if S["raise_p"] else None
        est_load = physics.load_from_pressure(rp) if rp else None
        motor_s = S["motor_s_acc"] + ((ts - S["_motor_on_ts"]) if S.get("_motor_on_ts") else 0.0)
        row = (L.lift_id, S["start"], ts, S.get("raise_s"), speed, full_rise, None,
               motor_s, energy, S["peak_i"], rp, est_load,
               1 if S["lock_engaged"] else 0, None)
        self.db.x("INSERT INTO sessions(lift_id, start_ts, end_ts, raise_s, rise_speed_mms, full_rise_s, max_height_mm, "
                  "motor_run_s, energy_kwh, peak_current_a, raise_pressure_bar, est_load_kg, lock_engaged, column_gap_mm) "
                  "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", row)
        self.recent[L.lift_id].append({"full_rise_s": None, "column_gap_mm": None, "energy_kwh": energy})
        self._post_session_rules(L.lift_id, ts)

    def _post_session_rules(self, lift_id, ts):
        b = self.baselines.get(lift_id)
        if not b:
            return
        rec = list(self.recent[lift_id])[-5:]
        rises = [r["full_rise_s"] for r in rec if r.get("full_rise_s")]
        if len(rises) >= 3:
            med = statistics.median(rises)
            if med > b["full_rise_s"] * 1.2:
                self.raise_alert(lift_id, "SLOW_RISE", "warning",
                                 f"Rise time up {((med / b['full_rise_s']) - 1) * 100:.0f}% vs baseline",
                                 f"Full-stroke rise {med:.1f} s against {b['full_rise_s']:.1f} s baseline. "
                                 "Typical of pump wear or internal seal bypass.", ts, source="AI baseline")

    def tick(self, now=None):
        """Time-based rules; called every couple of seconds."""
        now = now or time.time()
        for L in self.lifts.values():
            self._lock_rule_timer(L, now)
            if L.last_packet and now - L.last_packet > OFFLINE_ALERT_S:
                self.raise_alert(L.lift_id, "GATEWAY_OFFLINE", "warning", "Gateway not reporting",
                                 f"No packets from {LIFT_BY_ID[L.lift_id]['gateway_id']} for {int(now - L.last_packet)} s. "
                                 "Lift status unknown until the link is restored.", now, source="Device health")

    def _lock_rule_timer(self, L, now):
        if L.held_unlocked_since is not None and now - L.held_unlocked_since >= LOCK_GRACE_S:
            if (L.lift_id, "LOCK_NOT_ENGAGED") not in self.active_alerts and L.session is not None:
                self._lock_rule(L, now)

    # ------------------------------------------------------------------ views
    def is_offline(self, L: LiftLive, now):
        return L.last_packet is None or now - L.last_packet > OFFLINE_AFTER_S

    def data_state(self, L: LiftLive, now):
        if self.is_offline(L, now):
            return "offline"
        return "delayed" if now - L.last_packet > DELAYED_AFTER_S else "ok"

    def sensor_status(self, L: LiftLive, key, now):
        """ok | fault (one of a pair) | suspect | offline | not_commissioned"""
        if (L.lift_id, key) in NOT_COMMISSIONED:
            return "not_commissioned"
        seen = L.last_seen.get(key)
        if not seen or now - seen > 120:
            return "offline"
        if key == "oil_health" and L.oil_probe_fault:
            return "fault"
        if key == "lock_status" and L.lock_suspect:
            return "suspect"
        return "ok"

    def sensors_online(self, now):
        """(reporting, commissioned, total, faulty)"""
        online = commissioned = total = faulty = 0
        for L in self.lifts.values():
            for st in SENSOR_TYPES:
                n = st["count"]
                total += n
                s = self.sensor_status(L, st["key"], now)
                if s == "not_commissioned":
                    continue
                commissioned += n
                if s == "ok":
                    online += n
                elif s == "fault":
                    online += n - 1
                    faulty += 1
                elif s == "suspect":
                    online += n
                    faulty += 1
        return online, commissioned, total, faulty
