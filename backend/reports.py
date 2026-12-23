"""Downloadable reports (REQ024-025): overview of all machines and a per-machine report, as Excel or PDF, filtered by the
user's scope. Optional filters: one outlet (overview) and a history period (both reports); `.json` gives the on-screen preview."""
import calendar
import time

from shared.registry import EQUIPMENT_BY_ID, LIFT_BY_ID

from .auth import PILOT_OUTLET, SITE_NAME
from .pdfgen import sections_pdf, table_pdf
from .xlsx import write_xlsx

IST = 19800
STATUS = {"running": "OK", "limited": "Working a little", "down": "Not working", "stopped": "Stop using"}


def _d(ts):
    return time.strftime("%d %b %Y", time.gmtime(ts + IST)) if ts else ""


def _inr(v):
    return f"Rs {v:,.0f}" if v not in (None, "") else ""


def period(date_from=None, date_to=None):
    """Optional history period from two dates (YYYY-MM-DD, IST, both days included). None = the whole history."""
    if not date_from and not date_to:
        return None
    try:
        a = calendar.timegm(time.strptime(date_from, "%Y-%m-%d")) - IST if date_from else 0
        b = calendar.timegm(time.strptime(date_to, "%Y-%m-%d")) - IST + 86400 if date_to else time.time() + 86400
    except ValueError:
        raise ValueError("dates must be written as YYYY-MM-DD")
    if b <= a:
        raise ValueError("the 'from' date must be on or before the 'to' date")
    label = f"{_d(a) if date_from else 'the start'} to {_d(b - 1) if date_to else 'today'}"
    return {"from": a, "to": b, "label": label}


def _outlet_options(wf, user):
    """Outlets the filter offers (machine-level records exist for the pilot outlet only, for now)."""
    return [{"code": PILOT_OUTLET, "name": SITE_NAME}] if wf.auth.sees_outlet(user, PILOT_OUTLET) else []


def _period_work(wf, per):
    """Per machine: jobs done and money spent in the period (approved records; contract renewals excluded)."""
    if not per:
        return {}
    return {r["asset_id"]: r for r in wf.db.q(
        "SELECT asset_id, COUNT(*) n, COALESCE(SUM(cost), 0) c FROM service_log WHERE kind != 'Contract renewed' AND ts>=? AND ts<? "
        "GROUP BY asset_id", (per["from"], per["to"]))}


