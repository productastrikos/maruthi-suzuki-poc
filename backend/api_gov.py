"""API for logins, approvals, alerts, shop floor, master lists, network landing page, reports and settings.

`ctx` holds the live service objects; app.py fills it at start and again after every demo re-seed.
Access rules are enforced by app.py's guard (role + scope) before any of these handlers run.
"""
import base64
import binascii
import re
import time
from types import SimpleNamespace
from typing import Optional

from fastapi import APIRouter, Body, HTTPException, Query, Request
from fastapi.responses import Response

from shared.registry import EQUIPMENT_BY_ID, LIFT_BY_ID

from . import reports
from .auth import PILOT_OUTLET, get_settings, put_settings
from .masters import CAT_TO_TYPE, EVERY_DAYS

ctx = SimpleNamespace(db=None, auth=None, masters=None, wf=None, planner=None, cmms=None, on_closed=None)
router = APIRouter()
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def me(request: Request):
    return request.state.user


def _err(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))


# ---------------------------------------------------------------- sign in
@router.get("/api/v1/auth/demo-accounts", tags=["Sign in"], summary="Demo only: one account per role")
def demo_accounts():
    from .auth import DEMO_PASSWORD
    return {"demo_only": True, "otp": "123456", "password": DEMO_PASSWORD, "accounts": ctx.auth.demo_accounts()}


@router.post("/api/v1/auth/otp/request", tags=["Sign in"], summary="Outlet staff: send an OTP to a registered mobile (mocked)")
def otp_request(body: dict = Body(...)):
    return _err(ctx.auth.request_otp, body.get("phone"))


@router.post("/api/v1/auth/otp/verify", tags=["Sign in"])
def otp_verify(body: dict = Body(...)):
    return _err(ctx.auth.verify_otp, body.get("phone"), body.get("otp"))


@router.post("/api/v1/auth/login", tags=["Sign in"], summary="Username (or email) and password")
def login(body: dict = Body(...)):
    return _err(ctx.auth.login_password, body.get("username") or body.get("email"), body.get("password"))


@router.post("/api/v1/auth/demo-login", tags=["Sign in"], summary="Demo only: one-tap sign in as a seeded demo account")
def demo_login(body: dict = Body(...)):
    return _err(ctx.auth.demo_login, body.get("user_id"))


@router.get("/api/v1/auth/me", tags=["Sign in"])
def whoami(request: Request):
    return ctx.auth.public(me(request))


@router.patch("/api/v1/auth/me", tags=["Sign in"], summary="Remember the user's language (en, hi, kn)")
def set_me(request: Request, body: dict = Body(...)):
    return _err(ctx.auth.set_lang, me(request), body.get("lang"))


@router.post("/api/v1/auth/logout", tags=["Sign in"])
def logout(request: Request):
    tok = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
    ctx.auth.logout(tok)
    return {"ok": True}


@router.get("/api/v1/auth/download-token", tags=["Sign in"], summary="Short-lived token for document and report links")
def download_token(request: Request):
    return ctx.auth.download_token(me(request))


@router.get("/api/v1/users", tags=["Sign in"])
def users(request: Request):
    return ctx.auth.users(me(request))


@router.post("/api/v1/users", tags=["Sign in"], status_code=201, summary="Invite a user (personal login)")
def invite(request: Request, body: dict = Body(...)):
    return _err(ctx.auth.invite, me(request), body)


@router.post("/api/v1/users/{user_id}/deactivate", tags=["Sign in"], summary="Deactivate a personal login (same scope rules as invite)")
def deactivate_user(request: Request, user_id: str):
    try:
        return _err(ctx.auth.deactivate, me(request), user_id)
    except LookupError as e:
        raise HTTPException(404, str(e))


# ---------------------------------------------------------------- approvals (maker-checker)
@router.post("/api/v1/work/submit", tags=["Approvals"], status_code=201, summary="Work done: send for approval (evidence required)")
def submit_work(request: Request, body: dict = Body(...)):
    return _err(ctx.wf.submit, me(request), body)


@router.get("/api/v1/approvals", tags=["Approvals"])
def approvals(request: Request):
    return ctx.wf.approvals(me(request))


