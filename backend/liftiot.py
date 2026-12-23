"""Two-post lift IoT, as the SME specified it (REQ035).

Components and sensors ......... shared/registry.py (COMPONENTS, SENSOR_TYPES)
Edge rules (on the gateway) .... simulator/lift_agent.py: buzzer at 15 mm carriage differential; alarm, beacon and "Stop using"
                                 at 20 mm or on a current spike (possible jam). The kit never switches the motor circuit (relay
                                 cut-off: OEM option, not fitted). Reported to /api/v1/devices/gateway/edge-event
Immediate cloud rules .......... backend/engine.py: nut gap, motor temperature, sync drift, safety-latch verification
Predictive cloud rules ......... here: motor-current creep against the lift's own baseline (dry lead screws / worn nuts),
                                 greasing every 500 lift cycles or earlier on friction, over-utilisation, nut-wear forecast
Health score ................... here: Good / Watch / Act now per part; lift score = 100 - 10 per Watch - 30 per Act now
A critical alert opens a breakdown ticket (engine.AUTO_TICKET, wired in app.py).
"""
import statistics
import time

from shared.registry import (CLOUD_RULES, COMPONENTS, EDGE_RULES, GATEWAY_MODEL, GATEWAY_OPTIONS, LIFT_BY_ID, LIFT_IDS, LIFT_SPEC,
                             SENSOR_TYPES, device_id)

from .analytics import DAY, day_start

LUBE_PLAN = "PL-{lid}-M"
RULE_EVERY_S = 30


def _med(v):
    v = [x for x in v if x is not None]
    return statistics.median(v) if v else None


def _pct(v, p):
    v = sorted(x for x in v if x is not None)
    if not v:
        return None
    return v[min(len(v) - 1, max(0, int(round(p * (len(v) - 1)))))]


STATUS_WORD = {"good": "Good", "warn": "Watch", "bad": "Act now"}
POINTS = {"good": 0, "warn": 10, "bad": 30}          # points a part takes off the lift's 100
# limits that are not in the SME's plan, kept in one place (to be confirmed on the pilot lifts)
SIMPLE_LIMITS = {
    "nut_watch_mm": 2.0,          # nut gap: Watch below this (Act now below CLOUD_RULES nut_gap_replace_mm, 1.5 mm)
    "vib_act_x": 2.5,             # friction vibration: Act now at this multiple of baseline (Watch at lube_friction_hf_x, 1.6x)
    "sync_watch_mm": 10.0,        # carriage difference: Watch at this (Act now at the 15 mm buzzer limit)
    "usage_watch_share": 0.75,    # busiest day above 75% of the rated cycles = Watch (above 100% = Act now)
}


def _fmt_int(n):
    return f"{int(n):,}"