def overview(wf, user, fmt, now=None, outlet=None, period=None):
    now = now or time.time()
    per = period
    if outlet:
        if not wf.masters.outlet(outlet):
            raise ValueError("unknown outlet")
        if not wf.auth.sees_outlet(user, outlet):
            raise PermissionError("This outlet is outside your scope")
    sees_pilot = wf.auth.sees_outlet(user, PILOT_OUTLET) and outlet in (None, PILOT_OUTLET)
    items = wf.planner.equipment(now, include_retired=True)["items"] if sees_pilot else []
    work = _period_work(wf, per)
    rows, prev = [], []
    for i in items:
        e = LIFT_BY_ID.get(i["id"]) or EQUIPMENT_BY_ID.get(i["id"]) or {}
        n = i["plan"]["next"]
        bay = wf.masters.bay(e.get("bay_id")) if e.get("bay_id") else None
        remarks = []
        if i["retired"]:
            remarks.append(f"Deactivated: {i.get('retired_reason') or ''}")
        if i["open_tickets"]:
            remarks.append("Open breakdown: " + "; ".join(t["title"] for t in i["open_tickets"]))
        if i["plan"]["overdue"]:
            remarks.append(f"{i['plan']['overdue']} job(s) late")
        if i["contract"]:
            remarks.append(f"{i['contract']['kind']} until {_d(i['contract']['end_ts'])}")
        w = work.get(i["id"]) or {}
        row = [SITE_NAME, i["id"], i["name"], i["make"], i["model"], i["serial"], i["qty"], bay["label"] if bay else i["location"],
               "Deactivated" if i["retired"] else STATUS.get(i["status"], i["status"]),
               f"{i['plan']['count']} task(s)", n["task"] if n else "", _d(n["due"]) if n else "", "; ".join(remarks)]
        if per:
            row[12:12] = [w.get("n") or 0, _inr(w.get("c")) if w.get("c") else ""]
        rows.append(row)
        prev.append({"id": i["id"], "name": i["name"], "make": i["make"], "model": i["model"], "qty": i["qty"],
                     "bay": bay["label"] if bay else i["location"], "status": i["status"], "retired": i["retired"],
                     "late": i["plan"]["overdue"], "next_task": n["task"] if n else None, "next_due": n["due"] if n else None,
                     "due_days": n["days_left"] if n else None, "open_breakdown": bool(i["open_tickets"]),
                     "jobs_in_period": w.get("n") or 0 if per else None, "spend_in_period": w.get("c") or 0 if per else None,
                     "remarks": "; ".join(remarks)})
    outlets, _ = wf.outlets_view(user, now)
    if outlet:
        outlets = [o for o in outlets if o["code"] == outlet]
    head = ["Outlet", "Machine ID", "Machine", "Make", "Model", "Serial no.", "Qty", "Bay / location", "Status", "Schedule", "Next job",
            "Next due date", "Remarks"]
    widths = [1.2, 0.8, 1.6, 1, 1.4, 1.1, 0.4, 1.5, 1, 0.8, 1.8, 0.9, 2.2]
    if per:
        head[12:12] = ["Jobs done in period", "Spend in period"]
        widths[12:12] = [0.7, 0.9]
    oname = next((o["name"] for o in outlets if o["code"] == outlet), outlet) if outlet else "all outlets"
    title = "Machine register: all machines"
    sub = (f"Scope: {user['name']} · {oname} · generated {_d(now)}" + (f" · history {per['label']}" if per else "") +
           f". Machine-level records exist for {SITE_NAME} only; other outlets are summarised.")
    if fmt == "json":
        return {"title": title, "sub": sub, "count": len(prev), "rows": prev, "period": per, "outlet": outlet,
                "outlet_name": oname, "outlet_options": _outlet_options(wf, user),
                "outlets": {"count": len(outlets), "rows": [{k: o.get(k) for k in ("code", "name", "format_name", "dealer_name", "ro_name",
                                                                                     "machines", "on_time_pct", "late", "not_working", "pilot")}
                                                             for o in outlets[:8]]}}
    if fmt == "xlsx":
        o_rows = [["Outlet code", "Outlet", "Format", "Dealer", "RO", "Machines", "On-time maintenance %", "Late jobs", "Not working"]]
        o_rows += [[o["code"], o["name"], o["format_name"], o["dealer_name"], o["ro_name"], o["machines"], o["on_time_pct"], o["late"],
                    o["not_working"]] for o in outlets]
        return write_xlsx([("Machines", [head] + rows, None), ("Outlets in scope", o_rows, None),
                           ("About", [["About this report"], [sub], ["Status words: OK, Working a little, Not working, Stop using."]], [120])])
    return table_pdf(title, sub, head, rows, widths,
                     notes=[f"Outlets in your scope: {len(outlets)} (summary in the Excel version)."])


