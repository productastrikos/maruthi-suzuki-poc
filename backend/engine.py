"""Live state per lift: ingests sensor payloads, derives lift cycles and raises alerts."""
import statistics
import time
from collections import deque

from shared import physics
from shared.registry import CLOUD_RULES, EDGE_RULES, LIFT_BY_ID, LIFT_IDS, NOT_COMMISSIONED, SENSOR_TYPES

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
LATCH_CONFIRM_S = 45         # both safety latches must be confirmed this soon after the carriage comes to rest
# critical alerts that open a breakdown ticket on their own (REQ035); a lift that already has one gets the alert linked
AUTO_TICKET = {"NUT_SETTLED": "Mechanical", "SYNC_STOP": "Mechanical", "JAM_STOP": "Mechanical",
               "MOTOR_OVERHEAT": "Electrical", "PHASE_FAULT": "Power supply"}


def _startup_s(burst, median):
    """Seconds the start-up (inrush) current stays above 1.3x the running current (1 s samples)."""
    n = 0
    for i in burst:
        if i > 1.3 * median:
            n += 1
        else:
            break
    return float(max(1, n))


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
        # SME sensor kit
        self.nut_gap = {"l": None, "r": None, "loaded": False, "height_mm": None}
        self.motor_temp = {"l": None, "r": None}
        self.vib = {"rms_l": None, "rms_r": None, "hf_l": None, "hf_r": None, "noise_db": None, "moving": False}
        self.vib_moving = {}          # the last reading taken while the motors ran (what the friction rule looks at)
        self.height = {"l": None, "r": None, "diff": None}
        self.at_home = True
        self.cycle_count = None
        self.edge_events = deque(maxlen=30)