class LiftIoT:
    def __init__(self, analytics, planner):
        self.a = analytics
        self.e = analytics.e
        self.db = analytics.db
        self.planner = planner
        self._stats = {}
        self._last_rules = 0.0

    # ------------------------------------------------------------------ figures per lift
    def last_greased(self, lid):
        r = self.db.one("SELECT MAX(ts) t FROM service_log WHERE plan_id=?", (LUBE_PLAN.format(lid=lid),))
        return r["t"] if r and r["t"] else None

    def stats(self, lid, now=None):
        now = now or time.time()
        c = self._stats.get(lid)
        if c and now - c[0] < 15:
            return c[1]
        L = self.e.lifts[lid]
        b = self.e.baselines.get(lid) or {}
        greased = self.last_greased(lid)
        since = greased or now - CLOUD_RULES["lube_fallback_days"] * DAY
        cyc_since = self.db.one("SELECT COUNT(*) n FROM sessions WHERE lift_id=? AND start_ts > ?", (lid, since))["n"]
        cols = ("start_ts, raise_current_a, vib_hf_g, vib_rms_g, noise_peaks, motor_run_s, sync_max_mm, motor_temp_max_c, "
                "nut_gap_l_mm, nut_gap_r_mm, full_rise_s, startup_s, loaded_s, unloaded_s, latch_checks, latch_ok")
        # the last 40 lifts: enough to even out the mix of light and heavy cars
        rec = self.db.q(f"SELECT {cols} FROM sessions WHERE lift_id=? ORDER BY start_ts DESC LIMIT 40", (lid,))[::-1]
        # friction is judged on cycles since the last greasing only: right after a greasing the screws count as fresh
        fresh = [r for r in rec if greased and r["start_ts"] > greased]
        fric = fresh if greased and now - greased < 7 * DAY else rec
        just_greased = greased is not None and now - greased < 7 * DAY and len(fresh) < 5
        cur = None if just_greased else _med([r["raise_current_a"] for r in fric])
        hf = None if just_greased else _med([r["vib_hf_g"] for r in fric])
        rms = _med([r["vib_rms_g"] for r in fric]) if fric else None
        run_s = sum(r["motor_run_s"] or 0 for r in fric)
        noise_pm = sum(r["noise_peaks"] or 0 for r in fric) / run_s * 60 if run_s and not just_greased else None
        creep = (cur / b["raise_current_a"] - 1) * 100 if cur and b.get("raise_current_a") else None
        hf_x = hf / b["vib_hf_g"] if hf and b.get("vib_hf_g") else None
        rise = _med([r["full_rise_s"] for r in rec])
        lag = (rise / b["full_rise_s"] - 1) * 100 if rise and b.get("full_rise_s") else None
        sync_p95 = _pct([r["sync_max_mm"] for r in rec], 0.95)
        # nut gap now (sensor) or from the last cycle, and the wear rate over 90 days (least squares on daily minima)
        last = rec[-1] if rec else {}
        gap_l = L.nut_gap["l"] if L.nut_gap["l"] is not None else last.get("nut_gap_l_mm")
        gap_r = L.nut_gap["r"] if L.nut_gap["r"] is not None else last.get("nut_gap_r_mm")
        wear = self._wear_per_day(lid, now)
        gmin = min(g for g in (gap_l, gap_r) if g is not None) if gap_l is not None or gap_r is not None else None
        days_to_replace = (gmin - CLOUD_RULES["nut_gap_replace_mm"]) / wear if gmin is not None and wear and wear > 0 else None
        t0 = day_start(now)
        today = self.db.q("SELECT motor_temp_max_c, loaded_s, unloaded_s FROM sessions WHERE lift_id=? AND start_ts >= ?", (lid, t0))
        month = self.db.one("SELECT COUNT(*) n, COALESCE(SUM(latch_checks),0) c, COALESCE(SUM(latch_ok),0) k, "
                            "COALESCE(SUM(loaded_s),0) ld, COALESCE(SUM(unloaded_s),0) ul FROM sessions WHERE lift_id=? AND start_ts > ?",
                            (lid, now - 30 * DAY))
        per_day = self.db.q("SELECT CAST((start_ts + 19800) / 86400 AS INTEGER) d, COUNT(*) n FROM sessions WHERE lift_id=? AND start_ts > ? "
                            "GROUP BY d", (lid, now - 30 * DAY))
        S = L.session
        temps = [x for x in (L.motor_temp["l"], L.motor_temp["r"]) if x is not None]
        res = {
            "baseline": b, "greased_at": greased, "cycles_since_grease": cyc_since, "just_greased": just_greased,
            "raise_current_a": cur, "current_creep_pct": creep, "vib_hf_g": hf, "vib_rms_g": rms, "hf_x": hf_x,
            "noise_per_min": noise_pm, "full_rise_s": rise, "travel_lag_pct": lag, "sync_p95_mm": sync_p95,
            "sync_now_mm": L.height["diff"], "gap_l": gap_l, "gap_r": gap_r, "gap_min": gmin, "wear_mm_day": wear,
            "days_to_replace": days_to_replace,
            "temp_now": max(temps) if temps else None,
            "temp_max_today": max([r["motor_temp_max_c"] or 0 for r in today] + temps + [self._trip_temp(lid, t0)]) or None,
            "cycles_today": len(today) + (1 if S else 0), "cycles_total": L.cycle_count,
            "loaded_s_today": sum(r["loaded_s"] or 0 for r in today), "unloaded_s_today": sum(r["unloaded_s"] or 0 for r in today),
            "loaded_s_30d": month["ld"], "unloaded_s_30d": month["ul"],
            "cycles_30d": month["n"], "avg_cycles_day": round(sum(r["n"] for r in per_day) / max(1, len(per_day)), 1),
            "max_cycles_day": max([r["n"] for r in per_day] + [0]),
            "latch_checks_30d": month["c"], "latch_ok_30d": month["k"],
        }
        self._stats[lid] = (now, res)
        return res

    def _trip_temp(self, lid, t0):
        trip = self.db.get_meta("lift_trip") or {}
        return float(trip.get("motor_temp_c") or 0) if trip.get("lift_id") == lid and (trip.get("ts") or 0) >= t0 else 0.0

    def _wear_per_day(self, lid, now):
        rows = self.db.q("SELECT CAST((start_ts + 19800) / 86400 AS INTEGER) d, MIN(MIN(nut_gap_l_mm, nut_gap_r_mm)) g FROM sessions "
                         "WHERE lift_id=? AND start_ts > ? AND nut_gap_l_mm IS NOT NULL GROUP BY d", (lid, now - 90 * DAY))
        if len(rows) < 10:
            return None
        xs = [r["d"] for r in rows]
        ys = [r["g"] for r in rows]
        mx, my = statistics.mean(xs), statistics.mean(ys)
        den = sum((x - mx) ** 2 for x in xs)
        slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den if den else 0.0
        return -slope if slope < 0 else 0.0

    # ------------------------------------------------------------------ health: a traffic light per part, one simple score
    # Each part is Good, Watch or Act now from one plain rule with two limits (SIMPLE_LIMITS). The lift's status is its worst
    # part; its score is 100, minus 10 for every part on Watch and 30 for every part on Act now. No weights, no blending.
    def components(self, lid, now=None):
        now = now or time.time()
        st = self.stats(lid, now)
        L = self.e.lifts[lid]
        active = {t for (l, t) in self.e.active_alerts if l == lid}
        R, S = CLOUD_RULES, SIMPLE_LIMITS
        out = []

        def level(watch, act):
            return "bad" if act else "warn" if watch else "good"

        # load & safety nuts: the smallest gap between load nut and safety nut
        g = st["gap_min"]
        if g is None:
            t_n, head, why = "warn", "No reading yet", ["No nut-gap reading received from this lift"]
        else:
            t_n = level(g < S["nut_watch_mm"], g < R["nut_gap_replace_mm"] or "NUT_SETTLED" in active)
            side = "Right" if (st["gap_r"] or 9) <= (st["gap_l"] or 9) else "Left"
            head = f"Gap L {st['gap_l']:.1f} / R {st['gap_r']:.1f} mm"
            why = [f"{side} nut gap {g:.1f} mm: Good above {S['nut_watch_mm']:.1f} mm, Act now below {R['nut_gap_replace_mm']} mm "
                   f"(new nut {R['nut_gap_new_mm']:.1f} mm, stop at {R['nut_gap_stop_mm']} mm)"]
            if st["days_to_replace"] is not None:
                d = st["days_to_replace"]
                why.append(f"Wearing {st['wear_mm_day'] * 30:.2f} mm a month: replacement in about "
                           + (f"{d / 30:.0f} months" if d > 60 else f"{d:.0f} days"))
        out.append({"key": "nuts", "tone": t_n, "headline": head, "reasons": why,
                    "rule": f"Good above {S['nut_watch_mm']:.1f} mm · Watch {R['nut_gap_replace_mm']}–{S['nut_watch_mm']:.1f} mm · Act now below {R['nut_gap_replace_mm']} mm",
                    "metrics": [{"label": "Gap left", "value": st["gap_l"], "unit": "mm", "limit": f"act now < {R['nut_gap_replace_mm']}"},
                                {"label": "Gap right", "value": st["gap_r"], "unit": "mm", "limit": f"act now < {R['nut_gap_replace_mm']}"}]})

        # drive motors: hottest casing today, supply voltage, protection trips
        t_max = st["temp_max_today"] or 0
        v = L.v or {}
        vs = [v.get(k) for k in "ryb" if v.get(k)]
        imb = (max(vs) - min(vs)) / (sum(vs) / len(vs)) * 100 if vs else 0
        supply_bad = bool(vs) and (min(vs) < 207 or imb > 4) or bool(active & {"UNDER_VOLTAGE", "PHASE_IMBALANCE"})
        tripped = bool(active & {"PHASE_FAULT", "MOTOR_TRIP", "MOTOR_OVERHEAT"})
        t_m = level(t_max >= R["motor_temp_warn_c"] or supply_bad, t_max >= R["motor_temp_stop_c"] or tripped)
        why = []
        if tripped:
            why.append("The motor protection tripped (supply fault or overload)")
        if t_max:
            why.append(f"Hottest motor casing today {t_max:.0f} °C (Watch at {R['motor_temp_warn_c']:.0f} °C, Act now at {R['motor_temp_stop_c']:.0f} °C)")
        if vs:
            why.append(f"Supply R / Y / B {' / '.join(f'{x:.0f}' for x in vs)} V, imbalance {imb:.1f}% (Watch below 207 V or above 4%)")
        if st["raise_current_a"]:
            why.append(f"Raise current {st['raise_current_a']:.2f} A (baseline {st['baseline'].get('raise_current_a', 0):.2f} A)")
        out.append({"key": "motors", "tone": t_m, "headline": f"{st['temp_now']:.0f} °C now" if st["temp_now"] else "No reading yet",
                    "reasons": why or ["Temperature and supply normal"],
                    "rule": f"Watch at {R['motor_temp_warn_c']:.0f} °C or a poor supply · Act now at {R['motor_temp_stop_c']:.0f} °C or a trip",
                    "metrics": [{"label": "Motor temp L / R", "value": f"{L.motor_temp['l'] or 0:.0f} / {L.motor_temp['r'] or 0:.0f}", "unit": "°C",
                                 "limit": f"watch {R['motor_temp_warn_c']:.0f}"},
                                {"label": "Current now", "value": round(L.i_avg, 2), "unit": "A", "limit": None},
                                {"label": "Supply R / Y / B", "value": " / ".join(f"{v.get(k):.0f}" if v.get(k) else "–" for k in "ryb"),
                                 "unit": "V", "limit": None}]})

        # lead screws & bearings: friction = motor current creep and high-frequency vibration against the lift's own baseline
        creep, hfx = st["current_creep_pct"], st["hf_x"]
        vm = L.vib_moving or {}
        c_, h_ = creep or 0, hfx or 0
        t_s = "good" if st.get("just_greased") else level(c_ >= R["current_creep_warn_pct"] or h_ >= R["lube_friction_hf_x"],
                                                            c_ >= R["current_creep_alert_pct"] or h_ >= S["vib_act_x"])
        why = []
        if st.get("just_greased"):
            why.append("Greased just now: friction is measured again from the next lifts")
        if creep is not None:
            why.append(f"Motor current {creep:+.0f}% against the lift's well-greased baseline (Watch at +{R['current_creep_warn_pct']:.0f}%, "
                       f"Act now at +{R['current_creep_alert_pct']:.0f}%)")
        if hfx is not None:
            why.append(f"High-frequency vibration {hfx:.1f}x baseline (Watch at {R['lube_friction_hf_x']}x, Act now at {S['vib_act_x']}x)")
        if st["noise_per_min"] is not None:
            why.append(f"{st['noise_per_min']:.1f} friction noise spikes per motor-minute")
        why.append(f"{_fmt_int(st['cycles_since_grease'])} lift cycles since the last greasing (grease every {R['lube_every_cycles']})")
        out.append({"key": "screws", "tone": t_s,
                    "headline": (f"Current {creep:+.0f}% · vibration {hfx:.1f}x" if creep is not None and hfx is not None
                                 else "Freshly greased" if st.get("just_greased") else "Building baseline"),
                    "reasons": why,
                    "rule": f"Watch at +{R['current_creep_warn_pct']:.0f}% current or {R['lube_friction_hf_x']}x vibration · "
                            f"Act now at +{R['current_creep_alert_pct']:.0f}% or {S['vib_act_x']}x",
                    "metrics": [{"label": "HF vibration, last lift", "value": round(max(vm.get("hf_l") or 0, vm.get("hf_r") or 0), 3), "unit": "g",
                                 "limit": f"{hfx:.1f}x baseline" if hfx else None},
                                {"label": "Current vs baseline", "value": f"{creep:+.0f}%" if creep is not None else "–", "unit": "",
                                 "limit": f"watch +{R['current_creep_warn_pct']:.0f}%"},
                                {"label": "Noise, last lift", "value": vm.get("noise_db"), "unit": "dB", "limit": None}]})

        # carriage synchronisation: the worst left / right difference while lifting, and edge-rule events
        p95 = st["sync_p95_mm"] or 0
        events = self.db.q("SELECT rule, ts, value FROM lift_events WHERE lift_id=? AND ts > ? ORDER BY ts DESC", (lid, now - 30 * DAY))
        t_y = level(p95 >= S["sync_watch_mm"] or bool(events), p95 >= EDGE_RULES["sync_buzzer_mm"] or "SYNC_STOP" in active)
        why = [f"Largest left / right difference while lifting {p95:.1f} mm (Watch at {S['sync_watch_mm']:.0f} mm, Act now at "
               f"{EDGE_RULES['sync_buzzer_mm']:.0f} mm, where the buzzer sounds)" if st["sync_p95_mm"] is not None else "No carriage height reading yet"]
        if events:
            why.append(f"{len(events)} buzzer / stop events in the last 30 days")
        if st["travel_lag_pct"] is not None:
            why.append(f"Full-stroke travel time {st['travel_lag_pct']:+.0f}% against baseline (drive check at +{R['belt_lag_pct']:.0f}%)")
        out.append({"key": "sync", "tone": t_y,
                    "headline": f"{abs(st['sync_now_mm']):.1f} mm now" if st["sync_now_mm"] is not None else "No reading yet", "reasons": why,
                    "rule": f"Watch at {S['sync_watch_mm']:.0f} mm or a buzzer in 30 days · Act now at {EDGE_RULES['sync_buzzer_mm']:.0f} mm or a stop",
                    "metrics": [{"label": "Height L / R", "value": f"{L.height['l'] or 0:.0f} / {L.height['r'] or 0:.0f}", "unit": "mm", "limit": None},
                                {"label": "Difference", "value": st["sync_now_mm"], "unit": "mm", "limit": f"stop {EDGE_RULES['sync_stop_mm']:.0f}"}]})

        # usage & duty cycle: the busiest day in the last 30 days against the rated cycles a day
        rated = LIFT_SPEC["rated_cycles_per_day"]
        busiest = st["max_cycles_day"]
        t_u = level(busiest > S["usage_watch_share"] * rated, busiest > rated)
        ld, ul = st["loaded_s_30d"], st["unloaded_s_30d"]
        why = [f"Busiest day {busiest} cycles, average {st['avg_cycles_day']} a day (Watch above {S['usage_watch_share'] * rated:.0f}, "
               f"Act now above the rated {rated})", f"{st['cycles_today']} cycles today",
               f"Motor runtime, last 30 days: loaded {ld / 3600:.1f} h, unloaded {ul / 3600:.1f} h"]
        if st["cycles_total"]:
            why.append(f"{_fmt_int(st['cycles_total'])} cycles since commissioning (reed switch counter)")
        out.append({"key": "usage", "tone": t_u, "headline": f"{st['cycles_today']} cycles today", "reasons": why,
                    "rule": f"Watch above {S['usage_watch_share'] * rated:.0f} cycles a day · Act now above the rated {rated}",
                    "metrics": [{"label": "Total cycles", "value": _fmt_int(st["cycles_total"]) if st["cycles_total"] else "–", "unit": "", "limit": None},
                                {"label": "Loaded / unloaded today", "value": f"{st['loaded_s_today'] / 60:.0f} / {st['unloaded_s_today'] / 60:.0f}",
                                 "unit": "min", "limit": None}]})

        names = {c["key"]: c for c in COMPONENTS}
        for c in out:
            c.update({"name": names[c["key"]]["name"], "failure": names[c["key"]]["failure"], "sensor": names[c["key"]]["sensor"],
                      "metric": names[c["key"]]["metric"], "status": STATUS_WORD[c["tone"]], "points": POINTS[c["tone"]]})
        return out

    def health(self, lid, now=None, comps=None):
        """Score = 100 − 10 per part on Watch − 30 per part on Act now. Status = the worst part (Out of use while a breakdown
        ticket is open). Reasons = every part that is not Good, worst first."""
        now = now or time.time()
        comps = comps or self.components(lid, now)
        watch = [c for c in comps if c["tone"] == "warn"]
        act = [c for c in comps if c["tone"] == "bad"]
        score = max(0, 100 - sum(c["points"] for c in comps))
        down = lid in self.a.open_tickets()
        tone = "bad" if down or act else "warn" if watch else "good"
        status = "Out of use" if down else STATUS_WORD[tone]
        reasons = [{"tone": "bad", "text": "Breakdown ticket open: the lift is out of use"}] if down else []
        reasons += [{"tone": c["tone"], "text": f"{c['name']}: {c['reasons'][0]}"} for c in act + watch]
        if not reasons:
            reasons.append({"tone": "good", "text": "All five parts are Good"})
        return {"score": score, "tone": tone, "status": status, "reasons": reasons, "watch": len(watch), "act_now": len(act),
                "formula": f"100 − 10 × {len(watch)} on Watch − 30 × {len(act)} on Act now = {score}"}

    # ------------------------------------------------------------------ maintenance workflows
    def lube(self, lid, now=None):
        now = now or time.time()
        st = self.stats(lid, now)
        R = CLOUD_RULES
        plan = self.planner.plan(LUBE_PLAN.format(lid=lid), now)
        trig = (self.db.get_meta("lube_triggers") or {}).get(lid)
        n, every = st["cycles_since_grease"], R["lube_every_cycles"]
        friction = (st["current_creep_pct"] or 0) >= R["current_creep_warn_pct"] and (st["hf_x"] or 0) >= R["lube_friction_hf_x"]
        rate = max(1.0, st["avg_cycles_day"])
        return {"plan_id": plan["id"] if plan else None, "task": plan["task"] if plan else None,
                "due": plan["due"] if plan else None, "days_left": plan["days_left"] if plan else None, "state": plan["state"] if plan else None,
                "cycles_since": n, "every_cycles": every, "pct": min(100, round(n / every * 100)),
                "cycles_left": max(0, every - n), "days_to_500": round(max(0, every - n) / rate, 1),
                "friction": friction, "current_creep_pct": st["current_creep_pct"], "hf_x": st["hf_x"],
                "greased_at": st["greased_at"], "fallback_days": R["lube_fallback_days"], "trigger": trig}

    def tick(self, now=None, force=False):
        """Cloud predictive rules; run from the platform ticker."""
        now = now or time.time()
        if not force and now - self._last_rules < RULE_EVERY_S:
            return
        self._last_rules = now
        self._stats.clear()
        R = CLOUD_RULES
        triggers = self.db.get_meta("lube_triggers") or {}
        changed = False
        for lid in LIFT_IDS:
            st = self.stats(lid, now)
            creep, hfx = st["current_creep_pct"], st["hf_x"]
            # motor current creep against baseline: dry lead screws or worn nuts, long before failure
            if creep is not None and creep >= R["current_creep_warn_pct"]:
                worse = creep >= R["current_creep_alert_pct"]
                self.e.raise_alert(lid, "CURRENT_CREEP", "warning",
                                   f"Motor current up {creep:.0f}% on a standard lift" + (" – act now" if worse else ""),
                                   f"Median raise current {st['raise_current_a']:.2f} A against a {st['baseline']['raise_current_a']:.2f} A baseline "
                                   f"(+{R['current_creep_warn_pct']:.0f}% warns, +{R['current_creep_alert_pct']:.0f}% is serious). "
                                   "Signals dry lead screws or worn nuts long before a failure.", now, source="Predictive alert")
            elif creep is not None and creep < R["current_creep_warn_pct"] - 4:
                self.e.resolve_alert(lid, "CURRENT_CREEP", now)
            # greasing: every 500 cycles, or earlier on friction (current creep + high-frequency vibration)
            t = triggers.get(lid)
            greased = st["greased_at"] or 0
            if t and greased > t["ts"]:                   # the greasing job was done and approved: counter restarts
                triggers.pop(lid)
                self.e.resolve_alert(lid, "LUBE_DUE", now)
                changed = True
                t = None
            friction = (creep or 0) >= R["current_creep_warn_pct"] and (hfx or 0) >= R["lube_friction_hf_x"]
            if not t and (st["cycles_since_grease"] >= R["lube_every_cycles"] or friction):
                reason = (f"{st['cycles_since_grease']} lift cycles since the last greasing (every {R['lube_every_cycles']})"
                          if st["cycles_since_grease"] >= R["lube_every_cycles"] else
                          f"friction: motor current +{creep:.0f}% and high-frequency vibration {hfx:.1f}x baseline at "
                          f"{st['cycles_since_grease']} cycles")
                pid = LUBE_PLAN.format(lid=lid)
                plan = self.planner.plan(pid, now)
                if plan and plan["days_left"] > 0:
                    self.db.x("UPDATE service_plans SET due_override=? WHERE id=?", (day_start(now) + 12 * 3600, pid))
                triggers[lid] = {"ts": now, "reason": reason, "cycles": st["cycles_since_grease"],
                                 "kind": "cycles" if st["cycles_since_grease"] >= R["lube_every_cycles"] else "friction"}
                self.db.x("INSERT INTO audit_log(ts, user_id, user_name, role, entity, entity_id, field, old_value, new_value, action, source) "
                          "VALUES(?,?,?,?,?,?,?,?,?,?, 'system')", (now, "PLAN", "Maintenance plan", "system", "plan", pid, "due", None, "today",
                                                          f"greasing due – {reason}"))
                self.e.raise_alert(lid, "LUBE_DUE", "warning", "Greasing due: lead screws and nuts",
                                   f"Due today – {reason}. Instead of greasing every 3 months regardless of use, greasing is due every "
                                   f"{R['lube_every_cycles']} lift cycles or when motor current + vibration friction crosses the threshold.",
                                   now, source="Maintenance plan")
                changed = True
            # over-utilisation beyond the rated cycles
            rated = LIFT_SPEC["rated_cycles_per_day"]
            if st["cycles_today"] > rated:
                self.e.raise_alert(lid, "OVER_UTILISED", "warning", f"{st['cycles_today']} cycles today: above the rated {rated}",
                                   f"The lift is used beyond its rated {rated} cycles a day. Spread work to other bays and expect faster nut "
                                   "and screw wear.", now, source="Usage & duty cycle")
            elif st["cycles_today"] <= rated * 0.9:
                self.e.resolve_alert(lid, "OVER_UTILISED", now)
        if changed:
            self.db.set_meta("lube_triggers", triggers)
        self._stats.clear()

    # ------------------------------------------------------------------ views
    def view(self, now=None):
        now = now or time.time()
        self.tick(now)
        base = self.a.monitoring(now)
        lifts = []
        for item in base["lifts"]:
            lid = item["id"]
            L = self.e.lifts[lid]
            comps = self.components(lid, now)
            st = self.stats(lid, now)
            events = self.db.q("SELECT ts, kind, rule, value, limit_value, detail FROM lift_events WHERE lift_id=? ORDER BY ts DESC LIMIT 8", (lid,))
            alerts = self.a._lift_alerts(lid)
            health = self.health(lid, now, comps)
            item.update({
                "summary": self._summary(lid, item, health, comps, now),
                "health": health, "components": comps,
                "live": {"height_l": L.height["l"], "height_r": L.height["r"], "diff": L.height["diff"],
                         "gap_l": L.nut_gap["l"], "gap_r": L.nut_gap["r"], "temp_l": L.motor_temp["l"], "temp_r": L.motor_temp["r"],
                         "rms_l": (L.vib_moving or L.vib).get("rms_l"), "rms_r": (L.vib_moving or L.vib).get("rms_r"),
                         "hf_l": (L.vib_moving or L.vib).get("hf_l"), "hf_r": (L.vib_moving or L.vib).get("hf_r"),
                         "noise_db": (L.vib_moving or L.vib).get("noise_db"), "hf_x": st["hf_x"], "current_pct": st["current_creep_pct"], "at_home": L.at_home, "cycles_total": L.cycle_count,
                         "latch_l": L.lock_left, "latch_r": L.lock_right, "motion": L.motion},
                "lube": self.lube(lid, now),
                "belt": {"travel_lag_pct": st["travel_lag_pct"], "full_rise_s": st["full_rise_s"],
                         "baseline_s": (st["baseline"] or {}).get("full_rise_s"), "limit_pct": CLOUD_RULES["belt_lag_pct"],
                         "alert": (lid, "BELT_TENSION") in self.e.active_alerts},
                "latch": {"checks": st["latch_checks_30d"], "ok": st["latch_ok_30d"],
                          "alert": (lid, "LATCH_MISMATCH") in self.e.active_alerts or (lid, "LOCK_NOT_ENGAGED") in self.e.active_alerts},
                "edge_events": events, "alerts": alerts,
            })
            lifts.append(item)
        return {**base, "lifts": lifts, "spec": LIFT_SPEC,
                "components": COMPONENTS, "sensor_types": SENSOR_TYPES, "edge_rules": EDGE_RULES, "cloud_rules": CLOUD_RULES,
                # the SME's architecture, in the SME's words
                "architecture": {
                    "edge": ["Non-invasive mounting: magnetic-mount vibration sensors on bearing housings and clip-on CTs inside the "
                             "control panel to avoid voiding lift safety certifications (such as EN 1493 or ALI/ALCTV).",
                             "Safety nut gap monitoring: an inductive proximity sensor on the carriage detects if the primary bronze/nylon "
                             "load nut wears down and settles onto the secondary safety nut."],
                    "gateway": {"model": "An industrial IoT gateway mounted inside or beside the main control box", "options": GATEWAY_OPTIONS,
                                "protocols": ["RS-485 (Modbus RTU) for wired sensors inside the noisy workshop environment",
                                              "Transmitting to the cloud via Wi-Fi, Ethernet or 4G LTE"]},
                    "edge_rules": [f"Edge rules (immediate): instant relay cut-off or buzzer if carriage height synchronisation drifts beyond "
                                   f"{EDGE_RULES['sync_buzzer_mm']:.0f}–{EDGE_RULES['sync_stop_mm']:.0f} mm, or if current spikes indicate a mechanical jam."],
                    "cloud_rules": [f"Predictive alerts (cloud): baseline motor current during a standard lift; a gradual "
                                    f"{CLOUD_RULES['current_creep_warn_pct']:.0f}–{CLOUD_RULES['current_creep_alert_pct']:.0f}% upward creep in "
                                    "amperage signals dry lead screws or worn nuts long before failure."],
                    "workflows": [f"Automated lubrication prompts: instead of greasing the lead screws every 3 months regardless of use, a work "
                                  f"order every {CLOUD_RULES['lube_every_cycles']} lift cycles or when motor current + vibration friction crosses a set threshold.",
                                  "Chain / belt tension alerts: compare motor start-up torque curves and carriage travel time; increased lag "
                                  "triggers an inspection alert for drive belts or synchronising chains.",
                                  "Safety lock verification: limit switches confirm that the mechanical safety latches engage properly at every resting height."]}}

    PHRASE = {"nuts": "load nut wearing", "screws": "screws need grease", "sync": "carriages drifting", "motors": "motor running hot",
              "usage": "used beyond its rating"}

    def _summary(self, lid, item, health, comps, now):
        """One sentence and one action per lift: "GF-L01 · Watch · screws need grease · job raised for Suresh M, due today"."""
        worst = [c for c in sorted(comps, key=lambda c: -c["points"]) if c["tone"] != "good"]
        issue = ", ".join(self.PHRASE[c["key"]] for c in worst[:2]) or "all components within limits"
        action, href = None, None
        if item.get("down"):
            t = item["down"]["ticket"]
            action = f"ticket {t['id']} with {t['assignee'] or 'the workshop'}"
            href = f"#/ticket/{t['id']}"
        else:
            lube = self.lube(lid, now)
            if lube["trigger"] and lube["plan_id"]:
                plan = self.planner.plan(lube["plan_id"], now) or {}
                who = (plan.get("owner") or {}).get("name") or "the technician"
                due = "due today" if (lube["days_left"] or 0) <= 0 else f"due in {lube['days_left']} days"
                action, href = f"greasing due for {who}, {due}", "#/planning"
            elif worst:
                action, href = "check the details below", None
        text = f"{lid} · {health['status']} · {issue}" + (f" · {action}" if action else "")
        return {"text": text, "issue": issue, "action": action, "href": href, "tone": health["tone"], "status": health["status"]}

    def trends(self, lid, days=60, now=None):
        now = now or time.time()
        import datetime as dt
        from shared.registry import IST
        t0 = day_start(now) - (days - 1) * DAY
        rows = self.db.q("SELECT start_ts, raise_current_a, vib_hf_g, noise_peaks, motor_run_s, sync_max_mm, motor_temp_max_c, "
                         "nut_gap_l_mm, nut_gap_r_mm, full_rise_s, loaded_s, unloaded_s FROM sessions WHERE lift_id=? AND start_ts >= ?",
                         (lid, t0))
        by = {}
        for r in rows:
            by.setdefault(int((day_start(r["start_ts"]) - t0) // DAY), []).append(r)
        b = self.e.baselines.get(lid) or {}
        out = []
        for d in range(days):
            rs = by.get(d, [])
            run = sum(r["motor_run_s"] or 0 for r in rs)
            cur = _med([r["raise_current_a"] for r in rs])
            hf = _med([r["vib_hf_g"] for r in rs])
            out.append({"day": dt.datetime.fromtimestamp(t0 + d * DAY + 3600, IST).strftime("%d %b"), "cycles": len(rs),
                        "current_pct": round((cur / b["raise_current_a"] - 1) * 100, 1) if cur and b.get("raise_current_a") else None,
                        "hf_x": round(hf / b["vib_hf_g"], 2) if hf and b.get("vib_hf_g") else None,
                        "noise_pm": round(sum(r["noise_peaks"] or 0 for r in rs) / run * 60, 2) if run else None,
                        "sync_mm": _pct([r["sync_max_mm"] for r in rs], 0.95),
                        "temp_c": max([r["motor_temp_max_c"] or 0 for r in rs] + [0]) or None,
                        "gap_l": _med([r["nut_gap_l_mm"] for r in rs]), "gap_r": _med([r["nut_gap_r_mm"] for r in rs]),
                        "loaded_h": round(sum(r["loaded_s"] or 0 for r in rs) / 3600, 2),
                        "unloaded_h": round(sum(r["unloaded_s"] or 0 for r in rs) / 3600, 2)})
        return {"days": out, "baseline": b, "greased_at": self.last_greased(lid), "rules": CLOUD_RULES, "edge": EDGE_RULES}