def machine(wf, user, asset_id, fmt, now=None, period=None):
    now = now or time.time()
    per = period
    if not wf.auth.sees_outlet(user, PILOT_OUTLET):
        raise PermissionError("This machine is outside your scope")
    m = wf.machine(asset_id, now)
    if per:
        m["history"] = [r for r in m["history"] if per["from"] <= r["ts"] < per["to"]]
    v = m["value"]
    info = [["Machine", f"{m['name']} ({m['id']})"], ["Outlet", SITE_NAME], ["Make / model", f"{m['make']} {m['model']}"],
            ["Serial no.", m["serial"]], ["QR sticker", m["asset_tag"]], ["Bay", (m.get("bay") or {}).get("label") or m["location"]],
            ["Status", STATUS.get(m["status"], m["status"])], ["Purchase date", m.get("purchase_date") or "Not recorded"],
            ["Purchase cost", _inr(m.get("purchase_cost")) or "Not recorded"],
            ["Total maintenance spend to date", _inr(m["spend_total"])],
            ["Current value after depreciation", _inr(v["current_value"]) if v else "Needs purchase date and cost"],
            ["Depreciation", v["assumption"] if v else ""],
            ["AMC suggested", f"Yes: 12-month repair spend {_inr(m['amc_suggested']['repair_spend_12m'])} > typical AMC "
                              f"{_inr(m['amc_suggested']['typical_amc_price'])}" if m.get("amc_suggested") else "No"],
            ["Warranty", (m.get("warranty") or {}).get("note") or "Expired or not recorded"]]
    if per:
        info.append(["History period", per["label"]])
        info.append(["Maintenance spend in period", _inr(sum(r["cost"] or 0 for r in m["history"]))])
    head = ["Date", "Type", "Work done", "Done by", "Cost", "Documents"]
    rows = [[_d(r["ts"]), r["kind"], r["summary"], r["by"], _inr(r["cost"]) if r["cost"] else "", len(r["proofs"])] for r in m["history"]]
    if fmt == "json":
        return {"id": m["id"], "name": m["name"], "status": m["status"], "retired": bool(m.get("retired")), "info": info,
                "period": per, "history_count": len(m["history"]), "spend_in_period": sum(r["cost"] or 0 for r in m["history"]),
                "history": [{"ts": r["ts"], "kind": r["kind"], "summary": r["summary"], "by": r["by"], "cost": r["cost"],
                             "documents": len(r["proofs"])} for r in m["history"][:8]]}
    if fmt == "xlsx":
        return write_xlsx([("Machine", [["Field", "Value"]] + info, [36, 90]), ("Maintenance history", [head] + rows, None)])
    return table_pdf(f"Machine history: {m['name']} ({m['id']})",
                     " · ".join(f"{k}: {v_}" for k, v_ in info[6:12]), head, rows, [0.9, 1.1, 4, 1.6, 0.8, 0.7],
                     notes=[f"{k}: {v_}" for k, v_ in info])


# ---------------------------------------------------------------- role report packs (REQ024-025 by audience)
# Each MSIL / dealer role gets the report its job needs instead of one machine list for everyone:
#   Executive View      -> Executive summary: headline numbers vs target and trend, regions, outlets to watch, benefits, spend
#   HO - Network Admin  -> Network compliance: mandatory machines missing (master lists), formats, coverage, data gaps
#   Regional Viewer     -> Region scorecard: dealers ranked, outlets to follow up with and why
#   Dealer Admin        -> Dealer scorecard: every outlet, what to follow up, escalated items, maintenance spend
# The outlet's own users keep the machine register and machine history reports (overview / machine above).
TARGET_ON_TIME = 90
TARGET_WORKING = 97
PACKS = {
    "ho_viewer": {"key": "executive", "title": "Executive summary", "file": "executive-summary"},
    "network_admin": {"key": "network", "title": "Network compliance report", "file": "network-compliance"},
    "regional_viewer": {"key": "regional", "title": "Region scorecard", "file": "region-scorecard"},
    "dealer_admin": {"key": "dealer", "title": "Dealer scorecard", "file": "dealer-scorecard"},
}


def _pct(v):
    return f"{v}%" if v is not None else ""


def _chg(now_v, prev_v, unit="", good="up"):
    d = round((now_v or 0) - (prev_v or 0), 1)
    if not d:
        return "no change"
    better = (d > 0) == (good == "up")
    return f"{'+' if d > 0 else ''}{d}{unit} ({'better' if better else 'worse'})"