@router.post("/api/v1/approvals/{wo_id}/approve", tags=["Approvals"], summary="OK, close it")
def approve(request: Request, wo_id: str):
    w = _err(ctx.wf.approve, me(request), wo_id)
    if ctx.on_closed:
        ctx.on_closed(w["asset_id"])
    return w


@router.post("/api/v1/approvals/{wo_id}/send-back", tags=["Approvals"], summary="Send back with a reason")
def send_back(request: Request, wo_id: str, body: dict = Body(...)):
    return _err(ctx.wf.send_back, me(request), wo_id, body.get("reason"), body.get("proofs"))


@router.get("/api/v1/work/{wo_id}", tags=["Approvals"])
def work_order(wo_id: str):
    w = ctx.db.one("SELECT * FROM work_orders WHERE id=?", (wo_id,))
    if not w:
        raise HTTPException(404, "not found")
    return ctx.wf._wo_view(w)


# ---------------------------------------------------------------- alerts (outlet users only)
@router.get("/api/v1/escalations", tags=["Alerts"], summary="Escalated items of the outlets in scope (Dealer Admin panel, manager home)")
def escalations(request: Request):
    u = me(request)
    if u["role"] not in ("dealer_admin", "workshop_manager", "supervisor", "network_admin") or not ctx.auth.sees_outlet(u, PILOT_OUTLET):
        raise HTTPException(403, "Escalations are shown to the outlet's manager and the Dealer Admin")
    return ctx.wf.escalations(u)


@router.post("/api/v1/escalations/action", tags=["Alerts"], summary="Dealer Admin: remind the workshop manager or set a done-by date")
def escalation_action(request: Request, body: dict = Body(...)):
    u = me(request)
    if not ctx.auth.sees_outlet(u, PILOT_OUTLET):
        raise HTTPException(403, "This outlet is outside your scope")
    return _err(ctx.wf.escalation_action, u, body.get("alert_id"), body.get("action"), body.get("note"), body.get("days"))


@router.post("/api/v1/escalations/approvals/{wo_id}/approve", tags=["Alerts"],
             summary="Dealer Admin: close a job that waited past the workshop manager (OK, close it)")
def escalation_approve(request: Request, wo_id: str):
    u = me(request)
    if u["role"] != "dealer_admin" or not ctx.auth.sees_outlet(u, PILOT_OUTLET):
        raise HTTPException(403, "Only the outlet's Dealer Admin decides escalated jobs here")
    w = _err(ctx.wf.approve, u, wo_id)
    if ctx.on_closed:
        ctx.on_closed(w["asset_id"])
    return w


@router.post("/api/v1/escalations/approvals/{wo_id}/send-back", tags=["Alerts"], summary="Dealer Admin: send an escalated job back")
def escalation_send_back(request: Request, wo_id: str, body: dict = Body(...)):
    u = me(request)
    if u["role"] != "dealer_admin" or not ctx.auth.sees_outlet(u, PILOT_OUTLET):
        raise HTTPException(403, "Only the outlet's Dealer Admin decides escalated jobs here")
    return _err(ctx.wf.send_back, u, wo_id, body.get("reason"), body.get("proofs"))


@router.get("/api/v1/reminders", tags=["Alerts"], summary="Alerts with owner, state (Sent, Seen, Done) and next step")
def alerts(request: Request):
    return ctx.wf.alerts(me(request))


@router.post("/api/v1/reminders/{alert_id}/seen", tags=["Alerts"], summary="OK, I will do it")
def alert_seen(request: Request, alert_id: str):
    return ctx.wf.ack(me(request), alert_id)


# ---------------------------------------------------------------- shop floor
@router.get("/api/v1/floor/home", tags=["Shop floor"])
def floor_home(request: Request):
    return ctx.wf.floor_home(me(request))


@router.get("/api/v1/floor/jobs", tags=["Shop floor"])
def floor_jobs(request: Request):
    return ctx.wf.floor_jobs(me(request))


@router.get("/api/v1/floor/machines", tags=["Shop floor"])
def floor_machines():
    return ctx.wf.floor_machines()


@router.get("/api/v1/floor/machine/{asset_id}", tags=["Shop floor"])
def floor_machine(request: Request, asset_id: str):
    m = next((x for x in ctx.wf.floor_machines() if x["id"] == asset_id), None)
    if not m:
        raise HTTPException(404, "unknown machine")
    jobs = [j for j in ctx.wf.floor_jobs(me(request)) if j["asset_id"] == asset_id]
    recs = ctx.planner.records(asset_id=asset_id)[:5]
    tc = CAT_TO_TYPE.get(m.get("cat_id") or "")
    return {**m, "jobs": jobs, "recent": [{"ts": r["ts"], "kind": r["kind"], "summary": r["summary"], "by": r["by"]} for r in recs],
            "type_code": tc}


