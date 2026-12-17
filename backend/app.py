"""Astrikos IEMS platform: device telemetry ingest, lift analytics and maintenance API."""
import asyncio
import os
import re
import threading
import time
from datetime import datetime
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from shared.registry import (DEVICE_API_KEY, IST, LIFT_BY_ID, LIFT_SPEC, LIFTS, REVENUE_PER_BAY_HOUR, SENSOR_TYPES,
                             TARIFF_PER_KWH, WORK_END_H, WORK_START_H, WORKSHOP)

from . import schemas as s
from .analytics import Analytics, compute_baselines
from .cmms import CMMS
from .db import Database
from .engine import Engine
from .planner import Planner
from . import api_gov
from .api_gov import ctx, machine_snapshot, plan_from_templates
from .auth import PERMS, PILOT_OUTLET, Auth
from .masters import CAT_TO_TYPE, Masters
from .workflow import Workflow

db = Database()
engine: Optional[Engine] = None
analytics: Optional[Analytics] = None
cmms = CMMS(db)
planner = Planner(db, cmms)


def _wire():
    """(Re)build the governance services on the current database and hand them to the API module."""
    masters = Masters(db)
    auth = Auth(db, masters.outlet)
    ctx.db, ctx.masters, ctx.auth, ctx.planner, ctx.cmms = db, masters, auth, planner, cmms
    ctx.wf = Workflow(db, planner, cmms, masters, auth)
    ctx.on_closed = lambda aid: _resolve_lift_alerts(aid)


_wire()
MAX_BODY_BYTES = 40 * 1024 * 1024      # a service completion or document upload carries its files (base64) in one request
_reset_lock = threading.Lock()

# Re-anchor the demo history once a day (IST hour, -1 = off) so dates on a long-running server stay current.
DAILY_RESET_HOUR = int(os.environ.get("DAILY_RESET_HOUR", "3"))


def reset_demo_data():
    """Reload fresh history in-process (same as a restart, without dropping the API)."""
    global db, engine, analytics, cmms, planner
    from .seed import seed
    with _reset_lock:
        db.conn.close()
        seed(verbose=False)
        db = Database()
        if not db.get_meta("baselines"):
            compute_baselines(db, time.time())
        engine = Engine(db)
        analytics = Analytics(engine)
        cmms = CMMS(db)
        planner = Planner(db, cmms)
        _wire()
    print("demo history re-anchored", datetime.now(IST).isoformat(timespec="seconds"), flush=True)


async def _ticker():
    n = 0
    last_reset_day = datetime.now(IST).date()
    while True:
        try:
            engine.tick()
            if n % 15 == 0:
                cmms.escalation_tick()
            now = datetime.now(IST)
            if DAILY_RESET_HOUR >= 0 and now.hour == DAILY_RESET_HOUR and now.date() != last_reset_day:
                last_reset_day = now.date()
                await asyncio.to_thread(reset_demo_data)
        except Exception as exc:  # keep the loop alive
            print("tick error:", exc, flush=True)
        n += 1
        await asyncio.sleep(2)


@asynccontextmanager
async def lifespan(_app):
    global engine, analytics
    if not db.get_meta("baselines"):
        compute_baselines(db, time.time())
    engine = Engine(db)
    analytics = Analytics(engine)
    task = asyncio.create_task(_ticker())
    yield
    task.cancel()


TAGS = [
    {"name": "Device telemetry", "description": "Endpoints the edge gateway posts sensor readings to. "
                                                "Every request carries the `X-Device-Key` header."},
    {"name": "Platform", "description": "Read APIs used by the dashboard."},
    {"name": "Workflow", "description": "Alert acknowledgement and breakdown ticket actions."},
    {"name": "Maintenance", "description": "Asset register, AMC / calibration contracts, vendors and breakdown tickets."},
]

app = FastAPI(title="Astrikos IEMS", version="1.5.0", lifespan=lifespan, openapi_tags=TAGS,
              description="Two-post lift telemetry, condition monitoring and breakdown workflow for MSIL dealer workshops.")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(api_gov.router)