def _group(rows, key, label_key):
    g = {}
    for o in rows:
        x = g.setdefault(o[key], {"id": o[key], "label": o[label_key], "outlets": 0, "machines": 0, "s": 0, "sp": 0, "late": 0,
                                  "not_working": 0, "below": 0, "cov": 0})
        m = o["machines"] or 1
        x["outlets"] += 1
        x["machines"] += o["machines"] or 0
        x["s"] += o["on_time_pct"] * m
        x["sp"] += (o.get("prev") or {}).get("on_time_pct", o["on_time_pct"]) * m
        x["cov"] += o.get("amc_coverage_pct", 0) * m
        x["late"] += o["late"]
        x["not_working"] += o["not_working"]
        x["below"] += o["on_time_pct"] < TARGET_ON_TIME
    out = []
    for x in g.values():
        m = max(sum((o["machines"] or 1) for o in rows if o[key] == x["id"]), 1)
        out.append({"id": x["id"], "label": x["label"], "outlets": x["outlets"], "machines": x["machines"],
                    "on_time_pct": round(x["s"] / m), "prev_on_time_pct": round(x["sp"] / m), "late": x["late"],
                    "not_working": x["not_working"], "below_target": x["below"], "coverage_pct": round(x["cov"] / m)})
    return sorted(out, key=lambda r: r["on_time_pct"])


def _why(o):
    w = []
    if o["not_working"]:
        w.append(f"{o['not_working']} machine{'s' if o['not_working'] > 1 else ''} not working")
    if o["late"]:
        w.append(f"{o['late']} late job{'s' if o['late'] > 1 else ''}")
    if o["on_time_pct"] < TARGET_ON_TIME:
        w.append(f"on time {o['on_time_pct']}% (target {TARGET_ON_TIME}%)")
    return "; ".join(w)


def _outlet_brief(o, missing=None):
    p = o.get("prev") or {}
    return {k: o.get(k) for k in ("code", "name", "format_name", "dealer_name", "ro_name", "region", "city", "machines", "on_time_pct",
                                  "availability_pct", "late", "not_working", "amc_coverage_pct", "due_7d", "pilot")} | {
        "prev_on_time_pct": p.get("on_time_pct"), "why": _why(o), "missing": missing or []}


