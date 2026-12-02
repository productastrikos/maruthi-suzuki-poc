"""KPIs, health scores and trend queries."""
import json
import statistics
import time

from shared import physics
from shared.registry import (GATEWAY_MODEL, LIFT_BY_ID, LIFT_IDS, LIFTS, NOT_COMMISSIONED, REVENUE_PER_BAY_HOUR,
                             SENSOR_TYPES, SENSORS_PER_LIFT, TARIFF_PER_KWH, WORK_END_H, WORK_START_H, assignee_info,
                             device_id)

from .engine import Engine

DAY = 86400
IST_OFF = 19800


def day_start(ts):
    return ((ts + IST_OFF) // DAY) * DAY - IST_OFF


def working_overlap_h(start, end):
    if end <= start:
        return 0.0
    total = 0.0
    d = day_start(start)
    while d < end:
        ws, we = d + WORK_START_H * 3600, d + WORK_END_H * 3600
        total += max(0.0, min(end, we) - max(start, ws))
        d += DAY
    return total / 3600


def _est_load(session):
    if not session or not session["raise_p"]:
        return None
    return round(physics.load_from_pressure(statistics.median(session["raise_p"])) / 10) * 10


def _pct(vals, p):
    if not vals:
        return None
    vals = sorted(vals)
    k = min(len(vals) - 1, max(0, int(round(p * (len(vals) - 1)))))
    return vals[k]


def compute_baselines(db, now):
    out = {}
    for lid in LIFT_IDS:
        rows = db.q("SELECT full_rise_s, energy_kwh, column_gap_mm FROM sessions WHERE lift_id=? AND start_ts BETWEEN ? AND ?",
                    (lid, now - 170 * DAY, now - 60 * DAY))
        fr = [r["full_rise_s"] for r in rows if r["full_rise_s"]]
        en = [r["energy_kwh"] for r in rows if r["energy_kwh"]]
        gp = [r["column_gap_mm"] for r in rows if r["column_gap_mm"] is not None]
        if fr:
            out[lid] = {"full_rise_s": statistics.median(fr), "energy_kwh": statistics.mean(en),
                        "column_gap_mm": statistics.median(gp)}
    db.set_meta("baselines", out)
    return out


class Analytics:
    def __init__(self, engine: Engine):
        self.e = engine
        self.db = engine.db
        self._health_cache = {}

    # ------------------------------------------------------------------ helpers
    def open_tickets(self):
        """Lift breakdowns that take the bay out of service, keyed by lift."""
        return {t["asset_id"]: t for t in self.db.q(
            "SELECT * FROM tickets WHERE asset_kind='lift' AND impact='down' AND status NOT IN ('resolved','closed') "
            "ORDER BY opened_at")}

    def downtime_hours(self, t0, t1, lift_id=None):
        sql = ("SELECT asset_id, opened_at, COALESCE(resolved_at, closed_at) AS end_at FROM tickets "
               "WHERE asset_kind='lift' AND impact='down' AND opened_at < ? "
               "AND (COALESCE(resolved_at, closed_at) IS NULL OR COALESCE(resolved_at, closed_at) > ?)")
        params = [t1, t0]
        if lift_id:
            sql += " AND asset_id=?"
            params.append(lift_id)
        total = 0.0
        for t in self.db.q(sql, params):
            total += working_overlap_h(max(t["opened_at"], t0), min(t["end_at"] or t1, t1))
        return total

    def health(self, lift_id, now):
        c = self._health_cache.get(lift_id)
        if c and now - c[0] < 20:
            return c[1]
        L = self.e.lifts[lift_id]
        b = self.e.baselines.get(lift_id) or {}
        rows = self.db.q("SELECT full_rise_s, energy_kwh, column_gap_mm FROM sessions WHERE lift_id=? AND start_ts > ?",
                         (lift_id, now - 7 * DAY))
        fr = [r["full_rise_s"] for r in rows if r["full_rise_s"]]
        en = [r["energy_kwh"] for r in rows if r["energy_kwh"]]
        gp = [r["column_gap_mm"] for r in rows if r["column_gap_mm"] is not None]
        rise_dev = (statistics.median(fr) / b["full_rise_s"] - 1) if fr and b else 0.0
        energy_dev = (statistics.mean(en) / b["energy_kwh"] - 1) if en and b else 0.0
        gap90 = _pct(gp, 0.9) or 0.0
        phase_issue = any((lift_id, t) in self.e.active_alerts for t in ("UNDER_VOLTAGE", "PHASE_IMBALANCE", "PHASE_FAULT"))
        warn = sum(1 for (lid, _t) in self.e.active_alerts if lid == lift_id)
        score = 100.0
        score -= max(0.0, rise_dev - 0.03) * 170
        score -= max(0.0, energy_dev - 0.04) * 120
        score -= max(0.0, gap90 - 10) * 1.6
        score -= 12 if not L.oil_level_ok else 0
        score -= 10 if phase_issue else 0
        score -= 3 * warn
        score -= max(0, 2026 - int(LIFT_BY_ID[lift_id]["installed"][:4])) * 1.1   # age
        if lift_id in self.open_tickets():
            score = min(score, 42)
        score = int(max(6, min(98, round(score))))
        res = {"score": score, "rise_dev_pct": round(rise_dev * 100, 1), "energy_dev_pct": round(energy_dev * 100, 1),
               "column_gap_p90_mm": round(gap90, 1)}
        self._health_cache[lift_id] = (now, res)
        return res

    def lift_status(self, lid, now, tickets):
        L = self.e.lifts[lid]
        if lid in tickets:
            return "down"
        if self.e.is_offline(L, now):
            return "offline"
        if self.e.data_state(L, now) == "delayed" and L.session is None:
            return "idle"
        if L.session is not None:
            if L.motion == "raising":
                return "raising"
            if L.motion == "lowering":
                return "lowering"
            return "in_use"
        return "idle"

    def _lift_alerts(self, lid):
        ids = [v for (l, _t), v in self.e.active_alerts.items() if l == lid]
        if not ids:
            return []
        marks = ",".join("?" * len(ids))
        rows = self.db.q(f"SELECT * FROM alerts WHERE id IN ({marks}) ORDER BY ts DESC", ids)
        order = {"critical": 0, "warning": 1, "info": 2}
        return sorted(rows, key=lambda a: (order.get(a["severity"], 3), -a["ts"]))

    # ------------------------------------------------------------------ overview
    def overview(self, now=None):
        now = now or time.time()
        tickets = self.open_tickets()
        t_day = day_start(now)
        lifts = []
        in_use = 0
        for meta in LIFTS:
            lid = meta["id"]
            L = self.e.lifts[lid]
            status = self.lift_status(lid, now, tickets)
            if status in ("raising", "lowering", "in_use"):
                in_use += 1
            alerts = self._lift_alerts(lid)
            cond = alerts[0]["severity"] if alerts else "ok"
            S = L.session
            on_locks_by_pressure = L.pressure is not None and L.pressure < 15 and L.height > 300
            item = {
                "id": lid, "floor": meta["floor"], "bay": meta["bay"], "status": status, "condition": cond,
                "top_alert": alerts[0]["title"] if alerts else None,
                "health": self.health(lid, now)["score"],
                "height_mm": round(L.height), "motion": L.motion,
                "on_lift_since": S["start"] if S else None,
                "est_load_kg": _est_load(S),
                "locked": (L.lock_left and L.lock_right) or (L.lock_suspect is not None and on_locks_by_pressure),
                "data_state": self.e.data_state(L, now),
                "last_packet": L.last_packet,
            }
            if status == "down":
                t = tickets[lid]
                item["down"] = {"ticket": t["id"], "title": t["title"], "since": t["opened_at"]}
            lifts.append(item)

        down_n = len(tickets)
        dt30 = self.downtime_hours(now - 30 * DAY, now)
        dt_prev = self.downtime_hours(now - 60 * DAY, now - 30 * DAY)

        offline_ids = [lid for lid in LIFT_IDS if lid not in tickets and self.e.is_offline(self.e.lifts[lid], now)]
        today_rows = self.db.q("SELECT lift_id, start_ts, end_ts, energy_kwh FROM sessions WHERE start_ts >= ?", (t_day,))
        active = [L.session for L in self.e.lifts.values() if L.session is not None]
        elapsed_h = max(0.5, (now - (t_day + WORK_START_H * 3600)) / 3600)
        # utilisation only over lifts we have data for (an offline gateway is not counted as idle)
        util_rows = [r for r in today_rows if r["lift_id"] not in offline_ids]
        on_lift_h = sum((r["end_ts"] - max(r["start_ts"], t_day)) for r in util_rows) / 3600
        on_lift_h += sum((now - max(s["start"], t_day)) for s in active) / 3600
        avail_lift_h = (len(LIFT_IDS) - down_n - len(offline_ids)) * elapsed_h
        util = min(100.0, on_lift_h / avail_lift_h * 100) if avail_lift_h > 0 else 0.0
        energy_today = sum(r["energy_kwh"] or 0 for r in today_rows)
        for L in self.e.lifts.values():
            if L.session is not None and L.kwh is not None and L.session["kwh0"] is not None:
                energy_today += L.kwh - L.session["kwh0"]
        cycles_today = len(today_rows) + len(active)
        kpc = self.db.one("SELECT AVG(energy_kwh) a FROM sessions WHERE start_ts > ?", (now - 7 * DAY,))["a"] or 0

        closed = self.db.q("SELECT opened_at, COALESCE(resolved_at, closed_at) AS end_at FROM tickets "
                           "WHERE asset_kind='lift' AND impact='down' AND COALESCE(resolved_at, closed_at) IS NOT NULL AND opened_at > ?",
                           (now - 180 * DAY,))
        failures_180 = len(closed) + down_n
        mttr = statistics.mean([working_overlap_h(t["opened_at"], t["end_at"]) for t in closed]) if closed else 0
        dt180 = self.downtime_hours(now - 180 * DAY, now)
        op_h = len(LIFT_IDS) * working_overlap_h(now - 180 * DAY, now) - dt180
        mtbf = op_h / failures_180 if failures_180 else op_h

        crit = sum(1 for k in self.e.active_alerts if self._sev(k) == "critical")
        warn = sum(1 for k in self.e.active_alerts if self._sev(k) == "warning")
        info = len(self.e.active_alerts) - crit - warn
        online, commissioned, total, faulty = self.e.sensors_online(now)
        gw_online = sum(1 for L in self.e.lifts.values() if not self.e.is_offline(L, now))
        gw_delayed = sum(1 for L in self.e.lifts.values() if self.e.data_state(L, now) == "delayed")

        return {
            "ts": now,
            "kpis": {
                "lifts_total": len(LIFT_IDS), "lifts_available": len(LIFT_IDS) - down_n, "lifts_down": down_n,
                "lifts_in_use": in_use,
                "downtime_h_30d": round(dt30, 1), "downtime_cost_30d": round(dt30 * REVENUE_PER_BAY_HOUR),
                "downtime_change_pct": round((dt30 / dt_prev - 1) * 100) if dt_prev else None,
                "utilisation_pct": round(util, 1), "on_lift_h_today": round(on_lift_h, 1),
                "idle_h_today": round(max(0.0, avail_lift_h - on_lift_h), 1),
                "cycles_today": cycles_today,
                "cycles_per_lift": round(len(util_rows) / max(1, len(LIFT_IDS) - down_n - len(offline_ids)), 1),
                "energy_kwh_today": round(energy_today, 2), "energy_cost_today": round(energy_today * TARIFF_PER_KWH),
                "kwh_per_cycle": round(kpc, 3),
                "mttr_h": round(mttr, 1), "mtbf_h": round(mtbf), "failures_180d": failures_180,
                "alerts_open": crit + warn + info, "alerts_critical": crit, "alerts_warning": warn, "alerts_info": info,
                "sensors_online": online, "sensors_total": total, "sensors_commissioned": commissioned,
                "sensors_faulty": faulty, "gateways_online": gw_online, "gateways_delayed": gw_delayed,
                "gateways_total": len(LIFT_IDS), "lifts_no_data": len(offline_ids),
                "revenue_per_bay_hour": REVENUE_PER_BAY_HOUR,
            },
            "lifts": lifts,
            "alerts": self.alerts(status="active", limit=12),
        }

    def _sev(self, key):
        r = self.db.one("SELECT severity FROM alerts WHERE id=?", (self.e.active_alerts[key],))
        return r["severity"] if r else None

    # ------------------------------------------------------------------ charts
    def fleet_charts(self, now=None):
        now = now or time.time()
        t_day = day_start(now)
        rows = self.db.q("SELECT start_ts FROM sessions WHERE start_ts >= ?", (t_day - 7 * DAY,))
        today = [0] * 24
        week = [0] * 24
        for r in rows:
            h = int(((r["start_ts"] + IST_OFF) % DAY) // 3600)
            if r["start_ts"] >= t_day:
                today[h] += 1
            else:
                week[h] += 1
        for L in self.e.lifts.values():
            if L.session is not None and L.session["start"] >= t_day:
                today[int(((L.session["start"] + IST_OFF) % DAY) // 3600)] += 1
        cur_h = int(((now + IST_OFF) % DAY) // 3600)
        hourly = [{"hour": f"{h:02d}:00", "today": today[h] if h <= cur_h else None, "avg7": round(week[h] / 7, 1)}
                  for h in range(7, 22)]

        # Monthly downtime (working hours) for the last 6 calendar months
        import datetime as dt
        from shared.registry import IST
        d = dt.datetime.fromtimestamp(now, IST)
        months = []
        y, m = d.year, d.month
        for _ in range(6):
            months.append((y, m))
            m -= 1
            if m == 0:
                y, m = y - 1, 12
        months.reverse()
        monthly = []
        for (y, m) in months:
            s = dt.datetime(y, m, 1, tzinfo=IST).timestamp()
            ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
            e = min(now, dt.datetime(ny, nm, 1, tzinfo=IST).timestamp())
            h = self.downtime_hours(s, e)
            monthly.append({"month": dt.datetime(y, m, 1).strftime("%b"), "hours": round(h, 1),
                            "cost": round(h * REVENUE_PER_BAY_HOUR), "partial": e == now})

        causes = {}
        for t in self.db.q("SELECT category, opened_at, COALESCE(resolved_at, closed_at) AS end_at FROM tickets "
                           "WHERE asset_kind='lift' AND impact='down' AND opened_at > ?", (now - 180 * DAY,)):
            h = working_overlap_h(t["opened_at"], t["end_at"] or now)
            causes[t["category"]] = causes.get(t["category"], 0) + h
        by_cause = sorted([{"category": k, "hours": round(v, 1)} for k, v in causes.items()], key=lambda x: -x["hours"])
        return {"hourly_cycles": hourly, "monthly_downtime": monthly, "downtime_by_cause": by_cause}

    # ------------------------------------------------------------------ lift detail
    def lift_detail(self, lid, now=None):
        now = now or time.time()
        meta = LIFT_BY_ID[lid]
        L = self.e.lifts[lid]
        tickets = self.open_tickets()
        status = self.lift_status(lid, now, tickets)
        t_day = day_start(now)
        today = self.db.q("SELECT * FROM sessions WHERE lift_id=? AND start_ts >= ?", (lid, t_day))
        on_h = sum(r["end_ts"] - r["start_ts"] for r in today) / 3600
        if L.session is not None:
            on_h += (now - L.session["start"]) / 3600
        fr = [r["full_rise_s"] for r in today if r["full_rise_s"]]
        b = self.e.baselines.get(lid, {})
        ticket = tickets.get(lid)
        if ticket:
            ticket = dict(ticket)
            ticket["evidence"] = json.loads(ticket["evidence"] or "[]")
            ticket["downtime_h"] = round(working_overlap_h(ticket["opened_at"], now), 1)
            ticket["downtime_cost"] = round(ticket["downtime_h"] * REVENUE_PER_BAY_HOUR)
            ticket["assignee"] = assignee_info(ticket["assignee_id"]) if ticket["assignee_id"] else None
        other_open = self.db.q("SELECT id, title, status, impact, priority, opened_at FROM tickets WHERE asset_id=? "
                               "AND status NOT IN ('resolved','closed') AND impact!='down' ORDER BY opened_at DESC", (lid,))
        history = self.db.q("SELECT * FROM tickets WHERE asset_id=? AND status IN ('resolved','closed') "
                            "ORDER BY opened_at DESC LIMIT 6", (lid,))
        for t in history:
            t["downtime_h"] = round(working_overlap_h(t["opened_at"], t["resolved_at"] or t["closed_at"]), 1) \
                if t["impact"] == "down" else 0.0
        sessions = self.db.q("SELECT * FROM sessions WHERE lift_id=? ORDER BY start_ts DESC LIMIT 12", (lid,))
        sensors = []
        for st in SENSOR_TYPES:
            seen = L.last_seen.get(st["key"])
            s = self.e.sensor_status(L, st["key"], now)
            note = {
                "not_commissioned": NOT_COMMISSIONED.get((lid, st["key"])),
                "offline": "No data – gateway not reporting" if self.e.is_offline(L, now) else "No data",
                "fault": "PT100 probe open circuit" if st["key"] == "oil_health" else f"{(L.height_fault or '').capitalize()} sensor out of range",
                "suspect": f"{(L.lock_suspect or '').capitalize()} switch not detecting lock",
            }.get(s)
            sensors.append({"key": st["key"], "name": st["name"], "model": st["model"], "endpoint": st["endpoint"],
                            "device_id": device_id(st["prefix"], lid), "protocol": st["protocol"],
                            "last_seen_s": round(now - seen) if seen and s != "not_commissioned" else None,
                            "status": s, "online": s in ("ok", "fault", "suspect"), "note": note})
        S = L.session
        return {
            "lift": meta,
            "status": status,
            "health": self.health(lid, now),
            "baseline": b,
            "live": {
                "height_mm": round(L.height), "left_mm": round(L.h_left), "right_mm": round(L.h_right),
                "motion": L.motion, "motor_on": L.motor_on,
                "current_a": round(L.i_avg, 2), "kw": round(L.kw, 2), "pf": L.pf, "hz": L.hz,
                "kwh_total": round(L.kwh, 2) if L.kwh is not None else None,
                "pressure_bar": round(L.pressure, 1) if L.pressure is not None else None,
                "voltage": L.v, "phase_relay": L.phase_relay, "phase_fault": L.phase_fault,
                "oil_level_ok": L.oil_level_ok, "oil_temp_c": L.oil_temp, "oil_probe_fault": L.oil_probe_fault,
                "lock_left": L.lock_left, "lock_right": L.lock_right, "lock_suspect": L.lock_suspect,
                "height_fault": L.height_fault, "pressure_fitted": (lid, "hydraulic_pressure") not in NOT_COMMISSIONED,
                "data_state": self.e.data_state(L, now),
                "session_since": S["start"] if S else None,
                "est_load_kg": _est_load(S),
            },
            "today": {
                "cycles": len(today) + (1 if S else 0), "on_lift_h": round(on_h, 1),
                "energy_kwh": round(sum(r["energy_kwh"] or 0 for r in today), 3),
                "avg_rise_s": round(statistics.median(fr), 1) if fr else None,
            },
            "ticket": ticket,
            "other_tickets": other_open,
            "ticket_history": history,
            "alerts": self._lift_alerts(lid),
            "sessions": sessions,
            "sensors": sensors,
            "gateway": {"id": meta["gateway_id"], "model": GATEWAY_MODEL, **L.gateway,
                        "last_packet_s": round(now - L.last_packet) if L.last_packet else None,
                        "last_packet_ts": L.last_packet, "clock_skew_s": round(L.clock_skew_s)},
        }

    def lift_trends(self, lid, days=30, now=None):
        now = now or time.time()
        t0 = day_start(now) - (days - 1) * DAY
        rows = self.db.q("SELECT start_ts, full_rise_s, energy_kwh, column_gap_mm FROM sessions WHERE lift_id=? AND start_ts >= ?",
                         (lid, t0))
        buckets = {}
        for r in rows:
            d = int((day_start(r["start_ts"]) - t0) // DAY)
            buckets.setdefault(d, []).append(r)
        import datetime as dt
        from shared.registry import IST
        out = []
        for d in range(days):
            rs = buckets.get(d, [])
            fr = [r["full_rise_s"] for r in rs if r["full_rise_s"]]
            en = [r["energy_kwh"] for r in rs if r["energy_kwh"]]
            gp = [r["column_gap_mm"] for r in rs if r["column_gap_mm"] is not None]
            out.append({
                "day": dt.datetime.fromtimestamp(t0 + d * DAY + 3600, IST).strftime("%d %b"),
                "cycles": len(rs),
                "rise_s": round(statistics.median(fr), 1) if fr else None,
                "kwh_per_cycle": round(statistics.mean(en), 4) if en else None,
                "gap_mm": round(_pct(gp, 0.9), 1) if gp else None,
            })
        return {"days": out, "baseline": self.e.baselines.get(lid, {})}

    def live_samples(self, lid, minutes=10, now=None):
        now = now or time.time()
        L = self.e.lifts[lid]
        return [s for s in L.samples if s["ts"] >= now - minutes * 60]

    # ------------------------------------------------------------------ lists
    def alerts(self, status="active", limit=200, lift_id=None):
        sql = "SELECT * FROM alerts WHERE 1=1"
        params = []
        if status == "active":
            sql += " AND status IN ('open','acknowledged')"
        elif status and status != "all":
            sql += " AND status=?"
            params.append(status)
        if lift_id:
            sql += " AND lift_id=?"
            params.append(lift_id)
        sql += " ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, ts DESC" if status == "active" \
            else " ORDER BY ts DESC"
        sql += " LIMIT ?"
        params.append(limit)
        return self.db.q(sql, params)

    def devices(self, now=None):
        now = now or time.time()
        out = []
        comp_all = []
        for meta in LIFTS:
            lid = meta["id"]
            L = self.e.lifts[lid]
            g = L.gateway or {}
            state = self.e.data_state(L, now)
            sensors = []
            online = commissioned = 0
            issues = []
            for st in SENSOR_TYPES:
                seen = L.last_seen.get(st["key"])
                s = self.e.sensor_status(L, st["key"], now)
                n = st["count"]
                if s != "not_commissioned":
                    commissioned += n
                online += {"ok": n, "fault": n - 1, "suspect": n}.get(s, 0)
                note = None
                if s == "not_commissioned":
                    note = NOT_COMMISSIONED[(lid, st["key"])]
                elif s == "fault":
                    note = "PT100 probe open circuit" if st["key"] == "oil_health" else f"{(L.height_fault or '').capitalize()} sensor < 3.8 mA"
                elif s == "suspect":
                    note = f"{(L.lock_suspect or '').capitalize()} switch misaligned"
                if note and state != "offline":
                    issues.append(f"{device_id(st['prefix'], lid)}: {note}")
                sensors.append({"key": st["key"], "device_id": device_id(st["prefix"], lid), "status": s,
                                "last_seen_s": round(now - seen) if seen and s != "not_commissioned" else None, "note": note})
            sent, lost = g.get("pkts_sent_24h"), g.get("pkts_lost_24h")
            completeness = (sent / (sent + lost) * 100) if sent else None
            if completeness is not None and L.last_packet and state == "offline":
                completeness *= max(0.0, 1 - min(86400, now - L.last_packet) / 86400)
            if completeness is not None:
                comp_all.append(completeness)
            if state == "offline":
                issues.insert(0, f"No packets since {_hhmm(L.last_packet)} – lift status unknown")
            elif state == "delayed":
                issues.insert(0, f"Data delayed {round(now - L.last_packet)} s – link retrying, readings buffered")
            if g.get("rssi_dbm") is not None and g["rssi_dbm"] < -85:
                issues.append(f"Weak 4G signal ({g['rssi_dbm']} dBm) – external antenna advised")
            if L.clock_skew_s > 20:
                issues.append(f"Gateway clock {L.clock_skew_s:+.0f} s ahead – NTP not syncing, platform time applied")
            if (g.get("modbus_errors") or 0) > 100:
                issues.append(f"{g['modbus_errors']} Modbus timeouts on energy meter (24 h) – check RS485 termination")
            out.append({"lift_id": lid, "floor": meta["floor"], "gateway_id": meta["gateway_id"],
                        "gateway_model": GATEWAY_MODEL, "state": state, "online": state != "offline",
                        "last_packet_s": round(now - L.last_packet) if L.last_packet else None,
                        "last_packet_ts": L.last_packet,
                        "rssi_dbm": g.get("rssi_dbm"), "fw": g.get("fw"), "uptime_s": g.get("uptime_s"),
                        "network": g.get("network"), "modbus_errors": g.get("modbus_errors"),
                        "clock_skew_s": round(L.clock_skew_s), "completeness_pct": round(completeness, 1) if completeness is not None else None,
                        "sensors_online": online, "sensors_commissioned": commissioned, "sensors_total": SENSORS_PER_LIFT,
                        "issues": issues, "sensors": sensors})
        rep, com, tot, faulty = self.e.sensors_online(now)
        summary = {"gateways_total": len(out), "gateways_online": sum(1 for g in out if g["state"] != "offline"),
                   "gateways_delayed": sum(1 for g in out if g["state"] == "delayed"),
                   "sensors_reporting": rep, "sensors_commissioned": com, "sensors_total": tot, "sensors_faulty": faulty,
                   "completeness_pct": round(statistics.mean(comp_all), 1) if comp_all else None}
        return {"summary": summary, "gateways": out, "sensor_types": SENSOR_TYPES}


def _hhmm(ts):
    import datetime as dt
    from shared.registry import IST
    return dt.datetime.fromtimestamp(ts, IST).strftime("%d %b %H:%M") if ts else "–"