# ---------------------------------------------------------------- sign-in and access guard (role + scope, on the server)
OPEN_API = re.compile(r"^/api/(health$|v1/auth/(otp/request|otp/verify|login|demo-login|demo-accounts)$|v1/telemetry/|v1/devices)")
DOWNLOADS = re.compile(r"^/api/v1/(proofs/[^/]+/file|reports/|master/template\.xlsx)")
_ALL = {"GET", "POST", "PATCH", "PUT", "DELETE"}
RULES = [  # methods, path, permission (None = any signed-in user, "deny" = nobody), needs the pilot outlet in scope
    ({"GET", "POST", "PATCH"}, r"^/api/v1/auth/", None, False),
    ({"GET", "POST"}, r"^/api/v1/users$", "users.invite", False),
    ({"GET"}, r"^/api/v1/floor/", "floor", True),
    ({"POST"}, r"^/api/v1/(work/submit|service/complete)$", "work.do", True),
    ({"GET"}, r"^/api/v1/work/", "work.do", True),
    ({"GET", "POST"}, r"^/api/v1/approvals", "work.approve", True),
    ({"GET"}, r"^/api/v1/(vendors|amc)$", "vendors.read", True),
    ({"POST"}, r"^/api/v1/contracts/", "vendors.write", True),
    ({"GET", "POST"}, r"^/api/v1/reminders", "alerts", True),
    ({"POST"}, r"^/api/v1/equipment$", "machine.add", True),
    ({"POST"}, r"^/api/v1/equipment/[^/]+/retire$", "machine.deactivate", True),
    ({"POST"}, r"^/api/v1/equipment/[^/]+/documents$", "docs.add", True),
    ({"PATCH"}, r"^/api/v1/equipment/", "machine.edit", True),
    ({"POST"}, r"^/api/v1/plans/requests/", "plan.change", True),
    ({"GET"}, r"^/api/v1/plans/requests$", "workshop.read", True),
    ({"POST"}, r"^/api/v1/plans/[^/]+/request$", "plan.request", True),
    ({"POST", "PATCH", "DELETE"}, r"^/api/v1/plans", "plan.change", True),
    ({"POST"}, r"^/api/v1/tickets$", "work.do", True),
    ({"POST"}, r"^/api/v1/tickets/", "ticket.manage", True),
    ({"PUT"}, r"^/api/v1/settings$", "settings.write", True),
    ({"GET"}, r"^/api/v1/settings$", None, False),
    ({"GET"}, r"^/api/v1/audit$", "audit.read", False),
    ({"GET"}, r"^/api/v1/master/template\.xlsx$", "master.edit", False),
    ({"POST"}, r"^/api/v1/master/requests$", "machine.request_type", True),
    ({"POST"}, r"^/api/v1/master/", "master.edit", False),
    ({"GET"}, r"^/api/v1/master", None, False),
    ({"GET"}, r"^/api/v1/bays$", None, False),
    ({"POST"}, r"^/api/v1/bays$", "machine.edit", True),
    ({"GET"}, r"^/api/v1/network/", "network", False),
    ({"GET"}, r"^/api/v1/(reports/|budget$)", "reports", False),
    ({"GET"}, r"^/api/v1/proofs/", None, True),
    ({"GET"}, r".*", "workshop.read", True),
    (_ALL, r".*", "deny", False),
]
_RULES = [(m, re.compile(p), perm, sc) for m, p, perm, sc in RULES]
DENIED = {"vendors.read": "Outside companies, contracts and SLA are not shown to your role",
          "alerts": "Alerts go only to the outlet's own users", "work.approve": "Only the workshop manager or supervisor approves work",
          "network": "The network view is for MSIL and dealer users", "master.edit": "Only the Network Admin changes the master lists",
          "workshop.read": "This screen is not available to your role", "machine.deactivate": "Only the workshop manager deactivates machines",
          "plan.change": "Only the workshop manager changes plans (a supervisor can request a date change)"}


