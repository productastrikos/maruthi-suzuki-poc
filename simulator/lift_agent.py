"""Per-lift sensor model: produces the exact payloads each fitted sensor sends via the gateway, and runs the gateway's
edge rules (buzzer, then alarm + "Stop using" on carriage drift or a current spike)."""
import math
import random
from datetime import datetime

from shared import physics as ph
from shared.registry import EDGE_RULES, IST, LIFT_IOT, device_id

MOVING = ("raising", "settling", "releasing", "lowering")
LOWER_CURRENT_FACTOR = 0.55


def iso(ts):
    return datetime.fromtimestamp(ts, IST).isoformat(timespec="milliseconds")


class Supply:
    """Workshop supply voltage shared by all lifts on the same DB."""

    def __init__(self, seed=7):
        self.r = random.Random(seed)

    def phases(self, t):
        base = ph.V_NOMINAL + 2.6 * math.sin(t / 1900.0) + 1.4 * math.sin(t / 377.0)
        return [base + self.r.gauss(0.4, 0.5), base + self.r.gauss(-0.3, 0.5), base + self.r.gauss(0.6, 0.5)]


class LiftAgent:
    def __init__(self, meta, supply: Supply, t0: float):
        self.meta = meta
        self.id = meta["id"]
        self.gw = meta["gateway_id"]
        self.supply = supply
        self.r = random.Random(f"agent-{self.id}-{int(t0)}")
        tr = ph.lift_traits(self.id)
        self.speed_k = tr["speed_k"]
        self.energy_k = tr["energy_k"]
        self.gap0 = tr["gap0"]
        self.busy = tr["busy"]
        self.speed_f = 1.0
        self.energy_f = 1.0
        self.lock_skip_next = False
        self.oil_probe_fault = False
        self.rssi0 = self.r.randint(-76, -58)
        self.drop_p = 0.004
        self.low_r_phase = False
        self.oil_low = False
        if self.id == "FF-L02":
            self.energy_f, self.speed_f = 1.18, 0.95
        if self.id == "GF-L06":
            self.gap0 = 15.0
        if self.id == "FF-L04":
            self.oil_probe_fault = True
        if self.id == "FF-L10":
            self.rssi0, self.drop_p = -89, 0.015
        # field realities of this installation
        self.dead = False                                    # gateway not powered / not connecting
        self.flaky_link = self.id == "FF-L10"                # weak 4G: drops for 1-3 min, then bursts buffered data
        self.outage_until = None
        self.next_outage = t0 + self.r.uniform(200, 520)
        self.buffer = []
        self.no_pressure = True                              # screw-drive lift: no hydraulic pressure transmitter
        self.right_lock_misaligned = self.id == "GF-L08"     # right proximity switch never sees the pawl
        self.modbus_flaky = self.id == "GF-L07"              # RS485 timeouts on the energy meter
        self.clock_offset = 118.0 if self.id == "FF-L03" else 0.0   # gateway RTC drifting, NTP failing
        loss = {"FF-L10": 0.062, "GF-L07": 0.026}.get(self.id, self.r.uniform(0.002, 0.006))
        self.pkts_sent = self.r.randint(21000, 26500)
        self.pkts_lost = int(self.pkts_sent * loss)

        self.out_of_service = False
        self.state = "idle"
        self.h = 0.0
        self.target = 0.0
        self.load = 0.0
        self.p = 1.0
        self.i = 0.0
        self.locks = False
        self.lock_hold_until = None
        self.job_end = None
        self.adjust_at = None
        self.adjust_mm = 0.0
        self.inrush = False
        self.settle_left = 0.0
        self.kwh = 24 + self.r.uniform(0, 14)       # meter fitted with the kit ~7 months ago
        self.oil_temp = 33.0 + self.r.uniform(-1.5, 2.0)
        self.next_car = t0 + self.r.uniform(0.5, 32) * 60
        self.quick_next = None
        self.seq = {}
        self.boot = t0 - self.r.uniform(3, 40) * 86400
        self.last = {"slow": -1e9, "lock": -1e9, "oil": -1e9, "phase": -1e9, "hb": -1e9}
        self.prev_locks = None
        self.modbus_errors = 1180 + self.r.randint(0, 60) if self.modbus_flaky else self.r.randint(0, 6)
        # SME sensor kit: nuts, motors, lead screws, carriage sync, usage
        iot = LIFT_IOT.get(self.id) or {"cycles0": 0, "nut_gap": (3.8, 3.8), "nut_wear_mm_day": (0.0005, 0.0005), "sync_mm": 3.0,
                                        "greased_days_ago": [20]}
        self.cycles = iot["cycles0"]
        self.gap_l, self.gap_r = iot["nut_gap"]
        self.sync_k = iot["sync_mm"]
        self.sync_idle = iot.get("sync_idle_mm", ph.SYNC_IDLE_MM)
        self.ambient = iot.get("ambient_c", ph.AMBIENT_C)
        self.greased_at = t0 - iot["greased_days_ago"][0] * 86400
        self.temp_l = self.ambient + self.r.uniform(1.5, 4.0)
        self.temp_r = self.ambient + self.r.uniform(1.0, 3.5)
        self.diff = ph.SYNC_IDLE_MM
        self.at_home = True
        self.prev_home = None
        self.prev_state = "idle"
        self.alarm = False                 # "Stop using" alarm from an edge rule: the lift is not used until the ticket is closed
        self.buzz_until = 0.0
        self.jam_s = 0
        self.extra_sync = 0.0              # test hook: extra carriage drift (mm) to exercise the edge rules
        self.extra_current = 1.0           # test hook: current multiplier to exercise the jam rule
        self._events = []

    def link_up(self, t):
        if not self.flaky_link:
            return True
        if self.outage_until is not None:
            if t < self.outage_until:
                return False
            self.outage_until = None
            self.next_outage = t + self.r.uniform(300, 720)
            return True
        if t >= self.next_outage:
            self.outage_until = t + self.r.uniform(70, 160)
            return False
        return True

    # ------------------------------------------------------------------ control
    def set_greased(self, ts: float):
        """The lead-screw greasing job was completed (and approved) in the platform."""
        if ts and ts > self.greased_at:
            self.greased_at = ts

    def dry(self, t):
        return ph.dryness((t - self.greased_at) / 86400)

    def set_out_of_service(self, flag: bool, t: float):
        if not flag and self.alarm:
            self.alarm = False                   # ticket closed: lift re-synchronised / repaired
            self.extra_sync, self.extra_current = 0.0, 1.0
        if flag and not self.out_of_service:
            self.out_of_service = True
            self.state, self.h, self.locks = "idle", 0.0, False
            if self.id == "GF-L02":
                self.low_r_phase = True              # the supply fault that tripped this lift is still there
        elif not flag and self.out_of_service:
            self.out_of_service = False
            self.oil_low = False
            self.low_r_phase = False
            if self.id == "FF-L07":
                self.speed_f, self.gap0 = 1.0, 5.0
            self.next_car = t + self.r.uniform(1.5, 4) * 60

    def stage_unlocked_hold(self, t, delay_s):
        """Next vehicle on this lift is left on hydraulics without the locks for ~4-5 minutes."""
        self.lock_skip_next = True
        if self.out_of_service:
            return
        if self.state == "idle":
            self.next_car = t + delay_s
        else:
            # finish the vehicle that is on the lift now; the next one is the unlocked hold
            self.lock_skip_next = False
            if self.job_end is None or self.job_end > t + 20:
                self.job_end = t + 20
                self.job_dur = 20
            self.adjust_at = None
            self.quick_next = 45

    # ------------------------------------------------------------------ physics
    def _speed(self):
        return ph.RISE_SPEED_MMS * self.speed_k * self.speed_f * self.r.gauss(1, 0.01)

    def _hour_multiplier(self, t):
        h = ((t + 19800) % 86400) / 3600
        if h < 10:
            return 0.9
        if h < 13:
            return 1.0
        if h < 14:
            return 1.9
        if h < 17.5:
            return 1.0
        return 1.4

    def _start_car(self, t):
        _, self.load = ph.pick_vehicle(self.r)
        _, dur_min, work_h = ph.pick_job(self.r)
        self.target = work_h
        self.job_dur = dur_min * 60
        self.adjust_at = None
        if self.r.random() < 0.3 and work_h < 1500:
            self.adjust_mm = self.r.uniform(150, 300)
            self.adjust_at = "pending"
        self.state = "raising"
        self.inrush = True
        self.job_end = None

    def step(self, t, dt=1.0):
        """Advance the lift one tick; returns list of (endpoint, payload)."""
        speed = self._speed()
        motor = False
        if self.alarm and self.state in MOVING:
            self.state = "held"                  # alarm: the operator releases the hold-to-run button, the carriage stays put
        if self.out_of_service:
            self.state = "idle"
        elif self.state == "idle":
            self.p = max(0.6, self.p * 0.9 + self.r.gauss(0.1, 0.05))
            if t >= self.next_car:
                self._start_car(t)
        if self.state == "raising":
            motor = True
            self.h = min(self.target, self.h + speed * dt)
            self.p = ph.raise_pressure(self.load) * self.r.gauss(1, 0.012)
            self.locks = False
            if self.h >= self.target:
                self.state = "settling"
                self.settle_left = ph.LOCK_DROP_MM
        elif self.state == "settling":
            drop = min(self.settle_left, 18 * dt)
            self.h -= drop
            self.settle_left -= drop
            self.p = ph.static_pressure(self.load) * self.r.gauss(1, 0.01)
            if self.settle_left <= 0:
                self.state = "held"
                if self.lock_skip_next:
                    self.lock_skip_next = False
                    self.locks = False
                    self.lock_hold_until = t + self.r.uniform(250, 300)
                else:
                    self.locks = True
                    self.lock_hold_until = None
                if self.job_end is None:
                    self.job_end = t + self.job_dur
                    if self.adjust_at == "pending":
                        self.adjust_at = t + self.job_dur * self.r.uniform(0.3, 0.6)
        elif self.state == "held":
            if not self.locks and self.lock_hold_until and t >= self.lock_hold_until:
                # technician lowers the carriage onto the locks
                self.lock_hold_until = None
                self.state = "settling"
                self.settle_left = 12
            if self.locks:
                self.p = max(3.0, ph.LOCK_RESIDUAL_BAR * self.r.gauss(1, 0.08))
            else:
                self.p = ph.static_pressure(self.load) * self.r.gauss(0.995, 0.006)
            if self.state == "held" and isinstance(self.adjust_at, float) and t >= self.adjust_at:
                self.adjust_at = None
                self.state = "releasing"
                self.release_left = 30
                self.after_release = "raise_more"
            elif self.state == "held" and self.job_end and t >= self.job_end:
                self.state = "releasing"
                self.release_left = 30
                self.after_release = "lower"
        elif self.state == "releasing":
            motor = True
            step = min(self.release_left, speed * dt)
            self.h += step
            self.release_left -= step
            self.p = ph.raise_pressure(self.load) * self.r.gauss(1, 0.012)
            self.locks = False
            if self.release_left <= 0:
                if self.after_release == "raise_more":
                    self.target = min(1780, self.h + self.adjust_mm)
                    self.state = "raising"
                else:
                    self.state = "lowering"
        elif self.state == "lowering":
            motor = True                                   # screw drive: the motor also runs to lower
            self.h = max(0.0, self.h - ph.LOWER_SPEED_MMS * self.r.gauss(1, 0.02) * dt)
            self.p = ph.static_pressure(self.load) * 0.82 * self.r.gauss(1, 0.02) if self.h > 0 else 1.2
            self.locks = False
            if self.h <= 0:
                self.state = "idle"
                self.load = 0
                gap_min = self.r.uniform(10, 38) * self._hour_multiplier(t) * self.busy
                self.next_car = t + gap_min * 60
                if self.quick_next:
                    self.next_car = t + self.quick_next
                    self.quick_next = None
                    self.lock_skip_next = True

        # electrical
        v = self.supply.phases(t)
        if self.low_r_phase:
            v[0] = 196.0 + self.r.gauss(0, 1.1)
        dry = self.dry(t)
        if motor:
            i = ph.run_current(self.p, self.energy_k * self.energy_f * ph.screw_current_factor(dry)) * self.extra_current
            if self.state == "lowering":
                i *= LOWER_CURRENT_FACTOR                  # the load helps: lower current while lowering
            if self.inrush:
                i *= self.r.uniform(2.0, 2.5)
                self.inrush = False
            pf = ph.power_factor(self.p)
            currents = [i * self.r.gauss(1, 0.012), i * self.r.gauss(1, 0.012), i * self.r.gauss(1, 0.012)]
            kw = sum(vv * ii for vv, ii in zip(v, currents)) * pf / 1000
            self.kwh += kw * dt / 3600
            self.oil_temp += 0.035 * dt
        else:
            currents = [0.0, 0.0, 0.0]
            pf, kw = 0.0, 0.0
        self.oil_temp += (33.5 - self.oil_temp) * 0.0009 * dt
        self.i = sum(currents) / 3
        self._v, self._i, self._pf, self._kw = v, currents, pf, kw
        self._sme_step(t, dt, motor, dry)
        return self._emit(t)

    # ------------------------------------------------------------------ SME sensor kit + edge rules
    def _sme_step(self, t, dt, motor, dry):
        # motor casing temperature: heats while running (more with dry screws), cools to ambient
        for side in ("l", "r"):
            T = getattr(self, f"temp_{side}")
            if motor:
                T += (0.06 + 0.025 * dry) * dt * (self.i / 3.2 if self.i else 1) * (1.0 if side == "l" else 0.93)
            T += (self.ambient - T) * 0.0005 * dt                # casing cools slowly (about 30 min)
            setattr(self, f"temp_{side}", T)
        # carriage differential: drifts while the motors run, re-levelled at rest
        if motor:
            target = (self.sync_k + self.extra_sync) * self.r.gauss(1, 0.12)
            self.diff += (target - self.diff) * 0.35
        elif self.h <= 5:
            self.diff = 0.0                                      # both carriages down on their end stops
        else:
            self.diff += (self.sync_idle * self.r.gauss(1, 0.15) - self.diff) * 0.2
        # usage: one cycle each time the carriage leaves the floor
        self.at_home = self.h <= 5
        if self.prev_home and not self.at_home:
            self.cycles += 1
        self.prev_home = self.at_home
        # vibration / noise
        f = ph.hf_factor(dry)
        if motor:
            self._vib = (ph.VIB_RMS_G * (1 + 0.5 * dry) * self.r.gauss(1, 0.08), ph.VIB_RMS_G * (1 + 0.55 * dry) * self.r.gauss(1, 0.08),
                         ph.VIB_HF_G * f * self.r.gauss(1, 0.1), ph.VIB_HF_G * f * 1.04 * self.r.gauss(1, 0.1),
                         ph.NOISE_DB + 4 * dry + self.r.gauss(0, 1.2), self.r.random() < ph.noise_peak_p(dry))
        else:
            self._vib = (0.008 * self.r.gauss(1, 0.2), 0.008 * self.r.gauss(1, 0.2), 0.002, 0.002, 44 + self.r.gauss(0, 1.5), False)
        # ---- edge rules on the gateway (immediate): buzzer, then alarm + "Stop using" (never the motor circuit)
        self._events = []
        if motor and not self.alarm:
            d = abs(self.diff)
            if d >= EDGE_RULES["sync_stop_mm"]:
                self._trip(t, "SYNC_STOP", d, EDGE_RULES["sync_stop_mm"], "Carriages out of step beyond the stop limit")
            elif d >= EDGE_RULES["sync_buzzer_mm"] and t >= self.buzz_until:
                self.buzz_until = t + 60
                self._events.append(("edge-event", {"gateway_id": self.gw, "lift_id": self.id, "ts": iso(t), "rule": "SYNC_BUZZER",
                                                    "action": "BUZZER", "value": round(d, 1), "limit": EDGE_RULES["sync_buzzer_mm"],
                                                    "detail": "Carriages out of step: buzzer sounded"}))
            normal = ph.run_current(self.p, self.energy_k * self.energy_f * ph.screw_current_factor(dry))
            if self.state == "lowering":
                normal *= LOWER_CURRENT_FACTOR
            if not self.inrush and self.i > EDGE_RULES["jam_current_x"] * normal * 1.0 and self.state in ("raising", "releasing", "lowering"):
                self.jam_s += dt
                if self.jam_s >= EDGE_RULES["jam_hold_s"]:
                    self._trip(t, "JAM_STOP", self.i, EDGE_RULES["jam_current_x"] * normal, "Current spike: possible jam")
            else:
                self.jam_s = 0

    def _trip(self, t, rule, value, limit, detail):
        """Alarm, beacon and "Stop using" on the panel. The kit never switches the motor circuit (relay cut-off: OEM option,
        not fitted); the operator releases the hold-to-run button, so the carriage stops where it is."""
        self.alarm = True
        self.jam_s = 0
        self.state = "held"
        self._events.append(("edge-event", {"gateway_id": self.gw, "lift_id": self.id, "ts": iso(t), "rule": rule,
                                            "action": "ALARM_STOP", "value": round(value, 1), "limit": round(limit, 1),
                                            "detail": detail + ": alarm, beacon and Stop using shown"}))

    # ------------------------------------------------------------------ payloads
    def _env(self, prefix, t):
        dev = device_id(prefix, self.id)
        self.seq[dev] = self.seq.get(dev, 0) + 1
        return {"gateway_id": self.gw, "device_id": dev, "lift_id": self.id, "ts": iso(t), "seq": self.seq[dev]}

    def _emit(self, t):
        out = []
        fast = self.state in MOVING
        if fast or t - self.last["slow"] >= 5:
            self.last["slow"] = t
            p = max(0.0, self.p)
            if not self.no_pressure:
                out.append(("hydraulic-pressure", {**self._env("PT", t), "readings": {
                    "ma": round(ph.pressure_to_ma(p), 3), "bar": round(p, 1)}}))
            if self.modbus_flaky and self.r.random() < 0.07:
                self.modbus_errors += 1          # meter did not answer the poll
            else:
                v, i = self._v, self._i
                out.append(("energy-meter", {**self._env("EM", t), "modbus": {"slave_id": 1, "baud": 9600}, "readings": {
                    "v_r": round(v[0], 1), "v_y": round(v[1], 1), "v_b": round(v[2], 1),
                    "i_r": round(i[0], 2), "i_y": round(i[1], 2), "i_b": round(i[2], 2),
                    "kw": round(self._kw, 3), "pf": round(self._pf, 2), "hz": round(50 + self.r.gauss(0, 0.03), 2),
                    "kwh_import": round(self.kwh, 4)}}))
        if self.locks != self.prev_locks or t - self.last["lock"] >= 30:
            self.prev_locks = self.locks
            self.last["lock"] = t
            out.append(("lock-status", {**self._env("LK", t), "readings": {
                "left_locked": self.locks, "right_locked": self.locks and not self.right_lock_misaligned}}))
        if t - self.last["phase"] >= 15:
            self.last["phase"] = t
            tripped = self.low_r_phase
            out.append(("phase-monitor", {**self._env("PM", t), "readings": {
                "relay": "TRIPPED" if tripped else "HEALTHY", "fault": "UNDER_VOLTAGE" if tripped else None}}))
        moving = self.state in MOVING and not self.alarm
        if moving or t - self.last.get("ch", -1e9) >= 30:
            self.last["ch"] = t
            out.append(("carriage-height", {**self._env("CH", t), "readings": {
                "height_l_mm": round(max(0.0, self.h + self.diff / 2), 1), "height_r_mm": round(max(0.0, self.h - self.diff / 2), 1),
                "diff_mm": round(self.diff, 1)}}))
        if moving or t - self.last.get("vb", -1e9) >= 30:
            self.last["vb"] = t
            rl, rr, hl, hr, db, peak = self._vib
            out.append(("vibration", {**self._env("VB", t), "readings": {
                "rms_l_g": round(rl, 4), "rms_r_g": round(rr, 4), "hf_l_g": round(hl, 4), "hf_r_g": round(hr, 4),
                "noise_db": round(db, 1), "noise_peak": peak, "motor_on": moving}}))
        if t - self.last.get("mt", -1e9) >= (5 if moving else 30):
            self.last["mt"] = t
            out.append(("motor-temp", {**self._env("MT", t), "readings": {"temp_l_c": round(self.temp_l, 1), "temp_r_c": round(self.temp_r, 1)}}))
        rested = self.state == "held" and self.prev_state != "held"
        if rested or t - self.last.get("ng", -1e9) >= 60:
            self.last["ng"] = t
            loaded = self.load > 0 and self.h > 5
            sag = 0.08 if loaded else 0.0                     # thread clearance closes a little under load
            out.append(("nut-gap", {**self._env("NG", t), "readings": {
                "gap_l_mm": round(self.gap_l - sag + self.r.gauss(0, 0.02), 2), "gap_r_mm": round(self.gap_r - sag + self.r.gauss(0, 0.02), 2),
                "loaded": loaded, "height_mm": round(self.h)}}))
        self.prev_state = self.state
        if self.at_home != getattr(self, "_rs_prev", None) or t - self.last.get("rs", -1e9) >= 60:
            self._rs_prev = self.at_home
            self.last["rs"] = t
            out.append(("reed-switch", {**self._env("RS", t), "readings": {"at_home": self.at_home, "cycle_count": self.cycles}}))
        out.extend(self._events)
        if t - self.last["hb"] >= 30:
            self.last["hb"] = t
            out.append(("gateway-heartbeat", {
                "gateway_id": self.gw, "lift_id": self.id, "ts": iso(t + self.clock_offset), "model": "ESP32 industrial IoT gateway",
                "fw": "2.3.7" if self.id in ("GF-L07", "FF-L03") else "2.4.1", "uptime_s": int(t - self.boot), "network": "4G",
                "rssi_dbm": int(self.rssi0 + self.r.gauss(0, 2.2)), "queue_depth": len(self.buffer),
                "modbus_errors": self.modbus_errors, "cpu_temp_c": round(44 + self.r.gauss(0, 1.5), 1),
                "ntp_synced": self.clock_offset == 0, "pkts_sent_24h": self.pkts_sent, "pkts_lost_24h": self.pkts_lost}))
        # occasional dropped packet on the cellular link (never drop safety-relevant lock changes)
        kept = [(ep, p) for ep, p in out if ep in ("lock-status", "edge-event") or self.r.random() > self.drop_p]
        self.pkts_sent += len(kept)
        self.pkts_lost += len(out) - len(kept)
        return kept
