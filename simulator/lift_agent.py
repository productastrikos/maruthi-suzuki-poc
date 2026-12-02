"""Per-lift sensor model: produces the exact payloads each fitted sensor sends via the gateway."""
import math
import random
from datetime import datetime

from shared import physics as ph
from shared.registry import IST, device_id

MOVING = ("raising", "settling", "releasing", "lowering")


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
        self.no_pressure = self.id in ("GF-L01", "FF-L06")   # transmitter not commissioned
        self.right_height_fault = self.id == "GF-L02"        # right ultrasonic out of range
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
    def set_out_of_service(self, flag: bool, t: float):
        if flag and not self.out_of_service:
            self.out_of_service = True
            self.state, self.h, self.locks = "idle", 0.0, False
            if self.id == "FF-L07":
                self.oil_low = True
            if self.id == "GF-L03":
                self.low_r_phase = True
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

    def _gap(self):
        return self.gap0 * min(1.0, self.h / 1200.0) if self.h > 0 else 0.0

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
        if motor:
            i = ph.run_current(self.p, self.energy_k * self.energy_f)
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
        return self._emit(t)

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
            gap = self._gap()
            hl = max(0.0, self.h + gap / 2 + self.r.gauss(0, 1.2)) if self.h > 0 else abs(self.r.gauss(1.5, 0.8))
            hr = max(0.0, self.h - gap / 2 + self.r.gauss(0, 1.2)) if self.h > 0 else abs(self.r.gauss(1.5, 0.8))
            rd = {"left_mm": round(hl), "right_mm": round(hr),
                  "left_ma": round(ph.mm_to_ma(hl), 3), "right_ma": round(ph.mm_to_ma(hr), 3)}
            if self.right_height_fault:
                rd["right_mm"], rd["right_ma"] = None, round(self.r.uniform(3.55, 3.66), 2)
            out.append(("column-height", {**self._env("US", t), "readings": rd}))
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
        if t - self.last["oil"] >= 30:
            self.last["oil"] = t
            temp = self.oil_temp + self.r.gauss(0, 0.15)
            rd = {"level_ok": not self.oil_low}
            if self.oil_probe_fault:
                rd.update({"temp_c": None, "pt100_ohm": None, "probe_fault": "OPEN_CIRCUIT"})
            else:
                rd.update({"temp_c": round(temp, 1), "pt100_ohm": round(ph.pt100_ohm(temp), 2), "probe_fault": None})
            out.append(("oil-health", {**self._env("OIL", t), "readings": rd}))
        if t - self.last["phase"] >= 15:
            self.last["phase"] = t
            tripped = self.low_r_phase
            out.append(("phase-monitor", {**self._env("PM", t), "readings": {
                "relay": "TRIPPED" if tripped else "HEALTHY", "fault": "UNDER_VOLTAGE" if tripped else None}}))
        if t - self.last["hb"] >= 30:
            self.last["hb"] = t
            out.append(("gateway-heartbeat", {
                "gateway_id": self.gw, "lift_id": self.id, "ts": iso(t + self.clock_offset), "model": "WittelB WIN-GW-4G+RS485",
                "fw": "2.3.7" if self.id in ("GF-L07", "FF-L03") else "2.4.1", "uptime_s": int(t - self.boot), "network": "4G",
                "rssi_dbm": int(self.rssi0 + self.r.gauss(0, 2.2)), "queue_depth": len(self.buffer),
                "modbus_errors": self.modbus_errors, "cpu_temp_c": round(44 + self.r.gauss(0, 1.5), 1),
                "ntp_synced": self.clock_offset == 0, "pkts_sent_24h": self.pkts_sent, "pkts_lost_24h": self.pkts_lost}))
        # occasional dropped packet on the cellular link (never drop safety-relevant lock changes)
        kept = [(ep, p) for ep, p in out if ep == "lock-status" or self.r.random() > self.drop_p]
        self.pkts_sent += len(kept)
        self.pkts_lost += len(out) - len(kept)
        return kept