@app.middleware("http")
async def guard(request: Request, call_next):
    path = request.url.path
    if request.method == "OPTIONS" or not path.startswith("/api/") or OPEN_API.match(path):
        return await call_next(request)
    tok = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
    if not tok and request.method == "GET" and DOWNLOADS.match(path):
        tok = request.query_params.get("dl", "")
    if tok.startswith("dl.") and not (request.method == "GET" and DOWNLOADS.match(path)):
        tok = ""
    user = ctx.auth.user_for_token(tok)
    if not user:
        return JSONResponse({"detail": "Please sign in"}, status_code=401)
    for methods, rx, perm, scoped in _RULES:
        if request.method in methods and rx.match(path):
            if perm == "deny" or (perm and user["role"] not in PERMS.get(perm, set())):
                return JSONResponse({"detail": DENIED.get(perm, "Your role cannot do this")}, status_code=403)
            if scoped and not ctx.auth.sees_outlet(user, PILOT_OUTLET):
                return JSONResponse({"detail": "This outlet is outside your scope"}, status_code=403)
            break
    request.state.user = user
    return await call_next(request)


def who(request: Request):
    return request.state.user


@app.middleware("http")
async def limit_body(request: Request, call_next):
    if int(request.headers.get("content-length") or 0) > MAX_BODY_BYTES:
        return JSONResponse({"detail": "Upload too large (max 40 MB per request)"}, status_code=413)
    response = await call_next(request)
    path = request.url.path
    if path == "/" or path.endswith(".html"):          # served dashboard page: always fetch the latest build
        response.headers["Cache-Control"] = "no-cache"
    elif path.startswith("/api/") and "cache-control" not in response.headers:
        response.headers["Cache-Control"] = "no-store"     # API data is never cached by the browser
    return response


def device_auth(x_device_key: str = Header(..., alias="X-Device-Key")):
    if x_device_key != DEVICE_API_KEY:
        raise HTTPException(status_code=401, detail="invalid device key")


def _lift(lift_id: str):
    if lift_id not in LIFT_BY_ID:
        raise HTTPException(status_code=404, detail=f"unknown lift {lift_id}")
    return lift_id


# ---------------------------------------------------------------- telemetry
def _ingest(kind: str, p: dict):
    lid = _lift(p["lift_id"])
    ts = p["ts"].timestamp() if hasattr(p["ts"], "timestamp") else float(p["ts"])
    if kind == "energy-meter":
        engine.on_energy(lid, ts, p["readings"])
    elif kind == "hydraulic-pressure":
        engine.on_pressure(lid, ts, p["readings"])
    elif kind == "oil-health":
        engine.on_oil(lid, ts, p["readings"])
    elif kind == "lock-status":
        engine.on_lock(lid, ts, p["readings"])
    elif kind == "phase-monitor":
        engine.on_phase(lid, ts, p["readings"])
    elif kind == "gateway-heartbeat":
        engine.on_heartbeat(lid, ts, p)


def _accept(p):
    return s.Accepted(device_id=getattr(p, "device_id", getattr(p, "gateway_id", "")), seq=getattr(p, "seq", None))


@app.post("/api/v1/telemetry/energy-meter", tags=["Device telemetry"], status_code=202, response_model=s.Accepted,
          dependencies=[Depends(device_auth)], summary="Energy meter (Selec MFM384, Modbus RTU)")
def post_energy(p: s.EnergyMeterPayload):
    _ingest("energy-meter", p.model_dump())
    return _accept(p)


@app.post("/api/v1/telemetry/hydraulic-pressure", tags=["Device telemetry"], status_code=202, response_model=s.Accepted,
          dependencies=[Depends(device_auth)], include_in_schema=False)       # not fitted on screw-drive lifts
def post_pressure(p: s.HydraulicPressurePayload):
    _ingest("hydraulic-pressure", p.model_dump())
    return _accept(p)


@app.post("/api/v1/telemetry/oil-health", tags=["Device telemetry"], status_code=202, response_model=s.Accepted,
          dependencies=[Depends(device_auth)], include_in_schema=False)       # not fitted on screw-drive lifts