def scorecard(wf, user, fmt, now=None):
    """The report pack of the user's role, as the on-screen preview (json), a PDF or an Excel workbook."""
    now = now or time.time()
    pack = PACKS.get(user["role"])
    if not pack:
        raise PermissionError("Your reports are the machine register and the machine history")
    s = wf.network_summary(user, {}, now)
    rows, k = s["outlets"], s["kpis"]
    miss = {m["outlet"]: m["missing"] for m in s["missing_mandatory"]}
    scope = {"ho_viewer": "All outlets", "network_admin": "All outlets"}.get(user["role"])
    if not scope:
        scope = (f"RO {rows[0]['ro_name']}" if user["role"] == "regional_viewer" else rows[0]["dealer_name"]) if rows else "No outlets"
    headline = [
        {"key": "working", "label": "Machines working", "value": k["availability"]["value"], "prev": k["availability"]["prev"], "unit": "%",
         "target": TARGET_WORKING, "good": "up"},
        {"key": "on_time", "label": "Maintenance on time (90 days)", "value": k["on_time"]["value"], "prev": k["on_time"]["prev"], "unit": "%",
         "target": TARGET_ON_TIME, "good": "up"},
        {"key": "late", "label": "Late maintenance jobs", "value": k["late"]["value"], "prev": k["late"]["prev"], "unit": "", "target": 0, "good": "down"},
        {"key": "not_working", "label": "Machines not working", "value": k["not_working"]["value"], "prev": k["not_working"]["prev"], "unit": "",
         "target": 0, "good": "down"},
        {"key": "coverage", "label": "Covered by AMC / calibration", "value": k["coverage"]["value"], "prev": k["coverage"]["prev"], "unit": "%",
         "target": None, "good": "up"},
    ]
    for h in headline:
        h["on_target"] = None if h["target"] is None else (h["value"] >= h["target"] if h["good"] == "up" else h["value"] <= h["target"])
    follow = sorted([o for o in rows if _why(o)], key=lambda o: (-o["not_working"], o["on_time_pct"], -o["late"]))
    budget = wf.budget(now) if wf.auth.sees_outlet(user, PILOT_OUTLET) else None
    spend = {"fy": budget["fy"], "actual": budget["annual"]["actual"], "jobs": budget["annual"]["jobs"],
             "quarters": [{"label": q["label"], "actual": q["actual"], "jobs": q["jobs"], "current": q["current"]} for q in budget["quarters"]],
             "outlet": SITE_NAME} if budget else None
    n = len(rows)
    bench = s.get("benefits") or {}
    per = bench.get("per_outlet_month") or {}
    out = {"view": pack["key"], "title": pack["title"], "scope": scope, "generated": now, "outlets": n, "dealers": s["dealers"],
           "machines": sum(o["machines"] or 0 for o in rows), "headline": headline, "target_on_time": TARGET_ON_TIME}
    if pack["key"] == "executive":
        out |= {
            "regions": _group(rows, "region", "region"),
            "watch": [_outlet_brief(o, miss.get(o["code"])) for o in sorted(rows, key=lambda o: o["on_time_pct"])[:8]],
            "best": [_outlet_brief(o) for o in sorted(rows, key=lambda o: -o["on_time_pct"])[:5]],
            "risks": {"below_75": sum(1 for o in rows if o["on_time_pct"] < 75), "below_target": sum(1 for o in rows if o["on_time_pct"] < TARGET_ON_TIME),
                      "with_breakdown": sum(1 for o in rows if o["not_working"]), "missing_mandatory": len(miss)},
            "benefits": {"cost_saved_month": per.get("cost_saved_inr", 0) * n, "man_days_month": round(per.get("man_days_saved", 0) * n, 1),
                         "basis": [b for b in bench.get("basis", []) if "paper" not in b.lower()], "label": bench.get("label", "Estimate")},
            "spend": spend,
        }
    elif pack["key"] == "network":
        lines = [{"outlet": m["outlet"], "name": m["name"], "format": m["format"], "type": x["name"], "have": x["have"], "need": x["need"]}
                 for m in s["missing_mandatory"] for x in m["missing"]]
        fmt_names = {f["code"]: f["name"] for f in s["filters"]["formats"]}
        for ln in lines:
            ln["format_name"] = fmt_names.get(ln["format"], ln["format"])
            o = next((r for r in rows if r["code"] == ln["outlet"]), {})
            ln["dealer_name"], ln["ro_name"] = o.get("dealer_name"), o.get("ro_name")
        by_fmt = _group(rows, "format", "format_name")
        for f_ in by_fmt:
            f_["missing_outlets"] = sum(1 for m in s["missing_mandatory"] if m["format"] == f_["id"])
        unlocated = [o["name"] for o in rows if not (6 <= (o.get("lat") or 0) <= 38 and 68 <= (o.get("lng") or 0) <= 98)]
        low_cov = sorted([o for o in rows if o.get("amc_coverage_pct", 100) < 60], key=lambda o: o["amc_coverage_pct"])
        out |= {
            "compliance": {"outlets_missing": len(miss), "machines_missing": sum(max(0, ln["need"] - ln["have"]) for ln in lines),
                           "outlets_compliant_pct": round(100 * (n - len(miss)) / max(n, 1)), "low_coverage": len(low_cov),
                           "unlocated": len(unlocated), "formats": len(by_fmt)},
            "missing": lines, "by_format": sorted(by_fmt, key=lambda r: -r["outlets"]), "regions": _group(rows, "region", "region"),
            "low_coverage": [_outlet_brief(o) for o in low_cov[:10]], "unlocated": unlocated,
            "master_version": wf.masters.version(),
        }
    elif pack["key"] == "regional":
        out |= {"dealers_table": _group(rows, "dealer", "dealer_name"), "follow_up": [_outlet_brief(o, miss.get(o["code"])) for o in follow],
                "by_format": _group(rows, "format", "format_name")}
    else:
        esc = wf.escalations(user, now) if wf.auth.sees_outlet(user, PILOT_OUTLET) else {"items": []}
        out |= {"outlet_rows": [_outlet_brief(o, miss.get(o["code"])) for o in sorted(rows, key=lambda o: o["on_time_pct"])],
                "follow_up": [_outlet_brief(o, miss.get(o["code"])) for o in follow],
                "escalated": {"total": len(esc["items"]), "with_you": sum(1 for a in esc["items"] if (a.get("owner") or {}).get("role") == "dealer_admin"),
                              "items": [{"title": a["title"], "asset_name": a.get("asset_name"), "owner": (a.get("owner") or {}).get("role_label"),
                                         "trigger": a.get("trigger")} for a in esc["items"]]},
                "spend": spend}
    if fmt == "json":
        return out
    out["_all"] = [_outlet_brief(o, miss.get(o["code"])) for o in rows]
    return _pack_file(out, user, fmt, now)