@router.get("/api/v1/floor/scan", tags=["Shop floor"], summary="Find a machine from its QR sticker text")
def floor_scan(code: str):
    return _err(ctx.wf.resolve_code, code)


# ---------------------------------------------------------------- machines
@router.get("/api/v1/machines/{asset_id}", tags=["Machines"], summary="Machine page: details, value, warranty, history, activity")
def machine(asset_id: str):
    return _err(ctx.wf.machine, asset_id)


@router.get("/api/v1/bays", tags=["Machines"])
def bays(outlet: str = PILOT_OUTLET):
    return ctx.masters.bays(outlet)


@router.post("/api/v1/bays", tags=["Machines"], status_code=201)
def add_bay(request: Request, body: dict = Body(...)):
    b = _err(ctx.masters.add_bay, PILOT_OUTLET, body)
    ctx.auth.audit(me(request), "bay", b["id"], None, None, b["label"], "added")
    return b


@router.get("/api/v1/settings", tags=["Settings"])
def settings():
    return get_settings(ctx.db)


@router.put("/api/v1/settings", tags=["Settings"], summary="Alert trigger times, depreciation, typical AMC price (workshop manager)")
def save_settings(request: Request, body: dict = Body(...)):
    return _err(put_settings, ctx.db, ctx.auth, me(request), body)


@router.get("/api/v1/audit", tags=["Settings"], summary="Audit log (network admin)")
def audit(entity: Optional[str] = None, entity_id: Optional[str] = None, limit: int = Query(500, ge=1, le=5000),
          sessions: bool = False):
    """Sign-in / sign-out events are hidden unless sessions=true."""
    return ctx.auth.audit_rows(entity, entity_id, limit, sessions=sessions)


# ---------------------------------------------------------------- plan date-change requests (supervisor asks, manager decides)
@router.post("/api/v1/plans/{plan_id}/request", tags=["Planning"], summary="Supervisor: ask to change a due date")
def request_plan_change(request: Request, plan_id: str, body: dict = Body(...)):
    u = me(request)
    p = ctx.db.one("SELECT * FROM service_plans WHERE id=?", (plan_id,))
    if not p:
        raise HTTPException(404, "plan not found")
    reason = str(body.get("reason") or "").strip()[:200]
    try:
        due = float(body.get("due_on"))
    except (TypeError, ValueError):
        raise HTTPException(422, "choose the new due date")
    ctx.auth.audit(u, "plan_request", plan_id, "due_on", None, {"due_on": due, "reason": reason, "state": "pending"}, "date change requested")
    return {"plan_id": plan_id, "state": "pending"}


@router.get("/api/v1/plans/requests", tags=["Planning"])
def plan_requests():
    reqs = []
    for r in ctx.auth.audit_rows("plan_request", None, 200):
        if r["action"] != "date change requested":
            continue
        if any(x["entity_id"] == r["entity_id"] and x["action"] in ("date change approved", "date change rejected") and x["ts"] > r["ts"]
               for x in ctx.auth.audit_rows("plan_request", r["entity_id"], 50)):
            continue
        import json
        v = json.loads(r["new_value"] or "{}")
        p = ctx.planner.plan(r["entity_id"])
        if p:
            reqs.append({"id": r["id"], "plan_id": r["entity_id"], "task": p["task"], "asset": p["asset"]["name"], "due": p["due"],
                         "new_due": v.get("due_on"), "reason": v.get("reason"), "by": r["user_name"], "at": r["ts"]})
    return reqs


