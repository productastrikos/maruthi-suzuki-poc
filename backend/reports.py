"""Downloadable reports (REQ024-025): overview of all machines and a per-machine report, as Excel or PDF, filtered by the
user's scope. Every report says it is demo data."""
import time

from shared.registry import EQUIPMENT_BY_ID, LIFT_BY_ID

from .auth import PILOT_OUTLET, SITE_NAME
from .pdfgen import table_pdf
from .xlsx import write_xlsx

IST = 19800
STATUS = {"running": "OK", "limited": "Partly working", "down": "Not working", "stopped": "Stopped (do not use)"}


def _d(ts):
    return time.strftime("%d %b %Y", time.gmtime(ts + IST)) if ts else ""


def _inr(v):
    return f"Rs {v:,.0f}" if v not in (None, "") else ""


def overview(wf, user, fmt, now=None):
    now = now or time.time()
    sees_pilot = wf.auth.sees_outlet(user, PILOT_OUTLET)
    items = wf.planner.equipment(now, include_retired=True)["items"] if sees_pilot else []
    rows = []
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
        rows.append([SITE_NAME, i["id"], i["name"], i["make"], i["model"], i["serial"], i["qty"], bay["label"] if bay else i["location"],
                     "Deactivated" if i["retired"] else STATUS.get(i["status"], i["status"]),
                     f"{i['plan']['count']} task(s)", n["task"] if n else "", _d(n["due"]) if n else "", "; ".join(remarks)])
    outlets, _ = wf.outlets_view(user, now)
    head = ["Outlet", "Machine ID", "Machine", "Make", "Model", "Serial no.", "Qty", "Bay / location", "Status", "Schedule", "Next job",
            "Next due date", "Remarks"]
    title = "Overview report: all machines"
    sub = (f"Scope: {user['name']} · generated {_d(now)} · DEMO DATA (illustrative). Machine-level records exist for {SITE_NAME} only; "
           "other outlets are summarised from the demo network.")
    if fmt == "xlsx":
        o_rows = [["Outlet code", "Outlet", "Format", "Dealer", "RO", "Machines", "On-time maintenance %", "Late jobs", "Not working", "Data"]]
        o_rows += [[o["code"], o["name"], o["format_name"], o["dealer_name"], o["ro_name"], o["machines"], o["on_time_pct"], o["late"],
                    o["not_working"], "Demo data"] for o in outlets]
        return write_xlsx([("Machines", [head] + rows, None), ("Outlets in scope", o_rows, None),
                           ("About", [["About this report"], [sub], ["Status words: OK, Partly working, Not working, Stopped (do not use)."]], [120])])
    return table_pdf(title, sub, head, rows, [1.2, 0.8, 1.6, 1, 1.4, 1.1, 0.4, 1.5, 1, 0.8, 1.8, 0.9, 2.2],
                     notes=[f"Outlets in your scope: {len(outlets)} (summary in the Excel version).", "Demo data, not from a real workshop."])


def machine(wf, user, asset_id, fmt, now=None):
    now = now or time.time()
    if not wf.auth.sees_outlet(user, PILOT_OUTLET):
        raise PermissionError("This machine is outside your scope")
    m = wf.machine(asset_id, now)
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
            ["Warranty", (m.get("warranty") or {}).get("note") or "Expired or not recorded"], ["Data", "Demo data (illustrative)"]]
    head = ["Date", "Type", "Work done", "Done by", "Cost", "Documents"]
    rows = [[_d(r["ts"]), r["kind"], r["summary"], r["by"], _inr(r["cost"]) if r["cost"] else "", len(r["proofs"])] for r in m["history"]]
    if fmt == "xlsx":
        return write_xlsx([("Machine", [["Field", "Value"]] + info, [36, 90]), ("Maintenance history", [head] + rows, None)])
    return table_pdf(f"Machine report: {m['name']} ({m['id']})",
                     " · ".join(f"{k}: {v_}" for k, v_ in info[6:12]) + " · DEMO DATA", head, rows, [0.9, 1.1, 4, 1.6, 0.8, 0.7],
                     notes=[f"{k}: {v_}" for k, v_ in info])