def _kpi_rows(out):
    r = []
    for h in out["headline"]:
        tgt = "" if h["target"] is None else (f"{h['target']}{h['unit']}" if h["unit"] else str(h["target"]))
        status = "" if h["on_target"] is None else ("On target" if h["on_target"] else "Below target")
        r.append([h["label"], f"{h['value']}{h['unit']}", f"{h['prev']}{h['unit']}", _chg(h["value"], h["prev"], h["unit"], h["good"]), tgt, status])
    return r


KPI_HEAD = ["Measure", "Now", "Previous 90 days", "Change", "Target", "Status"]
OUT_HEAD = ["Outlet", "Format", "Dealer", "RO", "Machines", "On time", "Before", "Machines working", "Late jobs", "Not working", "AMC cover",
            "Follow up because"]


def _out_rows(items):
    return [[o["name"], o["format_name"], o["dealer_name"], o["ro_name"], o["machines"], _pct(o["on_time_pct"]), _pct(o["prev_on_time_pct"]),
             _pct(o["availability_pct"]), o["late"], o["not_working"], _pct(o["amc_coverage_pct"]), o["why"] or "-"] for o in items]


def _grp_rows(items, label="Region"):
    head = [label, "Outlets", "Machines", "On time", "Before", "Change", "Below target", "Late jobs", "Not working"]
    return head, [[g["label"], g["outlets"], g["machines"], _pct(g["on_time_pct"]), _pct(g["prev_on_time_pct"]),
                   _chg(g["on_time_pct"], g["prev_on_time_pct"], " pts"), g["below_target"], g["late"], g["not_working"]] for g in items]