@router.post("/api/v1/plans/requests/{req_id}/{decision}", tags=["Planning"], summary="Workshop manager: approve or reject a date change")
def decide_plan_request(request: Request, req_id: int, decision: str):
    import json
    u = me(request)
    r = ctx.db.one("SELECT * FROM audit_log WHERE id=? AND entity='plan_request'", (req_id,))
    if not r or decision not in ("approve", "reject"):
        raise HTTPException(404, "request not found")
    v = json.loads(r["new_value"] or "{}")
    if decision == "approve":
        before = ctx.planner.plan(r["entity_id"])
        _err(ctx.planner.update_plan, r["entity_id"], {"due_on": v.get("due_on")})
        ctx.auth.audit(u, "plan", r["entity_id"], "due", before and before["due"], v.get("due_on"), "date change approved")
    ctx.auth.audit(u, "plan_request", r["entity_id"], "state", "pending", decision + "d", f"date change {decision}d")
    return {"ok": True}


# ---------------------------------------------------------------- master lists (network admin)
@router.get("/api/v1/master", tags=["Master lists"], summary="Current master: types, tasks, formats, bay types, outlets, versions")
def master():
    m = ctx.masters
    return {"version": m.version(), "versions": m.versions(), "formats": m.formats(), "bay_types": m.bay_types(), "types": m.types(),
            "tasks": m.tasks(), "applicability": m.applicability(), "outlets": m.outlets(), "dealers": m.dealers(), "ros": m.ros(),
            "requests": m.requests(), "mapping_note": "MSIL NDNC's 'List of Equipment.xlsx' can be mapped here once its columns are shared."}


@router.get("/api/v1/master/allowed-types", tags=["Master lists"], summary="Machine types an outlet may add (by its format)")
def allowed_types(request: Request, outlet: Optional[str] = None):
    u = me(request)
    code = outlet or (u["scope_ref"] if u["scope_type"] == "outlet" else PILOT_OUTLET)
    if not ctx.auth.sees_outlet(u, code):
        raise HTTPException(403, "outlet outside your scope")
    return _err(ctx.masters.allowed_types, code)


@router.get("/api/v1/master/template.xlsx", tags=["Master lists"], summary="Download the master template (current lists or blank)")
def master_template(blank: bool = False):
    return Response(ctx.masters.template_xlsx(blank), media_type=XLSX,
                    headers={"Content-Disposition": f'attachment; filename="equipment-master-{"blank" if blank else "current"}.xlsx"'})


# prepared "version 2" for the pitch: the live lists plus one new machine type that becomes mandatory for NEXA rural outlets
DEMO_V2_TYPE = ["AC-RR", "Air conditioning", "AC refrigerant recovery & recharge machine", "R134a|R1234yf", "Normal", "Yes", "No"]
DEMO_V2_TASKS = [["AC-RR", "Leak test, hoses and recovery filter check", "Inspection", "Monthly", "3", "In-house", "Photo+Checklist"],
                 ["AC-RR", "Scale and pressure gauge calibration", "Calibration", "Yearly", "30", "Outside company", "Certificate"]]
DEMO_V2_RULES = {"NEXA_RURAL": "Mandatory:1", "ARENA": "Optional", "NEXA": "Optional", "EXT": "Optional", "RURAL": "Optional"}


@router.get("/api/v1/master/demo-v2.xlsx", tags=["Master lists"], summary="Demo: prepared version 2 (live lists + 1 new type, mandatory for NEXA rural)")
def master_demo_v2():
    from .xlsx import read_xlsx, write_xlsx
    wb = read_xlsx(ctx.masters.template_xlsx())
    code = DEMO_V2_TYPE[0]
    if not any(r and r[0].upper() == code for r in wb["machine_types"][1:]):
        wb["machine_types"].append(list(DEMO_V2_TYPE))
        wb["maintenance_tasks"] += [list(t) for t in DEMO_V2_TASKS]
        wb["applicability"].append([code] + [DEMO_V2_RULES.get(f, "N/A") for f in wb["applicability"][0][1:]])
    wb["instructions"].append([f"Prepared version 2 (demo): the live lists plus {DEMO_V2_TYPE[2]} ({code}), mandatory (at least 1) for "
                               "NEXA rural outlets and optional for ARENA, NEXA, extension and rural workshops."])
    data = write_xlsx([(name, rows, [140] if name == "instructions" else None) for name, rows in wb.items()])
    return Response(data, media_type=XLSX, headers={"Content-Disposition": 'attachment; filename="equipment-master-v2-prepared.xlsx"'})


@router.get("/api/v1/master/samples", tags=["Master lists"], summary="Dummy equipment lists the network team can upload")
def master_samples():
    from .mastersamples import catalogue
    return catalogue()


