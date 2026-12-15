# Astrikos IEMS: two-post lift monitoring and maintenance demo

This demo has two parts:

1. **Two-post lift monitoring (IoT).** It covers 18 lifts: 8 on the ground floor (GF-L01 to GF-L08) and 10 on the first floor (FF-L01 to FF-L10).
2. **Breakdown ticketing, AMC and vendor SLA (software only).** It covers the lifts plus 5 workshop machines: the wheel aligner, wheel balancer, screw compressor, AC service station and exhaust gas analyser.

## Deploy on the server

See **[DEPLOY.md](DEPLOY.md)** – pm2 + nginx per `deployment_context.md`:
frontend `3375` (maruthi.astrikos.xyz), backend `4375` (maruthi-api.astrikos.xyz),
gateway process `4376` (internal only).

## Run it on a laptop (Windows)

```powershell
.\start.ps1
```

This builds the dashboard in local mode, starts the backend (which also serves the dashboard)
and the gateway process, waits until the gateways are streaming, and opens the browser on the
backend port from `.env.production`. The API reference is at `/docs`.

Each start reloads the history relative to the current time, so dates and clocks always look
current. To keep the existing data instead, run `.\start.ps1 --keep`.

## What runs

| Process | Entry | What it does |
|---|---|---|
| Frontend | `frontend/` (React + Vite → `dist/`) | Dashboard. Calls the backend at `VITE_API_URL`. |
| Backend | `start_backend.sh` → `backend/server.py` (FastAPI) | Receives sensor payloads on per-sensor APIs, works out lift cycles, runs alert rules, handles tickets, AMC and vendors. Reads `PORT`. |
| Gateway | `start_gateway.sh` → `simulator/gateway.py` | One edge gateway per lift. Sends an HTTP POST for every sensor reading to `PLATFORM_URL`, e.g. `POST /api/v1/telemetry/energy-meter`. Reads `PORT` for its local status page. |

The gateway process only talks HTTP, so it can run on another machine by pointing `PLATFORM_URL`
at the platform. A real gateway would use the same endpoints and payloads.

## Built-in field conditions (the data is deliberately not perfect)

| Where | What you see |
|---|---|
| FF-L09 | Gateway offline since mid-afternoon: "No data", an auto ticket assigned to the electrician, and a response SLA breach escalated. |
| FF-L10 | Weak 4G (about −90 dBm). The link drops for 1–3 minutes and the gateway uploads its buffer on reconnect, so the lift shows "Delayed". |
| GF-L02 | Right column height sensor below 3.8 mA (sensor fault). The platform carries on using the left column only. |
| GF-L08 | Right lock proximity switch misaligned. Lock engagement is confirmed from hydraulic pressure instead. |
| GF-L07 | Modbus timeouts on the energy meter (about 7% of polls missing). |
| FF-L03 | Gateway clock is 2 minutes fast because NTP is not syncing. Platform time is used instead. |
| FF-L04 | Oil temperature probe is open circuit. |
| GF-L01, FF-L06 | Pressure transmitter not yet commissioned (adapter on order). |
| GF-L04 | 46 h data gap 5 weeks ago (gateway power adapter failed). |

Overall: 17/18 gateways online, about 149/162 sensors reporting, and about 97.6% data completeness.

## Lift stories

- **FF-L07 down:** seal failure, with an early warning 12 days before it failed.
- **GF-L03 down:** motor trip caused by R-phase under-voltage.
- **GF-L05:** a live lock-not-engaged safety event about 3 minutes after start.
- **FF-L02:** pump wear (energy per cycle +15%).
- **GF-L06:** column gap trending up.

## Workshop maintenance flow

The workshop side of the dashboard follows one fixed five-step flow (sidebar and the bar at the top of each page):

| Step | Page | What it does |
|---|---|---|
| 1 | **Register equipment** (`#/equipment`) | Every machine in the workshop (36 items: 18 two-post lifts, 18 other equipment). **Register equipment** opens a wizard (type → details → maintenance plan) and generates a QR tag. **Edit** updates an existing item; **Remove** retires it (history is kept). |
| 2 | **Service dues & planning** (`#/planning`) | Planned tasks per equipment with next due date, schedule and calendar views, add / edit / reschedule, and the AMC and calibration renewal tracker. |
| 3 | **Alerts & reminders** (`#/alerts`) | Service-due reminders (sent N days before, then overdue notice, then escalation after 7 days), 90/60/30-day contract reminders, open breakdowns, and the lift sensor alerts. |
| 4 | **Service completion & proof** (`#/service`) | **Mark done** on a due task, or **Resolve** a breakdown ticket, needs a document: invoice, service report, photo or certificate (PDF, PNG, JPG, WebP, up to 6 MB). If a cost is entered, an invoice is required. The next due date moves forward, the dashboard counts update, and the document is stored with the record. |
| 5 | **Equipment drill-down** (`#/`, `#/lift/GF-L01`) | Only the **two-post lift** opens into a drill-down (live IoT data, health, dues and service history with proof). Other equipment is listed and managed from the register and is not openable until it gets sensors. |

Also in the maintenance module:

- **Breakdown Tickets:** priority, impact, assignee (in-house or vendor), response and fix SLA timers, escalation, activity log, contact vendor (WhatsApp, email, call, escalate), and status flow (assigned → on site → waiting for parts → resolved → closed). Resolving needs proof (see step 4).
- **QR report** (`#/report/EQ-03`): a 3-tap mobile screen that raises a ticket and auto-assigns the AMC vendor.
- **Vendors & SLA:** 6 dummy vendors plus the in-house team, with response and fix SLA scorecards over 180 days.

Equipment you register, edits, planned tasks, completed services and their documents are **kept across the demo re-seeds**
(restart or the daily reset). Documents are stored in `data/proofs/`. Only the generated demo history is reloaded.
The first records shown (a few invoices and service reports) are labelled sample documents.

Checks for this flow (use a throw-away data folder, nothing in `data/` is touched):

```powershell
.\.venv\Scripts\python.exe tests\smoke_workflow.py
.\.venv\Scripts\python.exe tests\smoke_upgrade.py
```

Vendors, contact people and phone numbers are fictitious. Phone numbers are shown masked.

## Settings

The settings are in `shared/registry.py`:

- Working hours
- Revenue per bay-hour (₹2,000)
- Lifts, equipment, vendors and technicians
- Uncommissioned sensors

The field conditions for each lift are in `simulator/lift_agent.py`.

## Rebuilding the dashboard after UI changes

```powershell
cd frontend; npm run build
```