def _pack_file(out, user, fmt, now):
    sub = f"{out['scope']} · {out['outlets']} outlets · {out['machines']:,} machines · for {user['name']} · generated {_d(now)}"
    kpis = ("Headline numbers", KPI_HEAD, _kpi_rows(out), [2.2, 0.8, 1, 1.4, 0.7, 0.9], None)
    secs, sheets = [kpis], [("Summary", [["Report", out["title"]], ["Scope", out["scope"]], ["Generated", _d(now)], [],
                                         KPI_HEAD, *_kpi_rows(out)], [34, 18, 18, 22, 12, 14])]
    ow = [2.4, 1.3, 1.6, 1, 0.7, 0.6, 0.6, 0.9, 0.6, 0.7, 0.7, 2.4]
    if out["view"] == "executive":
        gh, gr = _grp_rows(out["regions"])
        r = out["risks"]
        b = out["benefits"]
        secs += [("Regions (lowest on-time first)", gh, gr, None, None),
                 ("Outlets to watch (lowest on-time maintenance)", OUT_HEAD, _out_rows(out["watch"]), ow, None),
                 ("Best performing outlets", OUT_HEAD, _out_rows(out["best"]), ow, None),
                 ("Risks and benefits", None, [], None, [
                     f"Outlets below the {TARGET_ON_TIME}% target: {r['below_target']} (below 75%: {r['below_75']}).",
                     f"Outlets with a machine not working now: {r['with_breakdown']}. Outlets missing a mandatory machine: {r['missing_mandatory']}.",
                     f"Benefits ({b['label'].lower()}): {_inr(b['cost_saved_month'])} cost saved and {b['man_days_month']} man-days saved per month.",
                     *[f"Assumption: {x}" for x in b["basis"]],
                     *([f"Recorded maintenance spend {out['spend']['fy']} ({out['spend']['outlet']}): {_inr(out['spend']['actual'])} on "
                        f"{out['spend']['jobs']} costed jobs."] if out.get("spend") else [])])]
        sheets += [("By region", [gh] + gr, None), ("Outlets to watch", [OUT_HEAD] + _out_rows(out["watch"]), None),
                   ("Best performing", [OUT_HEAD] + _out_rows(out["best"]), None)]
    elif out["view"] == "network":
        c = out["compliance"]
        mh = ["Outlet", "Format", "Dealer", "RO", "Mandatory machine missing", "Has", "Needs"]
        mr = [[m["name"], m["format_name"], m["dealer_name"], m["ro_name"], m["type"], m["have"], m["need"]] for m in out["missing"]]
        fh, fr = _grp_rows(out["by_format"], "Outlet format")
        fh, fr = fh + ["Missing mandatory"], [row + [g["missing_outlets"]] for row, g in zip(fr, out["by_format"])]
        secs += [("Compliance with the master lists", None, [], None, [
                     f"Outlets with every mandatory machine: {c['outlets_compliant_pct']}% ({out['outlets'] - c['outlets_missing']} of {out['outlets']}).",
                     f"Outlets missing a mandatory machine: {c['outlets_missing']} · machines missing in total: {c['machines_missing']}.",
                     f"Outlets with AMC / calibration cover below 60%: {c['low_coverage']} · outlets without a map location: {c['unlocated']}."]),
                 ("Mandatory machines missing, by outlet", mh, mr, [2.4, 1.4, 1.6, 1, 1.8, 0.5, 0.5], None),
                 ("By outlet format", fh, fr, None, None)]
        sheets += [("Missing mandatory", [mh] + mr, None), ("By format", [fh] + fr, None),
                   ("Low AMC cover", [OUT_HEAD] + _out_rows(out["low_coverage"]), None)]
    elif out["view"] == "regional":
        dh, dr = _grp_rows(out["dealers_table"], "Dealer")
        secs += [("Dealers (lowest on-time first)", dh, dr, None, None),
                 (f"Outlets to follow up with ({len(out['follow_up'])})", OUT_HEAD, _out_rows(out["follow_up"]), ow, None)]
        sheets += [("Dealers", [dh] + dr, None), ("Follow up", [OUT_HEAD] + _out_rows(out["follow_up"]), None)]
    else:
        e = out["escalated"]
        secs += [("Outlets (lowest on-time first)", OUT_HEAD, _out_rows(out["outlet_rows"]), ow, None),
                 (f"Escalated items: {e['total']} ({e['with_you']} waiting for you)", ["Item", "Machine", "Now with", "Why"] if e["items"] else None,
                  [[a["title"], a["asset_name"], a["owner"], a["trigger"]] for a in e["items"]], [3, 2, 1.4, 2], None if e["items"] else ["Nothing escalated."])]
        sheets += [("Outlets", [OUT_HEAD] + _out_rows(out["outlet_rows"]), None), ("Follow up", [OUT_HEAD] + _out_rows(out["follow_up"]), None),
                   ("Escalated items", [["Item", "Machine", "Now with", "Why"]] + [[a["title"], a["asset_name"], a["owner"], a["trigger"]] for a in e["items"]], None)]
        if out.get("spend"):
            sp = out["spend"]
            qh = ["Quarter", "Recorded spend", "Costed jobs"]
            qr = [[q["label"], _inr(q["actual"]) if q["actual"] is not None else "Not started", q["jobs"]] for q in sp["quarters"]]
            secs.append((f"Maintenance spend {sp['fy']} · {sp['outlet']} (no budget set yet)", qh, qr, [2, 1.5, 1], None))
            sheets.append(("Spend by quarter", [qh] + qr, None))
    sheets.append(("All outlets", [OUT_HEAD] + _out_rows(sorted(out["_all"], key=lambda o: o["name"])), None))
    if fmt == "xlsx":
        return write_xlsx(sheets)
    return sections_pdf(f"{out['title']} · {out['scope']}", sub, secs)