@router.get("/api/v1/master/sample/{n}.xlsx", tags=["Master lists"], summary="Download a dummy equipment list (current master + one change)")
def master_sample(n: int):
    from .mastersamples import SAMPLES, sample_xlsx
    data = _err(sample_xlsx, ctx.masters, n)
    return Response(data, media_type=XLSX, headers={"Content-Disposition": f'attachment; filename="{SAMPLES[n]["file"]}"'})


@router.post("/api/v1/master/upload", tags=["Master lists"], summary="Upload a filled template: validate and preview (nothing is published yet)")
def master_upload(request: Request, body: dict = Body(...)):
    try:
        raw = base64.b64decode(str(body.get("data") or ""), validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "The file could not be read; choose it again")
    if not raw or len(raw) > 8 * 1024 * 1024:
        raise HTTPException(422, "The file is empty or larger than 8 MB")
    res = _err(ctx.masters.stage_upload, me(request), raw)
    ctx.auth.audit(me(request), "master_upload", res["id"], "state", None, res["state"], f"uploaded ({len(res['errors'])} errors)")
    # names for the preview (the screen shows names, not codes): live types and formats plus the types in the file
    import json
    names = {t["type_code"]: t["name"] for t in ctx.masters.types()}
    row = ctx.db.one("SELECT data FROM master_uploads WHERE id=?", (res["id"],))
    parsed = json.loads(row["data"] or "{}") if row else {}
    names.update({t["type_code"]: t["name"] for t in parsed.get("types") or []})
    added = set(((res.get("diff") or {}).get("types") or {}).get("added") or [])
    res["type_names"] = names
    res["format_names"] = {f["code"]: f["name"] for f in ctx.masters.formats()}
    res["added_types"] = [{**t, "tasks": [x for x in parsed.get("tasks") or [] if x["type_code"] == t["type_code"]],
                           "rules": [a for a in parsed.get("applicability") or [] if a["type_code"] == t["type_code"] and a["rule"] != "N/A"]}
                          for t in parsed.get("types") or [] if t["type_code"] in added]
    return res


@router.post("/api/v1/master/uploads/{upload_id}/publish", tags=["Master lists"], summary="Publish a validated upload as a new version")
def master_publish(request: Request, upload_id: str, body: dict = Body(default={})):
    v = _err(ctx.masters.publish_upload, me(request), upload_id, body.get("notes"))
    ctx.auth.audit(me(request), "master", f"v{v['id']}", "version", v["id"] - 1, v["id"], "published")
    return v


@router.post("/api/v1/master/formats", tags=["Master lists"], summary="Add or rename an outlet format")
def master_format(request: Request, body: dict = Body(...)):
    v = _err(ctx.masters.save_format, me(request), body)
    ctx.auth.audit(me(request), "master", f"v{v['id']}", "outlet_format", None, body.get("code"), "format saved")
    return v


@router.get("/api/v1/master/requests", tags=["Master lists"])
def master_requests(request: Request):
    u = me(request)
    return ctx.masters.requests(None if u["role"] == "network_admin" else u["scope_ref"])


@router.post("/api/v1/master/requests", tags=["Master lists"], status_code=201, summary="Workshop: ask to add a machine type")
def master_request(request: Request, body: dict = Body(...)):
    r = _err(ctx.masters.request_type, me(request), body)
    ctx.auth.audit(me(request), "type_request", r["id"], "name", None, r["name"], "requested")
    return r


@router.post("/api/v1/master/requests/{req_id}/{decision}", tags=["Master lists"])
def master_decide(request: Request, req_id: str, decision: str, body: dict = Body(default={})):
    if decision not in ("approve", "reject"):
        raise HTTPException(404, "unknown decision")
    r = _err(ctx.masters.decide_request, me(request), req_id, decision == "approve", body.get("note"))
    ctx.auth.audit(me(request), "type_request", req_id, "state", "pending", r["state"], decision + "d")
    return r


# ---------------------------------------------------------------- network landing page (scope-filtered)
@router.get("/api/v1/network/summary", tags=["Network"])
def network_summary(request: Request, format: Optional[str] = None, region: Optional[str] = None, ro: Optional[str] = None,
                    dealer: Optional[str] = None, band: Optional[str] = Query(None, pattern="^(good|watch|bad)$")):
    return ctx.wf.network_summary(me(request), {"format": format, "region": region, "ro": ro, "dealer": dealer, "band": band})