class Engine:
    def __init__(self, db: Database):
        self.db = db
        self.lifts = {lid: LiftLive(lid) for lid in LIFT_IDS}
        self.active_alerts = {}      # (lift_id, type) -> alert id
        self.baselines = {}
        self.recent = {lid: deque(maxlen=12) for lid in LIFT_IDS}
        self.on_critical = None      # set by the app: opens (or links) a breakdown ticket for a critical alert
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
            rows = self.db.q("SELECT full_rise_s, column_gap_mm, energy_kwh, startup_s FROM sessions WHERE lift_id=? "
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
    def raise_alert(self, lift_id, type_, severity, title, detail, ts, source="Lift check"):
        key = (lift_id, type_)
        if key in self.active_alerts:
            return None
        aid = self.db.x("INSERT INTO alerts(lift_id, ts, severity, type, source, title, detail, status) "
                        "VALUES(?,?,?,?,?,?,?, 'open')", (lift_id, ts, severity, type_, source, title, detail))
        self.active_alerts[key] = aid
        if severity == "critical" and type_ in AUTO_TICKET and self.on_critical:
            try:
                self.on_critical(lift_id, aid, type_, AUTO_TICKET[type_], title, detail, ts)
            except Exception as exc:          # a ticket problem must never stop the ingest
                print("auto-ticket failed:", exc, flush=True)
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
                             "lock_engaged": False, "_motor_on_ts": ts, "burst_i": [], "raise_i": None, "raise_s": None,
                             "vib_rms": [], "vib_hf": [], "noise_peaks": 0, "sync_max": 0.0, "temp_max": None, "speeds": [],
                             "loaded_s": 0.0, "unloaded_s": 0.0, "latch_checks": 0, "latch_ok": 0, "latch_pending": None,
                             "startup_s": None, "_prev_h": None}
        if S is not None:
            S["peak_i"] = max(S["peak_i"], L.i_avg)
            if L.motor_on:
                if not was_on and S.get("_motor_on_ts") is None:
                    S["_motor_on_ts"], S["burst_i"] = ts, []
                S["burst_i"].append(L.i_avg)
                lowering = S["raise_i"] is not None and statistics.median(S["burst_i"]) < LOWER_CURRENT_RATIO * S["raise_i"]
                L.motion = "lowering" if lowering else "raising"
            elif was_on:                                     # a motor run just ended
                run_s = 0.0
                if S.get("_motor_on_ts") is not None:
                    run_s = ts - S["_motor_on_ts"]
                    S["motor_s_acc"] += run_s
                    S["_motor_on_ts"] = None
                med = statistics.median(S["burst_i"]) if S["burst_i"] else 0.0
                if S["raise_i"] is None:                     # first run = the raise
                    S["raise_i"], S["raise_s"] = med, ts - S["start"]
                    S["startup_s"] = _startup_s(S["burst_i"], med)
                    S["loaded_s"] += run_s
                    self._rest(L, S, ts)
                    L.motion = "holding"
                elif med < LOWER_CURRENT_RATIO * S["raise_i"]:   # lower-current run after the hold = lowering: cycle done
                    S["unloaded_s"] += run_s
                    self._close_session(L, ts)
                else:                                        # re-adjustment while the vehicle is up
                    S["loaded_s"] += run_s
                    self._rest(L, S, ts)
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
        self._latch_check(L, ts)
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

    # ------------------------------------------------------------------ SME sensor kit
    def on_nut_gap(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "nut_gap", ts)
        L.nut_gap = {"l": r["gap_l_mm"], "r": r["gap_r_mm"], "loaded": r.get("loaded", False), "height_mm": r.get("height_mm")}
        if L.session is not None:
            L.session["gap_l"], L.session["gap_r"] = r["gap_l_mm"], r["gap_r_mm"]
        g = min(r["gap_l_mm"], r["gap_r_mm"])
        side = "Left" if r["gap_l_mm"] <= r["gap_r_mm"] else "Right"
        if g <= CLOUD_RULES["nut_gap_stop_mm"]:
            self.raise_alert(lift_id, "NUT_SETTLED", "critical", f"{side} load nut has settled on the safety nut ({g:.1f} mm)",
                             f"Gap between load nut and safety nut {g:.1f} mm (stop limit {CLOUD_RULES['nut_gap_stop_mm']} mm). The load is on the "
                             "safety nut: stop using the lift and replace the load nut.", ts)
        elif g <= CLOUD_RULES["nut_gap_replace_mm"]:
            self.raise_alert(lift_id, "NUT_WORN", "warning", f"{side} load nut worn: gap {g:.1f} mm",
                             f"Load-nut to safety-nut gap {g:.1f} mm (new nut {CLOUD_RULES['nut_gap_new_mm']} mm, replace below "
                             f"{CLOUD_RULES['nut_gap_replace_mm']} mm). Plan a load-nut replacement.", ts)
        if g > CLOUD_RULES["nut_gap_replace_mm"] + 0.2:
            self.resolve_alert(lift_id, "NUT_WORN", ts)
        if g > CLOUD_RULES["nut_gap_stop_mm"] + 0.2:
            self.resolve_alert(lift_id, "NUT_SETTLED", ts)

    def on_motor_temp(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "motor_temp", ts)
        L.motor_temp = {"l": r["temp_l_c"], "r": r["temp_r_c"]}
        t = max(r["temp_l_c"], r["temp_r_c"])
        side = "Left" if r["temp_l_c"] >= r["temp_r_c"] else "Right"
        if L.session is not None:
            L.session["temp_max"] = max(L.session["temp_max"] or 0, t)
        if t >= CLOUD_RULES["motor_temp_stop_c"]:
            self.raise_alert(lift_id, "MOTOR_OVERHEAT", "critical", f"{side} drive motor overheating ({t:.0f} °C)",
                             f"Motor casing {t:.0f} °C (stop limit {CLOUD_RULES['motor_temp_stop_c']:.0f} °C). Winding overheating or overload: "
                             "let it cool and check current draw and the supply phases.", ts)
        elif t >= CLOUD_RULES["motor_temp_warn_c"]:
            self.raise_alert(lift_id, "MOTOR_HOT", "warning", f"{side} drive motor running hot ({t:.0f} °C)",
                             f"Motor casing {t:.0f} °C (warning at {CLOUD_RULES['motor_temp_warn_c']:.0f} °C). Check duty cycle and current draw.", ts)
        if t < CLOUD_RULES["motor_temp_warn_c"] - 5:
            self.resolve_alert(lift_id, "MOTOR_HOT", ts)
        if t < CLOUD_RULES["motor_temp_stop_c"] - 10:
            self.resolve_alert(lift_id, "MOTOR_OVERHEAT", ts)

    def on_vibration(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "vibration", ts)
        L.vib = {"rms_l": r["rms_l_g"], "rms_r": r["rms_r_g"], "hf_l": r["hf_l_g"], "hf_r": r["hf_r_g"], "noise_db": r["noise_db"],
                 "moving": r.get("motor_on", True)}
        S = L.session
        if r.get("motor_on", True):
            L.vib_moving = {**L.vib, "ts": ts}
        if S is not None and r.get("motor_on", True):
            S["vib_rms"].append(max(r["rms_l_g"], r["rms_r_g"]))
            S["vib_hf"].append(max(r["hf_l_g"], r["hf_r_g"]))
            S["noise_peaks"] += 1 if r.get("noise_peak") else 0

    def on_carriage_height(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "carriage_height", ts)
        L.height = {"l": r["height_l_mm"], "r": r["height_r_mm"], "diff": r["diff_mm"]}
        S = L.session
        h = (r["height_l_mm"] + r["height_r_mm"]) / 2
        if S is not None:
            S["sync_max"] = max(S["sync_max"], abs(r["diff_mm"]))
            prev = S.get("_prev_h")
            if prev and L.motor_on and L.motion == "raising" and 0 < ts - prev[0] <= 3 and h > prev[1] + 5:
                S["speeds"].append((h - prev[1]) / (ts - prev[0]))
            S["_prev_h"] = (ts, h)
        if abs(r["diff_mm"]) >= EDGE_RULES["sync_buzzer_mm"]:
            self.raise_alert(lift_id, "SYNC_DRIFT", "warning", f"Carriages out of step by {abs(r['diff_mm']):.0f} mm",
                             f"Left {r['height_l_mm']:.0f} mm, right {r['height_r_mm']:.0f} mm (buzzer at {EDGE_RULES['sync_buzzer_mm']:.0f} mm, "
                             f"relay cut-off at {EDGE_RULES['sync_stop_mm']:.0f} mm). Check chain / cable stretch or electronic drift.", ts)

    def on_reed(self, lift_id, ts, r):
        L = self.lifts[lift_id]
        self._touch(L, "reed_switch", ts)
        L.at_home, L.cycle_count = r["at_home"], r["cycle_count"]

    def on_edge_event(self, lift_id, ts, e):
        L = self.lifts[lift_id]
        L.edge_events.appendleft({"ts": ts, "rule": e["rule"], "action": e["action"], "value": e["value"], "limit": e["limit"],
                                  "detail": e.get("detail")})
        self.db.x("INSERT INTO lift_events(lift_id, ts, kind, rule, value, limit_value, detail) VALUES(?,?,?,?,?,?,?)",
                  (lift_id, ts, e["action"], e["rule"], e["value"], e["limit"], e.get("detail")))
        if e["rule"] == "SYNC_BUZZER":
            self.raise_alert(lift_id, "SYNC_DRIFT", "warning", f"Buzzer: carriages out of step by {e['value']:.0f} mm",
                             f"Buzzer at {e['value']:.0f} mm (limit {e['limit']:.0f} mm). Check chain / cable stretch or electronic drift.",
                             ts, source="Edge rule")
        elif e["rule"] == "SYNC_STOP":
            self.raise_alert(lift_id, "SYNC_STOP", "critical", f"Relay cut-off: carriages out of step by {e['value']:.0f} mm",
                             f"Carriage height synchronisation drifted to {e['value']:.0f} mm (limit {e['limit']:.0f} mm): relay cut-off. "
                             "Do not use the lift until the carriages are re-synchronised.", ts, source="Edge rule")
        elif e["rule"] == "JAM_STOP":
            self.raise_alert(lift_id, "JAM_STOP", "critical", f"Relay cut-off: current spike {e['value']:.1f} A (mechanical jam)",
                             f"Running current {e['value']:.1f} A against {e['limit']:.1f} A: a current spike indicates a mechanical jam. "
                             "Check the lead screws, nuts and carriage slides before using the lift again.", ts, source="Edge rule")

    def _rest(self, L, S, ts):
        """The carriage has come to rest at a working height: the safety latches must now be confirmed (limit switches)."""
        S["latch_checks"] += 1
        S["latch_pending"] = ts
        self._latch_check(L, ts)

    def _latch_check(self, L, ts):
        S = L.session
        if S is None or S.get("latch_pending") is None:
            return
        if L.lock_left and L.lock_right:
            S["latch_ok"] += 1
            S["latch_pending"] = None
            self.resolve_alert(L.lift_id, "LATCH_MISMATCH", ts)
        elif ts - S["latch_pending"] > LATCH_CONFIRM_S:
            S["latch_pending"] = None
            if L.lock_left != L.lock_right:
                side = "Right" if L.lock_left else "Left"
                self.raise_alert(L.lift_id, "LATCH_MISMATCH", "warning", f"{side} safety latch not confirmed at resting height",
                                 f"Only the {'left' if L.lock_left else 'right'} latch limit switch closed. Check the {side.lower()} latch "
                                 "pawl and its limit switch before working under the vehicle.", ts, source="Safety rule")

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
        if S["speeds"]:                                     # carriage height (laser ToF) gives the rise speed again
            speed = statistics.median(S["speeds"])
            full_rise = FULL_STROKE / speed if speed > 0 else None
        vr = S["vib_rms"]
        vh = S["vib_hf"]
        row = (L.lift_id, S["start"], ts, S.get("raise_s"), speed, full_rise, None,
               motor_s, energy, S["peak_i"], rp, est_load,
               1 if S["lock_engaged"] else 0, None,
               S["raise_i"], S.get("startup_s"), statistics.mean(vr) if vr else None, statistics.mean(vh) if vh else None,
               S["noise_peaks"], S["sync_max"] or None, S["temp_max"], S.get("gap_l"), S.get("gap_r"),
               S["loaded_s"], S["unloaded_s"], S["latch_checks"], S["latch_ok"])
        self.db.x("INSERT INTO sessions(lift_id, start_ts, end_ts, raise_s, rise_speed_mms, full_rise_s, max_height_mm, "
                  "motor_run_s, energy_kwh, peak_current_a, raise_pressure_bar, est_load_kg, lock_engaged, column_gap_mm, "
                  "raise_current_a, startup_s, vib_rms_g, vib_hf_g, noise_peaks, sync_max_mm, motor_temp_max_c, nut_gap_l_mm, "
                  "nut_gap_r_mm, loaded_s, unloaded_s, latch_checks, latch_ok) "
                  "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", row)
        self.recent[L.lift_id].append({"full_rise_s": full_rise, "column_gap_mm": None, "energy_kwh": energy,
                                       "startup_s": S.get("startup_s")})
        if S["sync_max"] < EDGE_RULES["sync_buzzer_mm"] - 5:
            self.resolve_alert(L.lift_id, "SYNC_DRIFT", ts)
        self._post_session_rules(L.lift_id, ts)

    def _post_session_rules(self, lift_id, ts):
        """Chain / belt tension: carriage travel time (laser ToF) and how long the start-up current takes to settle,
        against the lift's own baseline. More lag = a stretched drive belt or synchronising chain."""
        b = self.baselines.get(lift_id)
        if not b:
            return
        rec = list(self.recent[lift_id])[-8:]
        rises = [r["full_rise_s"] for r in rec if r.get("full_rise_s")]
        starts = [r["startup_s"] for r in rec if r.get("startup_s")]
        lag = (statistics.median(rises) / b["full_rise_s"] - 1) * 100 if len(rises) >= 4 and b.get("full_rise_s") else 0.0
        slow_start = (statistics.median(starts) / b["startup_s"] - 1) * 100 if len(starts) >= 4 and b.get("startup_s") else 0.0
        if lag >= CLOUD_RULES["belt_lag_pct"] or slow_start >= 3 * CLOUD_RULES["belt_lag_pct"]:
            self.raise_alert(lift_id, "BELT_TENSION", "warning", f"Inspect drive belts / synchronising chains: travel time up {max(lag, 0):.0f}%",
                             f"Full-stroke travel {statistics.median(rises):.1f} s against {b['full_rise_s']:.1f} s baseline"
                             + (f"; start-up current settles {slow_start:.0f}% slower" if slow_start > 0 else "")
                             + ". Increased lag: inspect the drive belts or synchronising chains.", ts, source="Chain / belt tension")
        elif lag < CLOUD_RULES["belt_lag_pct"] / 2 and slow_start < CLOUD_RULES["belt_lag_pct"]:
            self.resolve_alert(lift_id, "BELT_TENSION", ts)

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