def post_oil(p: s.OilHealthPayload):
    _ingest("oil-health", p.model_dump())
    return _accept(p)


@app.post("/api/v1/telemetry/lock-status", tags=["Device telemetry"], status_code=202, response_model=s.Accepted,
          dependencies=[Depends(device_auth)], summary="Arm-lock proximity switches, left and right")
def post_lock(p: s.LockStatusPayload):
    _ingest("lock-status", p.model_dump())
    return _accept(p)


@app.post("/api/v1/telemetry/phase-monitor", tags=["Device telemetry"], status_code=202, response_model=s.Accepted,
          dependencies=[Depends(device_auth)], summary="Voltage & phase monitoring relay (Selec 600VPR)")
def post_phase(p: s.PhaseMonitorPayload):
    _ingest("phase-monitor", p.model_dump())
    return _accept(p)


@app.post("/api/v1/devices/gateway/heartbeat", tags=["Device telemetry"], status_code=202, response_model=s.Accepted,
          dependencies=[Depends(device_auth)], summary="Edge gateway heartbeat")
def post_heartbeat(p: s.GatewayHeartbeat):
    _ingest("gateway-heartbeat", p.model_dump())
    return _accept(p)


_BATCH_MODELS = {
    "energy-meter": s.EnergyMeterPayload, "hydraulic-pressure": s.HydraulicPressurePayload,
    "oil-health": s.OilHealthPayload,
    "lock-status": s.LockStatusPayload, "phase-monitor": s.PhaseMonitorPayload,
    "gateway-heartbeat": s.GatewayHeartbeat,
}


@app.post("/api/v1/telemetry/batch", tags=["Device telemetry"], status_code=202,
          dependencies=[Depends(device_auth)], summary="Store-and-forward upload of buffered readings")
def post_batch(b: s.BatchUpload):
    n = 0
    for rec in b.records:
        p = _BATCH_MODELS[rec.endpoint].model_validate(rec.payload)
        _ingest(rec.endpoint, p.model_dump())
        n += 1
    return {"status": "accepted", "gateway_id": b.gateway_id, "records": n}


# ---------------------------------------------------------------- platform
@app.get("/api/health", include_in_schema=False)
def health():
    hu = db.get_meta("history_until") or 0
    # only packets received after the loaded history count as live data (FF-L09's last-known packet doesn't)
    last = max([L.last_packet for L in engine.lifts.values() if L.last_packet and L.last_packet > hu] + [0]) if engine else 0
    return {"ok": True, "ts": time.time(), "history_until": hu or None, "last_packet": last or None}


@app.get("/api/v1/workshop", tags=["Platform"])
def workshop():
    return {"workshop": WORKSHOP, "lifts": LIFTS, "spec": LIFT_SPEC, "sensor_types": SENSOR_TYPES,
            "work_hours": [WORK_START_H, WORK_END_H], "revenue_per_bay_hour": REVENUE_PER_BAY_HOUR,
            "tariff_per_kwh": TARIFF_PER_KWH}


@app.get("/api/v1/monitoring/lifts", tags=["Platform"], summary="Two-post lift monitoring: status, energy, and why a lift is down")
def lift_monitoring():
    return analytics.monitoring()


@app.get("/api/v1/overview", tags=["Platform"])
def overview():
    return analytics.overview()


@app.get("/api/v1/charts/fleet", tags=["Platform"])
def fleet_charts():
    return analytics.fleet_charts()


@app.get("/api/v1/lifts/availability", tags=["Platform"])
def availability():
    t = analytics.open_tickets()
    out = {lid["id"]: ("down" if lid["id"] in t else "available") for lid in LIFTS}
    gw = db.q("SELECT asset_id FROM tickets WHERE category='IoT device' AND status NOT IN ('resolved','closed')")
    out["_gateway_faults"] = [r["asset_id"] for r in gw]
    return out