@router.get("/api/v1/network/outlets", tags=["Network"])
def network_outlets(request: Request):
    return ctx.wf.outlets_view(me(request))[0]


# ---------------------------------------------------------------- reports and budget
def _file(data, name, fmt):
    mt = XLSX if fmt == "xlsx" else "application/pdf"
    return Response(data, media_type=mt, headers={"Content-Disposition": f'attachment; filename="{name}.{fmt}"'})


def _period(date_from, date_to):
    try:
        return reports.period(date_from, date_to)
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.get("/api/v1/reports/overview.{fmt}", tags=["Reports"],
            summary="Overview report: all machines in scope (Excel, PDF or JSON preview); optional outlet and history period")
def report_overview(request: Request, fmt: str, outlet: Optional[str] = None, date_from: Optional[str] = Query(None, alias="from"),
                    date_to: Optional[str] = Query(None, alias="to")):
    if fmt not in ("xlsx", "pdf", "json"):
        raise HTTPException(404, "use .xlsx, .pdf or .json")
    per = _period(date_from, date_to)
    data = _err(reports.overview, ctx.wf, me(request), fmt, outlet=outlet or None, period=per)
    return data if fmt == "json" else _file(data, f"machine-register-{time.strftime('%Y%m%d')}", fmt)


@router.get("/api/v1/reports/machine/{asset_id}.{fmt}", tags=["Reports"],
            summary="Machine report: history, cost, spend, value (Excel, PDF or JSON preview); optional history period")
def report_machine(request: Request, asset_id: str, fmt: str, date_from: Optional[str] = Query(None, alias="from"),
                   date_to: Optional[str] = Query(None, alias="to")):
    if fmt not in ("xlsx", "pdf", "json"):
        raise HTTPException(404, "use .xlsx, .pdf or .json")
    per = _period(date_from, date_to)
    data = _err(reports.machine, ctx.wf, me(request), asset_id, fmt, period=per)
    return data if fmt == "json" else _file(data, f"machine-history-{re.sub(r'[^A-Za-z0-9-]', '', asset_id)}", fmt)


@router.get("/api/v1/reports/scorecard.{fmt}", tags=["Reports"],
            summary="The report pack of the user's role: executive summary, network compliance, region or dealer scorecard")
def report_scorecard(request: Request, fmt: str):
    if fmt not in ("xlsx", "pdf", "json"):
        raise HTTPException(404, "use .xlsx, .pdf or .json")
    u = me(request)
    data = _err(reports.scorecard, ctx.wf, u, fmt)
    name = reports.PACKS.get(u["role"], {}).get("file", "scorecard")
    return data if fmt == "json" else _file(data, f"{name}-{time.strftime('%Y%m%d')}", fmt)


@router.get("/api/v1/budget", tags=["Reports"], summary="Planned vs actual maintenance cost by quarter (April to March)")
def budget(request: Request):
    if not ctx.auth.sees_outlet(me(request), PILOT_OUTLET):
        return {"fy": "", "quarters": [], "lines": [], "annual": {"planned": 0, "actual": 0, "planned_to_date": 0},
                "assumptions": ["No outlet with recorded costs in your scope."]}
    return ctx.wf.budget()


# ---------------------------------------------------------------- helpers used by app.py when a machine is added
def plan_from_templates(type_code, now):
    tasks = [t for t in ctx.masters.tasks(type_code=type_code) if EVERY_DAYS.get(t["frequency"], 30) >= 30]
    return [{"task": t["task_name"], "every_days": EVERY_DAYS.get(t["frequency"], 30), "remind_days": t["reminder_days"] or 3,
             "due_on": now + EVERY_DAYS.get(t["frequency"], 30) * 86400, "task_type": t["task_type"], "evidence": t["mandatory_evidence"],
             "outside": t["default_done_by"] == "Outside company"} for t in tasks]


def machine_snapshot(eid):
    e = LIFT_BY_ID.get(eid) or EQUIPMENT_BY_ID.get(eid) or {}
    return {k: e.get(k) for k in ("name", "make", "model", "serial", "asset_tag", "location", "bay_id", "installed", "warranty_end",
                                  "criticality", "qty", "purchase_date", "purchase_cost", "retired", "retired_reason", "type_code")}
