"""Downloadable reports (REQ024-025): overview of all machines and a per-machine report, as Excel or PDF, filtered by the
user's scope. Optional filters: one outlet (overview) and a history period (both reports); `.json` gives the on-screen preview."""
import calendar
import time

from shared.registry import EQUIPMENT_BY_ID, LIFT_BY_ID

from .auth import PILOT_OUTLET, SITE_NAME
from .pdfgen import table_pdf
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
    oname = next((o["name"] for o in outlets if o["code"] == outlet), outlet) if outlet else "all outlets in your scope"
    title = "Overview report: all machines"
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
    return table_pdf(f"Machine report: {m['name']} ({m['id']})",
                     " · ".join(f"{k}: {v_}" for k, v_ in info[6:12]), head, rows, [0.9, 1.1, 4, 1.6, 0.8, 0.7],
                     notes=[f"{k}: {v_}" for k, v_ in info])