@app.get("/api/v1/lifts/{lift_id}", tags=["Platform"])
def lift_detail(lift_id: str):
    return analytics.lift_detail(_lift(lift_id))


@app.get("/api/v1/lifts/{lift_id}/live", tags=["Platform"])
def lift_live(lift_id: str, minutes: int = Query(10, ge=1, le=30)):
    return analytics.live_samples(_lift(lift_id), minutes)


@app.get("/api/v1/lifts/{lift_id}/trends", tags=["Platform"])
def lift_trends(lift_id: str, days: int = Query(30, ge=7, le=120)):
    return analytics.lift_trends(_lift(lift_id), days)


@app.get("/api/v1/alerts", tags=["Platform"])
def list_alerts(status: str = Query("active", pattern="^(active|open|acknowledged|resolved|all)$"),
                lift_id: Optional[str] = None, limit: int = 200):
    return analytics.alerts(status=status, lift_id=lift_id, limit=limit)


@app.get("/api/v1/tickets", tags=["Maintenance"])
def list_tickets(status: Optional[str] = Query(None, pattern="^(open|resolved|closed|waiting_parts)$"),
                 asset_kind: Optional[str] = Query(None, pattern="^(lift|equipment)$"),
                 asset_id: Optional[str] = None, limit: int = 300):
    return cmms.tickets(status=status, asset_kind=asset_kind, asset_id=asset_id, limit=limit)


@app.get("/api/v1/tickets/summary", tags=["Maintenance"])
def tickets_summary():
    return cmms.ticket_kpis()


@app.get("/api/v1/tickets/{ticket_id}", tags=["Maintenance"])
def get_ticket(ticket_id: str):
    t = cmms.ticket(ticket_id)
    if not t:
        raise HTTPException(404, "ticket not found")
    t["proofs"] = planner.proofs("ticket", ticket_id)
    return t


@app.post("/api/v1/tickets", tags=["Maintenance"], status_code=201, summary="Machine not working: report a breakdown (photo / voice note optional)")
def create_ticket(request: Request, body: dict = Body(...)):
    u = who(request)
    if not body.get("asset_id"):
        raise HTTPException(422, "asset_id required")
    try:
        files = planner._check_docs(body.pop("proofs", None))
        body["reported_by"] = body.get("reported_by") or u.get("person") or u["name"]
        if body["reported_by"] != (u.get("person") or u["name"]):
            body["reported_by"] = f"{u.get('person') or u['name']} ({body['reported_by']})"
        t = cmms.create_ticket(body)
    except ValueError as e:
        raise HTTPException(422, str(e))
    if files:
        planner._store_proofs("ticket", t["id"], files, u.get("person") or u["name"], time.time(), {"note": "Taken when reporting"})
    ctx.auth.audit(u, "machine", body["asset_id"], "status", None, f"breakdown {t['id']}: {t['title']}", "machine not working reported")
    if analytics:
        analytics._health_cache.pop(body["asset_id"], None)
    t["proofs"] = planner.proofs("ticket", t["id"])
    return t


@app.post("/api/v1/tickets/{ticket_id}/assign", tags=["Maintenance"])
def assign_ticket(ticket_id: str, body: dict = Body(...)):
    try:
        return cmms.assign(ticket_id, body.get("assignee_id"))
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.post("/api/v1/tickets/{ticket_id}/contact", tags=["Maintenance"])
def contact_vendor(ticket_id: str, body: dict = Body(...)):
    try:
        return cmms.contact(ticket_id, body.get("channel", "whatsapp"), body.get("note"))
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.post("/api/v1/tickets/{ticket_id}/comment", tags=["Maintenance"])
def comment_ticket(ticket_id: str, body: dict = Body(...)):
    return cmms.comment(ticket_id, body.get("text", ""), body.get("actor") or "Service manager")


@app.post("/api/v1/tickets/{ticket_id}/status", tags=["Maintenance"])
def ticket_status(ticket_id: str, body: dict = Body(...)):
    if body.get("status") in ("resolved", "closed"):
        raise HTTPException(409, "A repair is closed only after approval: use Work done -> Send for approval")
    try:
        t = planner.resolve_ticket(ticket_id, body.get("status"), body)     # documents of the repair are optional
    except ValueError as e:
        raise HTTPException(422, str(e))
    if body.get("status") in ("resolved", "closed"):
        _resolve_lift_alerts(t["asset_id"])
    t["proofs"] = planner.proofs("ticket", ticket_id)
    return t


def _422(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except ValueError as e:
        raise HTTPException(422, str(e))


# ---- workshop maintenance: register -> service dues & planning -> alerts & reminders -> service completion (+ documents)
@app.get("/api/v1/equipment", tags=["Maintenance"], summary="Equipment register with status and next maintenance")
def list_equipment(include_retired: bool = False):
    out = planner.equipment(include_retired=include_retired)
    flags = ctx.wf.amc_flags()
    for i in out["items"]:
        i["amc_suggested"] = flags.get(i["id"])
    return out


@app.post("/api/v1/equipment", tags=["Maintenance"], status_code=201, summary="Register new equipment (with its maintenance plan)")
def register_equipment(request: Request, body: dict = Body(...)):
    u = who(request)
    now = time.time()
    tc = body.get("type_code") or CAT_TO_TYPE.get(body.get("cat_id") or "")
    allowed = {t["type_code"]: t for t in ctx.masters.allowed_types(PILOT_OUTLET)["types"]}
    if tc not in allowed:
        t = ctx.masters.type_by_code(tc or "")
        raise HTTPException(422, "This machine type is retired and cannot be added" if t and t["retired"] else
                            "This machine type is not allowed for this outlet's format. Use 'Ask to add a new machine type'.")
    t = allowed[tc]
    body = {**body, "type_code": tc, "cat_id": body.get("cat_id") or t["icon"], "category": body.get("category") or t["category"],
            "group": body.get("group") or ("Vehicle lifts" if t["category"] == "Vehicle lift" else "Workshop machinery"),
            "name": body.get("name") or t["name"], "criticality": body.get("criticality") or t["default_importance"]}
    if body.get("bay_id"):
        b = ctx.masters.bay(body["bay_id"])
        if not b:
            raise HTTPException(422, "choose a bay from the list")
        body["location"] = f"Bay {b['number']} · {b['floor']}"
    if not body.get("plan"):
        body["plan"] = [{k: p[k] for k in ("task", "every_days", "remind_days", "due_on")} for p in plan_from_templates(tc, now)]
    item = _422(planner.register_equipment, body)
    ctx.auth.audit(u, "machine", item["id"], None, None, machine_snapshot(item["id"]), "added")
    from .governance import fill_plan_meta
    fill_plan_meta(db)
    return item


@app.patch("/api/v1/equipment/{equipment_id}", tags=["Maintenance"], summary="Update an equipment record")
def update_equipment(request: Request, equipment_id: str, body: dict = Body(...)):
    before = machine_snapshot(equipment_id)
    if body.get("bay_id"):
        b = ctx.masters.bay(body["bay_id"])
        if not b:
            raise HTTPException(422, "choose a bay from the list")
        body = {**body, "location": f"Bay {b['number']} · {b['floor']}"}
    if body.get("retired") is False and who(request)["role"] != "workshop_manager":
        raise HTTPException(403, "Only the workshop manager restores a machine")
    item = _422(planner.update_equipment, equipment_id, body)
    ctx.auth.audit_changes(who(request), "machine", equipment_id, before, machine_snapshot(equipment_id))
    return item


@app.post("/api/v1/equipment/{equipment_id}/retire", tags=["Maintenance"], summary="Remove equipment from the active register")
def retire_equipment(request: Request, equipment_id: str, body: dict = Body(default={})):
    reason = str(body.get("reason") or "").strip()
    if not reason:
        raise HTTPException(422, "Choose a reason")
    res = _422(planner.retire_equipment, equipment_id, reason)
    ctx.auth.audit(who(request), "machine", equipment_id, "retired", False, True, f"deactivated: {reason}")
    return res


@app.get("/api/v1/flow/summary", tags=["Maintenance"], summary="Counts for the sidebar: dues, alerts, open work, documents")
def flow_summary(request: Request):
    out = planner.summary()
    u = who(request)
    out["approvals"] = sum(1 for a in ctx.wf.approvals(u)["items"] if a["can_decide"]) if u["role"] in ("workshop_manager", "supervisor") else 0
    out["pending_approval"] = len(ctx.wf.pending())
    return out


@app.get("/api/v1/planning", tags=["Maintenance"], summary="Planned maintenance with next due dates")
def planning():
    return planner.planning()


@app.get("/api/v1/equipment/{equipment_id}/plans", tags=["Maintenance"])
def equipment_plans(equipment_id: str):
    return planner._plan_views(time.time(), asset_id=equipment_id)


@app.post("/api/v1/plans", tags=["Maintenance"], status_code=201, summary="Add a planned task to an equipment")
def add_plan(request: Request, body: dict = Body(...)):
    p = _422(planner.add_plan, body.get("asset_id"), body)
    from .governance import fill_plan_meta
    fill_plan_meta(db)
    ctx.auth.audit(who(request), "plan", p["id"], None, None, {"task": p["task"], "every_days": p["every_days"]}, "added")
    return p


@app.patch("/api/v1/plans/{plan_id}", tags=["Maintenance"], summary="Edit or reschedule a planned task")
def update_plan(request: Request, plan_id: str, body: dict = Body(...)):
    before = planner.plan(plan_id) or {}
    p = _422(planner.update_plan, plan_id, body)
    keys = ("task", "every_days", "remind_days", "vendor_id", "due")
    ctx.auth.audit_changes(who(request), "plan", plan_id, {k: before.get(k) for k in keys}, {k: (p or {}).get(k) for k in keys})
    return p


@app.delete("/api/v1/plans/{plan_id}", tags=["Maintenance"])
def delete_plan(request: Request, plan_id: str):
    res = _422(planner.delete_plan, plan_id)
    ctx.auth.audit(who(request), "plan", plan_id, "active", True, False, "removed")
    return res


@app.post("/api/v1/service/complete", tags=["Maintenance"], status_code=201,
          summary="Work done on a planned job: sent for approval (mandatory evidence by job type)")
def complete_service(request: Request, body: dict = Body(...)):
    """Kept for older clients: work done is now sent for approval (same as /api/v1/work/submit)."""
    try:
        return ctx.wf.submit(who(request), body)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/api/v1/service/records", tags=["Maintenance"], summary="Completed services with their documents")
def service_records(asset_id: Optional[str] = None, kind: Optional[str] = None, limit: int = Query(300, ge=1, le=1000)):
    return planner.records(asset_id=asset_id, kind=kind, limit=limit)


@app.get("/api/v1/service/awaiting", tags=["Maintenance"], summary="Open breakdowns and due planned tasks awaiting completion")
def service_awaiting():
    return planner.awaiting()


@app.post("/api/v1/equipment/{equipment_id}/documents", tags=["Maintenance"], status_code=201,
          summary="Upload documents for an equipment: delivery challan, purchase order, invoice, report or photo")
def upload_documents(request: Request, equipment_id: str, body: dict = Body(...)):
    u = who(request)
    body = {**body, "uploaded_by": u.get("person") or u["name"]}
    docs = _422(planner.add_documents, equipment_id, body)
    ctx.auth.audit(u, "machine", equipment_id, "document", None, ", ".join(f"{d['label']} {d['filename']}" for d in docs), "evidence added")
    return docs


@app.get("/api/v1/documents", tags=["Maintenance"], summary="All documents on file (uploaded, or attached to maintenance records and repairs)")
def list_documents(asset_id: Optional[str] = None, kind: Optional[str] = None, limit: int = Query(300, ge=1, le=1000)):
    return planner.documents(asset_id=asset_id, kind=kind, limit=limit)


@app.get("/api/v1/proofs/{proof_id}/file", tags=["Maintenance"], summary="Download a document")
def proof_file(proof_id: str):
    hit = planner.proof_file(proof_id)
    if not hit:
        raise HTTPException(404, "document not found")
    path, row = hit
    return FileResponse(path, media_type=row["mime"], filename=row["filename"], content_disposition_type="inline",
                        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"})


@app.get("/api/v1/assets", tags=["Maintenance"])
def list_assets():
    return cmms.assets()


@app.get("/api/v1/assets/{asset_id}", tags=["Maintenance"])
def get_asset(asset_id: str):
    a = cmms.asset(asset_id)
    if not a:
        raise HTTPException(404, "asset not found")
    return a


@app.get("/api/v1/amc", tags=["Maintenance"])
def amc():
    return cmms.amc_overview()


@app.post("/api/v1/contracts/{contract_id}/renew", tags=["Maintenance"])
def renew_contract(contract_id: str, body: dict = Body(default={})):
    try:
        return cmms.renew(contract_id, body)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/api/v1/vendors", tags=["Maintenance"])
def vendors():
    return cmms.vendors()


@app.get("/api/v1/assignees", tags=["Maintenance"])
def assignees(asset_id: Optional[str] = None):
    return cmms.assignee_options(asset_id)


@app.get("/api/v1/devices", tags=["Platform"])
def devices():
    return analytics.devices()


# ---------------------------------------------------------------- workflow
@app.post("/api/v1/alerts/{alert_id}/ack", tags=["Workflow"])
def ack_alert(alert_id: int):
    a = db.one("SELECT * FROM alerts WHERE id=?", (alert_id,))
    if not a:
        raise HTTPException(404, "alert not found")
    if a["status"] == "open":
        db.x("UPDATE alerts SET status='acknowledged' WHERE id=?", (alert_id,))
    return db.one("SELECT * FROM alerts WHERE id=?", (alert_id,))


@app.post("/api/v1/tickets/{ticket_id}/close", tags=["Workflow"])
def close_ticket(ticket_id: str, body: dict = Body(default={})):
    raise HTTPException(409, "A repair is closed only after approval: use Work done -> Send for approval")
    t = db.one("SELECT * FROM tickets WHERE id=?", (ticket_id,))
    if not t:
        raise HTTPException(404, "ticket not found")
    if t["status"] != "closed":
        try:
            t = planner.resolve_ticket(ticket_id, "closed", body)
        except ValueError as e:
            raise HTTPException(422, str(e))
        _resolve_lift_alerts(t["asset_id"])
    return t


def _resolve_lift_alerts(asset_id):
    if asset_id not in LIFT_BY_ID:
        return
    now = time.time()
    keep = ("LOCK_NOT_ENGAGED", "SENSOR_FAULT", "GATEWAY_OFFLINE", "HEIGHT_SENSOR_FAULT", "LOCK_SENSOR_SUSPECT",
            "WEAK_SIGNAL", "GAP_TREND", "HIGH_ENERGY")
    for a in db.q("SELECT id, type FROM alerts WHERE lift_id=? AND status IN ('open','acknowledged') AND ts <= ?",
                  (asset_id, now)):
        if a["type"] not in keep:
            db.x("UPDATE alerts SET status='resolved', cleared_at=? WHERE id=?", (now, a["id"]))
            engine.forget_alert(a["id"])
    analytics._health_cache.pop(asset_id, None)


# ---------------------------------------------------------------- dashboard
# In production the dashboard is served separately (pm2 `serve` on the frontend port).
# Local all-in-one runs (run.py) set SERVE_FRONTEND=1 to serve the built dashboard here too.
DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if os.environ.get("SERVE_FRONTEND") == "1" and DIST.exists():
    app.mount("/", StaticFiles(directory=str(DIST), html=True), name="dashboard")
else:
    @app.get("/", include_in_schema=False)
    def root():
        return {"service": "Astrikos IEMS platform API", "status": "ok", "docs": "/docs", "health": "/api/health"}
